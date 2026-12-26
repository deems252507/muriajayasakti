import { createServerFn } from "@tanstack/react-start";
import { getCookie, setCookie } from "@tanstack/react-start/server";
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { getSql } from "@/lib/db";
import { kategoriList, merekOptions } from "@/lib/shop/opts-cache.server";
import { formatQtyPack, hasAltUnit, packFromName, toBaseQty } from "@/lib/shop/format";
import { cleanLabelOptions } from "@/lib/shop/label-settings";
import type { Bank, GudangConfirmResult, GudangDraftEntry, GudangItem, GudangLog, GudangOpnameItem, GudangOpnameRecent, GudangOpnameSummary, GudangPickItem, OpnameConfirmResult, OpnameDraftItem, OpnameItem, OpnameLog, OpnameSaveResult, OpnameSummary, Pajak, Partner, Product, Role, Shift, Staff } from "@/lib/shop/types";

const COOKIE = "mjs_session";

type StaffRow = Staff & { password_hash?: string };

let seeded = false;

function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const next = scryptSync(password, salt, 32);
  const prev = Buffer.from(hash, "hex");
  if (prev.length !== next.length) return false;
  return timingSafeEqual(prev, next);
}

function cleanPhoto(value: unknown) {
  const photo = String(value ?? "");
  if (!photo) return "";
  if (!/^data:image\/(jpeg|png);base64,/.test(photo) || photo.length > 180000) {
    throw new Error("Foto harus gambar kecil. Pilih ulang fotonya.");
  }
  return photo;
}

/**
 * Password yang bisa dilihat Admin 1: disimpan terenkripsi AES-256-GCM (bukan teks biasa) di kolom password_enc.
 * Kunci dari env PASSWORD_VAULT_KEY (disarankan diisi sendiri di Vercel); tanpa itu dipakai turunan DATABASE_URL.
 */
function vaultKey() {
  const secret = process.env.PASSWORD_VAULT_KEY || process.env.DATABASE_URL || "muriajayasakti-local-vault";
  return scryptSync(secret, "mjs-password-vault", 32);
}

function encryptPassword(password: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", vaultKey(), iv);
  const data = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  return `${iv.toString("hex")}:${cipher.getAuthTag().toString("hex")}:${data.toString("hex")}`;
}

function decryptPassword(stored: string) {
  try {
    const [iv, tag, data] = stored.split(":");
    if (!iv || !tag || !data) return null;
    const decipher = createDecipheriv("aes-256-gcm", vaultKey(), Buffer.from(iv, "hex"));
    decipher.setAuthTag(Buffer.from(tag, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(data, "hex")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Logo / ikon toko: hanya gambar PNG atau JPEG kecil (data URL). Kosong = pakai bawaan. */
function cleanBrandImage(value: unknown, label: string) {
  const image = String(value ?? "");
  if (!image) return "";
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 500000) {
    throw new Error(`${label} harus gambar PNG/JPEG yang lebih kecil. Pilih ulang gambarnya.`);
  }
  return image;
}

/** Tanda versi gambar supaya browser mengambil ulang favicon/ikon saat logo diganti. */
function brandVersion(...parts: string[]) {
  return createHash("md5").update(parts.join("|")).digest("hex").slice(0, 10);
}

/**
 * Foto profil staf (base64, bisa puluhan KB) TIDAK lagi ikut dikirim di data polling (presence, kontak chat, anggota grup,
 * komentar barang): itu dulu menghabiskan jatah network transfer Neon karena foto yang sama terkirim ulang tiap beberapa detik.
 * Yang dikirim hanya URL pendek bersandi versi; foto diunduh browser SEKALI lewat /brand/staff-photo dan di-cache.
 * Foto diganti -> kode versi berubah -> URL berubah -> browser mengunduh foto baru.
 */
function photoVerSql(column: string) {
  return `(case when coalesce(${column}, '') <> '' then left(md5(${column}), 10) else '' end)`;
}

/** URL foto untuk tampilan; "" bila staf tidak punya foto (tampilan memakai inisial nama). */
function photoUrl(username: unknown, version: unknown) {
  const v = String(version ?? "");
  return v ? `/brand/staff-photo?u=${encodeURIComponent(String(username ?? ""))}&v=${encodeURIComponent(v)}` : "";
}

/** Isi foto untuk /brand/staff-photo. Hanya untuk yang sedang login (cookie sesi diperiksa langsung dari header permintaan). */
export async function staffPhotoImage(cookieHeader: string | null, username: string) {
  let token = "";
  for (const part of String(cookieHeader ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === COOKIE) {
      try { token = decodeURIComponent(part.slice(i + 1).trim()); } catch { token = part.slice(i + 1).trim(); }
      break;
    }
  }
  const target = String(username ?? "").trim();
  if (!token) return "unauthorized" as const;
  const db = await sql();
  const [row] = await db.query<{ photo: string | null }>(
    `select t.photo
     from sessions e
     join staff s on s.username = e.username and s.status = 'Aktif'
     left join staff t on t.username = $2
     where e.token = $1 and e.expires_at > now()`,
    [token, target],
  );
  if (!row) return "unauthorized" as const;
  const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/.exec(String(row.photo ?? ""));
  if (!match) return "missing" as const;
  return { type: match[1], bytes: Buffer.from(match[2], "base64"), version: brandVersion(match[2]) };
}

const defaultPasswords: Record<string, string> = {
  owner: "owner123",
  admin: "admin123",
  pagi: "pagi123",
  siang: "siang123",
};

// scrypt sengaja lambat dan memblokir server. Hasilnya di-cache per (akun + hash), jadi hanya dihitung sekali
// per proses; kalau password diganti, hash berubah dan otomatis dihitung ulang.
const defaultCheck = new Map<string, boolean>();
function stillDefault(username: string, hash: string) {
  const password = defaultPasswords[username];
  if (!password) return false;
  const key = `${username}:${hash}`;
  const hit = defaultCheck.get(key);
  if (hit !== undefined) return hit;
  const result = verifyPassword(password, hash);
  if (defaultCheck.size > 50) defaultCheck.clear();
  defaultCheck.set(key, result);
  return result;
}

function cleanError(error: unknown) {
  const raw = error instanceof Error ? error.message : "Gagal memproses";
  return raw.replace(/^error:\s*/i, "").split("\n")[0];
}

async function sql() {
  return getSql();
}

async function ensureStaff() {
  if (seeded) return;
  const db = await sql();
  const rows = await db.query<{ n: number }>("select count(*)::int as n from staff");
  if (Number(rows[0]?.n ?? 0) === 0) {
    const defaults: Array<[string, string, Role, string, string]> = [
      ["owner", "owner123", "Owner", "Pemilik", ""],
      ["admin", "admin123", "Admin", "Administrator", ""],
      ["pagi", "pagi123", "Kasir", "Kasir Pagi", "Kasir Pagi"],
      ["siang", "siang123", "Kasir", "Kasir Siang", "Kasir Siang"],
    ];
    for (const [username, password, role, name, shift] of defaults) {
      await db.query(
        `insert into staff (username, password_hash, password_enc, role, name, shift, status)
         values ($1, $2, $6, $3, $4, $5, 'Aktif')
         on conflict (username) do nothing`,
        [username, hashPassword(password), role, name, shift, encryptPassword(password)],
      );
    }
  }
  seeded = true;
}

/** Info permintaan pindah stok yang menunggu (kolom pindah_info, bisa objek atau teks JSON, atau kosong). */
function pindahInfo(raw: unknown): { jumlah: number; nama: string; oleh: string } | null {
  if (!raw) return null;
  try {
    const v = (typeof raw === "string" ? JSON.parse(raw) : raw) as { jumlah?: unknown; nama?: unknown; oleh?: unknown };
    const jumlah = Number(v?.jumlah ?? 0);
    return jumlah > 0 ? { jumlah, nama: String(v?.nama ?? ""), oleh: String(v?.oleh ?? "") } : null;
  } catch {
    return null;
  }
}

function mapProduct(row: Record<string, unknown>): Product {
  return {
    id: Number(row.id),
    kode: String(row.kode ?? ""),
    partNumber: String(row.part_number ?? ""),
    partNumbersAlt: String(row.part_numbers_alt ?? ""),
    nama: String(row.nama ?? ""),
    kategori: String(row.kategori ?? ""),
    merek: String(row.merek ?? ""),
    satuan: String(row.satuan ?? "Pcs"),
    stokMin: Number(row.stok_min ?? 0),
    stok: Number(row.stok ?? 0),
    stokGudang: row.stok_gudang == null ? null : Number(row.stok_gudang),
    pindahMenunggu: pindahInfo(row.pindah_info),
    hargaBeli: Number(row.harga_beli ?? 0),
    hargaJual: Number(row.harga_jual ?? 0),
    satuanAlt: String(row.satuan_alt ?? ""),
    isiSatuanAlt: Number(row.isi_satuan_alt ?? 0),
    hargaJualAlt: Number(row.harga_jual_alt ?? 0),
    pajakStatus: String(row.pajak_status ?? "Non Pajak"),
    kodePajak: String(row.kode_pajak ?? ""),
    keterangan: String(row.keterangan ?? ""),
  };
}

function mapShift(row: Record<string, unknown>): Shift {
  return {
    id: String(row.id),
    username: String(row.username ?? ""),
    cashierName: String(row.cashier_name ?? ""),
    shift: String(row.shift ?? ""),
    start: new Date(String(row.start_time)).toISOString(),
    end: row.end_time ? new Date(String(row.end_time)).toISOString() : null,
    status: String(row.status ?? ""),
    kasAwal: Number(row.kas_awal ?? 0),
    countedCash: row.counted_cash == null ? null : Number(row.counted_cash),
    kasAkhir: row.kas_akhir == null ? null : Number(row.kas_akhir),
    closedBy: String(row.closed_by ?? ""),
  };
}

/**
 * Cek sesi yang dijalankan di HAMPIR SETIAP permintaan server. Foto profil (base64, bisa puluhan KB) sengaja TIDAK
 * ikut dibaca di sini: tidak ada fungsi server yang memakainya, tapi tiap permintaan polling (notifikasi, chat,
 * presence) dulu ikut menarik foto itu dari Neon dan menghabiskan jatah network transfer.
 * Hanya `getMe` (data akun untuk tampilan: menu profil, dialog profil, Pengaturan) yang meminta foto (withPhoto = true).
 * Untuk pemanggil lain, `photo` bernilai "" supaya bentuk data `Staff` tetap sama.
 */
async function readStaff(withPhoto = false): Promise<Staff | null> {
  await ensureStaff();
  const token = getCookie(COOKIE);
  if (!token) return null;
  const db = await sql();
  const rows = await db.query<StaffRow>(
    `select s.username, s.role, s.name, s.shift, s.status, ${withPhoto ? "s.photo" : "''::text as photo"}, s.password_hash, s.can_manage_staff, s.can_gudang,
            e.expires_at < now() + interval '13 hours' as perlu_segar
     from sessions e
     join staff s on s.username = e.username
     where e.token = $1 and e.expires_at > now() and s.status = 'Aktif'`,
    [token],
  );
  const row = rows[0];
  if (!row) return null;
  // Sesi bergulir: selama dipakai, masa berlakunya diperpanjang lagi 14 jam (paling sering sekali per jam, supaya ringan).
  // Jadi pengguna hanya keluar sendiri kalau 14 jam penuh tidak dipakai, bukan 14 jam sejak login.
  if ((row as unknown as { perlu_segar?: boolean }).perlu_segar) {
    try {
      await db.query(`update sessions set expires_at = now() + interval '14 hours' where token = $1`, [token]);
      setCookie(COOKIE, token, { path: "/", httpOnly: true, sameSite: "lax", secure: false, maxAge: 60 * 60 * 14 });
    } catch { /* gagal menyegarkan tidak boleh menggagalkan permintaan */ }
  }
  return {
    username: row.username,
    role: row.role,
    name: row.name,
    shift: row.shift,
    status: row.status,
    photo: String(row.photo ?? ""),
    mustChange: stillDefault(row.username, String(row.password_hash ?? "")),
    canManageStaff: row.role === "Admin" && Boolean((row as unknown as { can_manage_staff?: boolean }).can_manage_staff),
    canGudang: gudangAllowed(row.role, (row as unknown as { can_gudang?: boolean }).can_gudang),
  };
}

/** Admin selalu boleh mengelola Stok Gudang; Kasir/Staf hanya bila dipilih Admin. Owner hanya melihat. */
function gudangAllowed(role: string, flag: unknown) {
  return role === "Admin" || ((role === "Kasir" || role === "Staf") && Boolean(flag));
}

/**
 * Aman secara bawaan: akun Staf (pengecek barang) DITOLAK di semua fungsi yang memakai requireStaff().
 * Hanya fungsi yang memang boleh dipakai Staf (daftar sparepart, chat, profil sendiri) memakai requireStaffAny().
 */
async function requireStaff() {
  const me = await readStaff();
  if (!me) throw new Error("Sesi habis. Masuk lagi.");
  if (me.role === "Staf") throw new Error("Akun Staf hanya dapat melihat Daftar Sparepart dan memakai Chat Staff.");
  return me;
}

/** Catatan + perkiraan penghentian akses untuk sesi yang sedang dipakai; null bila akunnya tidak sedang dihentikan (atau sesinya tidak ada). */
async function blockedInfo(): Promise<{ note: string; estimate: string; photo: string } | null> {
  const token = getCookie(COOKIE);
  if (!token) return null;
  const db = await sql();
  const rows = await db.query<{ note: string; estimate: string; photo: string }>(
    `select coalesce(s.block_note, '') as note, coalesce(s.block_estimate, '') as estimate, case when s.block_photo = '' and s.block_style = '' then '' else s.block_style || ':' || coalesce(md5(nullif(s.block_photo, '')), '') end as photo
     from sessions e join staff s on s.username = e.username
     where e.token = $1 and e.expires_at > now() and s.status <> 'Aktif'`,
    [token],
  );
  return rows.length ? { note: String(rows[0].note ?? ""), estimate: String(rows[0].estimate ?? ""), photo: String(rows[0].photo ?? "") } : null;
}

/** Foto layar "Akses dihentikan" milik sesi ini. Diambil terpisah supaya pengecekan 30 detik tetap ringan. */
export async function getBlockPhoto() {
  const token = getCookie(COOKIE);
  if (!token) return "";
  const db = await sql();
  const rows = await db.query<{ photo: string }>(
    `select s.block_photo as photo from sessions e join staff s on s.username = e.username
     where e.token = $1 and e.expires_at > now() and s.status <> 'Aktif'`,
    [token],
  );
  return String(rows[0]?.photo ?? "");
}

/** Hanya menerima gambar kecil (sudah dikecilkan di browser); selain itu ditolak. */
function cleanBlockPhoto(value: unknown) {
  const photo = String(value ?? "");
  if (!photo) return "";
  if (photo.length > 500_000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo)) throw new Error("Foto tidak valid atau terlalu besar.");
  return photo;
}

/** Semua role boleh, termasuk Staf. */
async function requireStaffAny() {
  const me = await readStaff();
  if (!me) throw new Error("Sesi habis. Masuk lagi.");
  return me;
}

function assertAdmin(me: Staff) {
  if (me.role !== "Admin") throw new Error("Hanya Admin yang dapat mengubah data ini. Owner hanya melihat laporan.");
}

/** Menambah / mengubah akun: hanya Admin yang diberi izin kelola akun (Admin 1). */
function assertManageStaff(me: Staff) {
  if (me.role !== "Admin" || !me.canManageStaff) throw new Error("Hanya Admin 1 yang dapat menambah atau mengatur akun.");
}

function assertNotOwner(me: Staff) {
  if (me.role === "Owner") throw new Error("Owner hanya dapat melihat laporan, tidak dapat menyimpan atau menghapus.");
}

async function audit(me: Staff, action: string, productId: number | null = null): Promise<number | null> {
  const db = await sql();
  const rows = await db.query<{ id: number }>(
    `insert into audit_log (username, name, action, product_id) values ($1, $2, $3, $4) returning id`,
    [me.username, me.name, action, productId],
  );
  return rows?.[0]?.id ?? null;
}

/** Simpan salinan data sebelum dihapus supaya Admin bisa memulihkannya (lihat migrations/0059_recycle_bin.sql). */
async function stashDeleted(me: Staff, kind: "barang" | "nota", ref: string, label: string, snapshot: unknown): Promise<number | null> {
  if (!snapshot) return null;
  const db = await sql();
  const rows = await db.query<{ id: number }>(
    `insert into deleted_records (kind, ref, label, snapshot, deleted_by, deleted_name)
     values ($1, $2, $3, $4::jsonb, $5, $6) returning id`,
    [kind, ref, label, JSON.stringify(snapshot), me.username, me.name],
  );
  return rows?.[0]?.id ?? null;
}

async function dropStash(id: number | null) {
  if (!id) return;
  const db = await sql();
  await db.query(`delete from deleted_records where id = $1`, [id]).catch(() => undefined);
}

async function linkStash(id: number | null, auditId: number | null) {
  if (!id || !auditId) return;
  const db = await sql();
  await db.query(`update deleted_records set audit_id = $2 where id = $1`, [id, auditId]).catch(() => undefined);
}

/** Daftar Harga: Admin 1 selalu boleh, Admin lain hanya bila diizinkan Admin 1. */
async function bolehDaftarHarga(me: Staff) {
  if (me.role !== "Admin") return false;
  if (me.canManageStaff) return true;
  const db = await sql();
  return (await db.query(`select 1 from price_list_access where username = $1`, [me.username])).length > 0;
}

export async function priceListUser() {
  const me = await requireStaff();
  if (!(await bolehDaftarHarga(me))) throw new Error("Anda belum diberi izin Daftar Harga oleh Admin 1.");
  return me;
}

export async function priceListAudit(me: Staff, action: string) {
  await audit(me, action);
}

export async function getMe() {
  // Satu-satunya pemanggil yang membawa foto: dipakai tampilan (avatar, dialog profil, Pengaturan).
  const me = await readStaff(true);
  if (me) return { ...me, canPriceList: await bolehDaftarHarga(me) };
  // Akun yang sedang dihentikan Admin 1 tetap dikenali (hanya untuk tampilan) supaya layarnya tidak dilempar ke halaman login,
  // melainkan tetap di tempat dan tertutup kotak keterangan. Fungsi server lain tetap menolaknya (readStaff hanya menerima akun Aktif).
  const token = getCookie(COOKIE);
  if (!token) return null;
  const db = await sql();
  const rows = await db.query<StaffRow & { block_note: string; block_estimate: string; block_photo_ver: string }>(
    `select s.username, s.role, s.name, s.shift, s.status, s.photo, coalesce(s.block_note, '') as block_note, coalesce(s.block_estimate, '') as block_estimate, case when s.block_photo = '' and s.block_style = '' then '' else s.block_style || ':' || coalesce(md5(nullif(s.block_photo, '')), '') end as block_photo_ver
     from sessions e join staff s on s.username = e.username
     where e.token = $1 and e.expires_at > now() and s.status <> 'Aktif'`,
    [token],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    username: row.username,
    role: row.role,
    name: row.name,
    shift: row.shift,
    status: row.status,
    photo: String(row.photo ?? ""),
    mustChange: false,
    canManageStaff: false,
    canGudang: false,
    blocked: true,
    blockNote: String(row.block_note ?? ""),
    blockEstimate: String(row.block_estimate ?? ""),
    blockPhotoVer: String(row.block_photo_ver ?? ""),
  } as Staff;
}



export async function login(data: any) {
    await ensureStaff();
    const db = await sql();
    const rows = await db.query<StaffRow>(
      `select username, password_hash, role, name, shift, status, photo, can_manage_staff, can_gudang, coalesce(block_note, '') as block_note, coalesce(block_estimate, '') as block_estimate from staff where lower(username) = lower($1)`,
      [data.username],
    );
    const row = rows[0];
    if (!row || !verifyPassword(data.password, String(row.password_hash))) {
      const tried = String(data.username ?? "").trim().slice(0, 40) || "(kosong)";
      try {
        await db.query(`insert into audit_log (username, name, action) values ($1, $2, $3)`, [
          tried,
          row ? String(row.name) : tried,
          row ? "Login gagal (password salah)" : "Login gagal (username tidak dikenal)",
        ]);
      } catch { /* pencatatan tidak boleh menghalangi respons login */ }
      throw new Error("Username atau password salah.");
    }
    if (row.status !== "Aktif") {
      // Kode khusus: halaman login menampilkannya sebagai kotak keterangan (catatan Admin 1 + siapa yang dihubungi).
      const blockRow = row as unknown as { block_note?: string; block_estimate?: string };
      throw new Error(`AKSES_DIHENTIKAN::${JSON.stringify({ note: String(blockRow.block_note ?? ""), estimate: String(blockRow.block_estimate ?? "") })}`);
    }
    const token = randomBytes(32).toString("hex");
    await db.query(
      `insert into sessions (token, username, expires_at) values ($1, $2, now() + interval '14 hours')`,
      [token, row.username],
    );
    setCookie(COOKIE, token, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      maxAge: 60 * 60 * 14,
    });
    await db.query(`insert into audit_log (username, name, action) values ($1, $2, $3)`, [
      row.username,
      row.name,
      `${row.role} masuk`,
    ]);
    const me: Staff = {
      username: row.username,
      role: row.role,
      name: row.name,
      shift: row.shift,
      status: row.status,
      photo: String(row.photo ?? ""),
      mustChange: stillDefault(row.username, String(row.password_hash ?? "")),
      canManageStaff: row.role === "Admin" && Boolean((row as unknown as { can_manage_staff?: boolean }).can_manage_staff),
      canGudang: gudangAllowed(row.role, (row as unknown as { can_gudang?: boolean }).can_gudang),
    };
    return me;
  }



export async function logout() {
  const token = getCookie(COOKIE);
  if (token) {
    const db = await sql();
    await db.query(
      `update staff set last_seen_at = least(coalesce(last_seen_at, now()), now() - interval '61 seconds')
       where username = (select username from sessions where token = $1)`,
      [token],
    );
    await db.query(`delete from sessions where token = $1`, [token]);
  }
  setCookie(COOKIE, "", { path: "/", httpOnly: true, sameSite: "lax", secure: false, maxAge: 0 });
  return { ok: true };
}



export async function getDashboard() {
  const me = await requireStaff();
  const db = await sql();
  const witaNow = `(now() at time zone 'UTC') + interval '8 hours'`;
  const todayStart = `(((${witaNow})::date::timestamp - interval '8 hours') at time zone 'UTC')`;
  const tomorrowStart = `(((${witaNow})::date::timestamp + interval '1 day' - interval '8 hours') at time zone 'UTC')`;
  const weekStart = `(((${witaNow})::date::timestamp - interval '6 days' - interval '8 hours') at time zone 'UTC')`;
  const monthStart = `((date_trunc('month', ${witaNow}) - interval '8 hours') at time zone 'UTC')`;
  const nextMonth = `((date_trunc('month', ${witaNow}) + interval '1 month' - interval '8 hours') at time zone 'UTC')`;
  const since30 = `(((${witaNow})::date::timestamp - interval '30 days' - interval '8 hours') at time zone 'UTC')`;

  const [statsRows, todayRows, monthRows, weekRows, lowRows, shiftRows, cashRows, top, recentIn, monthInRows] = await Promise.all([
    db.query<{
      products: number;
      stock_pcs: number;
      stock_value: number | string;
      habis: number;
      kritis: number;
    }>(
      `select
         count(*)::int as products,
         coalesce(sum(stok), 0)::bigint as stock_pcs,
         coalesce(sum(stok::numeric * harga_beli::numeric), 0) as stock_value,
         count(*) filter (where stok <= 0)::int as habis,
         count(*) filter (where stok > 0 and stok_min > 0 and stok <= stok_min)::int as kritis
       from products`,
    ),
    db.query<{ sales: number; tunai: number; transfer: number; bon: number; masuk: number; trx: number }>(
      `select
         coalesce(sum(case when source in ('Kasir', 'Manual') then case when invoices.source = 'Kasir' then invoices.total else coalesce((select sum(k.jumlah::numeric * k.harga_satuan::numeric) from invoice_lines k where k.invoice_id = invoices.id and k.jenis = 'KELUAR'), 0) end else 0 end), 0)::bigint as sales,
         coalesce(sum(case when source = 'Kasir' and status_bayar = 'Lunas' and metode_bayar = 'Tunai' then total else 0 end), 0)::bigint as tunai,
         coalesce(sum(case
           when source = 'Kasir' and status_bayar = 'Lunas' and metode_bayar = 'Transfer' then total
           when source = 'Kasir' and status_bayar = 'Lunas' and metode_bayar = 'Split' then transfer_amount
           else 0 end), 0)::bigint as transfer,
         coalesce(sum(case when source in ('Kasir', 'Manual') and status_bayar = 'Bon' then total else 0 end), 0)::bigint as bon,
         count(*) filter (where source = 'Manual')::int as masuk,
         count(*) filter (where (invoices.source = 'Kasir' or (invoices.source = 'Manual' and exists (select 1 from invoice_lines k where k.invoice_id = invoices.id and k.jenis = 'KELUAR'))))::int as trx
       from invoices
       where tanggal >= ${todayStart} and tanggal < ${tomorrowStart}`,
    ),
    db.query<{ n: number; trx: number }>(
      `select coalesce(sum(case when invoices.source = 'Kasir' then invoices.total else coalesce((select sum(k.jumlah::numeric * k.harga_satuan::numeric) from invoice_lines k where k.invoice_id = invoices.id and k.jenis = 'KELUAR'), 0) end), 0)::bigint as n,
              count(*)::int as trx
       from invoices
       where (invoices.source = 'Kasir' or (invoices.source = 'Manual' and exists (select 1 from invoice_lines k where k.invoice_id = invoices.id and k.jenis = 'KELUAR')))
         and tanggal >= ${monthStart}
         and tanggal < ${nextMonth}`,
    ),
    db.query<{ d: string; n: number }>(
      `with days as (
         select generate_series(
           (${witaNow})::date - 6,
           (${witaNow})::date,
           interval '1 day'
         )::date as d
       ),
       agg as (
         select ((i.tanggal at time zone 'UTC') + interval '8 hours')::date as d,
                sum(case when i.source = 'Kasir' then i.total else coalesce((select sum(k.jumlah::numeric * k.harga_satuan::numeric) from invoice_lines k where k.invoice_id = i.id and k.jenis = 'KELUAR'), 0) end)::bigint as n
         from invoices i
         where (i.source = 'Kasir' or (i.source = 'Manual' and exists (select 1 from invoice_lines k where k.invoice_id = i.id and k.jenis = 'KELUAR')))
           and i.tanggal >= ${weekStart}
           and i.tanggal < ${tomorrowStart}
         group by 1
       )
       select to_char(days.d, 'YYYY-MM-DD') as d,
              coalesce(agg.n, 0)::bigint as n
       from days
       left join agg on agg.d = days.d
       order by days.d`,
    ),
    db.query(
      `select * from products
       where stok <= 0 or (stok_min > 0 and stok <= stok_min)
       order by stok asc, nama asc
       limit 6`,
    ),
    db.query(
      me.role === "Kasir"
        ? `select * from shifts where status = 'AKTIF' and username = $1 order by start_time desc limit 1`
        : `select * from shifts where status = 'AKTIF' order by start_time desc limit 1`,
      me.role === "Kasir" ? [me.username] : [],
    ),
    db.query<{ masuk: number; keluar: number }>(
      `select
         coalesce(sum(case when jenis = 'MASUK' then jumlah else 0 end), 0)::bigint as masuk,
         coalesce(sum(case when jenis = 'KELUAR' then jumlah else 0 end), 0)::bigint as keluar
       from cash_moves
       where tanggal >= ${todayStart} and tanggal < ${tomorrowStart}`,
    ),
    db.query<{ nama: string; satuan: string; qty: number; total: number }>(
      `select coalesce(p.nama, l.custom_item, 'Barang') as nama,
              l.satuan,
              sum(l.jumlah)::bigint as qty,
              sum(l.jumlah::numeric * l.harga_satuan::numeric) as total
       from invoices i
       join invoice_lines l on l.invoice_id = i.id and l.jenis = 'KELUAR'
       left join products p on p.id = l.product_id
       where i.source in ('Kasir', 'Manual')
         and i.tanggal >= ${since30}
       group by 1, 2
       order by sum(l.jumlah::numeric * l.harga_satuan::numeric) desc
       limit 6`,
    ),
    db.query<{ nama: string; satuan: string; qty: number; tujuan: string; tanggal: string }>(
      `select coalesce(p.nama, 'Barang') as nama, l.satuan, l.jumlah::int as qty, i.tujuan, i.tanggal::text as tanggal
       from invoices i
       join invoice_lines l on l.invoice_id = i.id and l.jenis = 'MASUK'
       left join products p on p.id = l.product_id
       where i.source = 'Manual'
         and i.tanggal >= ${monthStart}
         and i.tanggal < ${nextMonth}
       order by i.tanggal desc
       limit 4`,
    ),
    db.query<{ qty: number; nilai: number | string; nota: number }>(
      `select coalesce(sum(l.jumlah_dasar), 0)::bigint as qty,
              coalesce(sum(l.jumlah_dasar::numeric * coalesce(p.harga_beli, 0)), 0) as nilai,
              count(distinct i.id)::int as nota
       from invoices i
       join invoice_lines l on l.invoice_id = i.id and l.jenis = 'MASUK'
       left join products p on p.id = l.product_id
       where i.source = 'Manual'
         and i.tanggal >= ${monthStart}
         and i.tanggal < ${nextMonth}`,
    ),
  ]);

  const stats = statsRows[0];
  const today = todayRows[0];
  const month = monthRows[0];
  const cashToday = cashRows[0];
  const monthIn = monthInRows[0];
  const shift = shiftRows[0] ? mapShift(shiftRows[0] as Record<string, unknown>) : null;
  let drawer: number | null = null;
  if (shift) {
    const [d] = await db.query<{ n: number }>(`select shift_drawer($1)::bigint as n`, [shift.id]);
    drawer = Number(d?.n ?? 0);
  }
  // Barang yang terjual 30 hari terakhir (Kasir + Manual) dan stoknya habis / menipis: daftar belanja.
  const larisRows = await db.query<{ id: number; nama: string; part_number: string; part_numbers_alt: string; kode_pajak: string; merek: string; satuan: string; stok: number; qty: number; habis_total: number; tipis_total: number }>(
    `with jual as (
       select l.product_id, sum(l.jumlah_dasar)::bigint as qty
       from invoices i
       join invoice_lines l on l.invoice_id = i.id and l.jenis = 'KELUAR'
       where i.source in ('Kasir', 'Manual') and i.tanggal >= ${since30} and l.product_id is not null
       group by l.product_id
     )
     select p.id, p.nama, p.part_number, p.part_numbers_alt, p.kode_pajak, p.merek, p.satuan, p.stok, jual.qty,
            (count(*) filter (where p.stok <= 0) over ())::int as habis_total,
            (count(*) filter (where p.stok > 0) over ())::int as tipis_total
     from jual join products p on p.id = jual.product_id
     where p.stok <= 0 or (p.stok_min > 0 and p.stok <= p.stok_min)
     order by jual.qty desc, p.nama
     limit 50`,
  );
  const laris = {
    habis: Number(larisRows[0]?.habis_total ?? 0),
    tipis: Number(larisRows[0]?.tipis_total ?? 0),
    items: larisRows.map((r) => ({ id: Number(r.id), nama: String(r.nama), partNumber: String(r.part_number ?? ""), partNumbersAlt: String(r.part_numbers_alt ?? ""), kodePajak: String(r.kode_pajak ?? ""), merek: String(r.merek ?? ""), satuan: String(r.satuan || "Pcs"), stok: Number(r.stok), qty: Number(r.qty) })),
  };
  return {
    laris,
    products: Number(stats?.products ?? 0),
    stockPcs: Number(stats?.stock_pcs ?? 0),
    stockValue: Number(stats?.stock_value ?? 0),
    habis: Number(stats?.habis ?? 0),
    kritis: Number(stats?.kritis ?? 0),
    today: {
      sales: Number(today?.sales ?? 0),
      tunai: Number(today?.tunai ?? 0),
      transfer: Number(today?.transfer ?? 0),
      bon: Number(today?.bon ?? 0),
      trx: Number(today?.trx ?? 0),
      cashIn: Number(cashToday?.masuk ?? 0),
      cashOut: Number(cashToday?.keluar ?? 0),
    },
    month: Number(month?.n ?? 0),
    monthTrx: Number(month?.trx ?? 0),
    masuk: Number(today?.masuk ?? 0),
    monthIn: {
      qty: Number(monthIn?.qty ?? 0),
      nilai: Number(monthIn?.nilai ?? 0),
      nota: Number(monthIn?.nota ?? 0),
    },
    week: weekRows.map((row) => ({ date: String(row.d), total: Number(row.n ?? 0) })),
    low: lowRows.map((row) => mapProduct(row as Record<string, unknown>)),
    top: top.map((row) => ({ nama: row.nama, satuan: row.satuan, qty: Number(row.qty), total: Number(row.total) })),
    recentIn: recentIn.map((row) => ({
      nama: row.nama,
      satuan: row.satuan,
      qty: Number(row.qty),
      tujuan: row.tujuan || "Supplier/Gudang",
      tanggal: row.tanggal,
    })),
    shift,
    drawer,
  };
}



/** Tren penjualan Kasir per hari untuk N hari terakhir (7/14/30/90), hari tanpa transaksi tetap tampil 0. Zona WITA, sama dengan Dashboard. */
export async function getSalesTrend(data: { days?: number } | undefined) {
  await requireStaff();
  const db = await sql();
  const days = [7, 14, 30, 90].includes(Number(data?.days)) ? Number(data?.days) : 7;
  const witaNow = `(now() at time zone 'UTC') + interval '8 hours'`;
  const tomorrowStart = `(((${witaNow})::date::timestamp + interval '1 day' - interval '8 hours') at time zone 'UTC')`;
  const fromStart = `(((${witaNow})::date::timestamp - make_interval(days => $1::int - 1) - interval '8 hours') at time zone 'UTC')`;
  const rows = await db.query<{ d: string; n: number }>(
    `with days as (
       select generate_series(
         (${witaNow})::date - ($1::int - 1),
         (${witaNow})::date,
         interval '1 day'
       )::date as d
     ),
     agg as (
       select ((i.tanggal at time zone 'UTC') + interval '8 hours')::date as d,
              sum(case when i.source = 'Kasir' then i.total else coalesce((select sum(k.jumlah::numeric * k.harga_satuan::numeric) from invoice_lines k where k.invoice_id = i.id and k.jenis = 'KELUAR'), 0) end)::bigint as n
       from invoices i
       where (i.source = 'Kasir' or (i.source = 'Manual' and exists (select 1 from invoice_lines k where k.invoice_id = i.id and k.jenis = 'KELUAR')))
         and i.tanggal >= ${fromStart}
         and i.tanggal < ${tomorrowStart}
       group by 1
     )
     select to_char(days.d, 'YYYY-MM-DD') as d,
            coalesce(agg.n, 0)::bigint as n
     from days
     left join agg on agg.d = days.d
     order by days.d`,
    [days],
  );
  return { days, series: rows.map((row) => ({ date: String(row.d), total: Number(row.n ?? 0) })) };
}

export async function opnameUbahHarga(data: { productId: number; hargaJual: number; hargaJualAlt: number; lamaJual: number; lamaJualAlt: number }) {
  const me = await requireStaff();
  assertAdmin(me);
  const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (![data.productId, data.hargaJual, data.hargaJualAlt, data.lamaJual, data.lamaJualAlt].every(valid) || data.productId <= 0 || data.hargaJual <= 0) {
    throw new Error("Harga jual tidak valid.");
  }
  const db = await sql();
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_set_harga_opname($1::jsonb) as r`, [JSON.stringify({ ...data, actorName: me.name })]);
    const r = (typeof row?.r === "string" ? JSON.parse(row.r) : row?.r) as { kode: string; nama: string };
    const rp = (n: number) => `Rp${n.toLocaleString("id-ID")}`;
    const changes: string[] = [];
    if (data.lamaJual !== data.hargaJual) changes.push(`harga jual ${rp(data.lamaJual)} → ${rp(data.hargaJual)}`);
    if (data.lamaJualAlt !== data.hargaJualAlt) changes.push(`harga jual dus ${rp(data.lamaJualAlt)} → ${rp(data.hargaJualAlt)}`);
    if (changes.length) await audit(me, `Stok Opname ${r.kode} ${r.nama} — ${changes.join("; ")}`);
    return { ok: true as const };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

export async function listPriceHistory(data: any) {
  // Staf juga boleh melihat riwayat harga jual; harga beli tetap disembunyikan untuk Staf dan Kasir.
  const me = await requireStaffAny();
  const db = await sql();
  const productId = Number(data.productId);
  if (!Number.isInteger(productId) || productId <= 0) throw new Error("Barang tidak ditemukan.");
  const rows = await db.query<Record<string, unknown>>(
    // Sumber perubahan dicatat trigger lewat receipt_id (penerimaan pemasok baru maupun hasil "Ubah").
    // Nama pemasok & invoice terkini diambil dari penerimaan; kalau penerimaan sudah dihapus, pakai salinan saat itu.
    `select h.tanggal, h.harga_beli, h.harga_jual, h.harga_jual_alt, h.awal, h.receipt_edit, h.sumber, h.diubah_oleh,
            h.receipt_id, coalesce(r.invoice_no, h.receipt_invoice) as invoice_no,
            coalesce(p.nama, h.receipt_supplier) as supplier_name, r.supplier_id
     from product_price_history h
     left join supplier_receipts r on r.id = h.receipt_id
     left join partners p on p.id = r.supplier_id
     where h.product_id = $1
     order by h.tanggal desc, h.id desc limit 200`,
    [productId],
  );
  const showBeli = me.role !== "Kasir" && me.role !== "Staf";
  // Data pemasok tidak untuk Kasir. Staf hanya melihat nama pemasok dan nomor invoice sebagai teks.
  const showSumber = me.role !== "Kasir";
  return rows.map((row) => ({
    sumber: !showSumber || row.awal ? null : row.invoice_no
      ? {
          tipe: "pemasok" as const,
          invoiceNo: String(row.invoice_no ?? ""),
          supplierName: String(row.supplier_name ?? ""),
          supplierId: row.supplier_id == null ? null : Number(row.supplier_id),
          diubah: Boolean(row.receipt_edit),
          // Penerimaan sudah dihapus: tampilkan teks saja, tanpa link.
          tersedia: row.receipt_id != null,
        }
      : { tipe: row.sumber === "opname" ? ("opname" as const) : ("manual" as const), invoiceNo: "", supplierName: "", supplierId: null, diubah: false, tersedia: false, oleh: String(row.diubah_oleh ?? "") },
    tanggal: row.tanggal ? new Date(String(row.tanggal)).toISOString() : "",
    hargaBeli: showBeli ? Number(row.harga_beli ?? 0) : 0,
    hargaJual: Number(row.harga_jual ?? 0),
    hargaJualAlt: Number(row.harga_jual_alt ?? 0),
    awal: Boolean(row.awal),
  }));
}

/** Asal barang: pemasok mana saja yang pernah memasok satu barang, dihitung dari catatan Barang Masuk Pemasok. */
export async function listProductSuppliers(data: any) {
  const me = await requireStaff();
  if (me.role === "Kasir") throw new Error("Data pemasok hanya untuk Admin dan Owner.");
  const db = await sql();
  const productId = Number(data.productId);
  if (!Number.isInteger(productId) || productId <= 0) throw new Error("Barang tidak ditemukan.");
  const rows = await db.query<Record<string, unknown>>(
    `select r.id as receipt_id, r.invoice_no, r.received_at, p.id as supplier_id, p.nama as supplier_name,
            l.qty, l.satuan, l.qty_dasar, l.harga_beli
     from supplier_receipt_lines l
     join supplier_receipts r on r.id = l.receipt_id
     join partners p on p.id = r.supplier_id
     where l.product_id = $1
     order by r.received_at desc, r.id desc, l.id desc
     limit 500`,
    [productId],
  );
  const history = rows.map((row) => ({
    receiptId: Number(row.receipt_id),
    invoiceNo: String(row.invoice_no ?? ""),
    receivedAt: row.received_at ? new Date(String(row.received_at)).toISOString() : "",
    supplierId: Number(row.supplier_id),
    supplierName: String(row.supplier_name ?? ""),
    qty: Number(row.qty ?? 0),
    satuan: String(row.satuan ?? ""),
    qtyDasar: Number(row.qty_dasar ?? 0),
    hargaBeli: Number(row.harga_beli ?? 0),
  }));
  // Rekap per pemasok. Baris sudah urut terbaru dulu, jadi kemunculan pertama = penerimaan terakhir.
  const bySupplier = new Map<number, {
    supplierId: number; supplierName: string; totalQtyDasar: number; receipts: Set<number>;
    lastAt: string; lastInvoice: string; lastHargaBeli: number; lastSatuan: string;
  }>();
  for (const row of history) {
    const cur = bySupplier.get(row.supplierId);
    if (!cur) {
      bySupplier.set(row.supplierId, {
        supplierId: row.supplierId, supplierName: row.supplierName, totalQtyDasar: row.qtyDasar, receipts: new Set([row.receiptId]),
        lastAt: row.receivedAt, lastInvoice: row.invoiceNo, lastHargaBeli: row.hargaBeli, lastSatuan: row.satuan,
      });
    } else {
      cur.totalQtyDasar += row.qtyDasar;
      cur.receipts.add(row.receiptId);
    }
  }
  const suppliers = [...bySupplier.values()].map((s) => ({
    supplierId: s.supplierId, supplierName: s.supplierName, totalQtyDasar: s.totalQtyDasar, receiptCount: s.receipts.size,
    lastAt: s.lastAt, lastInvoice: s.lastInvoice, lastHargaBeli: s.lastHargaBeli, lastSatuan: s.lastSatuan,
  }));
  return { suppliers, history };
}

/** Pencarian per kata: "aki ns40z" tetap cocok walau kata tidak berurutan; tiap kata harus cocok di salah satu kolom. */
function kataClause(q: unknown, params: unknown[], build: (n: number) => string, escape = false): string {
  const tokens = String(q ?? "").trim().split(/\s+/).filter(Boolean);
  return tokens
    .map((token) => {
      params.push(`%${escape ? token.replace(/[\\%_]/g, "\\$&") : token}%`);
      return build(params.length);
    })
    .join(" and ");
}

/**
 * Urutan relevansi pencarian barang (dipakai SEMUA pencarian barang supaya hasilnya konsisten).
 * "fastron t" harus menampilkan FASTRON TECHNO di atas, bukan barang yang hanya cocok karena huruf "t" ada di tengah kata.
 * Tingkat: 0 kode/part persis, 1 nama diawali frasa, 2 nama/part memuat frasa utuh,
 * 3 semua kata cocok di AWAL kata, 4 sisanya (kata cocok di tengah kata).
 * Mengisi `params` (menambah parameter di belakang) dan mengembalikan ekspresi CASE untuk ORDER BY.
 * `p` = awalan tabel produk, mis. "p." atau "".
 */
function relevanceCase(q: unknown, params: unknown[], p = ""): string {
  const tokens = String(q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!tokens.length) return "0::int";
  const add = (value: string) => { params.push(value); return `$${params.length}::text`; };
  const exact = add(tokens.join(" "));
  const phrase = add(tokens.join(" ").replace(/[\\%_]/g, "\\$&"));
  const starts = tokens.map((t) => add(`\\m${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  const allStart = (col: string) => starts.map((n) => `${p}${col} ~* ${n}`).join(" and ");
  return `(case
    when lower(${p}part_number) = lower(${exact}) or lower(${p}kode) = lower(${exact}) or lower(${p}kode_pajak) = lower(${exact}) then 0
    when ${p}nama ilike ${phrase} || '%' then 1
    when ${p}nama ilike '%' || ${phrase} || '%' or ${p}part_number ilike '%' || ${phrase} || '%' then 2
    when (${allStart("nama")}) or (${allStart("part_number")}) then 3
    else 4
  end)`;
}

export async function searchProducts(data: any) {
    await requireStaff();
    const db = await sql();
    const scan = data.q.match(/^(.*)-(pcs|dus)$/i);
    if (scan) {
      const rows = await db.query(`select products.*, (select g.stok from gudang_items g where g.product_id = products.id) as stok_gudang,
        (select jsonb_build_object('jumlah', sum(r.jumlah), 'nama', (array_agg(r.diminta_nama order by r.id))[1], 'oleh', (array_agg(r.diminta_oleh order by r.id))[1]) from gudang_pindah_req r where r.product_id = products.id and r.status = 'menunggu' having count(*) > 0) as pindah_info from products where lower(kode) = lower($1) limit 1`, [scan[1]]);
      return {
        unit: scan[2].toLowerCase() as "pcs" | "dus",
        exact: rows.length > 0,
        items: rows.map((row) => mapProduct(row as Record<string, unknown>)),
        total: rows.length,
      };
    }
    // Filter kategori / merek (boleh lebih dari satu, sama seperti Daftar Sparepart). "Tanpa Merek" = kolom merek kosong.
    const katFilter: string[] = Array.isArray(data.kategori) ? data.kategori.map((v: unknown) => String(v).trim().toLowerCase()).filter(Boolean) : [];
    const merekFilter: string[] = Array.isArray(data.merek) ? data.merek.map((v: unknown) => String(v).trim().toLowerCase()).filter(Boolean) : [];
    const hasFilter = katFilter.length > 0 || merekFilter.length > 0;
    if (data.q.length < 1 && !hasFilter) return { unit: null, exact: false, items: [] as Product[], total: 0 };
    // Kata dipisah spasi: "aki ns40z" cocok dengan "Aki FB BIASA - NS40Z ..." (tiap kata boleh ada di kolom mana saja).
    const tokens = String(data.q).split(/\s+/).filter(Boolean);
    const conds = tokens.map((_, i) => {
      const n = i + 2;
      return `(nama ilike $${n} or part_number ilike $${n} or part_numbers_alt ilike $${n} or kode ilike $${n} or merek ilike $${n} or kode_pajak ilike $${n} or kategori ilike $${n})`;
    });
    // $1 = limit, $2.. = kata, lalu offset, lalu parameter filter, lalu parameter urutan relevansi. Semua parameter wajib terpakai di query.
    const params: unknown[] = [data.limit, ...tokens.map((t) => `%${t}%`), data.offset ?? 0];
    const offsetN = params.length;
    if (katFilter.length) {
      params.push(katFilter);
      conds.push(`lower(btrim(kategori)) = any($${params.length}::text[])`);
    }
    if (merekFilter.length) {
      const named = merekFilter.filter((v) => v !== "tanpa merek");
      const ors: string[] = [];
      if (named.length) {
        params.push(named);
        ors.push(`lower(btrim(merek)) = any($${params.length}::text[])`);
      }
      if (merekFilter.includes("tanpa merek")) ors.push(`btrim(coalesce(merek, '')) = ''`);
      conds.push(`(${ors.join(" or ")})`);
    }
    const cond = conds.length ? conds.join(" and ") : "true";
    const rank = relevanceCase(data.q, params);
    const orderBy = tokens.length ? `${rank}, nama, id` : `lower(btrim(kategori)), nama, id`;
    const rows = await db.query(
      `select products.*, (select g.stok from gudang_items g where g.product_id = products.id) as stok_gudang,
        (select jsonb_build_object('jumlah', sum(r.jumlah), 'nama', (array_agg(r.diminta_nama order by r.id))[1], 'oleh', (array_agg(r.diminta_oleh order by r.id))[1]) from gudang_pindah_req r where r.product_id = products.id and r.status = 'menunggu' having count(*) > 0) as pindah_info, count(*) over() as total_count from products
       where ${cond}
       order by ${orderBy}
       limit $1 offset $${offsetN}`,
      params,
    );
    const total = rows.length ? Number((rows[0] as Record<string, unknown>).total_count) || rows.length : 0;
    const items = rows.map((row) => mapProduct(row as Record<string, unknown>));
    const needle = String(data.q).trim().toLowerCase();
    // Hanya kode barang / part number (bukan kode pajak) yang dianggap hasil scan barcode.
    const exact = needle.length >= 5 && items.some((item) => [item.kode, item.partNumber].some((value) => value.toLowerCase() === needle));
    return { unit: null, exact, items, total };
  }



// "45" / "45.000" / "Rp 45.000" -> satu harga; "45-60" / "45.000 - 60.000" -> rentang. Titik/koma dianggap pemisah ribuan.
function parseHargaFilter(raw: unknown): { min: number; max: number; extra?: { min: number; max: number } } | null {
  const text = String(raw ?? "").toLowerCase().replace(/rp/g, "").trim();
  if (!text) return null;
  const nums = text.split(/\s*(?:-|–|s\/d|sd)\s*/).map((part) => Number(part.replace(/\D/g, ""))).filter((n) => Number.isFinite(n) && n > 0);
  if (!nums.length) return null;
  const ribu = (n: number) => (n < 1000 ? n * 1000 : n);
  if (nums.length >= 2) {
    const a = ribu(nums[0]), b = ribu(nums[1]);
    return { min: Math.min(a, b), max: Math.max(a, b) };
  }
  const n = nums[0];
  // Angka kecil (mis. 45): tampilkan Rp 45.000, plus harga persis Rp 45 kalau ada.
  return n < 1000 ? { min: n * 1000, max: n * 1000, extra: { min: n, max: n } } : { min: n, max: n };
}

export async function listProducts(data: any) {
    const me = await requireStaffAny();
    const db = await sql();
    const where: string[] = [];
    const params: unknown[] = [];
    if (data.q) {
      for (const token of String(data.q).split(/\s+/).filter(Boolean)) {
        params.push(`%${token}%`);
        where.push(
          `(nama ilike $${params.length} or part_number ilike $${params.length} or part_numbers_alt ilike $${params.length} or kode ilike $${params.length} or merek ilike $${params.length} or kode_pajak ilike $${params.length} or kategori ilike $${params.length})`,
        );
      }
    }
    // Kode pajak kembar: kode yang sama dipakai lebih dari satu barang.
    if (data.dupPajak) {
      where.push(
        `btrim(coalesce(kode_pajak, '')) in (
           select btrim(kode_pajak) from products where btrim(coalesce(kode_pajak, '')) <> ''
           group by btrim(kode_pajak) having count(*) > 1
         )`,
      );
    }
    // Hanya barang kembar: part number sama (abaikan strip/spasi/huruf besar) DAN merek sama.
    if (data.dupOnly) {
      where.push(
        `id in (
           select id from (
             select id, count(*) over (
               partition by regexp_replace(lower(part_number), '[^a-z0-9]', '', 'g'), lower(btrim(merek))
             ) as c
             from products
             where regexp_replace(lower(part_number), '[^a-z0-9]', '', 'g') <> ''
           ) dup where c > 1
         )`,
      );
    }
    const categories = Array.isArray(data.kategori) ? data.kategori.map((v: unknown) => String(v).trim().toLowerCase()).filter(Boolean) : (data.kategori ? [String(data.kategori).trim().toLowerCase()] : []);
    if (categories.length) {
      params.push(categories);
      where.push(`lower(btrim(kategori)) = any($${params.length}::text[])`);
    }
    // Filter harga jual: "45" atau "45.000" -> Rp 45.000; "45-60" -> Rp 45.000 s/d 60.000.
    // Angka di bawah 1.000 dianggap ribuan (45 = 45.000), tapi harga persis 45 juga tetap ikut.
    const hargaRange = parseHargaFilter(data.harga);
    if (hargaRange) {
      params.push(hargaRange.min, hargaRange.max);
      const lo = `$${params.length - 1}`, hi = `$${params.length}`;
      where.push(`(harga_jual between ${lo}::numeric and ${hi}::numeric or harga_jual_alt between ${lo}::numeric and ${hi}::numeric)`);
      if (hargaRange.extra) {
        params.push(hargaRange.extra.min, hargaRange.extra.max);
        const lo2 = `$${params.length - 1}`, hi2 = `$${params.length}`;
        where[where.length - 1] = `(harga_jual between ${lo}::numeric and ${hi}::numeric or harga_jual between ${lo2}::numeric and ${hi2}::numeric or harga_jual_alt between ${lo}::numeric and ${hi}::numeric or harga_jual_alt between ${lo2}::numeric and ${hi2}::numeric)`;
      }
    }
    // Harga jual belum ada: satuan utama (Pcs, Set, dll.), satuan kedua (Dus, Set, Kg, dll.), atau salah satunya.
    if (data.tanpaHarga) {
      const utama = `coalesce(harga_jual, 0) <= 0`;
      const kedua = `(btrim(coalesce(satuan_alt, '')) <> '' and coalesce(isi_satuan_alt, 0) > 0 and coalesce(harga_jual_alt, 0) <= 0)`;
      where.push(data.tanpaHarga === "utama" ? utama : data.tanpaHarga === "kedua" ? kedua : `(${utama} or ${kedua})`);
    }
    if (data.status === "Habis") where.push(`stok <= 0`);
    if (data.status === "Menipis") where.push(`stok > 0 and stok_min > 0 and stok <= stok_min`);
    if (data.status === "Aman") where.push(`not (stok <= 0 or (stok_min > 0 and stok <= stok_min))`);
    // Sortir bisa digabung (centang): urutan centang = prioritas. "pajak" = hanya barang pajak, lalu urut kode pajak.
    const sorts: string[] = data.sorts?.length ? data.sorts : [data.sort || "nama"];
    if (sorts.includes("pajak")) {
      where.push(`(pajak_status = 'Pajak' or btrim(coalesce(kode_pajak, '')) <> '')`);
    }
    // Pilihan merek di dropdown = merek yang ADA di hasil pencarian/filter saat ini (kata cari, kategori, harga, status, dll),
    // tanpa filter merek itu sendiri supaya bisa centang beberapa merek sekaligus.
    const optWhere = [...where];
    const optParams = [...params];
    // Filter merek (boleh lebih dari satu, mis. Toyota + Daihatsu). "Tanpa Merek" = barang yang kolom mereknya kosong.
    const mereks: string[] = Array.isArray(data.merek) ? data.merek.map((v: unknown) => String(v).trim().toLowerCase()).filter(Boolean) : [];
    if (mereks.length) {
      const named = mereks.filter((v) => v !== "tanpa merek");
      const ors: string[] = [];
      if (named.length) {
        params.push(named);
        ors.push(`lower(btrim(merek)) = any($${params.length}::text[])`);
      }
      if (mereks.includes("tanpa merek")) ors.push(`btrim(coalesce(merek, '')) = ''`);
      where.push(`(${ors.join(" or ")})`);
    }
    const clause = where.length ? `where ${where.join(" and ")}` : "";
    // Kata kunci: di dalam tiap kategori, barang yang paling cocok didahulukan (lihat relevanceCase). Parameter relevansi
    // hanya dipakai query daftar, bukan query hitung, jadi disimpan di salinan params.
    const rowParams = [...params];
    const rel = data.q ? relevanceCase(data.q, rowParams) : null;
    const terms: Record<string, string> = {
      kategori: rel ? `lower(kategori) asc, ${rel}` : "lower(kategori) asc",
      nama: rel ? `lower(kategori) asc, ${rel}, lower(nama) asc` : "lower(kategori) asc, lower(nama) asc",
      nama_desc: rel ? `lower(kategori) asc, ${rel}, lower(nama) desc` : "lower(kategori) asc, lower(nama) desc",
      kategori_desc: rel ? `lower(kategori) desc, ${rel}, lower(nama) asc` : "lower(kategori) desc, lower(nama) asc",
      part: "regexp_replace(lower(part_number), '[^a-z0-9]', '', 'g') asc, lower(merek) asc, lower(nama) asc",
      // Merek A-Z (barang tanpa merek di paling bawah), lalu kategori dan nama (terms.nama ditambahkan otomatis di bawah).
      merek: "(btrim(coalesce(merek, '')) = '') asc, lower(btrim(merek)) asc",
      stok_desc: "stok desc",
      stok_asc: "stok asc",
      harga_desc: "harga_jual desc",
      harga_asc: "harga_jual asc",
      pajak: "lower(btrim(kode_pajak)) asc",
    };
    // "Hanya yang kembar": part number sama harus berdekatan, jadi didahulukan.
    const keys = data.dupOnly ? ["part", ...sorts.filter((k) => k !== "part")] : sorts;
    // Kalau hanya "pajak" yang dipilih, tetap dikelompokkan per kategori dulu, baru urut kode pajak di dalam kategori.
    const baseKeys = keys.filter((k) => k !== "pajak");
    const leadKeys = keys.includes("pajak") && baseKeys.length === 0 ? ["kategori"] : baseKeys;
    let order = [...leadKeys.map((k) => terms[k]).filter(Boolean), ...(keys.includes("pajak") ? [terms.pajak] : []), terms.nama].join(", ");
    // Saat mencari kode pajak kembar, kode yang sama harus berurutan.
    if (data.dupPajak) order = `btrim(kode_pajak) asc, ${order}`;
    const [countRow] = await db.query<{ n: number }>(
      `select count(*)::int as n from products ${clause}`,
      params,
    );
    const perPage = data.all ? 100000 : 15;
    const offset = (data.page - 1) * perPage;
    const rows = await db.query(
      `select products.*, (select g.stok from gudang_items g where g.product_id = products.id) as stok_gudang,
        (select jsonb_build_object('jumlah', sum(r.jumlah), 'nama', (array_agg(r.diminta_nama order by r.id))[1], 'oleh', (array_agg(r.diminta_oleh order by r.id))[1]) from gudang_pindah_req r where r.product_id = products.id and r.status = 'menunggu' having count(*) > 0) as pindah_info
       from products ${clause} order by ${order}${rel && !order.includes(rel) ? `, ${rel}` : ""}, lower(part_number) asc limit ${perPage} offset ${offset}`,
      rowParams,
    );
    // Daftar kategori/merek tanpa filter lain dipakai berulang (tiap polling, fokus, ganti halaman): diambil dari cache
    // yang selalu dicek ke sidik jari tabel products, jadi berubah segera setelah barang ditambah/diubah/dihapus.
    const cats = await kategoriList(db, "lower");
    // Pilihan merek mengikuti hasil pencarian/filter saat ini (mis. cari "90311-T0011" -> hanya merek barang itu).
    let mereksOut: string[];
    let adaTanpaMerek: boolean;
    if (optWhere.length === (categories.length ? 1 : 0)) {
      const opt = await merekOptions(db, categories);
      mereksOut = opt.mereks.slice();
      adaTanpaMerek = opt.adaTanpaMerek;
    } else {
      const optClause = optWhere.length ? `and ${optWhere.join(" and ")}` : "";
      const mereksAll = await db.query<{ merek: string }>(
        `select merek from (
           select distinct btrim(merek) as merek
           from products
           where btrim(coalesce(merek, '')) <> '' ${optClause}
         ) m
         order by lower(merek)`,
        optParams,
      );
      const [tanpa] = await db.query<{ n: number }>(
        `select count(*)::int as n from products where btrim(coalesce(merek, '')) = '' ${optClause}`,
        optParams,
      );
      mereksOut = mereksAll.map((row) => row.merek);
      adaTanpaMerek = Number(tanpa?.n ?? 0) > 0;
    }
    return {
      total: Number(countRow?.n ?? 0),
      page: data.page,
      perPage,
      categories: cats.slice(),
      mereks: mereksOut,
      adaTanpaMerek,
      // Staf (pengecek barang) tidak boleh melihat harga beli.
      items: rows.map((row) => {
        const item = mapProduct(row as Record<string, unknown>);
        return me.role === "Staf" ? { ...item, hargaBeli: 0 } : item;
      }),
    };
  }



type ProductInput = {
  id?: number | null;
  partNumber: string;
  partNumbersAlt: string;
  nama: string;
  kategori: string;
  merek: string;
  satuan: string;
  stokMin: number;
  stok: number;
  hargaBeli: number;
  hargaJual: number;
  satuanAlt: string;
  isiSatuanAlt: number;
  hargaJualAlt: number;
  pajakStatus: string;
  kodePajak: string;
  keterangan: string;
};

async function nextKode(db: Awaited<ReturnType<typeof sql>>) {
  const [row] = await db.query<{ n: number }>(
    `select coalesce(max((substring(kode from 4))::int), 0)::int as n
     from products where kode ~ '^SP-[0-9]+$'`,
  );
  return `SP-${String(Number(row?.n ?? 0) + 1).padStart(4, "0")}`;
}

/* ---------- rincian perubahan untuk Riwayat Aktivitas ("isi lama → isi baru") ---------- */
const rpJejak = (n: unknown) => `Rp${Number(n || 0).toLocaleString("id-ID")}`;
// "; " dipakai sebagai pemisah antar perubahan, jadi tidak boleh muncul di dalam isi.
const teksJejak = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").replace(/;/g, ",").trim();
function catatUbah(changes: string[], label: string, lama: unknown, baru: unknown) {
  const a = teksJejak(lama);
  const b = teksJejak(baru);
  if (a !== b) changes.push(`${label} ${a ? `"${a}"` : "(kosong)"} → ${b ? `"${b}"` : "(kosong)"}`);
}

async function potretFaktur(db: Awaited<ReturnType<typeof sql>>, id: number) {
  const [head] = await db.query<Record<string, unknown>>(
    `select r.invoice_no, p.nama as pemasok, (r.received_at at time zone 'Asia/Makassar')::date::text as diterima,
            r.tanggal_faktur::text as tanggal_faktur, r.notes, r.total_nilai
     from supplier_receipts r join partners p on p.id = r.supplier_id where r.id = $1`,
    [id],
  );
  const lines = await db.query<{ nama: string; satuan: string; qty: number; harga: number }>(
    `select pr.nama, l.satuan, sum(l.qty)::int as qty, max(l.harga_beli) as harga
     from supplier_receipt_lines l join products pr on pr.id = l.product_id
     where l.receipt_id = $1 group by l.product_id, pr.nama, l.satuan order by min(l.id)`,
    [id],
  );
  return { head, lines };
}

function bedaFaktur(lama: Awaited<ReturnType<typeof potretFaktur>>, baru: Awaited<ReturnType<typeof potretFaktur>>) {
  const changes: string[] = [];
  if (!lama.head || !baru.head) return changes;
  const kolom: Array<[string, string]> = [["invoice_no", "no. invoice"], ["pemasok", "pemasok"], ["tanggal_faktur", "tanggal faktur"], ["diterima", "tanggal penerimaan"], ["notes", "catatan"]];
  for (const [key, label] of kolom) catatUbah(changes, label, lama.head[key], baru.head[key]);
  const kunci = (l: { nama: string; satuan: string }) => `${l.nama}|${l.satuan}`;
  const sisa = new Map(lama.lines.map((l) => [kunci(l), l]));
  for (const l of baru.lines) {
    const dulu = sisa.get(kunci(l));
    sisa.delete(kunci(l));
    const nama = teksJejak(l.nama);
    if (!dulu) changes.push(`tambah barang ${nama} ${l.qty} ${l.satuan} @${rpJejak(l.harga)}`);
    else {
      if (Number(dulu.qty) !== Number(l.qty)) changes.push(`qty ${nama} ${dulu.qty} ${l.satuan} → ${l.qty} ${l.satuan}`);
      if (Number(dulu.harga) !== Number(l.harga)) changes.push(`harga ${nama} ${rpJejak(dulu.harga)} → ${rpJejak(l.harga)}`);
    }
  }
  for (const l of sisa.values()) changes.push(`hapus barang ${teksJejak(l.nama)} ${l.qty} ${l.satuan}`);
  if (Number(lama.head.total_nilai) !== Number(baru.head.total_nilai)) changes.push(`total nilai ${rpJejak(lama.head.total_nilai)} → ${rpJejak(baru.head.total_nilai)}`);
  return changes;
}

const tglJejak = (v: unknown) => (v ? new Date(v as string).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "short", year: "numeric" }) : "");
/** Gabungkan rincian di belakang judul catatan; daftar yang sangat panjang dipotong. */
const rinci = (changes: string[]) => (changes.length ? ` — ${[...changes.slice(0, 30), ...(changes.length > 30 ? [`dan ${changes.length - 30} rincian lain`] : [])].join("; ")}` : "");

async function potretNota(db: Awaited<ReturnType<typeof sql>>, nomor: string) {
  const [head] = await db.query<Record<string, unknown>>(`select * from invoices where nomor = $1`, [nomor]);
  const lines = await db.query<{ nama: string; jenis: string; satuan: string; qty: number; harga: number }>(
    `select coalesce(p.nama, l.custom_item, '-') as nama, l.jenis, l.satuan, sum(l.jumlah)::int as qty, max(l.harga_satuan) as harga
     from invoice_lines l join invoices i on i.id = l.invoice_id left join products p on p.id = l.product_id
     where i.nomor = $1 group by 1, l.jenis, l.satuan order by min(l.id)`,
    [nomor],
  );
  return { head, lines };
}

function bedaNota(lama: Awaited<ReturnType<typeof potretNota>>, baru: Awaited<ReturnType<typeof potretNota>>) {
  const changes: string[] = [];
  if (!lama.head || !baru.head) return changes;
  catatUbah(changes, "tanggal", tglJejak(lama.head.tanggal), tglJejak(baru.head.tanggal));
  const kolom: Array<[string, string]> = [["tujuan", "pelanggan"], ["keterangan", "keterangan"], ["metode_bayar", "metode bayar"], ["status_bayar", "status bayar"], ["bank_transfer", "bank"]];
  for (const [key, label] of kolom) catatUbah(changes, label, lama.head[key], baru.head[key]);
  const uang: Array<[string, string]> = [["bayar_tunai", "bayar tunai"], ["transfer_amount", "bayar transfer"], ["diskon", "diskon"], ["total", "total"]];
  for (const [key, label] of uang) {
    if (Number(lama.head[key]) !== Number(baru.head[key])) changes.push(`${label} ${rpJejak(lama.head[key])} → ${rpJejak(baru.head[key])}`);
  }
  const kunci = (l: { nama: string; jenis: string; satuan: string }) => `${l.nama}|${l.jenis}|${l.satuan}`;
  const sisa = new Map(lama.lines.map((l) => [kunci(l), l]));
  for (const l of baru.lines) {
    const dulu = sisa.get(kunci(l));
    sisa.delete(kunci(l));
    const nama = teksJejak(l.nama);
    if (!dulu) changes.push(`tambah barang ${nama} ${l.qty} ${l.satuan} @${rpJejak(l.harga)}`);
    else {
      if (Number(dulu.qty) !== Number(l.qty)) changes.push(`qty ${nama} ${dulu.qty} ${l.satuan} → ${l.qty} ${l.satuan}`);
      if (Number(dulu.harga) !== Number(l.harga)) changes.push(`harga ${nama} ${rpJejak(dulu.harga)} → ${rpJejak(l.harga)}`);
    }
  }
  for (const l of sisa.values()) changes.push(`hapus barang ${teksJejak(l.nama)} ${l.qty} ${l.satuan}`);
  return changes;
}

export async function saveProduct(data: any) {
    const me = await requireStaff();
    assertAdmin(me);
    if (!data.nama?.trim()) throw new Error("Nama barang wajib diisi.");
    const db = await sql();
    const pajak = data.pajakStatus === "Pajak" ? "Pajak" : "Non Pajak";
    const kodePajak = pajak === "Pajak" ? String(data.kodePajak ?? "").trim() : "";
    const satuanAlt = String(data.satuanAlt ?? "").trim();
    const isiSatuanAlt = satuanAlt ? Math.max(0, Math.floor(Number(data.isiSatuanAlt) || 0)) : 0;
    if (satuanAlt && isiSatuanAlt <= 0) throw new Error("Isi jumlah pcs di dalam 1 dus.");
    const hargaJualAlt = satuanAlt ? Number(data.hargaJualAlt) || 0 : 0;
    if (data.id) {
      // Stok toko hanya ditimpa kalau Admin memang mengubah angkanya di form (beda dari angka saat form dibuka).
      // Kalau tidak diubah, stok dibiarkan supaya penjualan kasir yang terjadi saat form terbuka tidak tertimpa.
      const stokDiubah = data.stokAsal != null && (Number(data.stok) || 0) !== (Number(data.stokAsal) || 0);
      const before = (
        await db.query<Record<string, unknown>>(
          `select * from products where id=$1`,
          [data.id],
        )
      )[0];
      await db.query(
        `update products set
           part_number=$2, part_numbers_alt=$3, nama=$4, kategori=$5, merek=$6, satuan=$7,
           stok_min=$8, harga_beli=$9, harga_jual=$10, satuan_alt=$11,
           isi_satuan_alt=$12, harga_jual_alt=$13, pajak_status=$14, kode_pajak=$15, keterangan=$16,
           stok = case when $17::boolean then $18 else stok end
         where id=$1`,
        [
          data.id,
          data.partNumber ?? "",
          data.partNumbersAlt ?? "",
          data.nama.trim(),
          data.kategori || "SPAREPART",
          data.merek ?? "",
          data.satuan || "Pcs",
          Number(data.stokMin) || 0,
          Number(data.hargaBeli) || 0,
          Number(data.hargaJual) || 0,
          satuanAlt,
          isiSatuanAlt,
          hargaJualAlt,
          pajak,
          kodePajak,
          data.keterangan ?? "",
          stokDiubah,
          Number(data.stok) || 0,
        ],
      );
      const rp = rpJejak;
      const changes: string[] = [];
      if (before) {
        catatUbah(changes, "nama", before.nama, data.nama);
        catatUbah(changes, "part number", before.part_number, data.partNumber);
        catatUbah(changes, "part number lain", before.part_numbers_alt, data.partNumbersAlt);
        catatUbah(changes, "kategori", before.kategori, data.kategori || "SPAREPART");
        catatUbah(changes, "merek", before.merek, data.merek);
        catatUbah(changes, "satuan", before.satuan, data.satuan || "Pcs");
        if (Number(before.harga_jual) !== (Number(data.hargaJual) || 0)) changes.push(`harga jual ${rp(before.harga_jual)} → ${rp(data.hargaJual)}`);
        if (Number(before.harga_beli) !== (Number(data.hargaBeli) || 0)) changes.push(`harga beli ${rp(before.harga_beli)} → ${rp(data.hargaBeli)}`);
        if (Number(before.harga_jual_alt) !== hargaJualAlt) changes.push(`harga jual dus ${rp(before.harga_jual_alt)} → ${rp(hargaJualAlt)}`);
        if (stokDiubah && Number(before.stok) !== (Number(data.stok) || 0)) changes.push(`stok toko ${Number(before.stok)} → ${Number(data.stok) || 0}`);
        catatUbah(changes, "stok minimum", Number(before.stok_min) || 0, Number(data.stokMin) || 0);
        catatUbah(changes, "satuan dus", before.satuan_alt, satuanAlt);
        catatUbah(changes, "isi per dus", Number(before.isi_satuan_alt) || 0, isiSatuanAlt);
        catatUbah(changes, "status pajak", before.pajak_status, pajak);
        catatUbah(changes, "kode", before.kode_pajak, kodePajak);
        catatUbah(changes, "keterangan", before.keterangan, data.keterangan);
      }
      await audit(me, `Ubah barang ${data.nama.trim()}${changes.length ? ` — ${changes.join("; ")}` : ""}`, Number(data.id));
      return { ok: true };
    }
    const kode = await nextKode(db);
    const [baru] = await db.query<{ id: number }>(
      `insert into products (
         kode, part_number, part_numbers_alt, nama, kategori, merek, satuan, stok_min, stok,
         harga_beli, harga_jual, satuan_alt, isi_satuan_alt, harga_jual_alt, pajak_status, kode_pajak, keterangan
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) returning id`,
      [
        kode,
        data.partNumber ?? "",
        data.partNumbersAlt ?? "",
        data.nama.trim(),
        data.kategori || "SPAREPART",
        data.merek ?? "",
        data.satuan || "Pcs",
        Number(data.stokMin) || 0,
        Number(data.stok) || 0,
        Number(data.hargaBeli) || 0,
        Number(data.hargaJual) || 0,
        satuanAlt,
        isiSatuanAlt,
        hargaJualAlt,
        pajak,
        kodePajak,
        data.keterangan ?? "",
      ],
    );
    await audit(me, `Tambah barang ${kode} ${data.nama.trim()}`, baru ? Number(baru.id) : null);
    return { ok: true, kode };
  }



export async function deleteProduct(data: any) {
    const me = await requireStaff();
    assertAdmin(me);
    const db = await sql();
    const used = await db.query<{ n: number }>(
      `select count(*)::int as n from invoice_lines where product_id = $1`,
      [data.id],
    );
    if (Number(used[0]?.n ?? 0) > 0) throw new Error("Barang sudah pernah ditransaksikan, tidak bisa dihapus.");
    const gone = (await db.query<Record<string, unknown>>(`select * from products where id = $1`, [data.id]))[0];
    let stashId: number | null = null;
    if (gone) {
      const [snap] = await db.query<{ s: unknown }>(`select shop_snapshot_product($1) as s`, [data.id]);
      stashId = await stashDeleted(me, "barang", String(gone.kode), String(gone.nama), snap?.s);
    }
    try {
      await db.query(`delete from products where id = $1`, [data.id]);
    } catch (error) {
      await dropStash(stashId);
      throw error;
    }
    const auditId = await audit(me, gone ? `Hapus barang ${gone.kode} ${gone.nama}${rinci([`part number ${teksJejak(gone.part_number) || "-"}`, `stok toko ${Number(gone.stok)} ${teksJejak(gone.satuan)}`, `harga beli ${rpJejak(gone.harga_beli)}`, `harga jual ${rpJejak(gone.harga_jual)}`])}` : `Hapus barang #${data.id}`);
    await linkStash(stashId, auditId);
    return { ok: true };
  }



function moneyId(raw: string) {
  const compact = String(raw ?? "").replace(/rp/gi, "").replace(/\s/g, "");
  if (!compact) return 0;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(compact)) return Math.round(Number(compact.replace(/\./g, "").replace(",", "."))) || 0;
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(compact)) return Math.round(Number(compact.replace(/,/g, ""))) || 0;
  return Number(compact.replace(/[^\d]/g, "")) || 0;
}

function splitCatalogName(raw: string) {
  let nama = raw.trim();
  let kodePajak = "";
  let merek = "";
  // Kode pajak HANYA angka (mis. "162236/NAMA BARANG" atau "NAMA BARANG /162236").
  // Huruf setelah/sebelum garis miring (C/M, /S, dst.) bukan pajak dan tetap jadi bagian nama.
  const front = nama.match(/^(\d{1,24})\s*\/\s*(.+)$/);
  const back = nama.match(/^(.+?)\s+\/\s*(\d{4,24})$/);
  if (front) {
    kodePajak = front[1];
    nama = front[2].trim();
  } else if (back) {
    kodePajak = back[2];
    nama = back[1].trim();
  }
  const dash = nama.lastIndexOf(" - ");
  if (dash > 0) {
    const left = nama.slice(0, dash).trim();
    const right = nama.slice(dash + 3).trim();
    // Merek tidak mengandung angka. "... - N120 12V 120AH" adalah spesifikasi, bukan merek.
    if (left && right && right.length <= 48 && !/\d/.test(right)) {
      nama = left;
      merek = right;
    }
  }
  // Kurung berisi satu kode tanpa spasi = part number alt, dipindah dari nama:
  // yang mengandung angka ((T2310), (YLCMT-005), (STM-0525-001)) atau satu huruf ((Y), (U)).
  // Kurung berisi kata/kalimat biasa seperti (KIRI) atau (DEPAN KIRI) tetap di nama.
  const alts: string[] = [];
  nama = nama.replace(/\(\s*([A-Za-z0-9.-]+)\s*\)/g, (all, code: string) => {
    if (!/\d/.test(code) && !/^[A-Za-z]$/.test(code)) return all;
    alts.push(code);
    return " ";
  }).replace(/\s{2,}/g, " ").trim();
  return { nama, merek, kodePajak, partNumbersAlt: alts.join(", ") };
}

export async function importProducts(data: any) {
    const me = await requireStaff();
    assertAdmin(me);
    const db = await sql();
    const rows = [];
    for (const raw of data.rows as Record<string, string>[]) {
      const row: Record<string, string> = {};
      for (const [key, value] of Object.entries(raw)) row[key.trim().toUpperCase()] = String(value ?? "").trim();
      const partNumber = row["KODE SPAREPART"] || row["PART NUMBER"] || row["KODE"] || "";
      const parsed = splitCatalogName(row["NAMA SPAREPART"] || row["NAMA"] || "");
      const kodeKolom = (row["KODE PAJAK"] || "").replace(/\s/g, "");
      const kodePajak = /^\d+$/.test(kodeKolom) ? kodeKolom : parsed.kodePajak; // huruf bukan kode pajak
      const merek = row["MEREK"] || parsed.merek;
      const partNumbersAlt = row["PN ALT"] || row["PART NUMBER ALT"] || row["PART NUMBER LAIN"] || parsed.partNumbersAlt;
      const nama = parsed.nama;
      if (!partNumber && !nama) continue;
      const status = kodePajak || (row["STATUS PAJAK"] || "").toLowerCase() === "pajak" ? "Pajak" : "Non Pajak";
      const harga = moneyId(row["HARGA"] || row["HARGA JUAL"] || "0");
      const pack = packFromName(nama);
      const satuanAlt = row["SATUAN ALT"] || row["SATUAN KONVERSI"] || (pack ? "Dus" : "");
      const isiAlt = Number(String(row["ISI ALT"] || row["ISI SATUAN ALT"] || "0").replace(/\D/g, "")) || pack?.pcs || 0;
      const hargaDus = row["HARGA JUAL ALT"] || row["HARGA DUS"] || "";
      rows.push({
        partNumber,
        nama,
        kategori: row["JENIS BARANG"] || row["JENIS"] || row["KATEGORI"] || "Umum",
        merek,
        stok: Number(String(row["STOK"] ?? row["STOK AWAL"] ?? "0").replace(/[^\d-]/g, "")) || 0,
        harga,
        hargaBeli: moneyId(row["HARGA BELI"] || "0"),
        satuan: row["SATUAN"] || "Pcs",
        satuanAlt,
        isiAlt,
        hargaAlt: hargaDus ? moneyId(hargaDus) : 0, // harga dus hanya dari kolom HARGA DUS, tidak dihitung otomatis
        status,
        kodePajak,
        partNumbersAlt,
      });
    }
    try {
      const [result] = await db.query<{ shop_import: { created?: number; updated?: number } | string }>(
        `select shop_import($1::jsonb) as shop_import`,
        [JSON.stringify({ replaceStock: data.replaceStock, rows })],
      );
      const payload = typeof result?.shop_import === "string" ? JSON.parse(result.shop_import) as { created?: number; updated?: number } : result?.shop_import;
      const created = Number(payload?.created ?? 0);
      const updated = Number(payload?.updated ?? 0);
      await audit(me, `Impor CSV: ${created} baru, ${updated} diperbarui`);
      return { created, updated };
    } catch (error) {
      throw new Error(cleanError(error));
    }
  }



export async function listPartners() {
  await requireStaff();
  const db = await sql();
  const rows = await db.query<Partner>(
    `select id, nama, tipe, telp, alamat, coalesce(npwp, '') as npwp, coalesce(nama_npwp, '') as "namaNpwp", coalesce(alamat_npwp, '') as "alamatNpwp" from partners order by nama`,
  );
  return rows.map((row) => ({
    id: Number(row.id),
    nama: row.nama,
    tipe: row.tipe,
    telp: row.telp,
    alamat: row.alamat,
    npwp: row.npwp,
    namaNpwp: row.namaNpwp,
    alamatNpwp: row.alamatNpwp,
  }));
}



export async function savePartner(data: any) {
    const me = await requireStaff();
    if (!data.nama?.trim()) throw new Error("Nama wajib diisi.");
    const tipe = data.tipe === "Supplier" ? "Supplier" : "Pelanggan";
    const creatingCustomer = !data.id && tipe === "Pelanggan";
    if (!creatingCustomer) assertAdmin(me);
    const db = await sql();
    const [lama] = data.id ? await db.query<Record<string, unknown>>(`select * from partners where id=$1`, [data.id]) : [];
    if (data.id) {
      await db.query(`update partners set nama=$2, tipe=$3, telp=$4, alamat=$5, npwp=coalesce($6, npwp), nama_npwp=coalesce($7, nama_npwp), alamat_npwp=coalesce($8, alamat_npwp) where id=$1`, [
        data.id,
        data.nama.trim(),
        tipe,
        data.telp ?? "",
        data.alamat ?? "",
        data.npwp ?? null,
        data.namaNpwp ?? null,
        data.alamatNpwp ?? null,
      ]);
    } else {
      await db.query(`insert into partners (nama, tipe, telp, alamat, npwp, nama_npwp, alamat_npwp) values ($1,$2,$3,$4,$5,$6,$7)`, [
        data.nama.trim(),
        tipe,
        data.telp ?? "",
        data.alamat ?? "",
        data.npwp ?? "",
        data.namaNpwp ?? "",
        data.alamatNpwp ?? "",
      ]);
    }
    const changes: string[] = [];
    if (lama) {
      catatUbah(changes, "nama", lama.nama, data.nama);
      catatUbah(changes, "jenis", lama.tipe, tipe);
      catatUbah(changes, "telepon", lama.telp, data.telp);
      catatUbah(changes, "alamat", lama.alamat, data.alamat);
      catatUbah(changes, "NPWP/NIK", lama.npwp ?? "", data.npwp ?? "");
      catatUbah(changes, "nama NPWP", lama.nama_npwp ?? "", data.namaNpwp ?? "");
      catatUbah(changes, "alamat NPWP", lama.alamat_npwp ?? "", data.alamatNpwp ?? "");
    }
    await audit(me, `${data.id ? "Ubah" : "Tambah"} ${tipe.toLowerCase()} ${data.nama.trim()}${rinci(changes)}`);
    return { ok: true };
  }



export async function deletePartner(data: any) {
    const me = await requireStaff();
    assertAdmin(me);
    const db = await sql();
    const [lama] = await db.query<Record<string, unknown>>(`select * from partners where id = $1`, [data.id]);
    const [simpan] = await db.query<{ r: { stashId: number; returNo?: string } }>(`select shop_hapus_simpan($1, $2, $3, $4) as r`, ["mitra", String(data.id), me.username, me.name]);
    if (lama) await linkStash(simpan.r.stashId, await audit(me, `Hapus ${String(lama.tipe).toLowerCase()} ${lama.nama}${rinci([`telepon ${teksJejak(lama.telp) || "-"}`, `alamat ${teksJejak(lama.alamat) || "-"}`])}`));
    return { ok: true };
  }



export async function listMasters() {
  const me = await requireStaffAny();
  const db = await sql();
  const banks: Array<Record<string, unknown>> = me.role === "Staf" ? [] : await db.query(
    `select id, nama, rekening, atas_nama, aktif, keterangan from master_bank order by id`,
  );
  const pajak: Array<Record<string, unknown>> = me.role === "Staf" ? [] : await db.query(`select id, jenis, persentase, aktif from master_pajak order by id`);
  const [profile] = await db.query<{ nama: string; alamat: string; telepon: string; tagline: string; logo: string; icon: string }>(
    `select nama, alamat, telepon, coalesce(tagline, 'INTEGRATED BUSINESS SYSTEM') as tagline, coalesce(logo, '') as logo, coalesce(icon, '') as icon from shop_profile where id = 1`,
  );
  return {
    banks: banks.map((row) => {
      const b = row as Record<string, unknown>;
      return {
        id: Number(b.id),
        nama: String(b.nama),
        rekening: String(b.rekening ?? ""),
        atasNama: String(b.atas_nama ?? ""),
        aktif: Boolean(b.aktif),
        keterangan: String(b.keterangan ?? ""),
      } satisfies Bank;
    }),
    pajak: pajak.map((row) => {
      const p = row as Record<string, unknown>;
      return {
        id: Number(p.id),
        jenis: String(p.jenis),
        persentase: Number(p.persentase),
        aktif: Boolean(p.aktif),
      } satisfies Pajak;
    }),
    profile: profile ?? { nama: "MURIA JAYA SAKTI", alamat: "Jl. Raja Alam RT.13 No.22", telepon: "0852-4717-7445", tagline: "INTEGRATED BUSINESS SYSTEM", logo: "", icon: "" },
  };
}

/** Kategori barang yang dipakai di Daftar Sparepart: Pengaturan memakainya untuk menunjukkan kategori yang belum punya persentase pajak sendiri. */
/** Pilihan filter Kategori & Merek untuk pencarian barang (mis. Transaksi Manual). Pilihan merek mengikuti kategori yang dipilih. */
export async function listFilterBarang(data: any) {
  await requireStaff();
  return barangFilterOptions(data);
}

/** Sama seperti listFilterBarang, untuk petugas yang boleh mengelola gudang (dialog "Tambah barang ke gudang"). */
export async function gudangFilterBarang(data: any) {
  await requireGudangOps();
  return barangFilterOptions(data);
}

async function barangFilterOptions(data: any) {
  const db = await sql();
  const categories: string[] = Array.isArray(data?.kategori) ? data.kategori.map((v: unknown) => String(v).trim().toLowerCase()).filter(Boolean) : [];
  const cats = await kategoriList(db, "plain");
  // Pilihan merek mengikuti kategori DAN kata cari (sama seperti pencarian barang), supaya hanya merek yang ada di hasil yang tampil.
  const optParams: unknown[] = [];
  const optWhere: string[] = [];
  for (const token of String(data?.q ?? "").split(/\s+/).filter(Boolean)) {
    optParams.push(`%${token}%`);
    optWhere.push(
      `(nama ilike $${optParams.length} or part_number ilike $${optParams.length} or part_numbers_alt ilike $${optParams.length} or kode ilike $${optParams.length} or merek ilike $${optParams.length} or kode_pajak ilike $${optParams.length} or kategori ilike $${optParams.length})`,
    );
  }
  if (categories.length) {
    optParams.push(categories);
    optWhere.push(`lower(btrim(kategori)) = any($${optParams.length}::text[])`);
  }
  const optClause = optWhere.length ? `and ${optWhere.join(" and ")}` : "";
  // Tanpa kata cari dan tanpa filter lain (kosong atau hanya kategori): daftar merek dari cache yang dicek ke sidik jari tabel.
  if (optWhere.length === (categories.length ? 1 : 0)) {
    const opt = await merekOptions(db, categories);
    return { categories: cats.slice(), mereks: opt.mereks.slice(), adaTanpaMerek: opt.adaTanpaMerek };
  }
  const mereksAll = await db.query<{ merek: string }>(
    `select merek from (select distinct btrim(merek) as merek from products where btrim(coalesce(merek, '')) <> '' ${optClause}) m order by lower(merek)`,
    optParams,
  );
  const [tanpa] = await db.query<{ n: number }>(
    `select count(*)::int as n from products where btrim(coalesce(merek, '')) = '' ${optClause}`,
    optParams,
  );
  return {
    categories: cats.slice(),
    mereks: mereksAll.map((row) => row.merek),
    adaTanpaMerek: Number(tanpa?.n ?? 0) > 0,
  };
}

export async function listKategoriBarang() {
  await requireStaff();
  const db = await sql();
  return (await kategoriList(db, "plain")).slice();
}

export async function saveShopProfile(data: any) {
  const me = await requireStaff();
  assertManageStaff(me);
  const nama = String(data.nama ?? "").trim();
  if (!nama) throw new Error("Nama toko wajib diisi.");
  const logo = cleanBrandImage(data.logo, "Logo");
  // Ikon (favicon, layar utama HP, notifikasi) selalu ikut logo: logo dikosongkan = ikon ikut dikosongkan.
  const icon = logo ? cleanBrandImage(data.icon, "Ikon") : "";
  const alamat = String(data.alamat ?? "").trim();
  const telepon = String(data.telepon ?? "").trim();
  const tagline = String(data.tagline ?? "").trim() || "INTEGRATED BUSINESS SYSTEM";
  const db = await sql();
  const [lama] = await db.query<Record<string, unknown>>(`select nama, alamat, telepon, tagline, logo, icon from shop_profile where id = 1`);
  await db.query(
    `insert into shop_profile (id, nama, alamat, telepon, tagline, logo, icon)
     values (1, $1, $2, $3, $4, $5, $6)
     on conflict (id) do update set nama = excluded.nama, alamat = excluded.alamat, telepon = excluded.telepon, tagline = excluded.tagline, logo = excluded.logo, icon = excluded.icon`,
    [nama, alamat, telepon, tagline, logo, icon],
  );
  const changes: string[] = [];
  if (lama) {
    catatUbah(changes, "nama", lama.nama, nama);
    catatUbah(changes, "alamat", lama.alamat, alamat);
    catatUbah(changes, "telepon", lama.telepon, telepon);
    catatUbah(changes, "tagline", lama.tagline, tagline);
    if (String(lama.logo ?? "") !== String(logo ?? "")) changes.push("logo diganti");
    if (String(lama.icon ?? "") !== String(icon ?? "")) changes.push("ikon diganti");
  }
  await audit(me, `Ubah profil toko ${nama}${rinci(changes)}`);
  return { ok: true, nama, alamat, telepon, tagline, logo, icon };
}

/** Isi label barcode (semua akun boleh membaca, karena semua akun bisa mencetak). */
export async function getLabelBarcode() {
  await requireStaff();
  const db = await sql();
  const [row] = await db.query<{ label_barcode: unknown }>(`select label_barcode from shop_profile where id = 1`);
  return cleanLabelOptions(row?.label_barcode);
}

export async function saveLabelBarcode(data: any) {
  const me = await requireStaff();
  assertManageStaff(me);
  const label = cleanLabelOptions(data);
  const db = await sql();
  await db.query(`update shop_profile set label_barcode = $1::jsonb where id = 1`, [JSON.stringify(label)]);
  const ringkas = (f: typeof label.pcs) => (f.aktif ? Object.entries(f).filter(([k, v]) => k !== "aktif" && v).map(([k]) => k).join("+") || "kosong" : "tidak dicetak");
  await audit(me, `Ubah isi label barcode (Pcs: ${ringkas(label.pcs)}; Dus: ${ringkas(label.dus)}; ukuran: ${label.ukuran.lebar}x${label.ukuran.tinggi || "auto"} mm, teks ${label.ukuran.skala}%, ${label.ukuran.kotak ? "pakai kotak" : "tanpa kotak"}, ${label.ukuran.jumlah} salinan, ${label.ukuran.susunan === "halaman" ? "satu label per halaman" : "banyak label per kertas"}; huruf: ${label.gaya.font}, nama ${label.gaya.nama.ukuran}px/${label.gaya.nama.tebal}, merek-PN ${label.gaya.sub.ukuran}px/${label.gaya.sub.tebal}, harga ${label.gaya.harga.ukuran}px/${label.gaya.harga.tebal})`);
  return label;
}

/** Gambar ikon aplikasi untuk favicon / layar utama / notifikasi. null = pakai berkas bawaan. */
export async function shopIconImage(kind: "icon" | "badge" = "icon") {
  const db = await sql();
  const [row] = await db.query<{ logo: string; icon: string }>(
    `select coalesce(logo, '') as logo, coalesce(icon, '') as icon from shop_profile where id = 1`,
  );
  // Badge kecil di bar status Android hanya memakai bentuk (transparansi) gambar, jadi pakai logo transparan,
  // bukan ikon berlatar putih (yang akan tampil sebagai kotak putih polos).
  const source = String(kind === "badge" ? row?.logo || "" : row?.icon || row?.logo || "");
  const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/.exec(source);
  if (!match) return null;
  return { type: match[1], bytes: Buffer.from(match[2], "base64"), version: brandVersion(source) };
}

/** Nama toko untuk manifest aplikasi (nama di layar utama HP). */
export async function shopManifestInfo() {
  const db = await sql();
  const [row] = await db.query<{ nama: string; logo: string; icon: string }>(
    `select nama, coalesce(logo, '') as logo, coalesce(icon, '') as icon from shop_profile where id = 1`,
  );
  return { nama: String(row?.nama || "MURIA JAYA SAKTI"), custom: Boolean(row?.icon || row?.logo), version: brandVersion(String(row?.icon || row?.logo || "")) };
}

export async function publicShop() {
  const db = await sql();
  const [profile] = await db.query<{ nama: string; alamat: string; telepon: string; tagline: string; logo: string }>(
    `select nama, alamat, telepon, coalesce(tagline, 'INTEGRATED BUSINESS SYSTEM') as tagline, coalesce(logo, '') as logo from shop_profile where id = 1`,
  );
  // Nama Admin 1 (Admin aktif yang dicentang boleh kelola akun): tujuan "Lupa password?" di halaman login.
  // Hanya nama tampilan, tanpa username.
  let admin1: string[] = [];
  try {
    const rows = await db.query<{ name: string }>(
      `select name from staff where role = 'Admin' and can_manage_staff and status = 'Aktif' order by name`,
    );
    admin1 = rows.map((row) => String(row.name ?? "").trim()).filter(Boolean);
  } catch { /* kolom belum ada atau gagal baca: login tetap harus bisa tampil */ }
  const base = profile ?? { nama: "MURIA JAYA SAKTI", alamat: "Jl. Raja Alam RT.13 No.22", telepon: "0852-4717-7445", tagline: "INTEGRATED BUSINESS SYSTEM", logo: "" };
  return { ...base, admin1 };
}



function cleanPajakJenis(value: unknown) {
  const jenis = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!jenis) throw new Error("Nama jenis pajak wajib diisi.");
  if (jenis.length > 40) throw new Error("Nama jenis pajak maksimal 40 huruf.");
  return jenis;
}

function cleanPersen(value: unknown) {
  const text = String(value ?? "").replace(",", ".").trim();
  const persen = Number(text);
  if (text === "" || !Number.isFinite(persen) || persen < 0 || persen > 100) throw new Error("Persentase pajak harus angka 0 sampai 100.");
  return Math.round(persen * 100) / 100;
}

export async function savePajak(data: any) {
    const me = await requireStaff();
    assertManageStaff(me);
    const db = await sql();
    const items: Array<{ id: number; persentase: unknown; aktif?: boolean }> = Array.isArray(data.items) ? data.items : [];
    // Cek semua dulu supaya tidak ada yang tersimpan setengah-setengah kalau ada satu yang salah.
    const clean = items.map((item) => ({ id: Number(item.id), persen: cleanPersen(item.persentase), aktif: item.aktif }));
    const changes: string[] = [];
    for (const item of clean) {
      const [row] = await db.query<{ jenis: string; persentase: number; aktif: boolean }>(`select jenis, persentase, aktif from master_pajak where id = $1`, [item.id]);
      if (!row) throw new Error("Jenis pajak tidak ditemukan. Muat ulang halaman.");
      const isLainnya = row.jenis.trim().toLowerCase() === "lainnya";
      if (isLainnya && item.aktif === false) throw new Error('Jenis "Lainnya" tidak boleh dinonaktifkan.');
      await db.query(
        `update master_pajak set persentase = $2, aktif = coalesce($3::boolean, aktif) where id = $1`,
        [item.id, item.persen, isLainnya ? true : typeof item.aktif === "boolean" ? item.aktif : null],
      );
      if (Number(row.persentase) !== Number(item.persen)) changes.push(`${teksJejak(row.jenis)} ${Number(row.persentase)}% → ${Number(item.persen)}%`);
      if (!isLainnya && typeof item.aktif === "boolean" && item.aktif !== row.aktif) changes.push(`${teksJejak(row.jenis)} ${row.aktif ? "aktif → nonaktif" : "nonaktif → aktif"}`);
    }
    await audit(me, `Ubah master pajak${rinci(changes)}`);
    return { ok: true };
  }

export async function addPajak(data: any) {
    const me = await requireStaff();
    assertManageStaff(me);
    const jenis = cleanPajakJenis(data.jenis);
    const persen = cleanPersen(data.persentase);
    const db = await sql();
    const [dup] = await db.query<{ id: number }>(`select id from master_pajak where lower(btrim(jenis)) = lower($1) limit 1`, [jenis]);
    if (dup) throw new Error(`Jenis pajak "${jenis}" sudah ada.`);
    await db.query(`insert into master_pajak (jenis, persentase, aktif) values ($1, $2, true)`, [jenis, persen]);
    await audit(me, `Tambah jenis pajak ${jenis} (${persen}%)`);
    return { ok: true };
  }

export async function deletePajak(data: any) {
    const me = await requireStaff();
    assertManageStaff(me);
    const db = await sql();
    const [row] = await db.query<{ jenis: string }>(`select jenis from master_pajak where id = $1`, [Number(data.id)]);
    if (!row) throw new Error("Jenis pajak tidak ditemukan. Muat ulang halaman.");
    if (row.jenis.trim().toLowerCase() === "lainnya") throw new Error('Jenis "Lainnya" tidak boleh dihapus karena dipakai untuk semua kategori lain.');
    await db.query(`delete from master_pajak where id = $1`, [Number(data.id)]);
    await audit(me, `Hapus jenis pajak ${row.jenis}`);
    return { ok: true };
  }

export async function saveBank(data: any) {
    const me = await requireStaff();
    assertManageStaff(me);
    if (!data.nama?.trim()) throw new Error("Nama bank wajib diisi.");
    const db = await sql();
    if (data.id) {
      await db.query(
        `update master_bank set nama=$2, rekening=$3, atas_nama=$4, aktif=$5, keterangan=$6 where id=$1`,
        [data.id, data.nama.trim(), data.rekening ?? "", data.atasNama ?? "", data.aktif !== false, data.keterangan ?? ""],
      );
    } else {
      await db.query(
        `insert into master_bank (nama, rekening, atas_nama, aktif, keterangan) values ($1,$2,$3,$4,$5)`,
        [data.nama.trim(), data.rekening ?? "", data.atasNama ?? "", data.aktif !== false, data.keterangan ?? ""],
      );
    }
    return { ok: true };
  }



export async function listShifts() {
  const me = await requireStaff();
  const db = await sql();
  const rows = await db.query(
    me.role === "Kasir"
      ? `select * from shifts where status = 'AKTIF' and (username = $1 or shift = (select shift from staff where username = $1)) order by start_time desc limit 5`
      : `select * from shifts order by start_time desc limit 80`,
    me.role === "Kasir" ? [me.username] : [],
  );
  const shifts = rows.map((row) => mapShift(row as Record<string, unknown>));
  const drawers: Record<string, number> = {};
  for (const shift of shifts) {
    const [d] = await db.query<{ n: number }>(`select shift_drawer($1)::bigint as n`, [shift.id]);
    drawers[shift.id] = Number(d?.n ?? 0);
  }
  const staff = me.role === "Kasir"
    ? []
    : await db.query<Staff>(`select username, role, name, shift, status from staff order by username`);
  return { shifts, drawers, staff, me };
}



export async function openShift(data: any) {
    const me = await requireStaff();
    assertAdmin(me);
    const db = await sql();
    const [user] = await db.query<Staff>(
      `select username, role, name, shift, status from staff where username = $1 and role = 'Kasir' and status = 'Aktif'`,
      [data.username],
    );
    if (!user) throw new Error("Kasir tidak ditemukan.");
    const busy = await db.query(
      `select id from shifts where status = 'AKTIF' and (shift = $1 or username = $2)`,
      [data.shift, user.username],
    );
    if (busy.length) throw new Error("Shift itu atau kasir itu masih aktif. Tutup dulu.");
    const id = `SHIFT-${Date.now()}`;
    await db.query(
      `insert into shifts (id, username, cashier_name, shift, start_time, status, kas_awal)
       values ($1,$2,$3,$4, now(), 'AKTIF', $5)`,
      [id, user.username, user.name, data.shift, Number(data.kasAwal) || 0],
    );
    await db.query(`update staff set shift = $2 where username = $1`, [user.username, data.shift]);
    await audit(me, `Buka ${data.shift} untuk ${user.name}`);
    return { id };
  }



export async function closeShift(data: any) {
    const me = await requireStaff();
    assertAdmin(me);
    const db = await sql();
    const [current] = await db.query<{ status: string }>(`select status from shifts where id = $1`, [data.id]);
    if (!current) throw new Error("Shift tidak ditemukan.");
    if (current.status !== "AKTIF") throw new Error("Shift ini sudah selesai.");
    const [drawer] = await db.query<{ n: number }>(`select shift_drawer($1)::bigint as n`, [data.id]);
    const kasAkhir = Number(drawer?.n ?? 0);
    const counted = data.countedCash == null || Number.isNaN(Number(data.countedCash)) ? null : Number(data.countedCash);
    await db.query(
      `update shifts set status='SELESAI', end_time=now(), kas_akhir=$2, counted_cash=$3, closed_by=$4 where id=$1 and status='AKTIF'`,
      [data.id, kasAkhir, counted, me.name],
    );
    await audit(me, `Tutup shift ${data.id}${rinci([`kas sistem ${rpJejak(kasAkhir)}`, ...(counted == null ? [] : [`uang dihitung ${rpJejak(counted)}`, `selisih ${rpJejak(counted - kasAkhir)}`])])}`);
    return { kasAkhir, counted };
  }



export async function deleteClosedShift(data: any) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const rows = await db.query<Record<string, unknown> & { id: string; status: string }>(`select * from shifts where id = $1`, [data.id]);
  const shift = rows[0];
  if (!shift) throw new Error("Shift tidak ditemukan.");
  if (shift.status === "AKTIF") throw new Error("Shift masih aktif. Tutup dulu, baru bisa dihapus.");

  // Arsip shift beserta kas masuk/keluarnya dihapus setelah disalin (supaya bisa dipulihkan).
  const [simpan] = await db.query<{ r: { stashId: number; returNo?: string } }>(`select shop_hapus_simpan($1, $2, $3, $4) as r`, ["shift", String(data.id), me.username, me.name]);

  const auditId = await audit(me, `Hapus arsip shift ${data.id} beserta kas masuk/keluarnya${rinci([`kasir ${teksJejak(shift.cashier_name)}`, `${teksJejak(shift.shift)} ${tglJejak(shift.start_time)}`, `kas awal ${rpJejak(shift.kas_awal)}`, `kas akhir ${rpJejak(shift.kas_akhir)}`])}`);
  await linkStash(simpan.r.stashId, auditId);
  return { ok: true };
}



export async function addCashMove(data: any) {
    const me = await requireStaff();
    assertNotOwner(me);
    const jumlah = Number(data.jumlah) || 0;
    if (jumlah <= 0 || !data.keterangan?.trim()) throw new Error("Isi jumlah dan keterangan.");
    if (data.jenis === "KELUAR") assertAdmin(me);
    else if (me.role === "Kasir") throw new Error("Kasir tidak dapat menambah kas.");
    const db = await sql();
    const [shift] = await db.query<{ cashier_name: string }>(
      `select cashier_name from shifts where id = $1 and status = 'AKTIF'`,
      [data.shiftId],
    );
    if (!shift) throw new Error("Shift belum aktif.");
    if (data.jenis === "KELUAR") {
      const [drawer] = await db.query<{ n: number }>(`select shift_drawer($1)::bigint as n`, [data.shiftId]);
      if (jumlah > Number(drawer?.n ?? 0)) throw new Error("Uang kas tidak cukup untuk dikeluarkan.");
    }
    await db.query(
      `insert into cash_moves (jenis, jumlah, keterangan, kasir, shift_id) values ($1,$2,$3,$4,$5)`,
      [data.jenis === "KELUAR" ? "KELUAR" : "MASUK", jumlah, data.keterangan.trim(), shift.cashier_name, data.shiftId],
    );
    await audit(me, `${data.jenis === "KELUAR" ? "Kas keluar" : "Kas masuk"} Rp ${jumlah.toLocaleString("id-ID")}`);
    return { ok: true };
  }



export async function deleteCashMove(data: any) {
    const me = await requireStaff();
    assertAdmin(me);
    const db = await sql();
    const [move] = await db.query<{ jenis: string; jumlah: number; keterangan: string }>(`select jenis, jumlah, keterangan from cash_moves where id = $1`, [data.id]);
    if (!move) throw new Error("Transaksi kas tidak ditemukan.");
    const [simpan] = await db.query<{ r: { stashId: number; returNo?: string } }>(`select shop_hapus_simpan($1, $2, $3, $4) as r`, ["kas", String(data.id), me.username, me.name]);
    const auditId = await audit(me, `Hapus kas ${move.jenis} Rp ${Number(move.jumlah).toLocaleString("id-ID")} · ${move.keterangan}`);
    await linkStash(simpan.r.stashId, auditId);
    return { ok: true };
  }



export async function checkout(data: any): Promise<any> {
    const me = await requireStaff();
    assertNotOwner(me);
    const db = await sql();
    try {
      const [row] = await db.query<{ shop_checkout: unknown }>(`select shop_checkout($1::jsonb) as shop_checkout`, [
        JSON.stringify({ ...data, actor: me.username, role: me.role }),
      ]);
      const result = row?.shop_checkout as { nomor?: string; duplikat?: boolean };
      // duplikat = permintaan ulang dengan token yang sama (hasil lama dikembalikan), jangan dicatat dua kali.
      if (!result?.duplikat) await audit(me, `Nota ${result?.nomor ?? ""}`);
      return result;
    } catch (error) {
      throw new Error(cleanError(error));
    }
  }



export async function manualNota(data: any): Promise<any> {
    const me = await requireStaff();
    assertAdmin(me);
    const db = await sql();
    try {
      const [row] = await db.query<{ shop_manual: unknown }>(`select shop_manual($1::jsonb) as shop_manual`, [
        JSON.stringify({ ...data, kasir: me.name }),
      ]);
      const hasil = row?.shop_manual as { nomor?: string; duplikat?: boolean };
      // duplikat = permintaan ulang dengan token yang sama (hasil lama dikembalikan), jangan dicatat dua kali.
      if (!hasil?.duplikat) await audit(me, `Nota manual ${hasil?.nomor ?? ""}`);
      return hasil;
    } catch (error) {
      throw new Error(cleanError(error));
    }
  }



export async function returNota(data: any): Promise<any> {
    const me = await requireStaff();
    assertNotOwner(me);
    const db = await sql();
    try {
      const [row] = await db.query<{ shop_retur: unknown }>(`select shop_retur($1::jsonb) as shop_retur`, [
        JSON.stringify({ ...data, actor: me.username, role: me.role }),
      ]);
      const hasil = row?.shop_retur as { id?: string; duplikat?: boolean };
      if (!hasil?.duplikat) await audit(me, `Retur ${hasil?.id ?? ""}`);
      // Retur sudah tersimpan: kalau keterangan barang gagal diambil, nota tetap dicetak apa adanya.
      if (hasil) await lengkapiRetur([hasil]).catch(() => undefined);
      return hasil;
    } catch (error) {
      throw new Error(cleanError(error));
    }
  }



export async function payoffBon(data: any): Promise<any> {
    const me = await requireStaff();
    assertAdmin(me);
    const db = await sql();
    try {
      const [row] = await db.query<{ shop_payoff: unknown }>(`select shop_payoff($1, $2) as shop_payoff`, [
        data.nomor,
        me.name,
      ]);
      const lunas = (await potretNota(db, String(data.nomor))).head;
      await audit(me, `Pelunasan ${data.nomor}${rinci(lunas ? [`pelanggan ${teksJejak(lunas.tujuan)}`, `total ${rpJejak(lunas.total)}`] : [])}`);
      return row?.shop_payoff;
    } catch (error) {
      throw new Error(cleanError(error));
    }
  }



/** Validasi tanggal baru nota (ISO). "" = tidak diubah. Boleh tanggal lampau, tidak boleh di masa depan. */
function tanggalBaru(raw: unknown): string {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const t = new Date(text);
  if (Number.isNaN(t.getTime())) throw new Error("Tanggal nota tidak valid.");
  if (t.getTime() > Date.now() + 5 * 60 * 1000) throw new Error("Tanggal nota tidak boleh di masa depan.");
  if (t.getFullYear() < 2000) throw new Error("Tanggal nota tidak valid.");
  return t.toISOString();
}

/** Pindahkan tanggal nota beserta catatan pajaknya (supaya laporan penjualan dan pajak ikut pindah periode). */
async function ubahTanggalNota(db: Awaited<ReturnType<typeof sql>>, nomor: string, iso: string) {
  if (!iso) return;
  await db.query(`update invoices set tanggal = $2::timestamptz where nomor = $1`, [nomor, iso]);
  await db.query(`update tax_lines set tanggal = $2::timestamptz where nomor = $1`, [nomor, iso]);
}

export async function editSale(data: any): Promise<any> {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const sebelum = await potretNota(db, String(data.nomor ?? ""));
  try {
    // Pelanggan dikosongkan = "Umum" (SQL menganggap kosong sebagai "jangan diubah", jadi dikirim eksplisit).
    const tujuan = String(data.tujuan ?? "").trim() || "Umum";
    // Nota Bon wajib punya nama pelanggan. Edit dari halaman Bon tidak mengirim metode, jadi metode lama nota dipakai.
    let metode = String(data.metode ?? "").trim();
    if (!metode) {
      const [inv] = await db.query<{ metode_bayar: string }>(`select metode_bayar from invoices where nomor = $1`, [String(data.nomor ?? "")]);
      metode = String(inv?.metode_bayar ?? "");
    }
    if (metode === "Bon" && tujuan.toLowerCase() === "umum") throw new Error("Untuk Bon, wajib isi nama pelanggan");
    const tanggal = tanggalBaru(data.tanggal);
    const [row] = await db.query<{ shop_edit_sale: unknown }>(`select shop_edit_sale($1::jsonb) as shop_edit_sale`, [
      JSON.stringify({ ...data, tujuan }),
    ]);
    await ubahTanggalNota(db, String(data.nomor ?? ""), tanggal);
    await audit(me, `Ubah nota ${String(data.nomor ?? "")}${rinci(bedaNota(sebelum, await potretNota(db, String(data.nomor ?? ""))))}`);
    return row?.shop_edit_sale;
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

export async function editBon(data: any): Promise<any> {
    const me = await requireStaff();
    assertAdmin(me);
    const db = await sql();
  const sebelum = await potretNota(db, String(data.nomor ?? ""));
    try {
      const [row] = await db.query<{ shop_edit_bon: unknown }>(`select shop_edit_bon($1::jsonb) as shop_edit_bon`, [
        JSON.stringify(data),
      ]);
      await audit(me, `Edit struk ${String(data.nomor ?? "")}${rinci(bedaNota(sebelum, await potretNota(db, String(data.nomor ?? ""))))}`);
      return row?.shop_edit_bon;
    } catch (error) {
      throw new Error(cleanError(error));
    }
  }



export async function editManualBon(data: any): Promise<any> {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const sebelum = await potretNota(db, String(data.nomor ?? ""));
  try {
    const [row] = await db.query<{ shop_edit_manual_bon: unknown }>(`select shop_edit_manual_bon($1::jsonb) as shop_edit_manual_bon`, [
      JSON.stringify(data),
    ]);
    await audit(me, `Edit bon manual ${String(data.nomor ?? "")}${rinci(bedaNota(sebelum, await potretNota(db, String(data.nomor ?? ""))))}`);
    return row?.shop_edit_manual_bon;
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

export async function editManual(data: any) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const sebelum = await potretNota(db, String(data.nomor ?? ""));
  try {
    const tanggal = tanggalBaru(data.tanggal);
    await db.query(`select shop_edit_manual($1::jsonb) as shop_edit_manual`, [
      JSON.stringify({
        nomor: data.nomor,
        // Kolom pelanggan dikosongkan = "Umum". Fungsi SQL menganggap kosong sebagai "jangan diubah", jadi dikirim eksplisit.
        tujuan: String(data.tujuan ?? "").trim() || "Umum",
        keterangan: data.keterangan ?? "",
        lines: (data.lines ?? []).map((line: any) => ({
          id: line.id,
          qty: line.qty,
          jenis: line.jenis,
          ...(line.harga === undefined ? {} : { harga: line.harga }),
          productId: line.productId || null,
          isAlt: Boolean(line.isAlt),
          ...(line.catatan === undefined ? {} : { catatan: String(line.catatan ?? "") }),
        })),
        add: data.add ?? [],
      }),
    ]);
    await ubahTanggalNota(db, String(data.nomor ?? ""), tanggal);
    await audit(me, `Ubah nota manual ${data.nomor}${rinci(bedaNota(sebelum, await potretNota(db, String(data.nomor ?? ""))))}`);
    return { ok: true, nomor: String(data.nomor) };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Tambahkan kode pajak, part number, part number alt, dan merek ke barang di data retur (lewat baris nota / barang). */
async function lengkapiRetur<T>(rows: T[]): Promise<T[]> {
  const semua = (rows as Array<Record<string, any>>).flatMap((r) => [r?.items, r?.exchange_items, r?.exchangeItems].flatMap((x) => (Array.isArray(x) ? x : [])));
  if (!semua.length) return rows;
  const db = await sql();
  const info = await db.query<Record<string, unknown>>(
    `select l.id as line_id, p.id as product_id, p.kode_pajak, p.part_number, p.part_numbers_alt, p.merek
       from products p left join invoice_lines l on l.product_id = p.id and l.id = any($1::bigint[])
      where l.id is not null or p.id = any($2::bigint[])`,
    [semua.map((i) => Number(i.lineId) || 0), semua.map((i) => Number(i.productId) || 0)]);
  for (const i of semua) {
    const p = info.find((x) => (Number(i.lineId) && Number(x.line_id) === Number(i.lineId)) || (Number(i.productId) && Number(x.product_id) === Number(i.productId)));
    if (!p) continue;
    for (const k of ["kode_pajak", "part_number", "part_numbers_alt", "merek"]) if (!i[k]) i[k] = p[k];
  }
  return rows;
}

export async function deleteRetur(data: any) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  try {
    const [retur] = await db.query<{ r: Record<string, unknown> }>(`select to_jsonb(r) as r from returs r where r.id = $1`, [String(data.id ?? "")]);
    const [simpan] = await db.query<{ r: { stashId: number; returNo?: string } }>(`select shop_hapus_simpan($1, $2, $3, $4) as r`, ["retur", String(data.id ?? ""), me.username, me.name]);
    const auditId = await audit(me, `Hapus retur ${data.id}${rinci(retur ? [`dari nota ${teksJejak(retur.r.parent_invoice)}`, `tanggal ${tglJejak(retur.r.tanggal)}`] : [])}`);
    await linkStash(simpan.r.stashId, auditId);
    return { ok: true };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Hapus dari menu Faktur Penjualan: faktur dari Transaksi Manual hanya dilepas, faktur langsung dihapus (stok kembali). */
export async function hapusFaktur(data: { nomor: string }) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const [row] = await db.query<{ dari: boolean | null }>(`select shop_faktur_dari_transaksi($1) as dari`, [data.nomor]);
  if (row?.dari == null) throw new Error("Faktur tidak ditemukan");
  if (!row.dari) {
    await removeInvoice(data);
    return { ok: true, notaTetap: false };
  }
  try {
    await db.query(`select shop_lepas_faktur($1)`, [data.nomor]);
    await audit(me, `Hapus faktur penjualan ${data.nomor} (nota Transaksi Manual tetap ada, stok tidak berubah)`);
    return { ok: true, notaTetap: true };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

export async function removeInvoice(data: any) {
    const me = await requireStaff();
    assertAdmin(me);
    const db = await sql();
    let stashId: number | null = null;
    try {
      const [inv] = await db.query<{ source: string }>(`select source from invoices where nomor = $1`, [data.nomor]);
      // Nota tukar (source Retur) dihapus lewat retur-nya; salinannya ada di nota asal, jadi tidak disimpan sendiri.
      if (inv && inv.source !== "Retur") {
        const [snap] = await db.query<{ s: unknown }>(`select shop_snapshot_invoice($1) as s`, [data.nomor]);
        stashId = await stashDeleted(me, "nota", String(data.nomor), String(data.nomor), snap?.s);
      }
      const lama = await potretNota(db, String(data.nomor));
      await db.query(`select shop_delete_invoice($1)`, [data.nomor]);
      const isi = lama.head
        ? [`tanggal ${tglJejak(lama.head.tanggal)}`, `pelanggan ${teksJejak(lama.head.tujuan)}`, `total ${rpJejak(lama.head.total)}`, ...lama.lines.map((l) => `barang ${teksJejak(l.nama)} ${l.qty} ${l.satuan} @${rpJejak(l.harga)}`)]
        : [];
      const auditId = await audit(me, `Hapus nota ${data.nomor}${rinci(isi)}`);
      await linkStash(stashId, auditId);
      return { ok: true };
    } catch (error) {
      await dropStash(stashId);
      throw new Error(cleanError(error));
    }
  }

export async function restoreDeleted(data: any) {
    const me = await requireStaff();
    if (me.role !== "Admin" || !me.canManageStaff) throw new Error("Hanya Admin 1 yang dapat memulihkan data terhapus.");
    const db = await sql();
    try {
      const [target] = await db.query<{ kind: string }>(`select kind from deleted_records where id = $1`, [Number(data.id)]);
      const pulihkan = target?.kind === "faktur" ? "shop_restore_faktur" : target?.kind === "barang" || target?.kind === "nota" ? "shop_restore_deleted" : "shop_pulihkan";
      const [row] = await db.query<{ r: { kind: string; ref: string; label: string } }>(
        `select ${pulihkan}($1::bigint, $2) as r`,
        [Number(data.id), me.username],
      );
      const r = row?.r;
      const sebutan: Record<string, string> = { faktur: "barang masuk pemasok", retur: "retur", retur_pemasok: "retur ke pemasok", kas: "kas", shift: "arsip shift", mitra: "mitra", nota: "nota" };
      await audit(me, r?.kind === "barang" ? `Pulihkan barang ${r.ref} ${r.label}` : `Pulihkan ${sebutan[r?.kind ?? "nota"] ?? "data"} ${r?.ref ?? data.id}`);
      return { ok: true, kind: r?.kind ?? "", ref: r?.ref ?? "", label: r?.label ?? "" };
    } catch (error) {
      throw new Error(cleanError(error));
    }
  }



export async function findRetur(data: any) {
  await requireStaff();
  const db = await sql();
  const [inv] = await db.query<{ parent_invoice: string; retur_id: string; total: string; nomor: string; source: string }>(
    `select nomor, source, parent_invoice, coalesce(retur_id, '') as retur_id, total::text as total from invoices where nomor = $1`,
    [String(data.nomor ?? "")],
  );
  if (!inv) return null;
  const parent = inv.source === "Retur" ? inv.parent_invoice : inv.nomor;
  const [row] = await db.query<Record<string, unknown>>(
    `select * from returs
     where ($1 <> '' and id = $1)
        or parent_invoice = $2
     order by case when id = $1 then 0 else 1 end,
              case when exchange_value = $3::bigint then 0 else 1 end,
              tanggal desc
     limit 1`,
    [inv.retur_id || "", parent, inv.total || 0],
  );
  if (!row) return null;
  await lengkapiRetur([row]);
  return {
    id: String(row.id ?? ""),
    parent_invoice: String(row.parent_invoice ?? ""),
    tanggal: row.tanggal ? new Date(String(row.tanggal)).toISOString() : "",
    kasir: String(row.kasir ?? ""),
    pelanggan: String(row.pelanggan ?? ""),
    items: row.items ?? [],
    exchange_items: row.exchange_items ?? [],
    metode_bayar: String(row.metode_bayar ?? ""),
    bank_transfer: String(row.bank_transfer ?? ""),
    retur_value: Number(row.retur_value ?? 0),
    exchange_value: Number(row.exchange_value ?? 0),
    net_amount: Number(row.net_amount ?? 0),
    payment_direction: String(row.payment_direction ?? ""),
    cash_amount: Number(row.cash_amount ?? 0),
    transfer_amount: Number(row.transfer_amount ?? 0),
  };
}

export async function getInvoice(data: any): Promise<any> {
    await requireStaff();
    const db = await sql();
    const [inv] = await db.query(`select * from invoices where lower(nomor) = lower($1)`, [data.nomor]);
    if (!inv) return null;
    const lines = await db.query(
      `select l.*, p.nama as product_nama, p.kode,
              p.part_number as product_part, p.part_numbers_alt as product_alt, p.merek as product_merek,
              p.kode_pajak, p.kategori,
              p.satuan as product_satuan, p.satuan_alt as product_satuan_alt, p.isi_satuan_alt as product_isi_alt,
              p.harga_jual as product_harga_jual, p.harga_jual_alt as product_harga_jual_alt, p.stok as product_stok
       from invoice_lines l
       left join products p on p.id = l.product_id
       where l.invoice_id = $1
       order by l.id`,
      [(inv as { id: number }).id],
    );
    return { invoice: inv, lines };
  }



/** Data faktur sebelum diubah/dihapus, untuk memberi tahu petugas yang sedang mengerjakannya. */
async function fakturInfo(db: ChatDb, id: number) {
  const [r] = await db.query<{ invoice_no: string; alokasi_status: string; alokasi_oleh: string }>(
    `select invoice_no, alokasi_status, alokasi_oleh from supplier_receipts where id = $1`,
    [id],
  );
  return r ? { invoiceNo: String(r.invoice_no), status: String(r.alokasi_status), oleh: String(r.alokasi_oleh ?? "") } : null;
}

/** Faktur yang sedang menunggu cek / dikembalikan diubah atau dihapus Admin: beri tahu staf yang mengalokasikannya. */
async function notifyFakturBerubah(db: ChatDb, me: Staff, id: number, info: Awaited<ReturnType<typeof fakturInfo>>, aksi: "diubah" | "dihapus") {
  try {
    if (!info || !info.oleh || info.oleh === me.username) return;
    if (info.status !== "menunggu_cek" && info.status !== "dikembalikan") return;
    await pushAlokasi(db, [info.oleh], id, `Faktur ${aksi}`, `${info.invoiceNo} ${aksi} oleh ${me.name}. Alokasi yang Anda kerjakan ${aksi === "dihapus" ? "ikut dibatalkan" : "perlu dicek ulang"}.`, aksi === "dihapus" ? "r:0" : undefined);
  } catch {
    /* abaikan */
  }
}

/** Tambahkan petunjuk tindakan pada pesan galat yang sering muncul saat faktur diubah/dihapus. */
function fakturHint(message: string) {
  if (/sudah diambil ke toko/i.test(message)) return `${message} Kembalikan dulu barangnya ke gudang lewat Stok Gudang (tombol Simpan ke gudang), lalu coba lagi.`;
  return message;
}

/** Semua barang di faktur ini langsung masuk gudang (stok toko tidak bertambah). Dicatat di riwayat gudang atas nama yang menyimpan. */
async function alokasiSemuaKeGudang(db: Awaited<ReturnType<typeof sql>>, me: Staff, receiptId: number) {
  const lines = await db.query<{ id: number; qty_dasar: number }>(`select id, qty_dasar from supplier_receipt_lines where receipt_id = $1 order by id`, [receiptId]);
  for (const line of lines) {
    await db.query(`select shop_receipt_apply_line($1::bigint, $2::int, $3, $4, true, true)`, [Number(line.id), Number(line.qty_dasar), me.username, me.name]);
  }
  await db.query(
    `update supplier_receipts set alokasi_status = 'selesai', status_diubah = now(), pengingat_pada = null, catatan_kembali = '',
            alokasi_oleh = $2, alokasi_nama = $3, alokasi_pada = now() where id = $1`,
    [receiptId, me.username, me.name],
  );
}

/** Isi nota (diskon nota + PPN) dari form penerimaan; dihitung ulang dan divalidasi oleh fungsi SQL shop_receipt_simpan_baris. */
function notaFields(data: any) {
  const mode = data?.ppnMode === 'include' || data?.ppnMode === 'exclude' ? data.ppnMode : 'none';
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const persen = Number(data?.ppnPersen);
  return {
    ppnMode: mode,
    ppnPersen: Number.isFinite(persen) && persen >= 0 && persen <= 100 ? persen : 12,
    ppnDpp11: data?.ppnDpp11 !== false,
    diskonNotaPersen: Math.min(100, num(data?.diskonNotaPersen)),
    diskonNotaRp: num(data?.diskonNotaRp),
  };
}

function itemFields(item: any) {
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  return {
    productId: Number(item.productId),
    qty: Number(item.qty),
    satuan: String(item.satuan ?? 'Pcs'),
    hargaBeli: num(item.hargaBeli),
    hargaJual: Number(item.hargaJual ?? 0),
    diskonPersen: Math.min(100, num(item.diskonPersen)),
    diskonRp: num(item.diskonRp),
  };
}

function cleanPpnSetting(raw: any) {
  const persen = Number(raw?.persen);
  return {
    persen: Number.isFinite(persen) && persen >= 0 && persen <= 100 ? Math.round(persen * 100) / 100 : 12,
    mode: raw?.mode === 'none' || raw?.mode === 'exclude' ? (raw.mode as 'none' | 'exclude') : ('include' as const),
    dpp11: raw?.dpp11 !== false,
  };
}

/** Pengaturan PPN pembelian (semua akun boleh membaca; Admin 1 yang mengubah). */
export async function getPpnSetting() {
  await requireStaff();
  const db = await sql();
  const [row] = await db.query<{ ppn_setting: any }>(`select ppn_setting from shop_profile where id = 1`);
  return cleanPpnSetting(row?.ppn_setting);
}

export async function savePpnSetting(data: any) {
  const me = await requireStaff();
  assertManageStaff(me);
  const setting = cleanPpnSetting(data);
  const db = await sql();
  await db.query(`update shop_profile set ppn_setting = $1::jsonb where id = 1`, [JSON.stringify(setting)]);
  await audit(me, `Ubah pengaturan PPN pembelian: ${setting.persen}%, bawaan ${setting.mode === 'include' ? 'sudah termasuk harga' : setting.mode === 'exclude' ? 'ditambahkan di atas harga' : 'tanpa PPN'}, DPP 11/12 ${setting.dpp11 ? 'ya' : 'tidak'}`);
  return setting;
}

export async function createSupplierReceipt(data: any) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const invoiceNo = String(data.invoiceNo ?? '').trim();
  const supplierId = Number(data.supplierId);
  const receivedAt = String(data.receivedAt ?? '').trim();
  const items = Array.isArray(data.items) ? data.items : [];
  const tujuan: 'toko' | 'gudang_semua' | 'gudang_sekarang' | 'gudang_staf' = data.tujuan === 'gudang_semua' || data.tujuan === 'gudang_sekarang' || data.tujuan === 'gudang_staf' ? data.tujuan : 'toko';
  if (!invoiceNo) throw new Error('Nomor invoice barang masuk wajib diisi.');
  if (!Number.isInteger(supplierId) || supplierId <= 0) throw new Error('Pemasok wajib dipilih.');
  if (!items.length) throw new Error('Minimal satu barang harus dimasukkan.');
  try {
    const [row] = await db.query<{ shop_receive_supplier: unknown }>(
      `select shop_receive_supplier($1::jsonb) as shop_receive_supplier`,
      [JSON.stringify({
        invoiceNo,
        supplierId,
        receivedAt: receivedAt ? `${receivedAt}T12:00:00+08:00` : '',
        tanggalFaktur: String(data.tanggalFaktur ?? '').trim(),
        notes: String(data.notes ?? '').trim(),
        createdBy: me.name,
        ...notaFields(data),
        items: items.map(itemFields),
      })],
    );
    const result = row?.shop_receive_supplier as { id?: number; invoiceNo?: string };
    const newId = Number(result?.id ?? 0);
    let warning = '';
    await audit(me, `Barang masuk pemasok ${result?.invoiceNo ?? invoiceNo} (${tujuan === 'toko' ? 'semua ke toko' : tujuan === 'gudang_semua' ? 'semua ke gudang' : tujuan === 'gudang_sekarang' ? 'ada ke gudang, diatur Admin' : 'ada ke gudang, diserahkan ke staf'})`);
    if (newId > 0) {
      if (tujuan === 'toko') {
        // Semua barang tetap di toko: tidak perlu alokasi, tidak masuk antrian, tidak ada notifikasi.
        await db.query(`update supplier_receipts set alokasi_status = 'selesai', status_diubah = now() where id = $1 and alokasi_status = 'perlu_alokasi'`, [newId]);
      } else if (tujuan === 'gudang_semua') {
        try {
          await alokasiSemuaKeGudang(db, me, newId);
        } catch (error) {
          // Faktur sudah tersimpan: jangan dianggap gagal (nanti disimpan dua kali). Biarkan masuk antrian Alokasi Faktur.
          await db.query(`update supplier_receipts set alokasi_status = 'perlu_alokasi', status_diubah = now() where id = $1`, [newId]);
          warning = `Faktur tersimpan, tetapi tidak semua barang bisa langsung ke gudang. Lanjutkan di menu Alokasi Faktur. ${fakturHint(cleanError(error))}`;
        }
      } else if (tujuan === 'gudang_staf') {
        await notifyFakturBaru(db, me, newId, String(result?.invoiceNo ?? invoiceNo), supplierId);
      }
    }
    return { ok: true, id: newId, invoiceNo: String(result?.invoiceNo ?? invoiceNo), warning };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

export async function updateSupplierReceipt(data: any) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const id = Number(data.id);
  const invoiceNo = String(data.invoiceNo ?? '').trim();
  const supplierId = Number(data.supplierId);
  const receivedAt = String(data.receivedAt ?? '').trim();
  const items = Array.isArray(data.items) ? data.items : [];
  // 'tetap' = alokasi dan status faktur tidak disentuh (perilaku lama). Selain itu, Admin memindahkan tujuan barang faktur ini.
  const tujuan: 'tetap' | 'toko' | 'gudang_semua' | 'gudang_sekarang' | 'gudang_staf' = data.tujuan === 'toko' || data.tujuan === 'gudang_semua' || data.tujuan === 'gudang_sekarang' || data.tujuan === 'gudang_staf' ? data.tujuan : 'tetap';
  if (!Number.isInteger(id) || id <= 0) throw new Error('Penerimaan tidak ditemukan.');
  if (!invoiceNo) throw new Error('Nomor invoice barang masuk wajib diisi.');
  if (!Number.isInteger(supplierId) || supplierId <= 0) throw new Error('Pemasok wajib dipilih.');
  if (!items.length) throw new Error('Minimal satu barang harus dimasukkan.');
  await assertFakturBelumDiretur(db, id);
  const info = await fakturInfo(db, id);
  const sebelum = await potretFaktur(db, id);
  try {
    const [row] = await db.query<{ shop_update_supplier_receipt: unknown }>(
      `select shop_update_supplier_receipt($1::jsonb) as shop_update_supplier_receipt`,
      [JSON.stringify({
        id,
        invoiceNo,
        supplierId,
        receivedAt: receivedAt ? `${receivedAt}T12:00:00+08:00` : '',
        tanggalFaktur: String(data.tanggalFaktur ?? '').trim(),
        notes: String(data.notes ?? '').trim(),
        ...notaFields(data),
        items: items.map(itemFields),
      })],
    );
    const result = row?.shop_update_supplier_receipt as { invoiceNo?: string };
    const noFaktur = String(result?.invoiceNo ?? invoiceNo);
    const tujuanLabel = tujuan === 'toko' ? ', tujuan: semua ke toko' : tujuan === 'gudang_semua' ? ', tujuan: semua ke gudang' : tujuan === 'gudang_sekarang' ? ', tujuan: ada ke gudang, diatur Admin' : tujuan === 'gudang_staf' ? ', tujuan: ada ke gudang, diserahkan ke staf' : '';
    const rincian = bedaFaktur(sebelum, await potretFaktur(db, id));
    await audit(me, `Ubah barang masuk pemasok ${noFaktur}${tujuanLabel}${rincian.length ? ` — ${rincian.join("; ")}` : ""}`);
    await notifyFakturBerubah(db, me, id, info, 'diubah');
    try {
      if (tujuan === 'toko') {
        // Semua barang faktur ini kembali ke toko. Setiap pemindahan dicatat di riwayat gudang atas nama Admin.
        const lines = await db.query<{ id: number }>(`select id from supplier_receipt_lines where receipt_id = $1 and ke_gudang > 0 order by id`, [id]);
        for (const line of lines) {
          await db.query(`select shop_receipt_apply_line($1::bigint, 0, $2, $3, true, true)`, [Number(line.id), me.username, me.name]);
        }
        await db.query(`update supplier_receipts set alokasi_status = 'selesai', status_diubah = now(), pengingat_pada = null where id = $1`, [id]);
      } else if (tujuan === 'gudang_semua') {
        await alokasiSemuaKeGudang(db, me, id);
      } else if (tujuan === 'gudang_sekarang' || tujuan === 'gudang_staf') {
        // Faktur kembali masuk antrian alokasi (jumlah ke gudang yang sudah ada tetap dipertahankan sebagai titik awal).
        await db.query(`update supplier_receipts set alokasi_status = 'perlu_alokasi', status_diubah = now(), pengingat_pada = null, catatan_kembali = '' where id = $1`, [id]);
        if (tujuan === 'gudang_staf') await notifyFakturBaru(db, me, id, noFaktur, supplierId);
      }
    } catch (error) {
      throw new Error(`Faktur sudah berhasil diubah, tetapi tujuan barang belum berubah: ${fakturHint(cleanError(error))}`);
    }
    return { ok: true, id, invoiceNo: noFaktur };
  } catch (error) {
    throw new Error(fakturHint(cleanError(error)));
  }
}

export async function deleteSupplierReceipt(data: any) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const id = Number(data.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Penerimaan tidak ditemukan.');
  await assertFakturBelumDiretur(db, id);
  const info = await fakturInfo(db, id);
  const lama = await potretFaktur(db, id);
  try {
    // Salinan faktur disimpan dulu (satu transaksi dengan penghapusan) supaya bisa dipulihkan.
    const [row] = await db.query<{ r: { invoiceNo?: string; stashId?: number } }>(
      `select shop_delete_faktur_simpan($1::bigint, $2, $3) as r`,
      [id, me.username, me.name],
    );
    const result = row?.r;
    const isi = lama.head
      ? [`pemasok ${teksJejak(lama.head.pemasok)}`, `tanggal penerimaan ${tglJejak(lama.head.diterima)}`, `total ${rpJejak(lama.head.total_nilai)}`, ...lama.lines.map((l) => `barang ${teksJejak(l.nama)} ${l.qty} ${l.satuan} @${rpJejak(l.harga)}`)]
      : [];
    const auditId = await audit(me, `Hapus barang masuk pemasok ${result?.invoiceNo ?? id}${rinci(isi)}`);
    await linkStash(result?.stashId ?? null, auditId);
    await notifyFakturBerubah(db, me, id, info, 'dihapus');
    return { ok: true, id };
  } catch (error) {
    throw new Error(fakturHint(cleanError(error)));
  }
}

export async function listSupplierReceipts(data: any) {
  await requireStaff();
  const db = await sql();
  const where: string[] = ['1=1'];
  const params: unknown[] = [];
  if (Number(data.id) > 0) {
    params.push(Number(data.id));
    where.push(`r.id = $${params.length}`);
  }
  const supplierIds: number[] = Array.isArray(data.supplierIds) ? data.supplierIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0) : [];
  if (Number(data.supplierId) > 0) supplierIds.push(Number(data.supplierId));
  if (supplierIds.length) {
    params.push(supplierIds);
    where.push(`r.supplier_id = any($${params.length}::bigint[])`);
  }
  // Rentang tanggal: menurut Tanggal Penerimaan (bawaan) atau Tanggal Faktur di nota pemasok.
  const menurutFaktur = data.basis === 'faktur';
  if (data.start) {
    params.push(String(data.start));
    where.push(menurutFaktur ? `r.tanggal_faktur >= $${params.length}::date` : `r.received_at >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`);
  }
  if (data.end) {
    params.push(String(data.end));
    where.push(menurutFaktur ? `r.tanggal_faktur <= $${params.length}::date` : `r.received_at < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
  }
  if (data.q) {
    const kataSql = kataClause(String(data.q), params, (n) => `(r.invoice_no ilike $${n} or p.nama ilike $${n} or exists (select 1 from supplier_receipt_lines lq join products pq on pq.id = lq.product_id where lq.receipt_id = r.id and (pq.nama ilike $${n} or pq.part_number ilike $${n})))`);
    if (kataSql) where.push(kataSql);
  }
  const clause = where.join(' and ');
  const perPage = data.all ? 100000 : 15;
  const page = Math.max(1, Number(data.page ?? 1) || 1);
  const [countRow] = await db.query<{ n: number }>(`select count(*)::int as n from supplier_receipts r join partners p on p.id = r.supplier_id where ${clause}`, params);
  const rows = await db.query<Record<string, unknown>>(
    `select r.id, r.invoice_no, r.received_at, r.tanggal_faktur::text as tanggal_faktur, r.notes, r.created_by, p.id as supplier_id, p.nama as supplier_name,
      r.alokasi_status, r.alokasi_nama, r.cek_nama, r.catatan_kembali,
      (select count(*)::int from supplier_receipt_lines l where l.receipt_id = r.id and l.ke_gudang > 0) as n_gudang,
      (select count(distinct x.return_id)::int from supplier_return_lines x join supplier_receipt_lines rl on rl.id = x.receipt_line_id where rl.receipt_id = r.id) as n_retur,
      coalesce((select sum(x.harga_beli * x.qty) from supplier_return_lines x join supplier_receipt_lines rl on rl.id = x.receipt_line_id where rl.receipt_id = r.id), 0) as retur_total,
      coalesce((select json_agg(json_build_object('id', t.id, 'returNo', t.retur_no, 'returnedAt', t.returned_at, 'total', t.sub) order by t.returned_at, t.id)
        from (select sr.id, sr.retur_no, sr.returned_at, sum(x.harga_beli * x.qty) as sub
              from supplier_return_lines x
                join supplier_receipt_lines rl on rl.id = x.receipt_line_id
                join supplier_returns sr on sr.id = x.return_id
              where rl.receipt_id = r.id group by sr.id, sr.retur_no, sr.returned_at) t), '[]'::json) as returs,
      coalesce((select sum(l.qty_dasar) from supplier_receipt_lines l where l.receipt_id = r.id), 0) as total_qty,
      r.total_nilai as total_value, r.subtotal, r.diskon_nota_persen, r.diskon_nota_rp, r.ppn_mode, r.ppn_persen, r.ppn_dpp11, r.ppn_rp,
      coalesce((select json_agg(json_build_object(
        'productId', l.product_id, 'nama', pr.nama, 'partNumber', pr.part_number, 'kategori', pr.kategori,
        'merek', pr.merek, 'kodePajak', pr.kode_pajak, 'partNumbersAlt', pr.part_numbers_alt,
        'qty', l.qty, 'satuan', l.satuan, 'qtyDasar', l.qty_dasar, 'hargaBeli', l.harga_beli, 'diskonPersen', l.diskon_persen, 'diskonRp', l.diskon_rp, 'jumlah', l.jumlah, 'hargaNetto', l.harga_netto, 'satuanDasar', pr.satuan, 'keGudang', l.ke_gudang, 'selisih', l.selisih,
        'returQtyDasar', coalesce((select sum(x.qty_dasar) from supplier_return_lines x where x.receipt_line_id = l.id), 0)::int,
        'returNilai', coalesce((select sum(x.harga_beli * x.qty) from supplier_return_lines x where x.receipt_line_id = l.id), 0)
      ) order by l.id) from supplier_receipt_lines l join products pr on pr.id = l.product_id where l.receipt_id = r.id), '[]'::json) as items
     from supplier_receipts r join partners p on p.id = r.supplier_id
     where ${clause}
     order by r.id desc
     limit ${perPage} offset ${(page - 1) * perPage}`, params);
  return {
    total: Number(countRow?.n ?? 0),
    page,
    perPage,
    items: rows.map((row) => ({
      id: Number(row.id), invoiceNo: String(row.invoice_no), receivedAt: row.received_at ? new Date(String(row.received_at)).toISOString() : '',
      tanggalFaktur: String(row.tanggal_faktur ?? ''),
      supplierId: Number(row.supplier_id), supplierName: String(row.supplier_name ?? ''), notes: String(row.notes ?? ''), createdBy: String(row.created_by ?? ''),
      totalQty: Number(row.total_qty ?? 0), totalValue: Number(row.total_value ?? 0), items: Array.isArray(row.items) ? row.items : [],
      subtotal: Number(row.subtotal ?? 0), diskonNotaPersen: Number(row.diskon_nota_persen ?? 0), diskonNotaRp: Number(row.diskon_nota_rp ?? 0),
      ppnMode: String(row.ppn_mode ?? 'none'), ppnPersen: Number(row.ppn_persen ?? 12), ppnDpp11: row.ppn_dpp11 !== false, ppnRp: Number(row.ppn_rp ?? 0),
      alokasiStatus: String(row.alokasi_status ?? 'selesai'), nGudang: Number(row.n_gudang ?? 0), nRetur: Number(row.n_retur ?? 0),
      returTotal: Number(row.retur_total ?? 0),
      returs: (Array.isArray(row.returs) ? row.returs : []).map((t: any) => ({ id: Number(t.id), returNo: String(t.returNo ?? ''), returnedAt: t.returnedAt ? new Date(String(t.returnedAt)).toISOString() : '', total: Number(t.total ?? 0) })),
    })),
  };
}

/* ===== Retur ke Pemasok (retur pembelian) ===== */

/** Faktur yang sudah dipakai untuk retur tidak boleh diubah / dihapus: sebut nomor returnya supaya jelas mana yang harus dibatalkan dulu. */
async function assertFakturBelumDiretur(db: ChatDb, receiptId: number) {
  const rows = await db.query<{ retur_no: string }>(
    `select distinct r.retur_no from supplier_return_lines l
       join supplier_receipt_lines rl on rl.id = l.receipt_line_id
       join supplier_returns r on r.id = l.return_id
     where rl.receipt_id = $1 order by r.retur_no`,
    [receiptId],
  );
  if (rows.length) {
    throw new Error(`Faktur ini sudah dipakai untuk retur ke pemasok (${rows.map((r) => r.retur_no).join(', ')}). Hapus retur itu dulu di menu Retur ke Pemasok, baru faktur bisa diubah atau dihapus.`);
  }
}

function assertNotKasir(me: Staff) {
  if (me.role === 'Kasir') throw new Error('Retur ke Pemasok hanya untuk Admin dan Owner.');
}

/**
 * Baris faktur pembelian yang bisa diretur, lengkap dengan asalnya (pemasok, nomor faktur, tanggal), jumlah dibeli,
 * yang sudah diretur, dan sisa yang masih boleh diretur. Dicari per pemasok, per faktur, atau per nama / part number barang.
 */
export async function listReturnableLines(data: any) {
  const me = await requireStaff();
  assertNotKasir(me);
  const db = await sql();
  const supplierId = Number(data.supplierId) > 0 ? Number(data.supplierId) : 0;
  const receiptId = Number(data.receiptId) > 0 ? Number(data.receiptId) : 0;
  const q = String(data.q ?? '').trim();
  if (!supplierId && !receiptId && q.length < 2) return { items: [] };
  const where: string[] = ['1=1'];
  const params: unknown[] = [];
  if (supplierId) { params.push(supplierId); where.push(`r.supplier_id = $${params.length}`); }
  if (receiptId) { params.push(receiptId); where.push(`r.id = $${params.length}`); }
  if (q) where.push(...tokenClauses(q, params, (m) => m(`lower(concat_ws(' ', r.invoice_no, pr.nama, pr.part_number, pr.part_numbers_alt, pr.merek, pr.kode_pajak, pr.kode, p.nama))`)));
  const rows = await db.query<Record<string, unknown>>(
    `select l.id as line_id, r.id as receipt_id, r.invoice_no, r.received_at, p.id as supplier_id, p.nama as supplier_name,
            pr.id as product_id, pr.nama, pr.part_number, pr.part_numbers_alt, pr.merek, pr.kode_pajak, pr.kategori,
            pr.satuan as satuan_dasar, pr.stok as stok_toko, coalesce(g.stok, 0) as stok_gudang,
            l.qty, l.satuan, l.qty_dasar, l.harga_beli, l.harga_netto, l.selisih, l.ke_gudang,
            coalesce((select sum(x.qty_dasar) from supplier_return_lines x where x.receipt_line_id = l.id), 0)::int as sudah_retur
     from supplier_receipt_lines l
       join supplier_receipts r on r.id = l.receipt_id
       join partners p on p.id = r.supplier_id
       join products pr on pr.id = l.product_id
       left join gudang_items g on g.product_id = pr.id
     where ${where.join(' and ')}
     order by r.received_at desc, r.id desc, l.id asc
     limit 80`,
    params,
  );
  return {
    items: rows.map((row) => {
      const qtyDasar = Number(row.qty_dasar ?? 0);
      const qty = Math.max(1, Number(row.qty ?? 1));
      const selisih = Number(row.selisih ?? 0);
      const sudahRetur = Number(row.sudah_retur ?? 0);
      return {
        lineId: Number(row.line_id), receiptId: Number(row.receipt_id), invoiceNo: String(row.invoice_no ?? ''),
        receivedAt: row.received_at ? new Date(String(row.received_at)).toISOString() : '',
        supplierId: Number(row.supplier_id), supplierName: String(row.supplier_name ?? ''),
        productId: Number(row.product_id), nama: String(row.nama ?? ''), partNumber: String(row.part_number ?? ''),
        partNumbersAlt: String(row.part_numbers_alt ?? ''), merek: String(row.merek ?? ''), kodePajak: String(row.kode_pajak ?? ''), kategori: String(row.kategori ?? ''),
        satuanDasar: String(row.satuan_dasar ?? 'Pcs'), stokToko: Number(row.stok_toko ?? 0), stokGudang: Number(row.stok_gudang ?? 0),
        qty, satuan: String(row.satuan ?? 'Pcs'), qtyDasar, factor: Math.max(1, Math.round(qtyDasar / qty)), // Harga retur = harga netto faktur (setelah diskon baris, diskon nota, dan PPN bila ditambahkan). Faktur lama: sama dengan harga beli.
        hargaBeli: Number(row.harga_netto) > 0 ? Number(row.harga_netto) : Number(row.harga_beli ?? 0),
        selisih, keGudang: Number(row.ke_gudang ?? 0), sudahRetur,
        // Dalam satuan dasar: dibeli - selisih yang tercatat saat penerimaan (tidak pernah masuk stok) - retur sebelumnya.
        sisa: Math.max(0, qtyDasar - selisih - sudahRetur),
      };
    }),
  };
}

export async function createSupplierReturn(data: any) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const supplierId = Number(data.supplierId);
  const returnedAt = String(data.returnedAt ?? '').trim();
  const items = Array.isArray(data.items) ? data.items : [];
  if (!Number.isInteger(supplierId) || supplierId <= 0) throw new Error('Pemasok wajib dipilih.');
  if (!items.length) throw new Error('Minimal satu barang harus diretur.');
  try {
    const [row] = await db.query<{ shop_return_supplier: unknown }>(
      `select shop_return_supplier($1::jsonb) as shop_return_supplier`,
      [JSON.stringify({
        supplierId,
        returnedAt: returnedAt ? `${returnedAt}T12:00:00+08:00` : '',
        notes: String(data.notes ?? '').trim(),
        createdBy: me.name,
        actor: me.username,
        items: items.map((item: any) => ({
          receiptLineId: Number(item.receiptLineId),
          qty: Number(item.qty),
          satuan: String(item.satuan ?? ''),
          dari: item.dari === 'gudang' ? 'gudang' : 'toko',
          alasan: String(item.alasan ?? '').trim(),
        })),
      })],
    );
    const result = row?.shop_return_supplier as { id?: number; returNo?: string };
    await audit(me, `Retur ke pemasok ${result?.returNo ?? ''}`.trim());
    return { ok: true, id: Number(result?.id ?? 0), returNo: String(result?.returNo ?? '') };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

export async function deleteSupplierReturn(data: any) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const id = Number(data.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Retur tidak ditemukan.');
  const [lama] = await db.query<Record<string, unknown>>(
    `select p.nama as pemasok, r.returned_at, r.notes from supplier_returns r join partners p on p.id = r.supplier_id where r.id = $1`,
    [id],
  );
  try {
    const [simpan] = await db.query<{ r: { stashId: number; returNo?: string } }>(`select shop_hapus_simpan($1, $2, $3, $4) as r`, ["retur_pemasok", String(id), me.username, me.name]);
    const result = simpan.r;
    const auditId = await audit(me, `Hapus retur ke pemasok ${result?.returNo ?? id}${rinci(lama ? [`pemasok ${teksJejak(lama.pemasok)}`, `tanggal ${tglJejak(lama.returned_at)}`, `catatan ${teksJejak(lama.notes) || "-"}`] : [])}`);
    await linkStash(simpan.r.stashId, auditId);
    return { ok: true, id };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

export async function listSupplierReturns(data: any) {
  const me = await requireStaff();
  assertNotKasir(me);
  const db = await sql();
  const where: string[] = ['1=1'];
  const params: unknown[] = [];
  if (Number(data.id) > 0) { params.push(Number(data.id)); where.push(`t.id = $${params.length}`); }
  const supplierIds: number[] = Array.isArray(data.supplierIds) ? data.supplierIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0) : [];
  if (Number(data.supplierId) > 0) supplierIds.push(Number(data.supplierId));
  if (supplierIds.length) { params.push(supplierIds); where.push(`t.supplier_id = any($${params.length}::bigint[])`); }
  if (Number(data.receiptId) > 0) {
    params.push(Number(data.receiptId));
    where.push(`exists (select 1 from supplier_return_lines xl join supplier_receipt_lines xr on xr.id = xl.receipt_line_id where xl.return_id = t.id and xr.receipt_id = $${params.length})`);
  }
  if (data.start) { params.push(String(data.start)); where.push(`t.returned_at >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`); }
  if (data.end) { params.push(String(data.end)); where.push(`t.returned_at < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`); }
  if (data.q) {
    where.push(...tokenClauses(String(data.q), params, (m) =>
      `(${m(`lower(concat_ws(' ', t.retur_no, p.nama))`)} or exists (
        select 1 from supplier_return_lines lq
          join supplier_receipt_lines rq on rq.id = lq.receipt_line_id
          join supplier_receipts fq on fq.id = rq.receipt_id
          join products pq on pq.id = lq.product_id
        where lq.return_id = t.id and ${m(`lower(concat_ws(' ', fq.invoice_no, pq.nama, pq.part_number, pq.part_numbers_alt, pq.merek, pq.kode_pajak))`)}))`));
  }
  const clause = where.join(' and ');
  const perPage = data.all ? 100000 : 15;
  const page = Math.max(1, Number(data.page ?? 1) || 1);
  const [countRow] = await db.query<{ n: number }>(`select count(*)::int as n from supplier_returns t join partners p on p.id = t.supplier_id where ${clause}`, params);
  const rows = await db.query<Record<string, unknown>>(
    `select t.id, t.retur_no, t.returned_at, t.notes, t.created_by, p.id as supplier_id, p.nama as supplier_name,
      coalesce((select sum(l.qty_dasar) from supplier_return_lines l where l.return_id = t.id), 0) as total_qty,
      coalesce((select sum(l.harga_beli * l.qty) from supplier_return_lines l where l.return_id = t.id), 0) as total_value,
      coalesce((select json_agg(json_build_object(
        'lineId', l.id, 'productId', l.product_id, 'nama', pr.nama, 'partNumber', pr.part_number, 'partNumbersAlt', pr.part_numbers_alt,
        'merek', pr.merek, 'kodePajak', pr.kode_pajak, 'kategori', pr.kategori,
        'qty', l.qty, 'satuan', l.satuan, 'qtyDasar', l.qty_dasar, 'hargaBeli', l.harga_beli, 'dari', l.dari, 'alasan', l.alasan,
        'receiptId', f.id, 'invoiceNo', f.invoice_no, 'receivedAt', f.received_at
      ) order by l.id)
      from supplier_return_lines l
        join products pr on pr.id = l.product_id
        join supplier_receipt_lines rl on rl.id = l.receipt_line_id
        join supplier_receipts f on f.id = rl.receipt_id
      where l.return_id = t.id), '[]'::json) as items
     from supplier_returns t join partners p on p.id = t.supplier_id
     where ${clause}
     order by t.id desc
     limit ${perPage} offset ${(page - 1) * perPage}`, params);
  return {
    total: Number(countRow?.n ?? 0),
    page,
    perPage,
    items: rows.map((row) => ({
      id: Number(row.id), returNo: String(row.retur_no), returnedAt: row.returned_at ? new Date(String(row.returned_at)).toISOString() : '',
      supplierId: Number(row.supplier_id), supplierName: String(row.supplier_name ?? ''), notes: String(row.notes ?? ''), createdBy: String(row.created_by ?? ''),
      totalQty: Number(row.total_qty ?? 0), totalValue: Number(row.total_value ?? 0), items: Array.isArray(row.items) ? row.items : [],
    })),
  };
}


/** Pencarian per kata: tiap kata harus ketemu di salah satu kolom; spasi/strip pada part number diabaikan. */
function tokenClauses(q: string, params: unknown[], build: (m: (hay: string) => string) => string): string[] {
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  return tokens.map((tok) => {
    params.push(`%${tok.replace(/[\\%_]/g, "\\$&")}%`);
    const a = params.length;
    const norm = tok.replace(/[^a-z0-9]/g, "");
    let b = 0;
    if (norm.length >= 3) {
      params.push(`%${norm}%`);
      b = params.length;
    }
    const m = (hay: string) => (b ? `(${hay} like $${a} or regexp_replace(${hay}, '[^a-z0-9]', '', 'g') like $${b})` : `${hay} like $${a}`);
    return build(m);
  });
}

export async function listInvoices(data: any): Promise<any> {
    await requireStaff();
    const db = await sql();
    const where: string[] = [];
    const params: unknown[] = [];
    if (data.source) {
      params.push(data.source);
      where.push(`source = $${params.length}`);
    }
    if (data.status) {
      params.push(data.status);
      where.push(`status_bayar = $${params.length}`);
    }
    if (data.start) {
      params.push(data.start);
      where.push(`tanggal >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`);
    }
    if (data.end) {
      params.push(data.end);
      where.push(`tanggal < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
    }
    if (data.q) {
      where.push(...tokenClauses(String(data.q), params, (m) =>
        `(${m(`lower(concat_ws(' ', nomor, tujuan, kasir, keterangan))`)} or exists (select 1 from invoice_lines lq left join products pq on pq.id = lq.product_id where lq.invoice_id = invoices.id and ${m(`lower(concat_ws(' ', pq.nama, pq.part_number, pq.part_numbers_alt, pq.merek, pq.kode_pajak, lq.custom_item, lq.merek, lq.part_numbers_alt, lq.catatan))`)}))`));
    }
    if (data.tujuan) {
      params.push(String(data.tujuan).trim().toLowerCase());
      where.push(`lower(tujuan) = $${params.length}`);
    }
    // "ya" = hanya faktur penjualan; "bisa" = nota manual yang boleh dijadikan faktur.
    if (data.faktur === "ya") where.push(`source = 'Manual' and ppn_mode is not null`);
    if (data.faktur === "bisa") where.push(`source = 'Manual' and ppn_mode is null
      and not (metode_bayar = 'Bon' and status_bayar <> 'Bon')
      and exists (select 1 from invoice_lines f where f.invoice_id = invoices.id and f.jenis = 'KELUAR')
      and not exists (select 1 from invoice_lines f where f.invoice_id = invoices.id and f.jenis <> 'KELUAR')`);
    if (data.jenis === "MASUK" || data.jenis === "KELUAR") {
      params.push(data.jenis);
      where.push(`exists (select 1 from invoice_lines l where l.invoice_id = invoices.id and l.jenis = $${params.length})`);
    }
    const clause = where.length ? `where ${where.join(" and ")}` : "";
    const [countRow] = await db.query<{ n: number }>(`select count(*)::int as n from invoices ${clause}`, params);
    const perPage = data.all ? 100000 : 12;
    // Jumlah barang + daftar 8 barang pertama (nama, merek, part number, Alt, kode pajak) per nota (untuk kartu "Per Nota"); dilewati untuk ekspor penuh supaya tetap ringan.
    const extra = data.all
      ? ""
      : `, (select count(*)::int from invoice_lines ln where ln.invoice_id = invoices.id) as jumlah_baris,
         (select coalesce(json_agg(json_build_object('nama', nm, 'merek', mk, 'pn', pn, 'alt', alt, 'kp', kp, 'qty', qty, 'satuan', sat, 'jenis', jn, 'catatan', ct) order by lid), '[]'::json) from (
            select l2.id as lid,
                   coalesce(nullif(l2.custom_item, ''), p2.nama, 'Barang') as nm,
                   coalesce(nullif(l2.merek, ''), p2.merek, '') as mk,
                   coalesce(p2.part_number, '') as pn,
                   coalesce(nullif(l2.part_numbers_alt, ''), p2.part_numbers_alt, '') as alt,
                   coalesce(p2.kode_pajak, '') as kp,
                   l2.jumlah as qty, l2.satuan as sat, l2.jenis as jn,
                   coalesce(l2.catatan, '') as ct
            from invoice_lines l2 left join products p2 on p2.id = l2.product_id
            where l2.invoice_id = invoices.id order by l2.id limit 8
         ) ring) as daftar_barang`;
    const rows = await db.query(
      `select invoices.*${data.faktur === "ya" ? ", shop_faktur_dari_transaksi(invoices.nomor) as dari_transaksi" : ""}${extra} from invoices ${clause} order by id desc limit ${perPage} offset ${(data.page - 1) * perPage}`,
      params,
    );
    return { total: Number(countRow?.n ?? 0), page: data.page, perPage, items: rows };
  }



export async function listHistoryLines(data: any) {
  await requireStaff();
  const db = await sql();
  const where = ["true"];
  const params: unknown[] = [];
  if (data.q) {
    where.push(...tokenClauses(String(data.q), params, (m) =>
      m(`lower(concat_ws(' ', i.nomor, i.tujuan, i.kasir, i.keterangan, p.nama, p.part_number, p.part_numbers_alt, p.merek, p.kode_pajak, l.custom_item, l.merek, l.part_numbers_alt, l.catatan))`)));
  }
  if (data.tujuan) {
    params.push(String(data.tujuan).trim().toLowerCase());
    where.push(`lower(i.tujuan) = $${params.length}`);
  }
  if (data.source) {
    params.push(data.source);
    where.push(`i.source = $${params.length}`);
  }
  if (data.status) {
    params.push(data.status);
    where.push(`i.status_bayar = $${params.length}`);
  }
  if (data.jenis === "MASUK" || data.jenis === "KELUAR") {
    params.push(data.jenis);
    where.push(`l.jenis = $${params.length}`);
  }
  if (data.start) {
    params.push(data.start);
    where.push(`i.tanggal >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`);
  }
  if (data.end) {
    params.push(data.end);
    where.push(`i.tanggal < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
  }
  const rows = await db.query<Record<string, unknown>>(
    `select i.tanggal, i.nomor, i.source, i.metode_bayar, i.status_bayar, i.tujuan, i.kasir, i.diskon, i.keterangan, i.ppn_mode, i.ppn_rp, l.jenis, l.jumlah, l.satuan, l.harga_satuan,
            coalesce(l.catatan, '') as catatan,
            coalesce(nullif(l.custom_item, ''), p.nama, 'Barang') as nama,
            coalesce(p.part_number, '') as part_number,
            coalesce(nullif(l.part_numbers_alt, ''), p.part_numbers_alt, '') as pn_alt,
            coalesce(nullif(l.merek, ''), p.merek, '') as merek,
            coalesce(p.kode_pajak, '') as kode_pajak
     from invoice_lines l
     join invoices i on i.id = l.invoice_id
     left join products p on p.id = l.product_id
     where ${where.join(" and ")}
     order by i.tanggal desc, l.id
     limit 5000`,
    params,
  );
  return rows.map((row) => ({
    tanggal: row.tanggal ? new Date(String(row.tanggal)).toISOString() : "",
    nomor: String(row.nomor ?? ""),
    source: String(row.source ?? ""),
    metode_bayar: String(row.metode_bayar ?? ""),
    status_bayar: String(row.status_bayar ?? ""),
    ppn_mode: String(row.ppn_mode ?? ""),
    ppn_rp: Number(row.ppn_rp ?? 0),
    jenis: String(row.jenis ?? ""),
    jumlah: Number(row.jumlah ?? 0),
    satuan: String(row.satuan ?? ""),
    harga_satuan: Number(row.harga_satuan ?? 0),
    nama: String(row.nama ?? ""),
    part_number: String(row.part_number ?? ""),
    pn_alt: String(row.pn_alt ?? ""),
    merek: String(row.merek ?? ""),
    kode_pajak: String(row.kode_pajak ?? ""),
    tujuan: String(row.tujuan ?? ""),
    kasir: String(row.kasir ?? ""),
    diskon: Number(row.diskon ?? 0),
    keterangan: String(row.keterangan ?? ""),
    catatan: String(row.catatan ?? ""),
  }));
}

export async function listHistoryItems(data: any) {
  await requireStaff();
  const db = await sql();
  const where: string[] = ["true"];
  const params: unknown[] = [];
  if (data.q) {
    where.push(...tokenClauses(String(data.q), params, (m) =>
      m(`lower(concat_ws(' ', nomor, tujuan, kasir, keterangan, nama, part_number, pn_alt, merek, kode_pajak, catatan))`)));
  }
  if (data.source) {
    params.push(data.source);
    where.push(`source = $${params.length}`);
  }
  if (data.status) {
    params.push(data.status);
    where.push(`status_bayar = $${params.length}`);
  }
  if (data.jenis === "MASUK" || data.jenis === "KELUAR") {
    params.push(data.jenis);
    where.push(`jenis = $${params.length}`);
  }
  if (data.tujuan) {
    params.push(String(data.tujuan).trim().toLowerCase());
    where.push(`lower(tujuan) = $${params.length}`);
  }
  if (data.start) {
    params.push(data.start);
    where.push(`tanggal >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`);
  }
  if (data.end) {
    params.push(data.end);
    where.push(`tanggal < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
  }
  const base = `with all_lines as (
      select i.tanggal, l.id::bigint as line_id, i.id::bigint as inv_id, i.nomor::text as nomor, i.source::text as source, l.jenis::text as jenis,
             coalesce(nullif(l.custom_item, ''), p.nama, 'Barang')::text as nama,
             coalesce(p.part_number, '')::text as part_number,
             coalesce(nullif(l.part_numbers_alt, ''), p.part_numbers_alt, '')::text as pn_alt,
             coalesce(nullif(l.merek, ''), p.merek, '')::text as merek,
             coalesce(p.kode_pajak, '')::text as kode_pajak,
             l.jumlah::int as jumlah, l.satuan::text as satuan, l.harga_satuan::bigint as harga_satuan,
             i.tujuan::text as tujuan, i.kasir::text as kasir, i.keterangan::text as keterangan,
             i.status_bayar::text as status_bayar, i.metode_bayar::text as metode_bayar,
             coalesce(l.catatan, '')::text as catatan
      from invoice_lines l
      join invoices i on i.id = l.invoice_id
      left join products p on p.id = l.product_id
      union all
      select r.received_at, l.id::bigint, r.id::bigint, r.invoice_no::text, 'Pemasok'::text, 'MASUK'::text,
             pr.nama::text, coalesce(pr.part_number, '')::text, coalesce(pr.part_numbers_alt, '')::text,
             coalesce(pr.merek, '')::text, coalesce(pr.kode_pajak, '')::text,
             l.qty::int, l.satuan::text, l.harga_beli::bigint,
             pt.nama::text, r.created_by::text, r.notes::text, ''::text, ''::text, ''::text
      from supplier_receipt_lines l
      join supplier_receipts r on r.id = l.receipt_id
      join partners pt on pt.id = r.supplier_id
      join products pr on pr.id = l.product_id
    )`;
  const clause = where.join(" and ");
  const [countRow] = await db.query<{ n: number }>(`${base} select count(*)::int as n from all_lines where ${clause}`, params);
  const perPage = data.all ? 5000 : 30;
  const page = Math.max(1, Number(data.page ?? 1) || 1);
  const offset = data.all ? 0 : (page - 1) * perPage;
  const rows = await db.query<Record<string, unknown>>(
    `${base} select * from all_lines where ${clause} order by tanggal desc, inv_id desc, line_id asc limit ${perPage} offset ${offset}`,
    params,
  );
  return {
    total: Number(countRow?.n ?? 0),
    page,
    perPage,
    items: rows.map((row) => ({
      tanggal: row.tanggal ? new Date(String(row.tanggal)).toISOString() : "",
      line_id: Number(row.line_id ?? 0),
      nomor: String(row.nomor ?? ""),
      source: String(row.source ?? ""),
      jenis: String(row.jenis ?? ""),
      nama: String(row.nama ?? ""),
      part_number: String(row.part_number ?? ""),
      pn_alt: String(row.pn_alt ?? ""),
      merek: String(row.merek ?? ""),
      kode_pajak: String(row.kode_pajak ?? ""),
      jumlah: Number(row.jumlah ?? 0),
      satuan: String(row.satuan ?? ""),
      harga_satuan: Number(row.harga_satuan ?? 0),
      tujuan: String(row.tujuan ?? ""),
      status_bayar: String(row.status_bayar ?? ""),
      metode_bayar: String(row.metode_bayar ?? ""),
      keterangan: String(row.keterangan ?? ""),
      catatan: String(row.catatan ?? ""),
    })),
  };
}

/**
 * Filter kategori + merek (daftar nama, boleh lebih dari satu). "Tanpa Merek" = kolom merek kosong.
 * katCol / merekCol = ekspresi kolom SQL, mis. "p.kategori" / "p.merek". Mengembalikan klausa where; parameter ditambahkan ke params.
 */
function katMerekSql(
  data: { kategori?: unknown; merek?: unknown } | undefined,
  params: unknown[],
  katCol: string,
  merekCol: string,
  opts: { skipKategori?: boolean; skipMerek?: boolean } = {},
): string[] {
  const out: string[] = [];
  const norm = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : v ? [String(v).trim().toLowerCase()] : []);
  const kats = norm(data?.kategori);
  if (kats.length && !opts.skipKategori) {
    params.push(kats);
    out.push(`lower(btrim(coalesce(${katCol}, ''))) = any($${params.length}::text[])`);
  }
  const mereks = norm(data?.merek);
  if (mereks.length && !opts.skipMerek) {
    const named = mereks.filter((v) => v !== "tanpa merek");
    const ors: string[] = [];
    if (named.length) {
      params.push(named);
      ors.push(`lower(btrim(coalesce(${merekCol}, ''))) = any($${params.length}::text[])`);
    }
    if (mereks.includes("tanpa merek")) ors.push(`btrim(coalesce(${merekCol}, '')) = ''`);
    out.push(`(${ors.join(" or ")})`);
  }
  return out;
}

export async function listSalesNotes(data: any) {
  await requireStaff();
  const db = await sql();
  const src = data.source === "Manual" ? ["Manual"] : data.source === "Semua" ? ["Kasir", "Manual"] : ["Kasir"];
  const params: unknown[] = [src];
  const where = [`i.source = any($1::text[])`];
  if (data.start) {
    params.push(data.start);
    where.push(`i.tanggal >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`);
  }
  if (data.end) {
    params.push(data.end);
    where.push(`i.tanggal < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
  }
  if (data.q) {
    const kataSql = kataClause(data.q, params, (n) => `(i.nomor ilike $${n} or i.tujuan ilike $${n} or i.kasir ilike $${n} or exists (select 1 from invoice_lines lq left join products pq on pq.id = lq.product_id where lq.invoice_id = i.id and (coalesce(nullif(lq.custom_item, ''), pq.nama, '') ilike $${n} or coalesce(pq.part_number, '') ilike $${n})))`);
    if (kataSql) where.push(kataSql);
  }
  // Filter kategori/merek: hanya nota yang memuat barang dengan kategori/merek itu (isi nota tetap ditampilkan utuh).
  const fProd = katMerekSql(data, params, "pf.kategori", "pf.merek");
  if (fProd.length) {
    where.push(`exists (select 1 from invoice_lines lf left join products pf on pf.id = lf.product_id where lf.invoice_id = i.id and ${fProd.join(" and ")})`);
  }
  const notes = await db.query<Record<string, unknown>>(
    `select i.id, i.nomor, i.tanggal, i.source, i.kasir, i.tujuan, i.metode_bayar, i.status_bayar, i.total, i.diskon
     from invoices i where ${where.join(" and ")} order by i.tanggal asc, i.id asc limit 2000`,
    params,
  );
  const ids = notes.map((n) => Number(n.id));
  const lines = ids.length
    ? await db.query<Record<string, unknown>>(
        `select l.invoice_id, l.jenis, l.jumlah, l.satuan, l.harga_satuan,
                coalesce(nullif(l.custom_item, ''), p.nama, 'Barang') as nama,
                coalesce(p.part_number, '') as part_number,
                coalesce(nullif(l.part_numbers_alt, ''), p.part_numbers_alt, '') as pn_alt,
                coalesce(nullif(l.merek, ''), p.merek, '') as merek,
                coalesce(p.kode_pajak, '') as kode_pajak
         from invoice_lines l left join products p on p.id = l.product_id
         where l.invoice_id = any($1::bigint[]) order by l.id`,
        [ids],
      )
    : [];
  const byInv = new Map<number, Array<Record<string, unknown>>>();
  for (const l of lines) {
    const key = Number(l.invoice_id);
    byInv.set(key, [...(byInv.get(key) ?? []), { jenis: String(l.jenis ?? ""), jumlah: Number(l.jumlah ?? 0), satuan: String(l.satuan ?? ""), harga_satuan: Number(l.harga_satuan ?? 0), nama: String(l.nama ?? ""), part_number: String(l.part_number ?? ""), pn_alt: String(l.pn_alt ?? ""), merek: String(l.merek ?? ""), kode_pajak: String(l.kode_pajak ?? "") }]);
  }
  return notes.map((n) => ({
    nomor: String(n.nomor ?? ""),
    tanggal: n.tanggal ? new Date(String(n.tanggal)).toISOString() : "",
    source: String(n.source ?? ""),
    kasir: String(n.kasir ?? ""),
    tujuan: String(n.tujuan ?? ""),
    metode_bayar: String(n.metode_bayar ?? ""),
    status_bayar: String(n.status_bayar ?? ""),
    total: Number(n.total ?? 0),
    diskon: Number(n.diskon ?? 0),
    lines: byInv.get(Number(n.id)) ?? [],
  }));
}

export async function listSoldItems(data: any) {
  await requireStaff();
  const db = await sql();
  const where = [`l.jenis = 'KELUAR'`];
  const params: unknown[] = [];
  const src = data.source === "Manual" ? ["Manual"] : data.source === "Semua" ? ["Kasir", "Manual"] : ["Kasir"];
  params.push(src);
  where.push(`i.source = any($${params.length}::text[])`);
  if (data.start) {
    params.push(data.start);
    where.push(`i.tanggal >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`);
  }
  if (data.end) {
    params.push(data.end);
    where.push(`i.tanggal < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
  }
  if (data.q) {
    const kataSql = kataClause(data.q, params, (n) => `(coalesce(nullif(l.custom_item, ''), p.nama, '') ilike $${n} or coalesce(p.part_number, '') ilike $${n} or coalesce(p.kode_pajak, '') ilike $${n})`);
    if (kataSql) where.push(kataSql);
  }
  // Pilihan kategori/merek di dropdown = yang ada di penjualan periode ini (mengikuti kata cari). Merek juga mengikuti kategori terpilih.
  const whereA = [...where];
  const paramsA = [...params];
  where.push(...katMerekSql(data, params, "p.kategori", "p.merek", { skipMerek: true }));
  const whereB = [...where];
  const paramsB = [...params];
  where.push(...katMerekSql(data, params, "p.kategori", "p.merek", { skipKategori: true }));
  const clause = where.join(" and ");
  const fromBase = `from invoice_lines l join invoices i on i.id = l.invoice_id left join products p on p.id = l.product_id`;
  const from = `${fromBase} where ${clause}`;
  const catRows = await db.query<{ kategori: string }>(
    `select distinct btrim(p.kategori) as kategori ${fromBase} where ${whereA.join(" and ")} and btrim(coalesce(p.kategori, '')) <> '' order by 1`,
    paramsA,
  );
  const merekRows = await db.query<{ merek: string }>(
    `select merek from (select distinct btrim(p.merek) as merek ${fromBase} where ${whereB.join(" and ")} and btrim(coalesce(p.merek, '')) <> '') m order by lower(merek)`,
    paramsB,
  );
  const [tanpaMerek] = await db.query<{ n: number }>(
    `select count(*)::int as n ${fromBase} where ${whereB.join(" and ")} and btrim(coalesce(p.merek, '')) = ''`,
    paramsB,
  );
  const items = await db.query<Record<string, unknown>>(
    `select coalesce(nullif(l.custom_item, ''), p.nama, 'Barang') as nama,
            coalesce(p.part_number, '') as part_number,
            coalesce(p.kode_pajak, '') as kode_pajak,
            coalesce(p.satuan, max(l.satuan)) as satuan,
            sum(coalesce(nullif(l.jumlah_dasar, 0), l.jumlah))::bigint as qty,
            sum(l.harga_satuan * l.jumlah)::bigint as nilai,
            count(distinct i.id)::int as nota
     ${from}
     group by l.product_id, coalesce(nullif(l.custom_item, ''), p.nama, 'Barang'), p.part_number, p.kode_pajak, p.satuan
     order by qty desc, nama
     limit 5000`,
    params,
  );
  const days = await db.query<Record<string, unknown>>(
    `select to_char((i.tanggal at time zone 'UTC') + interval '8 hours', 'YYYY-MM-DD') as hari,
            count(distinct i.id)::int as nota,
            sum(coalesce(nullif(l.jumlah_dasar, 0), l.jumlah))::bigint as qty,
            sum(l.harga_satuan * l.jumlah)::bigint as nilai
     ${from}
     group by 1
     order by 1 desc`,
    params,
  );
  const map = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "string" || v == null ? (v ?? "") : Number(v)]));
  const dateWhere: string[] = [`source = 'Kasir'`];
  const dateParams: unknown[] = [];
  if (data.start) {
    dateParams.push(data.start);
    dateWhere.push(`tanggal >= ($${dateParams.length}::date::timestamp at time zone 'Asia/Makassar')`);
  }
  if (data.end) {
    dateParams.push(data.end);
    dateWhere.push(`tanggal < (($${dateParams.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
  }
  const [sum] = await db.query<Record<string, unknown>>(
    `select count(*)::int as nota,
            coalesce(sum(total), 0)::bigint as omzet,
            coalesce(sum(diskon), 0)::bigint as diskon,
            coalesce(sum(case when status_bayar = 'Lunas' and metode_bayar = 'Tunai' then total else 0 end), 0)::bigint as tunai,
            coalesce(sum(case
              when status_bayar = 'Lunas' and metode_bayar = 'Transfer' then total
              when status_bayar = 'Lunas' and metode_bayar = 'Split' then transfer_amount
              else 0 end), 0)::bigint as transfer,
            coalesce(sum(case when status_bayar = 'Bon' then total else 0 end), 0)::bigint as bon
     from invoices where ${dateWhere.join(" and ")}`,
    dateParams,
  );
  // Ringkasan Transaksi Manual pada periode yang sama: tampil walau filter sumber = Kasir.
  const manualWhere = dateWhere.map((c, i) => (i === 0 ? `source = 'Manual'` : c));
  const [man] = await db.query<Record<string, unknown>>(
    `select count(*)::int as manual_nota,
            coalesce(sum(total), 0)::bigint as manual_total,
            coalesce(sum(case when status_bayar = 'Bon' then total else 0 end), 0)::bigint as manual_bon
     from invoices where ${manualWhere.join(" and ")}`,
    dateParams,
  );
  return {
    items: items.map(map),
    days: days.map(map),
    summary: { ...map(sum ?? {}), ...map(man ?? {}) },
    categories: catRows.map((r) => String(r.kategori)),
    mereks: merekRows.map((r) => String(r.merek)),
    adaTanpaMerek: Number(tanpaMerek?.n ?? 0) > 0,
  };
}

export async function listBon(data: any): Promise<any> {
    await requireStaff();
    const db = await sql();
    const where = [`((source = 'Kasir' and keterangan in ('Bon (Hutang)', 'Bon (Lunas)')) or (source = 'Manual' and metode_bayar = 'Bon'))`];
    const params: unknown[] = [];
    if (data.status === "Bon" || data.status === "Lunas") {
      params.push(data.status);
      where.push(`status_bayar = $${params.length}`);
    }
    if (data.customer) {
      params.push(`%${data.customer}%`);
      where.push(`tujuan ilike $${params.length}`);
    }
    if (data.start) {
      params.push(data.start);
      where.push(`tanggal >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`);
    }
    if (data.end) {
      params.push(data.end);
      where.push(`tanggal < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
    }
    const rows = await db.query(
      `select i.*,
         coalesce((
           select json_agg(json_build_object(
             'nama', coalesce(nullif(l.custom_item, ''), p.nama, 'Barang'),
             'kode_pajak', coalesce(p.kode_pajak, ''),
             'part_number', coalesce(p.part_number, ''),
             'pn_alt', coalesce(nullif(l.part_numbers_alt, ''), p.part_numbers_alt, ''),
             'merek', coalesce(nullif(l.merek, ''), p.merek, ''),
             'qty', l.jumlah,
             'satuan', l.satuan,
             'harga', l.harga_satuan
           ) order by l.id)
           from invoice_lines l
           left join products p on p.id = l.product_id
           where l.invoice_id = i.id
         ), '[]'::json) as items
       from invoices i
       where ${where.join(" and ")}
       order by i.tanggal desc, i.id desc
       limit 5000`,
      params,
    );
    return rows;
  }



export async function listTax(data: any): Promise<any> {
    await requireStaff();
    const db = await sql();
    const where = [`jumlah > 0`];
    const params: unknown[] = [];
    if (data.start) {
      params.push(data.start);
      where.push(`tanggal >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`);
    }
    if (data.end) {
      params.push(data.end);
      where.push(`tanggal < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
    }
    if (data.jenis === "Tunai") where.push(`status_bayar = 'Lunas'`);
    if (data.jenis === "Bon") where.push(`status_bayar = 'Bon'`);
    if (data.kategori && data.kategori !== "Lainnya") {
      params.push(`%${data.kategori}%`);
      where.push(`kategori ilike $${params.length}`);
    }
    if (data.kategori === "Lainnya") {
      // "Lainnya" = semua kategori yang tidak cocok dengan jenis pajak aktif lain (termasuk jenis yang ditambah sendiri).
      where.push(
        `not exists (select 1 from master_pajak mp where mp.aktif and lower(btrim(mp.jenis)) <> 'lainnya' and btrim(mp.jenis) <> '' and lower(coalesce(tax_lines.kategori, '')) like '%' || lower(btrim(mp.jenis)) || '%')`,
      );
    }
    const rows = await db.query(
      `select *, (select coalesce(nullif(il.part_numbers_alt, ''), pr.part_numbers_alt, '') from invoice_lines il left join products pr on pr.id = il.product_id where il.id = tax_lines.line_id) as pn_alt
       from tax_lines where ${where.join(" and ")} order by tanggal desc limit 5000`,
      params,
    );
    return rows;
  }



export async function shiftLedger(data: any): Promise<any> {
    await requireStaff();
    const db = await sql();
    if (data.shiftId) {
      const [shiftRow] = await db.query(`select * from shifts where id = $1`, [data.shiftId]);
      if (!shiftRow) return { drawer: 0, invoices: [], moves: [], returs: [], shift: null };
      const shift = mapShift(shiftRow as Record<string, unknown>);
      const [drawer] = await db.query<{ n: number }>(`select shift_drawer($1)::bigint as n`, [shift.id]);
      const invoices = await db.query(
        `select * from invoices where shift_id = $1 and source = 'Kasir' order by tanggal desc`,
        [shift.id],
      );
      const moves = await db.query(
        `select * from cash_moves
         where shift_id = $1
            or (shift_id is null and kasir = $2 and tanggal >= $3 and tanggal <= coalesce($4::timestamptz, now()))
         order by tanggal desc`,
        [shift.id, shift.cashierName, shift.start, shift.end],
      );
      const returs = await lengkapiRetur(await db.query(`select * from returs where shift_id = $1 order by tanggal desc`, [shift.id]));
      return { drawer: Number(drawer?.n ?? 0), invoices, moves, returs, shift };
    }
    const params: unknown[] = [];
    let filter = "true";
    if (data.start) {
      params.push(data.start);
      filter += ` and tanggal >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`;
    }
    if (data.end) {
      params.push(data.end);
      filter += ` and tanggal < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`;
    }
    const invoices = await db.query(`select * from invoices where source = 'Kasir' and ${filter} order by tanggal desc limit 5000`, params);
    const moves = await db.query(`select * from cash_moves where ${filter} order by tanggal desc limit 5000`, params);
    const returs = await lengkapiRetur(await db.query(`select * from returs where ${filter} order by tanggal desc limit 5000`, params));
    return { drawer: null, invoices, moves, returs, shift: null };
  }



export async function listAudit(data: any): Promise<any> {
    const me = await requireStaff();
    if (me.role === "Kasir") throw new Error("Kasir tidak dapat membuka jejak aktivitas.");
    const db = await sql();
    const params: unknown[] = [];
    const conds: string[] = [];
    if (data.q) {
      params.push(`%${data.q}%`);
      conds.push(`(action ilike $${params.length} or username ilike $${params.length} or name ilike $${params.length})`);
    }
    if (data.noLogin) conds.push(`action !~ '^(Admin|Owner|Kasir|Staf) masuk$'`);
    const where = conds.length ? conds.join(" and ") : "true";
    return db.query(
      `select a.*, d.id as trash_id, d.kind as trash_kind, d.restored_at as trash_restored_at
       from audit_log a
       left join deleted_records d on d.audit_id = a.id
       where ${where}
       order by a.ts desc limit 1000`,
      params,
    );
  }



export async function listStaff() {
  const me = await requireStaff();
  assertManageStaff(me);
  const db = await sql();
  const rows = await db.query<Staff & { password_hash: string; can_manage_staff: boolean; can_gudang: boolean; block_note: string; block_estimate: string; block_photo: string; block_style: string }>(
    `select username, role, name, shift, status, photo, password_hash, can_manage_staff, can_gudang, coalesce(block_note, '') as block_note, coalesce(block_estimate, '') as block_estimate, block_photo, block_style from staff order by username`,
  );
  return rows.map((row) => ({
    username: row.username,
    role: row.role,
    name: row.name,
    shift: row.shift,
    status: row.status,
    photo: String(row.photo ?? ""),
    mustChange: stillDefault(row.username, String(row.password_hash ?? "")),
    canManageStaff: row.role === "Admin" && Boolean(row.can_manage_staff),
    canGudang: gudangAllowed(row.role, row.can_gudang),
    blockNote: String(row.block_note ?? ""),
    blockEstimate: String(row.block_estimate ?? ""),
    blockPhoto: String(row.block_photo ?? ""),
    blockStyle: String(row.block_style ?? ""),
  }));
}



/** Lihat password sebuah akun. Hanya Admin 1; setiap pelihatan tercatat di Riwayat Aktivitas. */
export async function revealPassword(data: any) {
  const me = await requireStaff();
  assertManageStaff(me);
  const db = await sql();
  const [row] = await db.query<{ username: string; password_hash: string; password_enc: string }>(
    `select username, password_hash, coalesce(password_enc, '') as password_enc from staff where username = $1`,
    [String(data.username ?? "")],
  );
  if (!row) throw new Error("Akun tidak ditemukan.");
  let password = row.password_enc ? decryptPassword(row.password_enc) : null;
  if (!password && stillDefault(row.username, String(row.password_hash ?? ""))) password = defaultPasswords[row.username] ?? null;
  await audit(me, `Lihat password akun ${row.username}`);
  return { password };
}

export async function saveStaff(data: any) {
    const me = await requireStaff();
    assertManageStaff(me);
    const username = data.username.trim().toLowerCase();
    if (!username || !data.name?.trim()) throw new Error("Username dan nama wajib diisi.");
    const status = data.status === "Nonaktif" ? "Nonaktif" : "Aktif";
    if (username === me.username && status === "Nonaktif") {
      throw new Error("Akun yang sedang digunakan tidak dapat dinonaktifkan.");
    }
    const blockPhoto = status === "Nonaktif" ? cleanBlockPhoto(data.blockPhoto) : "";
    const role: Role = data.role === "Owner" || data.role === "Admin" || data.role === "Staf" ? data.role : "Kasir";
    const blockNote = status === "Nonaktif" ? String(data.blockNote ?? "").trim().slice(0, 300) : "";
    const blockEstimate = status === "Nonaktif" ? String(data.blockEstimate ?? "").trim().slice(0, 120) : "";
    // Izin kelola akun hanya berlaku untuk role Admin.
    const canManage = role === "Admin" && Boolean(data.canManageStaff);
    // Izin Stok Gudang dipilih Admin untuk akun Kasir atau Staf (Admin selalu boleh).
    const canGudang = (role === "Kasir" || role === "Staf") && Boolean(data.canGudang);
    const db = await sql();
    const existing = await db.query<{ role: string; status: string; can_manage_staff: boolean }>(`select role, status, can_manage_staff from staff where username = $1`, [username]);
    if (existing.length && existing[0].role === "Owner" && (role !== "Owner" || status !== "Aktif")) {
      const [left] = await db.query<{ n: number }>(
        `select count(*)::int as n from staff where role = 'Owner' and status = 'Aktif' and username <> $1`,
        [username],
      );
      if (Number(left?.n ?? 0) === 0) throw new Error("Harus tetap ada satu akun Owner yang aktif.");
    }
    // Jangan sampai tidak ada lagi akun yang boleh mengatur akun.
    const wasManager = existing.length > 0 && existing[0].role === "Admin" && Boolean(existing[0].can_manage_staff) && existing[0].status === "Aktif";
    const stillManager = canManage && status === "Aktif";
    if (wasManager && !stillManager) {
      const [left] = await db.query<{ n: number }>(
        `select count(*)::int as n from staff where role = 'Admin' and can_manage_staff and status = 'Aktif' and username <> $1`,
        [username],
      );
      if (Number(left?.n ?? 0) === 0) throw new Error("Harus tetap ada satu Admin aktif yang boleh mengatur akun.");
    }
    const photo = cleanPhoto(data.photo);
    const shift = role === "Kasir" ? String(data.shift ?? "") : "";
    if (existing.length) {
      if (data.password) {
        await db.query(
          `update staff set name=$2, role=$3, shift=$4, status=$5, password_hash=$6, photo=$7, can_manage_staff=$8, password_enc=$9, can_gudang=$10, block_note=$11, block_estimate=$12 where username=$1`,
          [username, data.name.trim(), role, shift, status, hashPassword(data.password), photo, canManage, encryptPassword(String(data.password)), canGudang, blockNote, blockEstimate],
        );
      } else {
        await db.query(`update staff set name=$2, role=$3, shift=$4, status=$5, photo=$6, can_manage_staff=$7, can_gudang=$8, block_note=$9, block_estimate=$10 where username=$1`, [
          username,
          data.name.trim(),
          role,
          shift,
          status,
          photo,
          canManage,
          canGudang,
          blockNote,
          blockEstimate,
        ]);
      }
    } else {
      if (!data.password) throw new Error("Password wajib untuk akun baru.");
      await db.query(
        `insert into staff (username, password_hash, role, name, shift, status, photo, can_manage_staff, password_enc, can_gudang) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [username, hashPassword(data.password), role, data.name.trim(), shift, status, photo, canManage, encryptPassword(String(data.password)), canGudang],
      );
    }
    await db.query(`update staff set block_photo = $2, block_style = $3 where username = $1`, [username, blockPhoto, status === "Nonaktif" && (data.blockStyle === "kode" || data.blockStyle === "terminal" || data.blockStyle === "glitch") ? String(data.blockStyle) : ""]);
    await audit(me, `Simpan akun ${username}`);
    if (existing.length && existing[0].status !== status) {
      await audit(me, status === "Nonaktif" ? `Hentikan akses akun ${username}${blockNote ? ` — catatan: ${blockNote}` : ""}${blockEstimate ? ` — perkiraan: ${blockEstimate}` : ""}` : `Aktifkan kembali akses akun ${username}`);
    }
    return { ok: true };
  }

/** Hentikan / pulihkan akses satu akun dengan cepat. Hanya Admin 1. Sesi akun yang dihentikan sengaja tidak dihapus supaya kotak keterangan tampil di layarnya. */
export async function setAccessMany(data: any) {
  const me = await requireStaff();
  assertManageStaff(me);
  const blocked = Boolean(data.blocked);
  const note = blocked ? String(data.note ?? "").trim().slice(0, 300) : "";
  const estimate = blocked ? String(data.estimate ?? "").trim().slice(0, 120) : "";
  const photo = blocked ? cleanBlockPhoto(data.photo) : "";
  const style = blocked && (data.style === "kode" || data.style === "terminal" || data.style === "glitch") ? String(data.style) : "";
  const wanted: string[] = Array.from(new Set((Array.isArray(data.usernames) ? data.usernames : []).map((u: unknown) => String(u ?? "").trim().toLowerCase()).filter(Boolean)));
  if (!wanted.length) throw new Error("Pilih minimal satu akun.");
  const db = await sql();
  const rows = await db.query<{ username: string; role: string; status: string }>(`select username, role, status from staff where username = any($1::text[])`, [wanted]);
  // Hanya akunmu sendiri yang tidak ikut dihentikan (supaya kamu tidak terkunci); Owner dan akun lain ikut diproses.
  const targets = rows.filter((r) => (blocked ? r.username !== me.username : true));
  if (!targets.length) throw new Error("Tidak ada akun yang bisa diproses. Akunmu sendiri tidak bisa dihentikan.");
  const names = targets.map((r) => r.username);
  await db.query(`update staff set status = $2, block_note = $3, block_estimate = $4, block_photo = $5, block_style = $6 where username = any($1::text[])`, [names, blocked ? "Nonaktif" : "Aktif", note, estimate, photo, style]);
  await audit(me, blocked ? `Hentikan akses ${names.length} akun (${names.join(", ")})${note ? ` — catatan: ${note}` : ""}${estimate ? ` — perkiraan: ${estimate}` : ""}` : `Aktifkan kembali akses ${names.length} akun (${names.join(", ")})`);
  return { ok: true, count: names.length, skipped: wanted.length - names.length };
}

export async function setAccess(data: any) {
  const me = await requireStaff();
  assertManageStaff(me);
  const username = String(data.username ?? "").trim().toLowerCase();
  const blocked = Boolean(data.blocked);
  const note = blocked ? String(data.note ?? "").trim().slice(0, 300) : "";
  const estimate = blocked ? String(data.estimate ?? "").trim().slice(0, 120) : "";
  const photo = blocked ? cleanBlockPhoto(data.photo) : "";
  const style = blocked && (data.style === "kode" || data.style === "terminal" || data.style === "glitch") ? String(data.style) : "";
  if (blocked && username === me.username) throw new Error("Akun yang sedang digunakan tidak dapat dihentikan.");
  const db = await sql();
  const [target] = await db.query<{ role: string; name: string; status: string }>(`select role, name, status from staff where username = $1`, [username]);
  if (!target) throw new Error("Akun tidak ditemukan.");
  await db.query(`update staff set status = $2, block_note = $3, block_estimate = $4, block_photo = $5, block_style = $6 where username = $1`, [username, blocked ? "Nonaktif" : "Aktif", note, estimate, photo, style]);
  await audit(me, blocked ? `Hentikan akses akun ${username}${note ? ` — catatan: ${note}` : ""}` : `Aktifkan kembali akses akun ${username}`);
  return { ok: true };
}



export async function updateOwnProfile(data: any) {
  // Staf, Admin (semua), dan Owner boleh mengganti nama dan foto akunnya sendiri. Password tetap hanya lewat Admin 1.
  const me = await requireStaffAny();
  if (me.role === "Kasir") throw new Error("Akun Kasir tidak dapat mengubah nama atau foto sendiri. Minta Admin 1.");
  const name = String(data.name ?? "").trim();
  if (!name) throw new Error("Nama wajib diisi.");
  const photo = cleanPhoto(data.photo);
  const db = await sql();
  await db.query(`update staff set name = $2, photo = $3 where username = $1`, [me.username, name, photo]);
  await audit(me, "Ubah nama atau foto akun sendiri");
  return { ok: true };
}

export async function changeOwnPassword(data: any) {
    // Hanya Admin 1 (Admin yang dicentang kelola akun) yang boleh mengubah password. Akun lain minta ke Admin 1.
    const me = await requireStaff();
    assertManageStaff(me);
    const current = String(data?.current ?? "");
    const next = String(data?.next ?? "");
    if (!current) throw new Error("Isi password saat ini.");
    if (next.length < 4) throw new Error("Password baru minimal 4 karakter.");
    if (next === current) throw new Error("Password baru harus berbeda dari password saat ini.");
    const db = await sql();
    const [row] = await db.query<{ password_hash: string }>(
      `select password_hash from staff where username = $1`,
      [me.username],
    );
    if (!row || !verifyPassword(current, String(row.password_hash))) throw new Error("Password saat ini salah.");
    await db.query(`update staff set password_hash = $2, password_enc = $3 where username = $1`, [me.username, hashPassword(next), encryptPassword(next)]);
    await audit(me, "Ganti password akun sendiri");
    return { ok: true };
  }

function csvCell(value: unknown) {
  const text = String(value ?? "");
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Export CSV memakai susunan yang sama dengan Google Sheet "DATA STOCK AKHIR":
 * judul, baris kosong, lalu KODE SPAREPART, NAMA SPAREPART, JENIS BARANG, STOK, HARGA.
 * NAMA SPAREPART digabung seperti di sheet: "kode pajak / NAMA (alt) - MEREK". Harga 0 dikosongkan.
 * Format ini juga bisa langsung diimpor kembali lewat Import CSV.
 */
export async function exportProducts() {
  await requireStaff();
  const db = await sql();
  const rows = await db.query<{
    part_number: string;
    part_numbers_alt: string;
    nama: string;
    kategori: string;
    merek: string;
    stok: number;
    harga_jual: number;
    kode_pajak: string;
    kode: string;
  }>(
    `select kode, part_number, part_numbers_alt, nama, kategori, merek, stok::int as stok, harga_jual::bigint as harga_jual, kode_pajak
     from products order by lower(btrim(kategori)), lower(nama), id`,
  );
  const rupiahSheet = (n: number) => (Number(n) > 0 ? `Rp${String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}` : "");
  const lines = ["DATA STOCK AKHIR,,,,", ",,,,", "KODE SPAREPART,NAMA SPAREPART,JENIS BARANG,STOK,HARGA"];
  for (const row of rows) {
    const pajak = String(row.kode_pajak ?? "").trim();
    const alts = String(row.part_numbers_alt ?? "").split(",").map((v) => v.trim()).filter(Boolean).map((v) => `(${v})`).join(" ");
    const merek = String(row.merek ?? "").trim();
    const namaSheet = `${pajak ? `${pajak} / ` : ""}${row.nama}${alts ? ` ${alts}` : ""}${merek ? ` - ${merek}` : ""}`;
    lines.push([row.part_number || row.kode, namaSheet, row.kategori, row.stok, rupiahSheet(row.harga_jual)].map(csvCell).join(","));
  }
  return lines.join("\r\n");
}



// ---------------------------------------------------------------------------
// Chat pribadi antar staff
// ---------------------------------------------------------------------------

/** Daftar staff aktif (selain saya) beserta pesan terakhir dan jumlah belum dibaca. */
export async function chatContacts() {
  const me = await requireStaffAny();
  const db = await sql();
  const rows = await db.query<Record<string, unknown>>(
    `select s.username, s.name, s.role, ${photoVerSql("s.photo")} as photo_v,
            extract(epoch from (now() - s.last_seen_at))::int as seen_ago,
            (select case when m.deleted_at is null then m.body else 'Pesan dihapus' end from chat_messages m
              where ((m.sender = s.username and m.recipient = $1) or (m.sender = $1 and m.recipient = s.username))
              and not exists (select 1 from mjs_chat_hidden h where h.kind = 'dm' and h.message_id = m.id and h.username = $1)
              order by m.id desc limit 1) as last_body,
            (select m.created_at from chat_messages m
              where ((m.sender = s.username and m.recipient = $1) or (m.sender = $1 and m.recipient = s.username))
              and not exists (select 1 from mjs_chat_hidden h where h.kind = 'dm' and h.message_id = m.id and h.username = $1)
              order by m.id desc limit 1) as last_at,
            (select m.sender from chat_messages m
              where ((m.sender = s.username and m.recipient = $1) or (m.sender = $1 and m.recipient = s.username))
              and not exists (select 1 from mjs_chat_hidden h where h.kind = 'dm' and h.message_id = m.id and h.username = $1)
              order by m.id desc limit 1) as last_sender,
            (select count(*)::int from chat_messages m
              where m.sender = s.username and m.recipient = $1 and m.read_at is null and m.deleted_at is null
              and not exists (select 1 from mjs_chat_hidden h where h.kind = 'dm' and h.message_id = m.id and h.username = $1)) as unread
     from staff s
     where s.status = 'Aktif' and s.username <> $1
     order by last_at desc nulls last, case s.role when 'Owner' then 0 when 'Admin' then 1 when 'Kasir' then 2 else 3 end, s.name`,
    [me.username],
  );
  return rows.map((row) => ({
    username: String(row.username),
    name: String(row.name ?? ""),
    role: String(row.role ?? ""),
    photo: photoUrl(row.username, row.photo_v),
    lastBody: row.last_body == null ? "" : String(row.last_body),
    lastAt: row.last_at ? new Date(String(row.last_at)).toISOString() : "",
    lastMine: row.last_sender != null && String(row.last_sender) === me.username,
    unread: Number(row.unread ?? 0),
    seenAgo: row.seen_ago == null ? null : Math.max(0, Number(row.seen_ago)),
  }));
}

// ---------------------------------------------------------------------------
// Status online staff
// ---------------------------------------------------------------------------

/** Catat bahwa saya sedang aktif, lalu kembalikan daftar semua staff aktif beserta "terakhir aktif" (detik lalu, dihitung jam server). */
export async function presenceBeat() {
  const me = await readStaff();
  if (!me) {
    // Akun sedang dihentikan Admin 1: kirim kode khusus beserta catatannya supaya layar menampilkan kotak keterangan (bukan "Sesi habis").
    const info = await blockedInfo();
    if (info !== null) throw new Error(`AKSES_DIHENTIKAN::${JSON.stringify(info)}`);
    throw new Error("Sesi habis. Masuk lagi.");
  }
  const db = await sql();
  await db.query(
    `update staff set last_seen_at = now() where username = $1 and (last_seen_at is null or last_seen_at < now() - interval '10 seconds')`,
    [me.username],
  );
  const rows = await db.query<Record<string, unknown>>(
    `select username, name, role, ${photoVerSql("photo")} as photo_v, extract(epoch from (now() - last_seen_at))::int as seen_ago,
            exists (select 1 from mjs_push_subscriptions ps where ps.username = staff.username) as has_push
     from staff where status = 'Aktif'`,
  );
  const canPoke = me.role === "Admin" || me.role === "Owner";
  const rank: Record<string, number> = { Owner: 0, Admin: 1, Kasir: 2, Staf: 3 };
  return rows
    .map((row) => ({
      username: String(row.username),
      name: String(row.name ?? ""),
      role: String(row.role ?? ""),
      photo: photoUrl(row.username, row.photo_v),
      seenAgo: row.seen_ago == null ? null : Math.max(0, Number(row.seen_ago)),
      // Hanya Admin/Owner yang perlu tahu siapa yang bisa dicolek.
      hasPush: canPoke && Boolean(row.has_push),
    }))
    .sort((a, b) => {
      const ao = a.seenAgo != null && a.seenAgo < 60 ? 0 : 1;
      const bo = b.seenAgo != null && b.seenAgo < 60 ? 0 : 1;
      if (ao !== bo) return ao - bo;
      const as = a.seenAgo ?? Number.MAX_SAFE_INTEGER;
      const bs = b.seenAgo ?? Number.MAX_SAFE_INTEGER;
      if (ao === 1 && as !== bs) return as - bs;
      return (rank[a.role] ?? 3) - (rank[b.role] ?? 3) || a.name.localeCompare(b.name);
    });
}

/** Colek staf yang sedang tidak aktif lewat notifikasi HP. Hanya Admin/Owner, maksimal 1 kali per menit untuk staf yang sama. */
export async function pokeStaff(data: { username: string; message: string }) {
  const me = await requireStaffAny();
  if (me.role !== "Admin" && me.role !== "Owner") throw new Error("Hanya Admin dan Owner yang dapat memanggil staf.");
  const target = String(data.username ?? "").trim();
  if (!target || target === me.username) throw new Error("Staf tujuan tidak valid.");
  const db = await sql();
  const [t] = await db.query<{ name: string }>(`select name from staff where username = $1 and status = 'Aktif'`, [target]);
  if (!t) throw new Error("Staf tidak ditemukan.");
  const [subs] = await db.query<{ n: number }>(`select count(*)::int as n from mjs_push_subscriptions where username = $1`, [target]);
  if (!Number(subs?.n)) throw new Error(`${t.name} belum mengaktifkan notifikasi.`);
  const [recent] = await db.query<{ n: number }>(
    `select count(*)::int as n from mjs_poke_log where sender = $1 and target = $2 and created_at > now() - interval '1 minute'`,
    [me.username, target],
  );
  if (Number(recent?.n)) throw new Error(`Tunggu sebentar, ${t.name} baru saja dipanggil.`);
  const text = String(data.message ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || "Tolong buka aplikasi Muria Jaya Sakti";
  await db.query(`insert into mjs_poke_log (sender, target) values ($1, $2)`, [me.username, target]);
  await Promise.race([
    sendChatPush(db, [target], { title: `${me.name} memanggil Anda`, body: text, tag: `poke-${me.username}-${Date.now()}`, target: me.username, mention: true }),
    new Promise((resolve) => setTimeout(resolve, 4000)),
  ]);
  return { ok: true, name: String(t.name) };
}

/** Total pesan belum dibaca (pribadi + grup) dan pesan terbaru, untuk badge dan notifikasi. */
export async function chatUnread() {
  type Latest = { ts: number; kind: "dm" | "group"; target: string; fromName: string; title: string; body: string };
  const me = await readStaff();
  if (!me) return { unread: 0, latest: null as Latest | null };
  const db = await sql();
  const [dm] = await db.query<{ n: number }>(
    `select count(*)::int as n from chat_messages where recipient = $1 and read_at is null and deleted_at is null`,
    [me.username],
  );
  const [grp] = await db.query<{ n: number }>(
    `select count(*)::int as n from chat_group_messages m
     join chat_group_members gm on gm.group_id = m.group_id and gm.username = $1
     where m.sender <> $1 and m.id > gm.last_read_id and m.deleted_at is null`,
    [me.username],
  );
  const unread = Number(dm?.n ?? 0) + Number(grp?.n ?? 0);
  if (!unread) return { unread, latest: null as Latest | null };
  const [d] = Number(dm?.n ?? 0)
    ? await db.query<Record<string, unknown>>(
        `select m.sender, s.name, m.body, m.created_at from chat_messages m join staff s on s.username = m.sender
         where m.recipient = $1 and m.read_at is null and m.deleted_at is null order by m.id desc limit 1`,
        [me.username],
      )
    : [];
  const [g] = Number(grp?.n ?? 0)
    ? await db.query<Record<string, unknown>>(
        `select m.group_id, gr.nama as group_name, s.name, m.body, m.created_at
         from chat_group_messages m
         join chat_group_members gm on gm.group_id = m.group_id and gm.username = $1
         join chat_groups gr on gr.id = m.group_id
         join staff s on s.username = m.sender
         where m.sender <> $1 and m.id > gm.last_read_id and m.deleted_at is null order by m.created_at desc, m.id desc limit 1`,
        [me.username],
      )
    : [];
  const cand: Latest[] = [];
  if (d) cand.push({ ts: new Date(String(d.created_at)).getTime(), kind: "dm", target: String(d.sender), fromName: String(d.name ?? ""), title: String(d.name ?? ""), body: String(d.body ?? "") });
  if (g) cand.push({ ts: new Date(String(g.created_at)).getTime(), kind: "group", target: `g:${Number(g.group_id)}`, fromName: String(g.name ?? ""), title: `${String(g.group_name ?? "")} · ${String(g.name ?? "")}${String(g.body ?? "").toLowerCase().includes(`@${me.name}`.toLowerCase()) ? " menyebut Anda" : ""}`, body: String(g.body ?? "") });
  cand.sort((x, y) => y.ts - x.ts);
  return { unread, latest: cand[0] ?? null };
}

/** Percakapan dengan satu staff (200 pesan terakhir). Pesan masuk otomatis ditandai terbaca. */
export async function chatMessages(data: { with: string }) {
  const me = await requireStaffAny();
  const db = await sql();
  const other = String(data.with ?? "");
  if (!other || other === me.username) throw new Error("Pilih staff lawan bicara.");
  await db.query(
    `update chat_messages set read_at = now() where sender = $1 and recipient = $2 and read_at is null`,
    [other, me.username],
  );
  const rows = await db.query<Record<string, unknown>>(
    `select * from (
       select id, sender, body, created_at, read_at, deleted_at from chat_messages
       where (sender = $1 and recipient = $2) or (sender = $2 and recipient = $1)
       order by id desc limit 200
     ) t order by id asc`,
    [me.username, other],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    mine: String(row.sender) === me.username,
    body: row.deleted_at ? "" : String(row.body ?? ""),
    deleted: row.deleted_at != null,
    createdAt: new Date(String(row.created_at)).toISOString(),
    read: row.read_at != null,
  }));
}

export async function chatSend(data: { to: string; body: string }) {
  const me = await requireStaffAny();
  const db = await sql();
  const to = String(data.to ?? "");
  const body = String(data.body ?? "").trim();
  if (!body) throw new Error("Pesan kosong.");
  if (body.length > 2000) throw new Error("Pesan terlalu panjang (maksimal 2000 huruf).");
  if (!to || to === me.username) throw new Error("Pilih staff lawan bicara.");
  const target = await db.query(`select 1 from staff where username = $1 and status = 'Aktif'`, [to]);
  if (!target.length) throw new Error("Staff tujuan tidak ditemukan atau tidak aktif.");
  const [row] = await db.query<{ id: number }>(
    `insert into chat_messages (sender, recipient, body) values ($1, $2, $3) returning id`,
    [me.username, to, body],
  );
  return { id: Number(row?.id ?? 0) };
}


// ---------------------------------------------------------------------------
// Grup khusus: chat grup + catatan bersama
// ---------------------------------------------------------------------------

function assertManager(me: Staff) {
  if (me.role !== "Admin" && me.role !== "Owner") throw new Error("Hanya Admin atau Owner yang dapat membuat dan mengatur grup.");
}

async function requireMember(db: Awaited<ReturnType<typeof sql>>, groupId: number, me: Staff) {
  const rows = await db.query(`select 1 from chat_group_members where group_id = $1 and username = $2`, [groupId, me.username]);
  if (!rows.length) throw new Error("Anda bukan anggota grup ini.");
}

async function syncGroupMembers(db: Awaited<ReturnType<typeof sql>>, groupId: number, me: Staff, wanted: unknown) {
  const list = new Set<string>([me.username, ...(Array.isArray(wanted) ? wanted.map((v) => String(v)) : [])]);
  const valid = await db.query<{ username: string }>(
    `select username from staff where status = 'Aktif' and username = any($1::text[])`,
    [[...list]],
  );
  const keep = valid.map((row) => row.username);
  await db.query(`delete from chat_group_members where group_id = $1 and not (username = any($2::text[]))`, [groupId, keep]);
  // Anggota baru tidak mendapat badge "belum dibaca" untuk riwayat lama.
  await db.query(
    `insert into chat_group_members (group_id, username, last_read_id)
     select $1, u, coalesce((select max(id) from chat_group_messages where group_id = $1), 0)
     from unnest($2::text[]) as u
     on conflict (group_id, username) do nothing`,
    [groupId, keep],
  );
}

function cleanGroupFields(data: { nama?: string; deskripsi?: string }) {
  const nama = String(data.nama ?? "").trim();
  if (!nama) throw new Error("Isi nama grup.");
  if (nama.length > 60) throw new Error("Nama grup maksimal 60 huruf.");
  const deskripsi = String(data.deskripsi ?? "").trim().slice(0, 300);
  return { nama, deskripsi };
}

export async function groupList() {
  const me = await requireStaffAny();
  const db = await sql();
  const rows = await db.query<Record<string, unknown>>(
    `select g.id, g.nama, g.deskripsi,
            (select count(*)::int from chat_group_members x where x.group_id = g.id) as member_count,
            (select case when m.deleted_at is null then m.body else 'Pesan dihapus' end from chat_group_messages m where m.group_id = g.id and not exists (select 1 from mjs_chat_hidden h where h.kind = 'group' and h.message_id = m.id and h.username = $1) order by m.id desc limit 1) as last_body,
            (select m.created_at from chat_group_messages m where m.group_id = g.id and not exists (select 1 from mjs_chat_hidden h where h.kind = 'group' and h.message_id = m.id and h.username = $1) order by m.id desc limit 1) as last_at,
            (select s.name from chat_group_messages m join staff s on s.username = m.sender where m.group_id = g.id and not exists (select 1 from mjs_chat_hidden h where h.kind = 'group' and h.message_id = m.id and h.username = $1) order by m.id desc limit 1) as last_name,
            (select count(*)::int from chat_group_messages m where m.group_id = g.id and m.sender <> $1 and m.deleted_at is null and m.id > gm.last_read_id and not exists (select 1 from mjs_chat_hidden h where h.kind = 'group' and h.message_id = m.id and h.username = $1)) as unread,
            g.created_at
     from chat_groups g
     join chat_group_members gm on gm.group_id = g.id and gm.username = $1
     order by last_at desc nulls last, g.created_at desc`,
    [me.username],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    nama: String(row.nama ?? ""),
    deskripsi: String(row.deskripsi ?? ""),
    memberCount: Number(row.member_count ?? 0),
    lastBody: row.last_body == null ? "" : String(row.last_body),
    lastName: row.last_name == null ? "" : String(row.last_name),
    lastAt: row.last_at ? new Date(String(row.last_at)).toISOString() : "",
    unread: Number(row.unread ?? 0),
  }));
}

export async function groupInfo(data: { id: number }) {
  const me = await requireStaffAny();
  const db = await sql();
  await requireMember(db, data.id, me);
  const [group] = await db.query<Record<string, unknown>>(`select id, nama, deskripsi, created_by from chat_groups where id = $1`, [data.id]);
  if (!group) throw new Error("Grup tidak ditemukan.");
  const members = await db.query<Record<string, unknown>>(
    `select s.username, s.name, s.role, ${photoVerSql("s.photo")} as photo_v from chat_group_members gm join staff s on s.username = gm.username
     where gm.group_id = $1 order by case s.role when 'Owner' then 0 when 'Admin' then 1 when 'Kasir' then 2 else 3 end, s.name`,
    [data.id],
  );
  return {
    id: Number(group.id),
    nama: String(group.nama ?? ""),
    deskripsi: String(group.deskripsi ?? ""),
    createdBy: group.created_by == null ? "" : String(group.created_by),
    canManage: me.role === "Admin" || me.role === "Owner",
    members: members.map((m) => ({ username: String(m.username), name: String(m.name ?? ""), role: String(m.role ?? ""), photo: photoUrl(m.username, m.photo_v) })),
  };
}

export async function groupCreate(data: { nama: string; deskripsi?: string; members: string[] }) {
  const me = await requireStaffAny();
  assertManager(me);
  const db = await sql();
  const { nama, deskripsi } = cleanGroupFields(data);
  const [row] = await db.query<{ id: number }>(
    `insert into chat_groups (nama, deskripsi, created_by) values ($1, $2, $3) returning id`,
    [nama, deskripsi, me.username],
  );
  const id = Number(row?.id);
  await syncGroupMembers(db, id, me, data.members);
  await audit(me, `Buat grup chat ${nama}`);
  return { id };
}

export async function groupUpdate(data: { id: number; nama: string; deskripsi?: string; members: string[] }) {
  const me = await requireStaffAny();
  assertManager(me);
  const db = await sql();
  await requireMember(db, data.id, me);
  const { nama, deskripsi } = cleanGroupFields(data);
  await db.query(`update chat_groups set nama = $2, deskripsi = $3 where id = $1`, [data.id, nama, deskripsi]);
  await syncGroupMembers(db, data.id, me, data.members);
  await audit(me, `Ubah grup chat ${nama}`);
  return { ok: true };
}

export async function groupDelete(data: { id: number }) {
  const me = await requireStaffAny();
  assertManager(me);
  const db = await sql();
  await requireMember(db, data.id, me);
  const [g] = await db.query<{ nama: string }>(`select nama from chat_groups where id = $1`, [data.id]);
  await db.query(`delete from chat_groups where id = $1`, [data.id]);
  await pruneChatFiles(db);
  await audit(me, `Hapus grup chat ${String(g?.nama ?? data.id)}`);
  return { ok: true };
}

export async function groupMessages(data: { id: number }) {
  const me = await requireStaffAny();
  const db = await sql();
  await requireMember(db, data.id, me);
  const rows = await db.query<Record<string, unknown>>(
    `select * from (
       select m.id, m.sender, s.name, m.body, m.created_at, m.deleted_at from chat_group_messages m join staff s on s.username = m.sender
       where m.group_id = $1 order by m.id desc limit 200
     ) t order by id asc`,
    [data.id],
  );
  await db.query(
    `update chat_group_members set last_read_id = greatest(last_read_id, coalesce((select max(id) from chat_group_messages where group_id = $1), 0))
     where group_id = $1 and username = $2`,
    [data.id, me.username],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    mine: String(row.sender) === me.username,
    name: String(row.name ?? ""),
    body: row.deleted_at ? "" : String(row.body ?? ""),
    deleted: row.deleted_at != null,
    createdAt: new Date(String(row.created_at)).toISOString(),
  }));
}

export async function groupSend(data: { id: number; body: string }) {
  const me = await requireStaffAny();
  const db = await sql();
  await requireMember(db, data.id, me);
  const body = String(data.body ?? "").trim();
  if (!body) throw new Error("Pesan kosong.");
  if (body.length > 2000) throw new Error("Pesan terlalu panjang (maksimal 2000 huruf).");
  const [row] = await db.query<{ id: number }>(
    `insert into chat_group_messages (group_id, sender, body) values ($1, $2, $3) returning id`,
    [data.id, me.username, body],
  );
  return { id: Number(row?.id ?? 0) };
}

export async function noteList(data: { groupId: number }) {
  const me = await requireStaffAny();
  const db = await sql();
  await requireMember(db, data.groupId, me);
  const rows = await db.query<Record<string, unknown>>(
    `select n.id, n.judul, n.isi, n.pinned, n.created_at, n.updated_at, cs.name as created_name, us.name as updated_name
     from chat_group_notes n
     left join staff cs on cs.username = n.created_by
     left join staff us on us.username = n.updated_by
     where n.group_id = $1 order by n.pinned desc, n.updated_at desc, n.id desc`,
    [data.groupId],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    judul: String(row.judul ?? ""),
    isi: String(row.isi ?? ""),
    pinned: Boolean(row.pinned),
    createdName: String(row.created_name ?? "-"),
    updatedName: String(row.updated_name ?? "-"),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  }));
}

export async function noteSave(data: { groupId: number; id?: number | null; judul: string; isi: string; pinned?: boolean }) {
  const me = await requireStaffAny();
  const db = await sql();
  await requireMember(db, data.groupId, me);
  const judul = String(data.judul ?? "").trim().slice(0, 120);
  const isi = String(data.isi ?? "").trim();
  if (!judul && !isi) throw new Error("Catatan kosong. Isi judul atau isi catatan.");
  if (isi.length > 10000) throw new Error("Isi catatan terlalu panjang (maksimal 10.000 huruf).");
  if (data.id) {
    const rows = await db.query(
      `update chat_group_notes set judul = $3, isi = $4, pinned = $5, updated_by = $6, updated_at = now()
       where id = $1 and group_id = $2 returning id`,
      [data.id, data.groupId, judul, isi, Boolean(data.pinned), me.username],
    );
    if (!rows.length) throw new Error("Catatan tidak ditemukan.");
    return { id: Number(data.id) };
  }
  const [row] = await db.query<{ id: number }>(
    `insert into chat_group_notes (group_id, judul, isi, pinned, created_by, updated_by) values ($1, $2, $3, $4, $5, $5) returning id`,
    [data.groupId, judul, isi, Boolean(data.pinned), me.username],
  );
  return { id: Number(row?.id) };
}

export async function noteDelete(data: { groupId: number; id: number }) {
  const me = await requireStaffAny();
  const db = await sql();
  await requireMember(db, data.groupId, me);
  const rows = await db.query<{ created_by: string | null }>(`select created_by from chat_group_notes where id = $1 and group_id = $2`, [data.id, data.groupId]);
  if (!rows.length) throw new Error("Catatan tidak ditemukan.");
  if (rows[0].created_by !== me.username && me.role !== "Admin" && me.role !== "Owner") {
    throw new Error("Catatan hanya bisa dihapus oleh pembuatnya, Admin, atau Owner.");
  }
  await db.query(`delete from chat_group_notes where id = $1 and group_id = $2`, [data.id, data.groupId]);
  return { ok: true };
}


/** Hapus pesan pribadi milik sendiri (isi pesan hilang untuk kedua pihak). */
export async function chatDeleteMessage(data: { id: number }) {
  const me = await requireStaffAny();
  const db = await sql();
  const rows = await db.query(
    `update chat_messages set deleted_at = now() where id = $1 and sender = $2 and deleted_at is null returning id`,
    [data.id, me.username],
  );
  if (!rows.length) throw new Error("Pesan tidak ditemukan atau bukan pesan Anda.");
  return { ok: true };
}

/** Hapus pesan grup: pengirim boleh menghapus pesannya sendiri; Admin/Owner anggota grup boleh menghapus pesan siapa saja. */
export async function groupDeleteMessage(data: { id: number }) {
  const me = await requireStaffAny();
  const db = await sql();
  const [msg] = await db.query<{ group_id: number; sender: string; deleted_at: string | null }>(
    `select group_id, sender, deleted_at from chat_group_messages where id = $1`,
    [data.id],
  );
  if (!msg || msg.deleted_at) throw new Error("Pesan tidak ditemukan.");
  await requireMember(db, Number(msg.group_id), me);
  if (msg.sender !== me.username && me.role !== "Admin" && me.role !== "Owner") {
    throw new Error("Anda hanya bisa menghapus pesan Anda sendiri.");
  }
  await db.query(`update chat_group_messages set deleted_at = now() where id = $1`, [data.id]);
  return { ok: true };
}


/** Hapus beberapa pesan pribadi milik sendiri sekaligus. */
export async function chatDeleteMessages(data: { ids: number[] }) {
  const me = await requireStaffAny();
  const db = await sql();
  const ids = [...new Set((data.ids ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
  if (!ids.length) throw new Error("Pilih pesan yang mau dihapus.");
  const marks = ids.map((_, i) => `$${i + 2}`).join(",");
  const rows = await db.query(
    `update chat_messages set deleted_at = now() where sender = $1 and deleted_at is null and id in (${marks}) returning id`,
    [me.username, ...ids],
  );
  if (!rows.length) throw new Error("Pesan tidak ditemukan atau bukan pesan Anda.");
  const doneIds = rows.map((r) => Number((r as { id: number }).id));
  const doneMarks = doneIds.map((_, i) => `$${i + 1}`).join(",");
  await db.query(`delete from mjs_chat_files where id in (select file_id from chat_messages where file_id is not null and id in (${doneMarks}))`, doneIds);
  return { deleted: rows.length };
}

/** Hapus beberapa pesan grup sekaligus (aturan hak sama dengan hapus satu pesan). */
export async function groupDeleteMessages(data: { ids: number[] }) {
  const me = await requireStaffAny();
  const db = await sql();
  const ids = [...new Set((data.ids ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
  if (!ids.length) throw new Error("Pilih pesan yang mau dihapus.");
  const marks = ids.map((_, i) => `$${i + 1}`).join(",");
  const msgs = await db.query<{ id: number; group_id: number; sender: string }>(
    `select id, group_id, sender from chat_group_messages where deleted_at is null and id in (${marks})`,
    ids,
  );
  if (!msgs.length) throw new Error("Pesan tidak ditemukan.");
  const isMod = me.role === "Admin" || me.role === "Owner";
  for (const gid of new Set(msgs.map((m) => Number(m.group_id)))) await requireMember(db, gid, me);
  if (!isMod && msgs.some((m) => m.sender !== me.username)) throw new Error("Anda hanya bisa menghapus pesan Anda sendiri.");
  const okIds = msgs.map((m) => Number(m.id));
  const okMarks = okIds.map((_, i) => `$${i + 1}`).join(",");
  await db.query(`update chat_group_messages set deleted_at = now() where id in (${okMarks})`, okIds);
  await db.query(`delete from mjs_chat_files where id in (select file_id from chat_group_messages where file_id is not null and id in (${okMarks}))`, okIds);
  return { deleted: okIds.length };
}

/** Hapus seluruh percakapan pribadi dengan satu staff (hilang untuk kedua pihak). */
export async function chatClear(data: { with: string }) {
  const me = await requireStaffAny();
  await assertChatAdmin(me);
  const db = await sql();
  const other = String(data.with ?? "");
  if (!other || other === me.username) throw new Error("Pilih staff lawan bicara.");
  const rows = await db.query(
    `delete from chat_messages where (sender = $1 and recipient = $2) or (sender = $2 and recipient = $1) returning id`,
    [me.username, other],
  );
  await pruneChatFiles(db);
  await audit(me, `Hapus semua chat pribadi dengan ${other} (${rows.length} pesan)`);
  return { deleted: rows.length };
}

/** Admin atau Owner saja: hapus seluruh percakapan pribadi untuk kedua pihak. */
function assertChatAdmin(me: Staff) {
  if (me.role !== "Admin" && me.role !== "Owner") throw new Error("Hanya Admin atau Owner yang bisa menghapus chat untuk semua orang.");
}

/** "Hapus untuk saya": sembunyikan pesan terpilih hanya dari tampilan saya. Boleh untuk pesan siapa pun di percakapan saya. */
export async function chatHideMessages(data: { kind: string; ids: number[] }) {
  const me = await requireStaffAny();
  const db = await sql();
  const kind = asChatKind(data.kind);
  const ids = [...new Set((data.ids ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 1000);
  if (!ids.length) throw new Error("Pilih pesan yang mau dihapus.");
  const table = chatTable(kind);
  const access = kind === "group"
    ? `m.group_id in (select group_id from chat_group_members where username = $1)`
    : `(m.sender = $1 or m.recipient = $1)`;
  const rows = await db.query(
    `insert into mjs_chat_hidden (kind, message_id, username)
     select $2, m.id, $1 from ${table} m where m.id = any($3::bigint[]) and ${access}
     on conflict do nothing returning message_id`,
    [me.username, kind, ids],
  );
  return { deleted: rows.length || ids.length };
}

/** "Kosongkan chat": sembunyikan semua pesan satu percakapan hanya untuk saya. */
export async function chatHideAll(data: { kind: string; target: string }) {
  const me = await requireStaffAny();
  const db = await sql();
  const scope = await chatScope(db, me, data.kind, data.target);
  const table = chatTable(scope.kind);
  const tw = chatThreadWhere(scope, me, "m");
  const rows = await db.query(
    `insert into mjs_chat_hidden (kind, message_id, username)
     select '${scope.kind}', m.id, $${tw.params.length + 1} from ${table} m where ${tw.sql}
     on conflict do nothing returning message_id`,
    [...tw.params, me.username],
  );
  return { deleted: rows.length };
}

/** Hapus semua pesan chat di satu grup (catatan grup tidak ikut terhapus). Khusus Admin/Owner anggota grup. */
export async function groupClearMessages(data: { id: number }) {
  const me = await requireStaffAny();
  assertManager(me);
  const db = await sql();
  await requireMember(db, data.id, me);
  const rows = await db.query(`delete from chat_group_messages where group_id = $1 returning id`, [data.id]);
  await db.query(`update chat_group_members set last_read_id = 0 where group_id = $1`, [data.id]);
  const [g] = await db.query<{ nama: string }>(`select nama from chat_groups where id = $1`, [data.id]);
  await pruneChatFiles(db);
  await audit(me, `Hapus semua chat grup ${String(g?.nama ?? data.id)} (${rows.length} pesan)`);
  return { deleted: rows.length };
}


// ---------------------------------------------------------------------------
// Chat lanjutan: lampiran, balas, ubah, bagikan data toko, sematkan, reaksi
// ---------------------------------------------------------------------------

type ChatKind = "dm" | "group";
type ChatDb = Awaited<ReturnType<typeof sql>>;
type ChatScope = { kind: ChatKind; other: string; groupId: number };

const CHAT_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const CHAT_FILE_MAX_BYTES = 2_500_000;
const CHAT_ALLOWED_MIME = /^(image\/(jpeg|png|webp|gif)|audio\/(webm|ogg|mp4|mpeg|aac|x-m4a)|application\/pdf|text\/(plain|csv)|application\/(msword|vnd\.ms-excel|vnd\.ms-powerpoint|zip)|application\/vnd\.openxmlformats-officedocument\.[a-z.-]+)$/;

const asChatKind = (value: unknown): ChatKind => (value === "group" ? "group" : "dm");
const chatTable = (kind: ChatKind) => (kind === "group" ? "chat_group_messages" : "chat_messages");
const isoDate = (value: unknown) => new Date(String(value)).toISOString();
const rupiahText = (value: unknown) => `Rp ${String(Math.round(Number(value) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;

async function chatScope(db: ChatDb, me: Staff, kindIn: unknown, targetIn: unknown): Promise<ChatScope> {
  const kind = asChatKind(kindIn);
  if (kind === "group") {
    const groupId = Number(targetIn);
    if (!Number.isInteger(groupId) || groupId <= 0) throw new Error("Grup tidak valid.");
    await requireMember(db, groupId, me);
    return { kind, other: "", groupId };
  }
  const other = String(targetIn ?? "");
  if (!other || other === me.username) throw new Error("Pilih staff lawan bicara.");
  const rows = await db.query(`select 1 from staff where username = $1`, [other]);
  if (!rows.length) throw new Error("Staff tidak ditemukan.");
  return { kind, other, groupId: 0 };
}

/** Kondisi SQL "pesan ini milik percakapan ini" dengan parameter mulai dari $1. */
function chatThreadWhere(scope: ChatScope, me: Staff, alias: string) {
  if (scope.kind === "group") return { sql: `${alias}.group_id = $1`, params: [scope.groupId] as unknown[] };
  return {
    sql: `((${alias}.sender = $1 and ${alias}.recipient = $2) or (${alias}.sender = $2 and ${alias}.recipient = $1))`,
    params: [me.username, scope.other] as unknown[],
  };
}

/** Isi percakapan: pesan (dengan balasan, lampiran, reaksi), pesan tersemat, dan status baca anggota grup. */
export async function chatThread(data: { kind: string; target: string; limit?: number; since?: number | null }) {
  const me = await requireStaffAny();
  const db = await sql();
  const scope = await chatScope(db, me, data.kind, data.target);
  const table = chatTable(scope.kind);
  const tw = chatThreadWhere(scope, me, "m");
  const tx = chatThreadWhere(scope, me, "x");
  const n = tw.params.length;
  const limit = Math.min(Math.max(Math.floor(Number(data.limit) || 40), 10), 1000);
  const since = Number(data.since) > 0 ? Math.floor(Number(data.since)) : 0;
  const win = since
    ? `m.id >= $${n + 1} and m.id in (select x.id from ${table} x where ${tx.sql} order by x.id desc limit 1000)`
    : `m.id in (select x.id from ${table} x where ${tx.sql} order by x.id desc limit ${limit})`;
  const params = since ? [...tw.params, since] : tw.params;
  const hid = `not exists (select 1 from mjs_chat_hidden h where h.kind = '${scope.kind}' and h.message_id = m.id and h.username = $${params.length + 1})`;
  const hiddenParams = [...params, me.username];

  const rows = await db.query<Record<string, unknown>>(
    `select m.id, m.sender, s.name as sender_name, m.body, m.body_auto, m.created_at, m.deleted_at, m.edited_at, m.pinned_at,
            ${scope.kind === "dm" ? "m.read_at" : "null::timestamptz as read_at"},
            m.reply_to, m.file_id, f.name as file_name, f.mime as file_mime, f.size as file_size,
            m.share_kind, m.share_ref, m.share_title, m.share_sub,
            r.sender as r_sender, rs.name as r_name, r.body as r_body, r.deleted_at as r_deleted
     from ${table} m
     join staff s on s.username = m.sender
     left join mjs_chat_files f on f.id = m.file_id
     left join ${table} r on r.id = m.reply_to
     left join staff rs on rs.username = r.sender
     where ${tw.sql} and ${win} and ${hid}
     order by m.id asc`,
    hiddenParams,
  );

  let myLast = 0;
  let readers: Array<{ username: string; name: string; lastReadId: number }> = [];
  if (scope.kind === "group") {
    const members = await db.query<{ username: string; name: string; last_read_id: number }>(
      `select gm.username, s.name, gm.last_read_id from chat_group_members gm join staff s on s.username = gm.username where gm.group_id = $1 order by s.name`,
      [scope.groupId],
    );
    myLast = Number(members.find((x) => x.username === me.username)?.last_read_id ?? 0);
    readers = members
      .filter((x) => x.username !== me.username)
      .map((x) => ({ username: String(x.username), name: String(x.name ?? ""), lastReadId: Number(x.last_read_id ?? 0) }));
  }

  const maxId = rows.length ? Number(rows[rows.length - 1].id) : 0;
  if (maxId) {
    if (scope.kind === "dm") {
      await db.query(
        `update chat_messages set read_at = now() where sender = $1 and recipient = $2 and read_at is null and id <= $3`,
        [scope.other, me.username, maxId],
      );
    } else {
      await db.query(
        `update chat_group_members set last_read_id = greatest(last_read_id, $3) where group_id = $1 and username = $2`,
        [scope.groupId, me.username, maxId],
      );
    }
  }

  const ids = rows.map((row) => Number(row.id));
  const reactRows = ids.length
    ? await db.query<{ message_id: number; emoji: string; username: string; name: string }>(
        `select cr.message_id, cr.emoji, cr.username, s.name from mjs_chat_reactions cr join staff s on s.username = cr.username
         where cr.kind = $1 and cr.message_id = any($2::bigint[]) order by cr.created_at`,
        [scope.kind, ids],
      )
    : [];
  const reactMap = new Map<number, Map<string, { emoji: string; count: number; mine: boolean; names: string[] }>>();
  for (const r of reactRows) {
    const mid = Number(r.message_id);
    const byEmoji = reactMap.get(mid) ?? new Map();
    const entry = byEmoji.get(r.emoji) ?? { emoji: String(r.emoji), count: 0, mine: false, names: [] as string[] };
    entry.count += 1;
    entry.names.push(String(r.name ?? r.username));
    if (r.username === me.username) entry.mine = true;
    byEmoji.set(r.emoji, entry);
    reactMap.set(mid, byEmoji);
  }

  const pinRows = await db.query<Record<string, unknown>>(
    `select m.id, s.name, m.body from ${table} m join staff s on s.username = m.sender
     where ${tw.sql} and m.pinned_at is not null and m.deleted_at is null
       and not exists (select 1 from mjs_chat_hidden h where h.kind = '${scope.kind}' and h.message_id = m.id and h.username = $${n + 1})
     order by m.pinned_at desc limit 10`,
    [...tw.params, me.username],
  );

  const minId = rows.length ? Number(rows[0].id) : 0;
  const older = minId
    ? await db.query(
        `select 1 from ${table} m where ${tw.sql} and m.id < $${n + 1}
           and not exists (select 1 from mjs_chat_hidden h where h.kind = '${scope.kind}' and h.message_id = m.id and h.username = $${n + 2}) limit 1`,
        [...tw.params, minId, me.username],
      )
    : [];

  const messages = rows.map((row) => {
    const id = Number(row.id);
    const mine = String(row.sender) === me.username;
    const deleted = row.deleted_at != null;
    const fresh = !mine && !deleted && (scope.kind === "dm" ? row.read_at == null : id > myLast);
    const replyGone = row.r_sender == null || row.r_deleted != null;
    return {
      id,
      mine,
      deleted,
      fresh,
      sender: String(row.sender),
      name: String(row.sender_name ?? ""),
      body: deleted ? "" : String(row.body ?? ""),
      auto: !deleted && Boolean(row.body_auto),
      createdAt: isoDate(row.created_at),
      editedAt: row.edited_at && !deleted ? isoDate(row.edited_at) : "",
      read: row.read_at != null,
      pinned: row.pinned_at != null && !deleted,
      reply: !deleted && row.reply_to != null
        ? {
            id: Number(row.reply_to),
            name: replyGone ? "" : String(row.r_sender) === me.username ? "Anda" : String(row.r_name ?? ""),
            body: replyGone ? "" : String(row.r_body ?? ""),
            deleted: replyGone,
          }
        : null,
      file: !deleted && row.file_id != null
        ? { id: Number(row.file_id), name: String(row.file_name ?? "file"), mime: String(row.file_mime ?? ""), size: Number(row.file_size ?? 0) }
        : null,
      share: !deleted && row.share_kind
        ? { kind: String(row.share_kind), ref: String(row.share_ref ?? ""), title: String(row.share_title ?? ""), sub: String(row.share_sub ?? "") }
        : null,
      reactions: deleted ? [] : [...(reactMap.get(id)?.values() ?? [])],
    };
  });

  // Siapa yang sedang mengetik di percakapan ini (selain saya). Kedaluwarsa 6 detik setelah ketukan terakhir.
  const typingRows = scope.kind === "group"
    ? await db.query<{ name: string }>(
        `select s.name from mjs_chat_typing t join staff s on s.username = t.username
         where t.kind = 'group' and t.target = $1 and t.username <> $2 and t.at > now() - interval '6 seconds' order by s.name`,
        [chatTypingKey(scope), me.username],
      )
    : await db.query<{ name: string }>(
        `select s.name from mjs_chat_typing t join staff s on s.username = t.username
         where t.kind = 'dm' and t.target = $1 and t.username = $2 and t.at > now() - interval '6 seconds'`,
        [me.username, scope.other],
      );

  return {
    messages,
    hasMore: older.length > 0,
    pins: pinRows.map((p) => ({ id: Number(p.id), name: String(p.name ?? ""), body: String(p.body ?? "") })),
    readers,
    typing: typingRows.map((t) => String(t.name ?? "")),
  };
}

/** Kunci percakapan untuk status mengetik: username penerima (pribadi) atau "g:<id>" (grup). */
function chatTypingKey(scope: ChatScope) {
  return scope.kind === "group" ? `g:${scope.groupId}` : scope.other;
}

/** Tandai saya sedang mengetik (on) atau berhenti (off) di percakapan ini. */
export async function chatTyping(data: { kind: string; target: string; on: boolean }) {
  const me = await requireStaffAny();
  const db = await sql();
  const scope = await chatScope(db, me, data.kind, data.target);
  if (data.on) {
    await db.query(
      `insert into mjs_chat_typing (kind, target, username, at) values ($1, $2, $3, now())
       on conflict (kind, target, username) do update set at = now()`,
      [scope.kind, chatTypingKey(scope), me.username],
    );
  } else {
    await db.query(`delete from mjs_chat_typing where kind = $1 and target = $2 and username = $3`, [scope.kind, chatTypingKey(scope), me.username]);
  }
  return { ok: true };
}

function parseChatFile(file: unknown) {
  if (!file || typeof file !== "object") return null;
  const f = file as { name?: unknown; data?: unknown };
  const data = String(f.data ?? "");
  const head = /^data:([a-z0-9.+\-/]+);base64,/i.exec(data.slice(0, 160));
  if (!head) throw new Error("File tidak valid.");
  const mime = head[1].toLowerCase();
  if (!CHAT_ALLOWED_MIME.test(mime)) throw new Error("Jenis file ini tidak didukung. Gunakan foto, PDF, Word, Excel, CSV, atau teks.");
  const b64 = data.slice(head[0].length);
  const size = Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
  if (size <= 0) throw new Error("File kosong.");
  if (size > CHAT_FILE_MAX_BYTES) throw new Error("File terlalu besar (maksimal 2,5 MB).");
  // eslint-disable-next-line no-control-regex -- karakter kontrol memang dibuang dari nama file
  const name = String(f.name ?? "file").replace(/[\\/\u0000-\u001f]/g, "").trim().slice(0, 120) || "file";
  return { name, mime, size, data };
}

/** Data toko yang dibagikan disusun ulang dari database (bukan dari kiriman klien). */
async function buildChatShare(db: ChatDb, share: { type?: unknown; ref?: unknown } | null | undefined) {
  if (!share) return null;
  const type = String(share.type ?? "");
  const ref = String(share.ref ?? "").trim();
  if (!ref) return null;
  if (type === "barang") {
    const [p] = await db.query<Record<string, unknown>>(
      `select kode, part_number, nama, merek, stok, satuan, harga_jual from products where kode = $1`,
      [ref],
    );
    if (!p) throw new Error("Barang tidak ditemukan.");
    const pn = String(p.part_number ?? "");
    const merek = String(p.merek ?? "");
    return {
      kind: "barang",
      ref: pn || String(p.nama),
      title: String(p.nama),
      sub: `${pn || String(p.kode)}${merek ? ` · ${merek}` : ""} · Stok ${Number(p.stok ?? 0)} ${String(p.satuan ?? "")} · ${rupiahText(p.harga_jual)}`,
    };
  }
  if (type === "transaksi") {
    const [i] = await db.query<Record<string, unknown>>(
      `select nomor, tujuan, total, status_bayar from invoices where nomor = $1`,
      [ref],
    );
    if (!i) throw new Error("Transaksi tidak ditemukan.");
    return {
      kind: "transaksi",
      ref: String(i.nomor),
      title: `Transaksi ${String(i.nomor)}`,
      sub: `${String(i.tujuan || "Umum")} · ${rupiahText(i.total)} · ${String(i.status_bayar ?? "")}`,
    };
  }
  throw new Error("Jenis data tidak dikenal.");
}

const autoBodyFor = (file: { name: string; mime: string } | null, title: string) =>
  file ? (file.mime.startsWith("image/") ? "📷 Foto" : file.mime.startsWith("audio/") ? "🎤 Pesan suara" : `📎 ${file.name}`) : `🧾 ${title}`;

/** Kirim pesan: teks, foto/file, balasan, atau data toko yang dibagikan. */
export async function chatPost(data: {
  kind: string;
  target: string;
  body?: string;
  replyTo?: number | null;
  file?: unknown;
  share?: { type?: unknown; ref?: unknown } | null;
}) {
  const me = await requireStaffAny();
  const db = await sql();
  const scope = await chatScope(db, me, data.kind, data.target);
  if (scope.kind === "dm") {
    const active = await db.query(`select 1 from staff where username = $1 and status = 'Aktif'`, [scope.other]);
    if (!active.length) throw new Error("Staff tujuan tidak ditemukan atau tidak aktif.");
  }
  const caption = String(data.body ?? "").trim();
  if (caption.length > 2000) throw new Error("Pesan terlalu panjang (maksimal 2000 huruf).");
  const file = parseChatFile(data.file);
  // Staf (pengecek barang) hanya boleh membagikan barang, bukan data transaksi.
  if (me.role === "Staf" && data.share && String((data.share as { type?: unknown }).type ?? "") !== "barang") {
    throw new Error("Akun Staf hanya dapat membagikan data barang.");
  }
  const share = await buildChatShare(db, data.share);
  if (!caption && !file && !share) throw new Error("Pesan kosong.");
  const body = caption || autoBodyFor(file, share?.title ?? "");

  let replyTo: number | null = null;
  const rid = Number(data.replyTo);
  if (Number.isInteger(rid) && rid > 0) {
    const tw = chatThreadWhere(scope, me, "m");
    const ok = await db.query(`select 1 from ${chatTable(scope.kind)} m where m.id = $${tw.params.length + 1} and ${tw.sql}`, [...tw.params, rid]);
    if (ok.length) replyTo = rid;
  }

  let fileId: number | null = null;
  if (file) {
    const [f] = await db.query<{ id: number }>(
      `insert into mjs_chat_files (owner, name, mime, size, data) values ($1, $2, $3, $4, $5) returning id`,
      [me.username, file.name, file.mime, file.size, file.data],
    );
    fileId = Number(f?.id ?? 0) || null;
  }

  const extra = [!caption, replyTo, fileId, share?.kind ?? null, share?.ref ?? null, share?.title ?? null, share?.sub ?? null];
  let newId = 0;
  if (scope.kind === "dm") {
    const [row] = await db.query<{ id: number }>(
      `insert into chat_messages (sender, recipient, body, body_auto, reply_to, file_id, share_kind, share_ref, share_title, share_sub)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [me.username, scope.other, body, ...extra],
    );
    newId = Number(row?.id ?? 0);
  } else {
    const [row] = await db.query<{ id: number }>(
      `insert into chat_group_messages (group_id, sender, body, body_auto, reply_to, file_id, share_kind, share_ref, share_title, share_sub)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [scope.groupId, me.username, body, ...extra],
    );
    newId = Number(row?.id ?? 0);
  }
  // Pesan sudah terkirim: hapus status "sedang mengetik" saya.
  await db.query(`delete from mjs_chat_typing where kind = $1 and target = $2 and username = $3`, [scope.kind, chatTypingKey(scope), me.username]);
  await notifyChatPush(db, me, scope, body, { caption, hasImage: Boolean(file?.mime.startsWith("image/")), hasFile: Boolean(file) });
  return { id: newId };
}

/** Ubah isi pesan sendiri (untuk pesan dengan foto/file, yang diubah adalah keterangannya). */
export async function chatEdit(data: { kind: string; id: number; body: string }) {
  const me = await requireStaffAny();
  const db = await sql();
  const kind = asChatKind(data.kind);
  const table = chatTable(kind);
  const id = Number(data.id);
  const [m] = await db.query<Record<string, unknown>>(
    `select m.sender, m.deleted_at, m.file_id, m.share_title, f.name as file_name, f.mime as file_mime${kind === "group" ? ", m.group_id" : ""}
     from ${table} m left join mjs_chat_files f on f.id = m.file_id where m.id = $1`,
    [id],
  );
  if (!m || m.deleted_at) throw new Error("Pesan tidak ditemukan.");
  if (String(m.sender) !== me.username) throw new Error("Anda hanya bisa mengubah pesan Anda sendiri.");
  if (kind === "group") await requireMember(db, Number(m.group_id), me);
  const text = String(data.body ?? "").trim();
  if (text.length > 2000) throw new Error("Pesan terlalu panjang (maksimal 2000 huruf).");
  const hasAttach = m.file_id != null || m.share_title != null;
  if (!text && !hasAttach) throw new Error("Pesan tidak boleh kosong.");
  const body = text || autoBodyFor(m.file_id != null ? { name: String(m.file_name ?? "file"), mime: String(m.file_mime ?? "") } : null, String(m.share_title ?? ""));
  await db.query(`update ${table} set body = $2, body_auto = $3, edited_at = now() where id = $1`, [id, body, !text]);
  return { ok: true };
}

async function chatMessageAccess(db: ChatDb, me: Staff, kind: ChatKind, id: number) {
  const [m] = await db.query<Record<string, unknown>>(
    kind === "group"
      ? `select id, group_id, sender, deleted_at, pinned_at from chat_group_messages where id = $1`
      : `select id, sender, recipient, deleted_at, pinned_at from chat_messages where id = $1`,
    [id],
  );
  if (!m || m.deleted_at) throw new Error("Pesan tidak ditemukan.");
  if (kind === "group") await requireMember(db, Number(m.group_id), me);
  else if (String(m.sender) !== me.username && String(m.recipient) !== me.username) throw new Error("Pesan tidak ditemukan.");
  return m;
}

/** Beri atau cabut reaksi emoji (satu reaksi per orang per pesan; emoji yang sama = cabut). */
export async function chatReact(data: { kind: string; id: number; emoji: string }) {
  const me = await requireStaffAny();
  const db = await sql();
  const kind = asChatKind(data.kind);
  const id = Number(data.id);
  const emoji = String(data.emoji ?? "");
  // eslint-disable-next-line no-misleading-character-class -- ZWJ, variation selector, dan modifier kulit memang diizinkan
  if (!emoji || emoji.length > 16 || !/^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u200d\ufe0f\u20e3\u{1f3fb}-\u{1f3ff}#*0-9])+$/u.test(emoji)) throw new Error("Emoji tidak valid.");
  await chatMessageAccess(db, me, kind, id);
  const [existing] = await db.query<{ emoji: string }>(
    `select emoji from mjs_chat_reactions where kind = $1 and message_id = $2 and username = $3`,
    [kind, id, me.username],
  );
  if (existing && existing.emoji === emoji) {
    await db.query(`delete from mjs_chat_reactions where kind = $1 and message_id = $2 and username = $3`, [kind, id, me.username]);
    return { on: false };
  }
  await db.query(
    `insert into mjs_chat_reactions (kind, message_id, username, emoji) values ($1, $2, $3, $4)
     on conflict (kind, message_id, username) do update set emoji = excluded.emoji, created_at = now()`,
    [kind, id, me.username, emoji],
  );
  return { on: true };
}

/** Sematkan atau lepas sematan pesan (maksimal 5 per percakapan). */
export async function chatPin(data: { kind: string; id: number; pinned: boolean }) {
  const me = await requireStaffAny();
  const db = await sql();
  const kind = asChatKind(data.kind);
  const id = Number(data.id);
  const m = await chatMessageAccess(db, me, kind, id);
  const pinned = Boolean(data.pinned);
  if (pinned && m.pinned_at == null) {
    const [c] = kind === "group"
      ? await db.query<{ n: number }>(`select count(*)::int as n from chat_group_messages where group_id = $1 and pinned_at is not null and deleted_at is null`, [Number(m.group_id)])
      : await db.query<{ n: number }>(
          `select count(*)::int as n from chat_messages where ((sender = $1 and recipient = $2) or (sender = $2 and recipient = $1)) and pinned_at is not null and deleted_at is null`,
          [String(m.sender), String(m.recipient)],
        );
    if (Number(c?.n ?? 0) >= 5) throw new Error("Maksimal 5 pesan disematkan. Lepas salah satu dulu.");
  }
  await db.query(
    `update ${chatTable(kind)} set pinned_at = case when $2::boolean then now() else null end, pinned_by = case when $2::boolean then $3 else null end where id = $1`,
    [id, pinned, me.username],
  );
  return { ok: true };
}

/** Isi foto/file. Hanya bisa dibuka oleh peserta percakapan yang pesannya belum dihapus. */
export async function chatFileGet(data: { id: number }) {
  const me = await requireStaffAny();
  const db = await sql();
  const [f] = await db.query<Record<string, unknown>>(
    `select f.name, f.mime, f.size, f.data from mjs_chat_files f
     where f.id = $1 and (
       exists (select 1 from chat_messages m where m.file_id = f.id and m.deleted_at is null and (m.sender = $2 or m.recipient = $2))
       or exists (select 1 from chat_group_messages g join chat_group_members gm on gm.group_id = g.group_id and gm.username = $2
                  where g.file_id = f.id and g.deleted_at is null)
     )`,
    [Number(data.id), me.username],
  );
  if (!f) throw new Error("File tidak ditemukan atau sudah dihapus.");
  return { name: String(f.name), mime: String(f.mime), size: Number(f.size ?? 0), dataUrl: String(f.data) };
}

/** Cari kata di dalam satu percakapan (isi pesan, nama file, data toko yang dibagikan). */
export async function chatSearch(data: { kind: string; target: string; q: string }) {
  const me = await requireStaffAny();
  const db = await sql();
  const scope = await chatScope(db, me, data.kind, data.target);
  const q = String(data.q ?? "").trim().slice(0, 80);
  if (q.length < 2) return [];
  const tw = chatThreadWhere(scope, me, "m");
  const rows = await db.query<Record<string, unknown>>(
    `select m.id, s.name, m.body, m.created_at
     from ${chatTable(scope.kind)} m
     join staff s on s.username = m.sender
     left join mjs_chat_files f on f.id = m.file_id
     where ${tw.sql} and m.deleted_at is null
       and position(lower($${tw.params.length + 1}) in lower(m.body || ' ' || coalesce(m.share_title, '') || ' ' || coalesce(m.share_sub, '') || ' ' || coalesce(f.name, ''))) > 0
     order by m.id desc limit 50`,
    [...tw.params, q],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name ?? ""),
    body: String(r.body ?? ""),
    createdAt: isoDate(r.created_at),
  }));
}

/** Cari barang atau transaksi untuk dibagikan ke chat. */
export async function chatShareFind(data: { type: string; q: string }) {
  const me = await requireStaffAny();
  if (me.role === "Staf" && data.type === "transaksi") return [];
  const db = await sql();
  const tokens = String(data.q ?? "").trim().toLowerCase().slice(0, 80).split(/\s+/).filter(Boolean).slice(0, 4);
  const params: unknown[] = [];
  const where = (expr: string) => {
    const conds = tokens.map((t) => { params.push(t); return `position($${params.length} in ${expr}) > 0`; });
    return conds.length ? `where ${conds.join(" and ")}` : "";
  };
  if (data.type === "transaksi") {
    const rows = await db.query<Record<string, unknown>>(
      `select i.nomor, i.tujuan, i.total, i.status_bayar from invoices i
       ${where("lower(i.nomor || ' ' || i.tujuan || ' ' || i.keterangan)")} order by i.tanggal desc, i.id desc limit 15`,
      params,
    );
    return rows.map((r) => ({
      ref: String(r.nomor),
      title: `Transaksi ${String(r.nomor)}`,
      sub: `${String(r.tujuan || "Umum")} · ${rupiahText(r.total)} · ${String(r.status_bayar ?? "")}`,
    }));
  }
  const rows = await db.query<Record<string, unknown>>(
    `select p.kode, p.part_number, p.nama, p.merek, p.stok, p.satuan, p.harga_jual from products p
     ${where("lower(p.nama || ' ' || p.part_number || ' ' || p.merek || ' ' || p.kode)")} order by p.nama limit 15`,
    params,
  );
  return rows.map((r) => ({
    ref: String(r.kode),
    title: String(r.nama),
    sub: `${String(r.part_number || r.kode)}${r.merek ? ` · ${String(r.merek)}` : ""} · Stok ${Number(r.stok ?? 0)} ${String(r.satuan ?? "")} · ${rupiahText(r.harga_jual)}`,
  }));
}

/** Hapus file lampiran yang sudah tidak dipakai pesan mana pun. */
async function pruneChatFiles(db: ChatDb) {
  await db.query(
    `delete from mjs_chat_files f where f.created_at < now() - interval '1 minute'
       and not exists (select 1 from chat_messages m where m.file_id = f.id)
       and not exists (select 1 from chat_group_messages g where g.file_id = f.id)`,
  );
}


// ---------------------------------------------------------------------------
// Notifikasi di luar aplikasi (Web Push)
// ---------------------------------------------------------------------------

async function loadWebPush() {
  const mod: any = await import("web-push");
  return mod.default ?? mod;
}

/** Kunci VAPID: dari environment kalau ada, kalau tidak dibuat otomatis sekali lalu disimpan di database. */
async function ensureVapid(db: ChatDb): Promise<{ pub: string; priv: string }> {
  const envPub = process.env.VAPID_PUBLIC_KEY;
  const envPriv = process.env.VAPID_PRIVATE_KEY;
  if (envPub && envPriv) return { pub: envPub, priv: envPriv };
  const read = async () => {
    const rows = await db.query<{ key: string; value: string }>(`select key, value from mjs_push_config where key in ('vapid_public', 'vapid_private')`);
    const map = new Map(rows.map((r) => [String(r.key), String(r.value)]));
    const pub = map.get("vapid_public");
    const priv = map.get("vapid_private");
    return pub && priv ? { pub, priv } : null;
  };
  const have = await read();
  if (have) return have;
  const webpush = await loadWebPush();
  const keys = webpush.generateVAPIDKeys();
  await db.query(
    `insert into mjs_push_config (key, value) values ('vapid_public', $1), ('vapid_private', $2) on conflict (key) do nothing`,
    [keys.publicKey, keys.privateKey],
  );
  const after = await read();
  if (!after) throw new Error("Gagal menyiapkan kunci notifikasi.");
  return after;
}

export async function pushPublicKey() {
  await requireStaffAny();
  const db = await sql();
  const keys = await ensureVapid(db);
  return { key: keys.pub };
}

export async function pushSubscribe(data: { endpoint: string; p256dh: string; auth: string; userAgent?: string }) {
  const me = await requireStaffAny();
  const db = await sql();
  const endpoint = String(data.endpoint ?? "");
  const p256dh = String(data.p256dh ?? "");
  const auth = String(data.auth ?? "");
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || !auth) throw new Error("Data langganan notifikasi tidak valid.");
  await db.query(
    `insert into mjs_push_subscriptions (endpoint, username, p256dh, auth, user_agent) values ($1, $2, $3, $4, $5)
     on conflict (endpoint) do update set username = excluded.username, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`,
    [endpoint, me.username, p256dh, auth, String(data.userAgent ?? "").slice(0, 200)],
  );
  return { ok: true };
}

export async function pushUnsubscribe(data: { endpoint: string }) {
  const me = await requireStaffAny();
  const db = await sql();
  await db.query(`delete from mjs_push_subscriptions where endpoint = $1 and username = $2`, [String(data.endpoint ?? ""), me.username]);
  return { ok: true };
}

async function sendChatPush(db: ChatDb, usernames: string[], payload: { title: string; body: string; tag: string; target: string; mention?: boolean; soft?: boolean }) {
  if (!usernames.length) return;
  const subs = await db.query<{ endpoint: string; p256dh: string; auth: string }>(
    `select endpoint, p256dh, auth from mjs_push_subscriptions where username = any($1::text[])`,
    [usernames],
  );
  if (!subs.length) return;
  const webpush = await loadWebPush();
  const keys = await ensureVapid(db);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@muriajayasakti.com", keys.pub, keys.priv);
  const text = JSON.stringify(payload);
  await Promise.allSettled(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, text, { TTL: 21600, urgency: "high" });
      } catch (error) {
        const code = (error as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410) await db.query(`delete from mjs_push_subscriptions where endpoint = $1`, [s.endpoint]);
      }
    }),
  );
}

/** Kirim notifikasi ke penerima pesan. Tidak boleh menggagalkan pengiriman pesan. */
async function notifyChatPush(db: ChatDb, me: Staff, scope: ChatScope, body: string, info: { caption: string; hasImage: boolean; hasFile: boolean }) {
  try {
    // Foto/file yang diberi keterangan: tampilkan ikon + keterangannya, bukan hanya teks.
    const icon = info.hasImage ? "📷 " : info.hasFile ? "📎 " : "";
    const text = info.hasFile && info.caption ? `${icon}${info.caption}` : body;
    const preview = text.length > 120 ? `${text.slice(0, 120)}…` : text;
    if (scope.kind === "dm") {
      await Promise.race([
        sendChatPush(db, [scope.other], { title: me.name, body: preview, tag: `chat-${me.username}`, target: me.username }),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
      return;
    }
    const members = await db.query<{ username: string; name: string }>(
      `select gm.username, s.name from chat_group_members gm join staff s on s.username = gm.username where gm.group_id = $1 and gm.username <> $2`,
      [scope.groupId, me.username],
    );
    const [g] = await db.query<{ nama: string }>(`select nama from chat_groups where id = $1`, [scope.groupId]);
    const groupName = String(g?.nama ?? "Grup");
    const lower = body.toLowerCase();
    const mentioned = members.filter((m) => m.name && lower.includes(`@${String(m.name).toLowerCase()}`)).map((m) => String(m.username));
    const others = members.map((m) => String(m.username)).filter((u) => !mentioned.includes(u));
    const base = { body: preview, tag: `chat-g${scope.groupId}`, target: `g:${scope.groupId}` };
    await Promise.race([
      Promise.allSettled([
        sendChatPush(db, others, { ...base, title: `${groupName} · ${me.name}` }),
        sendChatPush(db, mentioned, { ...base, title: `${me.name} menyebut Anda di ${groupName}`, mention: true }),
      ]),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
  } catch {
    /* notifikasi gagal tidak masalah; pesan tetap terkirim */
  }
}


/** Semua foto yang pernah dikirim di satu percakapan (terbaru dulu), untuk tab Foto. */
export async function chatPhotos(data: { kind: string; target: string }) {
  const me = await requireStaffAny();
  const db = await sql();
  const scope = await chatScope(db, me, data.kind, data.target);
  const table = chatTable(scope.kind);
  const tw = chatThreadWhere(scope, me, "m");
  const rows = await db.query<Record<string, unknown>>(
    `select m.id, m.sender, s.name as sender_name, m.created_at, f.id as file_id, f.name as file_name, f.size as file_size
     from ${table} m
     join staff s on s.username = m.sender
     join mjs_chat_files f on f.id = m.file_id
     where ${tw.sql} and m.deleted_at is null and f.mime like 'image/%'
       and not exists (select 1 from mjs_chat_hidden h where h.kind = '${scope.kind}' and h.message_id = m.id and h.username = $${tw.params.length + 1})
     order by m.id desc limit 200`,
    [...tw.params, me.username],
  );
  return rows.map((r) => ({
    messageId: Number(r.id),
    fileId: Number(r.file_id),
    name: String(r.file_name ?? "foto"),
    size: Number(r.file_size ?? 0),
    sender: String(r.sender_name ?? ""),
    mine: String(r.sender) === me.username,
    createdAt: isoDate(r.created_at),
  }));
}


/* ================= Komentar (tag antar Admin, balas, hapus) di barang, nota, mitra, barang masuk, retur, shift ================= */

const COMMENT_KINDS: Record<string, string> = {
  barang: "Barang",
  nota: "Nota",
  mitra: "Pelanggan/Supplier",
  masuk: "Barang Masuk",
  retur: "Retur",
  shift: "Shift Kas",
};

function assertCommentAdmin(me: Staff) {
  if (me.role !== "Admin") throw new Error("Komentar hanya untuk Admin.");
}

function commentTarget(data: { kind: unknown; ref: unknown }) {
  const kind = String(data.kind ?? "");
  const ref = String(data.ref ?? "").trim().slice(0, 80);
  if (!COMMENT_KINDS[kind] || !ref) throw new Error("Bagian yang dikomentari tidak dikenal.");
  return { kind, ref };
}

/** Ringkasan per baris untuk tanda warna di daftar: jumlah komentar dan jumlah tag untuk saya yang belum dibuka. */
export async function itemCommentSummary(data: { kind: string; refs: string[] }) {
  type Row = { ref: string; count: number; total: number; tagged: number };
  const me = await requireStaffAny();
  if (me.role === "Staf") return [] as Row[];
  const db = await sql();
  const kind = String(data.kind ?? "");
  const refs = (Array.isArray(data.refs) ? data.refs : []).map((r) => String(r).slice(0, 80)).filter(Boolean).slice(0, 400);
  if (!COMMENT_KINDS[kind] || !refs.length) return [] as Row[];
  // count = komentar di utas yang BELUM selesai (dipakai untuk warna penanda); total = semua termasuk yang sudah selesai (riwayat).
  const rows = await db.query<Record<string, unknown>>(
    `select c.ref, count(*)::int as total, (count(*) filter (where rt.resolved_at is null))::int as n,
            (select count(*)::int from item_comment_tags t
               join item_comments c2 on c2.id = t.comment_id
               join item_comments r2 on r2.id = coalesce(c2.parent_id, c2.id)
              where c2.kind = c.kind and c2.ref = c.ref and t.username = $3 and t.seen_at is null and r2.resolved_at is null) as tagged
     from item_comments c join item_comments rt on rt.id = coalesce(c.parent_id, c.id)
     where c.kind = $1 and c.ref = any($2::text[]) group by c.kind, c.ref`,
    [kind, refs, me.username],
  );
  return rows.map((r) => ({ ref: String(r.ref), count: Number(r.n), total: Number(r.total), tagged: Number(r.tagged) }));
}

/** Semua komentar satu bagian. Membuka komentar = tag untuk saya di bagian itu ditandai sudah dibaca. */
export async function itemCommentList(data: { kind: string; ref: string; label?: string }) {
  const me = await requireStaff();
  const db = await sql();
  const { kind, ref } = commentTarget(data);
  let label = "";
  let sub = "";
  if (kind === "barang") {
    const [p] = await db.query<{ nama: string; part_number: string }>(`select nama, part_number from products where id = $1`, [Number(ref)]);
    if (!p) throw new Error("Barang tidak ditemukan.");
    label = String(p.nama);
    sub = String(p.part_number ?? "");
  } else {
    const [l] = await db.query<{ label: string }>(`select label from item_comments where kind = $1 and ref = $2 and label <> '' order by id desc limit 1`, [kind, ref]);
    label = String(l?.label || data.label || `${COMMENT_KINDS[kind]} ${ref}`).slice(0, 160);
  }
  const rows = await db.query<Record<string, unknown>>(
    `select c.id, c.parent_id, c.author, s.name as author_name, ${photoVerSql("s.photo")} as author_photo_v, c.body, c.created_at, c.resolved_at, c.resolved_name, c.resolved_note, c.remind_at,
            coalesce((select array_agg(t.username) from item_comment_tags t where t.comment_id = c.id), '{}') as tagged,
            exists (select 1 from item_comment_tags t where t.comment_id = c.id and t.username = $3 and t.seen_at is null) as tagged_me_new
     from item_comments c join staff s on s.username = c.author
     where c.kind = $1 and c.ref = $2 order by c.id asc`,
    [kind, ref, me.username],
  );
  const members = await db.query<Record<string, unknown>>(
    `select username, name, ${photoVerSql("photo")} as photo_v from staff where status = 'Aktif' and role = 'Admin' order by name`,
  );
  const logs = await db.query<Record<string, unknown>>(
    `select id, root_id, action, by_name, note, created_at from item_comment_log where kind = $1 and ref = $2 order by id asc`,
    [kind, ref],
  );
  await db.query(
    `update item_comment_tags set seen_at = now()
     where username = $3 and seen_at is null and comment_id in (select id from item_comments where kind = $1 and ref = $2)`,
    [kind, ref, me.username],
  );
  return {
    target: { kind, ref, kindName: COMMENT_KINDS[kind], label, sub },
    me: me.username,
    canComment: me.role === "Admin",
    members: members.map((m) => ({ username: String(m.username), name: String(m.name), photo: photoUrl(m.username, m.photo_v) })),
    comments: rows.map((r) => ({
      id: Number(r.id),
      parentId: r.parent_id == null ? null : Number(r.parent_id),
      author: String(r.author),
      authorName: String(r.author_name ?? ""),
      authorPhoto: photoUrl(r.author, r.author_photo_v),
      body: String(r.body),
      createdAt: isoDate(r.created_at),
      mine: String(r.author) === me.username,
      tagged: ((r.tagged as string[] | null) ?? []).map(String),
      taggedMeNew: Boolean(r.tagged_me_new),
      resolvedAt: r.resolved_at ? isoDate(r.resolved_at) : null,
      resolvedName: String(r.resolved_name ?? ""),
      resolvedNote: String(r.resolved_note ?? ""),
      remindAt: r.remind_at ? isoDate(r.remind_at) : null,
    })),
    log: logs.map((l) => ({ id: Number(l.id), rootId: Number(l.root_id), action: String(l.action) as "selesai" | "dibuka", byName: String(l.by_name ?? ""), note: String(l.note ?? ""), createdAt: isoDate(l.created_at) })),
  };
}

export async function itemCommentAdd(data: { kind: string; ref: string; label?: string; body: string; parentId?: number | null }) {
  const me = await requireStaff();
  assertCommentAdmin(me);
  const db = await sql();
  const { kind, ref } = commentTarget(data);
  const body = String(data.body ?? "").trim();
  if (!body) throw new Error("Komentar tidak boleh kosong.");
  if (body.length > 1000) throw new Error("Komentar terlalu panjang (maksimal 1000 huruf).");
  let productId: number | null = null;
  let label = String(data.label ?? "").trim().slice(0, 160);
  if (kind === "barang") {
    const [p] = await db.query<{ id: number; nama: string }>(`select id, nama from products where id = $1`, [Number(ref)]);
    if (!p) throw new Error("Barang tidak ditemukan.");
    productId = Number(p.id);
    label = String(p.nama);
  } else if (!label) {
    label = `${COMMENT_KINDS[kind]} ${ref}`;
  }

  // Balasan selalu menempel ke komentar induk (satu tingkat), seperti Google Sheets.
  let rootId: number | null = null;
  let rootAuthor = "";
  if (data.parentId) {
    const [par] = await db.query<Record<string, unknown>>(
      `select id, parent_id, author, kind, ref from item_comments where id = $1`,
      [Number(data.parentId)],
    );
    if (!par || String(par.kind) !== kind || String(par.ref) !== ref) throw new Error("Komentar yang dibalas tidak ditemukan.");
    if (par.parent_id != null) {
      const [root] = await db.query<Record<string, unknown>>(`select id, author from item_comments where id = $1`, [Number(par.parent_id)]);
      rootId = Number(root?.id ?? par.parent_id);
      rootAuthor = String(root?.author ?? par.author);
    } else {
      rootId = Number(par.id);
      rootAuthor = String(par.author);
    }
  }

  // Siapa yang di-tag: nama Admin aktif yang ditulis sebagai @Nama di isi komentar (dibaca di server, bukan dari klien).
  const admins = await db.query<{ username: string; name: string }>(`select username, name from staff where status = 'Aktif' and role = 'Admin'`);
  const lower = body.toLowerCase();
  const tagged = new Set(
    admins.filter((a) => a.username !== me.username && a.name && lower.includes(`@${String(a.name).toLowerCase()}`)).map((a) => String(a.username)),
  );
  // Membalas komentar orang lain: pemilik komentar induk ikut diberi tahu.
  if (rootAuthor && rootAuthor !== me.username && admins.some((a) => a.username === rootAuthor)) tagged.add(rootAuthor);

  const [row] = await db.query<{ id: number }>(
    `insert into item_comments (product_id, kind, ref, label, parent_id, author, body) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [productId, kind, ref, label, rootId, me.username, body],
  );
  // Membalas utas yang sudah selesai = utasnya dibuka lagi (seperti Google Sheets), dan tercatat di riwayat.
  if (rootId) {
    const reopened = await db.query<{ id: number }>(
      `update item_comments set resolved_at = null, resolved_by = '', resolved_name = '', resolved_note = '' where id = $1 and resolved_at is not null returning id`,
      [rootId],
    );
    if (reopened.length) {
      await db.query(`insert into item_comment_log (root_id, kind, ref, action, by_user, by_name) values ($1, $2, $3, 'dibuka', $4, $5)`, [rootId, kind, ref, me.username, me.name]);
    }
  }
  const commentId = Number(row.id);
  for (const u of tagged) {
    await db.query(`insert into item_comment_tags (comment_id, username) values ($1, $2) on conflict do nothing`, [commentId, u]);
  }
  if (tagged.size) {
    try {
      const preview = body.length > 100 ? `${body.slice(0, 100)}…` : body;
      await Promise.race([
        sendChatPush(db, [...tagged], {
          title: `${me.name} menyebut Anda di komentar ${COMMENT_KINDS[kind].toLowerCase()}`,
          body: `${label}: ${preview}`,
          tag: `cmt-${kind}-${ref}`,
          target: `c:${kind}:${ref}`,
          mention: true,
          soft: true,
        }),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
    } catch {
      /* notifikasi gagal tidak masalah; komentar tetap tersimpan */
    }
  }
  return { id: commentId, tagged: tagged.size };
}

/** Tandai utas komentar selesai / buka lagi. Komentarnya TIDAK dihapus: tetap bisa dibaca sebagai riwayat. Hanya komentar induk (utas) yang bisa ditandai. */
export async function itemCommentResolve(data: { id: number; done: boolean; note?: string }) {
  const me = await requireStaff();
  assertCommentAdmin(me);
  const db = await sql();
  const id = Number(data.id);
  const [c] = await db.query<Record<string, unknown>>(`select id, parent_id, kind, ref, resolved_at from item_comments where id = $1`, [id]);
  if (!c) throw new Error("Komentar tidak ditemukan. Mungkin sudah dihapus.");
  if (c.parent_id != null) throw new Error("Yang bisa ditandai selesai adalah komentar utama, bukan balasan.");
  const kind = String(c.kind);
  const ref = String(c.ref);
  if (data.done) {
    if (c.resolved_at) return { ok: true };
    const note = String(data.note ?? "").trim().slice(0, 300);
    await db.query(`update item_comments set resolved_at = now(), resolved_by = $2, resolved_name = $3, resolved_note = $4 where id = $1`, [id, me.username, me.name, note]);
    await db.query(`insert into item_comment_log (root_id, kind, ref, action, by_user, by_name, note) values ($1, $2, $3, 'selesai', $4, $5, $6)`, [id, kind, ref, me.username, me.name, note]);
    // Utas yang sudah selesai tidak perlu lagi membuat lencana "belum dibaca" bagi siapa pun.
    await db.query(`update item_comment_tags set seen_at = now() where seen_at is null and comment_id in (select id from item_comments where id = $1 or parent_id = $1)`, [id]);
  } else {
    if (!c.resolved_at) return { ok: true };
    await db.query(`update item_comments set resolved_at = null, resolved_by = '', resolved_name = '', resolved_note = '' where id = $1`, [id]);
    await db.query(`insert into item_comment_log (root_id, kind, ref, action, by_user, by_name) values ($1, $2, $3, 'dibuka', $4, $5)`, [id, kind, ref, me.username, me.name]);
  }
  return { ok: true };
}

const TRASH_DAYS = 7;
type CommentDb = Awaited<ReturnType<typeof sql>>;

/** Buang salinan Sampah yang sudah lewat 7 hari. Dipanggil saat Sampah dibuka atau ada yang dihapus (tanpa tugas terjadwal). */
async function expireCommentTrash(db: CommentDb) {
  await db.query(`delete from item_comment_trash where deleted_at <= now() - interval '${TRASH_DAYS} days'`);
}

/**
 * Pindahkan komentar ke Sampah lalu hapus dari daftar. ids = komentar utama (ikut balasannya) atau satu balasan.
 * Salinan lengkap (komentar, tag, riwayat selesai) disimpan supaya bisa dipulihkan persis seperti semula.
 */
async function trashComments(db: CommentDb, me: Staff, ids: number[]) {
  await expireCommentTrash(db);
  let moved = 0;
  for (const id of ids) {
    const rows = await db.query<Record<string, unknown>>(`select to_jsonb(c) as j from item_comments c where c.id = $1 or c.parent_id = $1 order by c.id`, [id]);
    if (!rows.length) continue;
    const comments = rows.map((r) => r.j as Record<string, unknown>);
    const cids = comments.map((c) => Number(c.id));
    const tags = await db.query<Record<string, unknown>>(`select to_jsonb(t) as j from item_comment_tags t where t.comment_id = any($1::bigint[])`, [cids]);
    const logs = await db.query<Record<string, unknown>>(`select to_jsonb(l) as j from item_comment_log l where l.root_id = any($1::bigint[])`, [cids]);
    const [meta] = await db.query<Record<string, unknown>>(
      `select c.kind, c.ref, ${COMMENT_LABEL_SQL} as label, c.body, (c.resolved_at is not null) as resolved, s.name as author_name
       from item_comments c left join products p on p.id = c.product_id join staff s on s.username = c.author where c.id = $1`,
      [id],
    );
    if (!meta) continue;
    await db.query(
      `insert into item_comment_trash (kind, ref, label, author_name, preview, n, resolved, snapshot, deleted_by, deleted_name)
       values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)`,
      [String(meta.kind), String(meta.ref), String(meta.label ?? "").slice(0, 160), String(meta.author_name ?? ""), String(meta.body ?? "").slice(0, 200), comments.length, Boolean(meta.resolved),
        JSON.stringify({ comments, tags: tags.map((r) => r.j), log: logs.map((r) => r.j) }), me.username, me.name],
    );
    await db.query(`delete from item_comments where id = $1`, [id]);
    moved++;
  }
  return moved;
}

/** Semua Admin boleh menghapus komentar siapa pun. Komentar masuk Sampah 7 hari (bisa dipulihkan). Menghapus komentar induk ikut memindahkan balasannya. */
export async function itemCommentDelete(data: { id: number }) {
  const me = await requireStaff();
  const db = await sql();
  assertCommentAdmin(me);
  const [c] = await db.query<{ author: string }>(`select author from item_comments where id = $1`, [Number(data.id)]);
  if (!c) return { ok: true };
  await trashComments(db, me, [Number(data.id)]);
  return { ok: true };
}

/** Tandai SEMUA utas yang belum selesai pada satu bagian (satu barang/nota/dst) menjadi selesai. Isi komentar tetap tersimpan. */
export async function itemCommentResolveTarget(data: { kind: string; ref: string; note?: string }) {
  const me = await requireStaff();
  assertCommentAdmin(me);
  const db = await sql();
  const { kind, ref } = commentTarget(data);
  const open = await db.query<{ id: number }>(
    `select id from item_comments where kind = $1 and ref = $2 and parent_id is null and resolved_at is null`,
    [kind, ref],
  );
  const note = String(data.note ?? "").trim().slice(0, 300);
  for (const r of open) {
    const id = Number(r.id);
    await db.query(`update item_comments set resolved_at = now(), resolved_by = $2, resolved_name = $3, resolved_note = $4 where id = $1`, [id, me.username, me.name, note]);
    await db.query(`insert into item_comment_log (root_id, kind, ref, action, by_user, by_name, note) values ($1, $2, $3, 'selesai', $4, $5, $6)`, [id, kind, ref, me.username, me.name, note]);
    await db.query(`update item_comment_tags set seen_at = now() where seen_at is null and comment_id in (select id from item_comments where id = $1 or parent_id = $1)`, [id]);
  }
  return { ok: true, resolved: open.length };
}

/** Hapus komentar satu bagian (masuk Sampah 7 hari). onlyDone = hanya utas yang sudah selesai (utas yang masih berjalan tidak disentuh). */
export async function itemCommentDeleteTarget(data: { kind: string; ref: string; onlyDone?: boolean }) {
  const me = await requireStaff();
  assertCommentAdmin(me);
  const db = await sql();
  const { kind, ref } = commentTarget(data);
  const roots = await db.query<{ id: number }>(
    `select id from item_comments where kind = $1 and ref = $2 and parent_id is null ${data.onlyDone ? "and resolved_at is not null" : ""} order by id`,
    [kind, ref],
  );
  const deleted = await trashComments(db, me, roots.map((r) => Number(r.id)));
  return { ok: true, deleted };
}

/** Bersihkan: pindahkan semua utas yang SUDAH selesai ke Sampah (opsional hanya satu jenis). Utas yang belum selesai tidak disentuh. */
export async function itemCommentPurgeDone(data: { kind?: string }) {
  const me = await requireStaff();
  assertCommentAdmin(me);
  const db = await sql();
  const kind = COMMENT_KINDS[String(data.kind ?? "")] ? String(data.kind) : "";
  const roots = await db.query<{ id: number }>(
    `select id from item_comments where parent_id is null and resolved_at is not null ${kind ? "and kind = $1" : ""} order by id`,
    kind ? [kind] : [],
  );
  const deleted = await trashComments(db, me, roots.map((r) => Number(r.id)));
  return { ok: true, deleted };
}

/**
 * Pengingat "cek lagi" pada utas yang belum selesai, diatur bebas oleh Admin.
 * date (YYYY-MM-DD) + time (HH:MM, waktu WITA) = tanggal dan jam pilihan; atau days = N hari dari hari ini pukul 07.00; kosong/0 = hapus pengingat.
 */
export async function itemCommentRemind(data: { id: number; days?: number; date?: string; time?: string }) {
  const me = await requireStaff();
  assertCommentAdmin(me);
  const db = await sql();
  const id = Number(data.id);
  const [c] = await db.query<Record<string, unknown>>(`select id, parent_id, resolved_at from item_comments where id = $1`, [id]);
  if (!c) throw new Error("Komentar tidak ditemukan. Mungkin sudah dihapus.");
  if (c.parent_id != null) throw new Error("Pengingat dipasang pada komentar utama, bukan balasan.");
  if (c.resolved_at) throw new Error("Komentar ini sudah selesai. Buka lagi dulu kalau perlu pengingat.");
  const date = String(data.date ?? "").trim();
  if (date) {
    const time = String(data.time ?? "").trim() || "07:00";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new Error("Tanggal atau jam pengingat tidak valid.");
    let chk: { ok: boolean; near: boolean } | undefined;
    try {
      [chk] = await db.query<{ ok: boolean; near: boolean }>(
        `select ts > now() - interval '1 minute' as ok, ts < now() + interval '366 days' as near
         from (select (($1::date + $2::time)::timestamp at time zone 'Asia/Makassar') as ts) x`,
        [date, time],
      );
    } catch {
      throw new Error("Tanggal atau jam pengingat tidak valid.");
    }
    if (!chk?.ok) throw new Error("Waktu pengingat sudah lewat. Pilih tanggal/jam yang akan datang.");
    if (!chk.near) throw new Error("Pengingat maksimal 1 tahun ke depan.");
    await db.query(`update item_comments set remind_at = (($2::date + $3::time)::timestamp at time zone 'Asia/Makassar') where id = $1`, [id, date, time]);
    return { ok: true };
  }
  const days = Math.max(0, Math.min(366, Math.floor(Number(data.days) || 0)));
  if (days === 0) {
    await db.query(`update item_comments set remind_at = null where id = $1`, [id]);
  } else {
    await db.query(
      `update item_comments set remind_at = (((now() at time zone 'Asia/Makassar')::date + $2::int)::timestamp + interval '7 hours') at time zone 'Asia/Makassar' where id = $1`,
      [id, days],
    );
  }
  return { ok: true };
}

/** Isi Sampah komentar (7 hari terakhir), terbaru dulu. */
export async function itemCommentTrashList() {
  const me = await requireStaff();
  assertCommentAdmin(me);
  const db = await sql();
  await expireCommentTrash(db);
  const rows = await db.query<Record<string, unknown>>(
    `select id, kind, ref, label, author_name, preview, n, resolved, deleted_name, deleted_at,
            extract(epoch from (deleted_at + interval '${TRASH_DAYS} days' - now())) as secs_left
     from item_comment_trash order by deleted_at desc limit 100`,
  );
  return rows.map((r) => ({
    id: Number(r.id),
    kind: String(r.kind),
    ref: String(r.ref),
    kindName: COMMENT_KINDS[String(r.kind)] ?? "",
    label: String(r.label || `${COMMENT_KINDS[String(r.kind)] ?? ""} ${r.ref}`),
    authorName: String(r.author_name ?? ""),
    preview: String(r.preview ?? ""),
    count: Number(r.n),
    resolved: Boolean(r.resolved),
    deletedName: String(r.deleted_name ?? ""),
    deletedAt: isoDate(r.deleted_at),
    daysLeft: Math.max(1, Math.ceil(Number(r.secs_left) / 86400)),
  }));
}

/** Pulihkan satu salinan dari Sampah (komentar, balasan, tag, dan catatan selesai kembali seperti semula). */
export async function itemCommentRestore(data: { id: number }) {
  const me = await requireStaff();
  assertCommentAdmin(me);
  const db = await sql();
  await expireCommentTrash(db);
  const [t] = await db.query<Record<string, unknown>>(`select id, snapshot from item_comment_trash where id = $1`, [Number(data.id)]);
  if (!t) throw new Error("Komentar ini sudah tidak ada di Sampah (mungkin sudah lewat 7 hari).");
  type Snap = { comments: Array<Record<string, unknown>>; tags: Array<Record<string, unknown>>; log: Array<Record<string, unknown>> };
  const snap = (typeof t.snapshot === "string" ? JSON.parse(t.snapshot) : t.snapshot) as Snap;
  const ids = snap.comments.map((c) => Number(c.id));
  const [taken] = await db.query(`select 1 from item_comments where id = any($1::bigint[])`, [ids]);
  if (taken) throw new Error("Komentar ini sudah ada lagi di daftar.");
  const parent = snap.comments[0]?.parent_id;
  if (parent != null && !ids.includes(Number(parent))) {
    const [par] = await db.query(`select 1 from item_comments where id = $1`, [Number(parent)]);
    if (!par) throw new Error("Komentar utama dari balasan ini sudah dihapus, jadi tidak bisa dipulihkan.");
  }
  try {
    // Satu perintah = satu kesatuan: kalau salah satu gagal, tidak ada yang setengah terpulihkan.
    await db.query(
      `with c as (insert into item_comments select * from jsonb_populate_recordset(null::item_comments, $1::jsonb) returning id),
            t as (insert into item_comment_tags select * from jsonb_populate_recordset(null::item_comment_tags, $2::jsonb) on conflict do nothing returning 1),
            l as (insert into item_comment_log select * from jsonb_populate_recordset(null::item_comment_log, $3::jsonb) on conflict do nothing returning 1)
       select (select count(*) from c) as n`,
      [JSON.stringify(snap.comments), JSON.stringify(snap.tags ?? []), JSON.stringify(snap.log ?? [])],
    );
  } catch {
    throw new Error("Tidak bisa dipulihkan: barang/bagian yang dikomentari atau Admin penulisnya sudah tidak ada.");
  }
  await db.query(`delete from item_comment_trash where id = $1`, [Number(data.id)]);
  return { ok: true };
}

/** Hapus PERMANEN dari Sampah. id kosong = kosongkan seluruh Sampah. */
export async function itemCommentTrashDelete(data: { id?: number | null }) {
  const me = await requireStaff();
  assertCommentAdmin(me);
  const db = await sql();
  const rows = data.id
    ? await db.query<{ id: number }>(`delete from item_comment_trash where id = $1 returning id`, [Number(data.id)])
    : await db.query<{ id: number }>(`delete from item_comment_trash returning id`);
  return { ok: true, deleted: rows.length };
}

const COMMENT_LABEL_SQL = `coalesce(nullif(c.label, ''), p.nama, c.kind || ' ' || c.ref)`;

/** Jumlah tag untuk saya yang belum dibuka (untuk lencana) dan yang terbaru (untuk bunyi + kartu pemberitahuan). */
export async function itemCommentInbox() {
  type Latest = { ts: number; kind: string; ref: string; kindName: string; label: string; fromName: string; body: string };
  const me = await readStaff();
  if (!me) return { unread: 0, due: 0, latest: null as Latest | null };
  const db = await sql();
  const [n] = await db.query<{ n: number }>(
    `select count(*)::int as n from item_comment_tags where username = $1 and seen_at is null`,
    [me.username],
  );
  const unread = Number(n?.n ?? 0);
  // Utas belum selesai yang perlu dicek (pengingat jatuh tempo atau sudah lama). Hanya Admin yang melihat komentar.
  let due = 0;
  if (me.role === "Admin") {
    const [d] = await db.query<{ n: number }>(
      `select count(*)::int as n from item_comments rt where rt.parent_id is null and ${NEEDS_CHECK_SQL}`,
    );
    due = Number(d?.n ?? 0);
  }
  if (!unread) return { unread, due, latest: null as Latest | null };
  const [l] = await db.query<Record<string, unknown>>(
    `select c.kind, c.ref, ${COMMENT_LABEL_SQL} as label, s.name as from_name, c.body, c.created_at
     from item_comment_tags t join item_comments c on c.id = t.comment_id
     left join products p on p.id = c.product_id join staff s on s.username = c.author
     where t.username = $1 and t.seen_at is null order by c.id desc limit 1`,
    [me.username],
  );
  return {
    unread,
    due,
    latest: l
      ? ({ ts: new Date(String(l.created_at)).getTime(), kind: String(l.kind), ref: String(l.ref), kindName: COMMENT_KINDS[String(l.kind)] ?? "", label: String(l.label), fromName: String(l.from_name), body: String(l.body) } as Latest)
      : (null as Latest | null),
  };
}

/** Utas belum selesai dianggap "perlu dicek" kalau pengingatnya jatuh tempo atau umurnya sudah segini hari. */
const COMMENT_OVERDUE_DAYS = 3;
const NEEDS_CHECK_SQL = `(rt.resolved_at is null and (rt.remind_at <= now() or rt.created_at <= now() - interval '${COMMENT_OVERDUE_DAYS} days'))`;

/**
 * Riwayat komentar per barang/nota/dst: scope "mine" = yang pernah saya tulis, "all" = semua. Bisa dicari.
 * status: "open" = masih ada utas belum selesai, "due" = ada utas yang perlu dicek (pengingat jatuh tempo / sudah lama), "done" = semua utas selesai, "" = semua.
 * sort: "new" (terbaru dulu) atau "old" (utas belum selesai paling lama dulu).
 */
export async function itemCommentHistory(data: { scope: string; q?: string; kind?: string; status?: string; sort?: string }) {
  const me = await requireStaff();
  assertCommentAdmin(me);
  const db = await sql();
  const mineOnly = data.scope !== "all";
  const kind = COMMENT_KINDS[String(data.kind ?? "")] ? String(data.kind) : "";
  const status = data.status === "open" || data.status === "done" || data.status === "due" ? data.status : "";
  const oldFirst = data.sort === "old";
  const q = String(data.q ?? "").trim().slice(0, 80);
  const params: unknown[] = [me.username];
  const where: string[] = [];
  if (kind) { params.push(kind); where.push(`c.kind = $${params.length}`); }
  if (q) {
    const kataSql = kataClause(q, params, (n) => `(c.body ilike $${n} or c.label ilike $${n} or p.nama ilike $${n} or c.ref ilike $${n} or s.name ilike $${n})`);
    if (kataSql) where.push(kataSql);
  }
  const having: string[] = [];
  if (mineOnly) having.push("count(*) filter (where c.author = $1) > 0");
  if (status === "open") having.push("count(*) filter (where rt.resolved_at is null) > 0");
  if (status === "due") having.push(`bool_or(${NEEDS_CHECK_SQL})`);
  if (status === "done") having.push("count(*) filter (where rt.resolved_at is null) = 0");
  const lastFilter = status === "open" || status === "due" ? "filter (where rt.resolved_at is null)" : status === "done" ? "filter (where rt.resolved_at is not null)" : "";
  const order = oldFirst
    ? "min(rt.created_at) filter (where rt.resolved_at is null) asc nulls last, max(c.id) desc"
    : `max(c.id) ${lastFilter} desc nulls last`;
  const groups = await db.query<Record<string, unknown>>(
    `select c.kind, c.ref, max(c.id) ${lastFilter} as last_id, count(*)::int as n,
            (count(*) filter (where c.author = $1))::int as mine_n,
            (count(*) filter (where rt.resolved_at is null))::int as open_n,
            (count(*) filter (where rt.resolved_at is not null))::int as done_n,
            min(rt.created_at) filter (where rt.resolved_at is null) as oldest_open,
            min(rt.remind_at) filter (where rt.resolved_at is null) as remind_at,
            bool_or(${NEEDS_CHECK_SQL}) as needs_check
     from item_comments c
     join item_comments rt on rt.id = coalesce(c.parent_id, c.id)
     left join products p on p.id = c.product_id join staff s on s.username = c.author
     ${where.length ? `where ${where.join(" and ")}` : ""}
     group by c.kind, c.ref
     ${having.length ? `having ${having.join(" and ")}` : ""}
     order by ${order} limit 100`,
    params,
  );
  type HistRow = {
    kind: string; ref: string; kindName: string; label: string; count: number; mineCount: number; openCount: number; doneCount: number;
    fromName: string; body: string; createdAt: string; oldestOpenAt: string | null; remindAt: string | null; needsCheck: boolean;
    resolvedNote: string; resolvedName: string; resolvedAt: string | null;
  };
  if (!groups.length) return [] as HistRow[];
  const ids = groups.map((g) => Number(g.last_id)).filter((n) => Number.isFinite(n));
  const lasts = await db.query<Record<string, unknown>>(
    `select c.id, ${COMMENT_LABEL_SQL} as label, s.name as from_name, c.body, c.created_at
     from item_comments c left join products p on p.id = c.product_id join staff s on s.username = c.author
     where c.id = any($1::bigint[])`,
    [ids],
  );
  const byId = new Map(lasts.map((l) => [Number(l.id), l]));
  // Catatan hasil dari utas yang terakhir ditandai selesai pada tiap bagian.
  const done = await db.query<Record<string, unknown>>(
    `select distinct on (kind, ref) kind, ref, resolved_note, resolved_name, resolved_at
     from item_comments where parent_id is null and resolved_at is not null and kind = any($1::text[]) and ref = any($2::text[])
     order by kind, ref, resolved_at desc`,
    [groups.map((g) => String(g.kind)), groups.map((g) => String(g.ref))],
  );
  const doneBy = new Map(done.map((d) => [`${d.kind}:${d.ref}`, d]));
  return groups.map((g): HistRow => {
    const l = byId.get(Number(g.last_id)) ?? {};
    const d = doneBy.get(`${g.kind}:${g.ref}`);
    return {
      kind: String(g.kind),
      ref: String(g.ref),
      kindName: COMMENT_KINDS[String(g.kind)] ?? "",
      label: String(l.label ?? `${COMMENT_KINDS[String(g.kind)] ?? ""} ${g.ref}`),
      count: Number(g.n),
      mineCount: Number(g.mine_n),
      openCount: Number(g.open_n),
      doneCount: Number(g.done_n),
      fromName: String(l.from_name ?? ""),
      body: String(l.body ?? ""),
      createdAt: isoDate(l.created_at),
      oldestOpenAt: g.oldest_open ? isoDate(g.oldest_open) : null,
      remindAt: g.remind_at ? isoDate(g.remind_at) : null,
      needsCheck: Boolean(g.needs_check),
      resolvedNote: String(d?.resolved_note ?? ""),
      resolvedName: String(d?.resolved_name ?? ""),
      resolvedAt: d?.resolved_at ? isoDate(d.resolved_at) : null,
    };
  });
}

/** Kotak komentar: komentar yang men-tag saya (terbaru dulu), yang belum dibuka diberi tanda. */
export async function itemCommentTagged() {
  const me = await requireStaff();
  const db = await sql();
  const rows = await db.query<Record<string, unknown>>(
    `select c.id, c.kind, c.ref, ${COMMENT_LABEL_SQL} as label, s.name as from_name, c.body, c.created_at, (t.seen_at is null) as unseen,
            (rt.resolved_at is not null) as resolved, rt.id as root_id, rt.created_at as root_created_at, rt.remind_at,
            rt.resolved_note, rt.resolved_name, rt.resolved_at, ${NEEDS_CHECK_SQL} as needs_check
     from item_comment_tags t join item_comments c on c.id = t.comment_id
     join item_comments rt on rt.id = coalesce(c.parent_id, c.id)
     left join products p on p.id = c.product_id join staff s on s.username = c.author
     where t.username = $1 order by c.id desc limit 60`,
    [me.username],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    kind: String(r.kind),
    ref: String(r.ref),
    kindName: COMMENT_KINDS[String(r.kind)] ?? "",
    label: String(r.label),
    fromName: String(r.from_name),
    body: String(r.body),
    createdAt: isoDate(r.created_at),
    unseen: Boolean(r.unseen),
    resolved: Boolean(r.resolved),
    rootId: Number(r.root_id),
    rootCreatedAt: isoDate(r.root_created_at),
    remindAt: r.remind_at ? isoDate(r.remind_at) : null,
    needsCheck: Boolean(r.needs_check),
    resolvedNote: String(r.resolved_note ?? ""),
    resolvedName: String(r.resolved_name ?? ""),
    resolvedAt: r.resolved_at ? isoDate(r.resolved_at) : null,
  }));
}


/* ==========================================================================
   STOK OPNAME
   Barang selalu diambil dari Master Data (tabel products). Pemeriksaan disimpan di tabel
   tambahan stock_opname_logs; penyesuaian stok dikerjakan fungsi SQL shop_opname_save (atomik).
   ========================================================================== */

/** Admin menyimpan pemeriksaan; Owner hanya melihat. Kasir dan Staf tidak punya akses. */
function assertOpnameView(me: Staff) {
  if (me.role !== "Admin" && me.role !== "Owner") throw new Error("Menu Stok Opname hanya untuk Admin dan Owner.");
}

const OPNAME_PER_PAGE = 20;

/** Barang (Master Data) + pemeriksaan terakhirnya. status_cek: tidak ada log = BELUM_DICEK; ditandai cek ulang setelah pemeriksaan terakhir (stock_opname_reset) atau stok sekarang beda dari stok setelah pemeriksaan terakhir = PERLU_CEK_ULANG. */
const OPNAME_BASE = `
  select p.*,
    (select g.stok from gudang_items g where g.product_id = p.id) as stok_gudang,
    l.id as log_id, l.stok_fisik, l.selisih as log_selisih, l.hasil,
    l.stok_sebelum as log_sebelum, l.stok_sesudah as log_sesudah,
    l.dicek_pada, l.petugas_nama as log_petugas, l.catatan as log_catatan,
    (select count(*)::int from stock_opname_draft d where d.product_id = p.id) as draft_n,
    (select coalesce(sum(d.jumlah), 0)::int from stock_opname_draft d where d.product_id = p.id) as draft_total,
    (select jsonb_agg(jsonb_build_object('lokasi', d.lokasi, 'jumlah', d.jumlah, 'qty', d.qty_input, 'satuan', d.satuan_input) order by d.lokasi) from stock_opname_draft d where d.product_id = p.id) as draft_rincian,
    case
      when l.id is null then 'BELUM_DICEK'
      when rs.reset_pada is not null and rs.reset_pada > l.dicek_pada then 'PERLU_CEK_ULANG'
      when p.stok <> l.stok_sesudah then 'PERLU_CEK_ULANG'
      else 'SUDAH_DICEK'
    end as status_cek,
    case when l.id is not null and rs.reset_pada > l.dicek_pada then rs.reset_pada end as reset_pada,
    case when l.id is not null and rs.reset_pada > l.dicek_pada then rs.oleh_nama end as reset_oleh
  from products p
  left join lateral (
    select x.* from stock_opname_logs x where x.product_id = p.id order by x.dicek_pada desc, x.id desc limit 1
  ) l on true
  left join lateral (
    select r.reset_pada, r.oleh_nama from stock_opname_reset r where r.product_id = p.id order by r.reset_pada desc, r.id desc limit 1
  ) rs on true`;

const OPNAME_ORDER = `lower(t.kategori), lower(t.nama), t.id`;

const OPNAME_FILTER_SQL: Record<string, string> = {
  belum: `t.status_cek = 'BELUM_DICEK'`,
  sudah: `t.status_cek = 'SUDAH_DICEK'`,
  selisih: `t.status_cek = 'SUDAH_DICEK' and t.hasil <> 'SESUAI'`,
  ulang: `t.status_cek = 'PERLU_CEK_ULANG'`,
  habis: `t.status_cek = 'SUDAH_DICEK' and t.hasil = 'FISIK_HABIS'`,
  sistem0: `t.stok <= 0`,
  draft: `t.draft_n > 0`,
};

const opJson = (value: unknown): Array<Record<string, unknown>> => {
  try {
    const v = typeof value === "string" ? JSON.parse(value) : value;
    return Array.isArray(v) ? (v as Array<Record<string, unknown>>) : [];
  } catch {
    return [];
  }
};
const opEntry = (r: Record<string, unknown>) => ({
  id: r.id == null ? undefined : Number(r.id),
  lokasi: String(r.lokasi ?? ""),
  jumlah: Number(r.jumlah ?? 0),
  qty: Number(r.qty ?? 0),
  satuan: String(r.satuan ?? ""),
  petugas: r.petugas == null ? undefined : String(r.petugas),
  diubah: r.diubah == null ? undefined : (opIso(r.diubah) ?? undefined),
});

const opDate = (value: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? "")) ? String(value) : "");
const opIso = (value: unknown) => {
  if (value == null || value === "") return null;
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const opKategori = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((v) => String(v).trim().toLowerCase()).filter(Boolean) : value ? [String(value).trim().toLowerCase()] : [];

function opnameWhere(
  data: { q?: unknown; kategori?: unknown; merek?: unknown; filter?: unknown; dateFrom?: unknown; dateTo?: unknown },
  params: unknown[],
  opts: { skipFilter?: boolean; skipQ?: boolean; skipDate?: boolean } = {},
): string[] {
  const where: string[] = [];
  const categories = opKategori(data.kategori);
  if (categories.length) {
    params.push(categories);
    where.push(`lower(btrim(t.kategori)) = any($${params.length}::text[])`);
  }
  // Filter merek (boleh lebih dari satu). "Tanpa Merek" = kolom merek kosong.
  const mereks = opKategori(data.merek);
  if (mereks.length) {
    const named = mereks.filter((v) => v !== "tanpa merek");
    const ors: string[] = [];
    if (named.length) {
      params.push(named);
      ors.push(`lower(btrim(t.merek)) = any($${params.length}::text[])`);
    }
    if (mereks.includes("tanpa merek")) ors.push(`btrim(coalesce(t.merek, '')) = ''`);
    where.push(`(${ors.join(" or ")})`);
  }
  const q = String(data.q ?? "").trim();
  if (q && !opts.skipQ) {
    where.push(
      ...tokenClauses(q, params, (m) =>
        m(`lower(concat_ws(' ', t.nama, t.kode, t.part_number, t.part_numbers_alt, t.merek, t.kode_pajak))`),
      ),
    );
  }
  const filter = String(data.filter ?? "semua");
  if (!opts.skipFilter && OPNAME_FILTER_SQL[filter]) where.push(`(${OPNAME_FILTER_SQL[filter]})`);
  const from = opDate(data.dateFrom);
  const to = opDate(data.dateTo);
  if (!opts.skipDate && from) {
    params.push(from);
    where.push(`t.dicek_pada >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`);
  }
  if (!opts.skipDate && to) {
    params.push(to);
    where.push(`t.dicek_pada < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
  }
  return where;
}

function mapOpnameItem(row: Record<string, unknown>): OpnameItem {
  const log = row.log_id != null;
  return {
    ...mapProduct(row),
    statusCek: String(row.status_cek ?? "BELUM_DICEK") as OpnameItem["statusCek"],
    hasil: log ? (String(row.hasil) as OpnameItem["hasil"]) : null,
    stokFisik: log ? Number(row.stok_fisik) : null,
    selisih: log ? Number(row.log_selisih) : null,
    stokSebelum: log ? Number(row.log_sebelum) : null,
    stokSesudah: log ? Number(row.log_sesudah) : null,
    dicekPada: log ? opIso(row.dicek_pada) : null,
    petugas: String(row.log_petugas ?? ""),
    catatan: String(row.log_catatan ?? ""),
    draftTotal: Number(row.draft_total ?? 0),
    draft: opJson(row.draft_rincian).map(opEntry),
    resetPada: log ? opIso(row.reset_pada) : null,
    resetOleh: String(row.reset_oleh ?? ""),
  };
}

export async function opnameSummary(data: { kategori?: unknown; merek?: unknown }): Promise<OpnameSummary> {
  const me = await requireStaff();
  assertOpnameView(me);
  const db = await sql();
  const params: unknown[] = [];
  const where = opnameWhere({ kategori: data?.kategori, merek: data?.merek }, params);
  const [row] = await db.query<Record<string, number>>(
    `select
       count(*)::int as total,
       count(*) filter (where t.status_cek = 'SUDAH_DICEK')::int as sudah,
       count(*) filter (where t.status_cek = 'BELUM_DICEK')::int as belum,
       count(*) filter (where t.status_cek = 'PERLU_CEK_ULANG')::int as ulang,
       count(*) filter (where t.status_cek = 'SUDAH_DICEK' and t.hasil <> 'SESUAI')::int as selisih,
       count(*) filter (where t.status_cek = 'SUDAH_DICEK' and t.hasil = 'FISIK_HABIS')::int as habis,
       count(*) filter (where t.stok <= 0)::int as sistem0,
       count(*) filter (where t.draft_n > 0)::int as draft
     from (${OPNAME_BASE}) t ${where.length ? `where ${where.join(" and ")}` : ""}`,
    params,
  );
  const total = Number(row?.total ?? 0);
  const sudah = Number(row?.sudah ?? 0);
  return {
    total,
    sudah,
    belum: Number(row?.belum ?? 0),
    ulang: Number(row?.ulang ?? 0),
    selisih: Number(row?.selisih ?? 0),
    habis: Number(row?.habis ?? 0),
    sistem0: Number(row?.sistem0 ?? 0),
    draft: Number(row?.draft ?? 0),
    progress: total > 0 ? Math.floor((sudah * 100) / total) : 0,
  };
}

export async function opnameList(data: {
  q?: unknown;
  kategori?: unknown;
  merek?: unknown;
  filter?: unknown;
  dateFrom?: unknown;
  dateTo?: unknown;
  page?: unknown;
  all?: unknown;
}) {
  const me = await requireStaff();
  assertOpnameView(me);
  const db = await sql();
  const params: unknown[] = [];
  const where = opnameWhere(data, params);
  const clause = where.length ? `where ${where.join(" and ")}` : "";
  const page = Math.max(1, Number(data.page ?? 1) || 1);
  const perPage = data.all ? 100000 : OPNAME_PER_PAGE;
  const [countRow] = await db.query<{ n: number }>(`select count(*)::int as n from (${OPNAME_BASE}) t ${clause}`, params);
  const rows = await db.query<Record<string, unknown>>(
    `select t.* from (${OPNAME_BASE}) t ${clause} order by ${OPNAME_ORDER} limit ${perPage} offset ${(page - 1) * perPage}`,
    params,
  );
  const cats = (await kategoriList(db, "plain")).map((kategori) => ({ kategori }));
  // Pilihan merek = merek yang ada di hasil saat ini (kata cari, kategori, status), tanpa filter merek itu sendiri.
  const optParams: unknown[] = [];
  const optWhere = opnameWhere({ ...data, merek: [] }, optParams);
  const optClause = optWhere.length ? `and ${optWhere.join(" and ")}` : "";
  const mereksAll = await db.query<{ merek: string }>(
    `select merek from (select distinct btrim(t.merek) as merek from (${OPNAME_BASE}) t where btrim(coalesce(t.merek, '')) <> '' ${optClause}) m order by lower(merek)`,
    optParams,
  );
  const [tanpa] = await db.query<{ n: number }>(
    `select count(*)::int as n from (${OPNAME_BASE}) t where btrim(coalesce(t.merek, '')) = '' ${optClause}`,
    optParams,
  );
  return {
    total: Number(countRow?.n ?? 0),
    page,
    perPage,
    categories: cats.map((c) => String(c.kategori)).sort((a, b) => a.localeCompare(b, "id", { sensitivity: "base" })),
    mereks: mereksAll.map((r) => String(r.merek)),
    adaTanpaMerek: Number(tanpa?.n ?? 0) > 0,
    items: rows.map(mapOpnameItem),
  };
}

/** Barang untuk halaman Cek Barang + 5 pemeriksaan terakhirnya. stokDilihat dan openedAt dibaca bersamaan di server. */
export async function opnameGetItem(data: { productId: number }) {
  const me = await requireStaff();
  assertOpnameView(me);
  const db = await sql();
  const id = Number(data?.productId);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Barang tidak valid.");
  const rows = await db.query<Record<string, unknown>>(`select t.* from (${OPNAME_BASE}) t where t.id = $1`, [id]);
  if (!rows[0]) throw new Error("Barang tidak ditemukan.");
  const item = mapOpnameItem(rows[0]);
  const logs = await db.query<Record<string, unknown>>(
    `select id, stok_sebelum, stok_fisik, selisih, stok_sesudah, hasil, catatan, petugas_nama, dicek_pada
     from stock_opname_logs where product_id = $1 order by dicek_pada desc, id desc limit 5`,
    [id],
  );
  const drafts = await db.query<Record<string, unknown>>(
    `select id, lokasi, jumlah, qty_input as qty, satuan_input as satuan, petugas_nama as petugas, diubah_pada as diubah, catatan
     from stock_opname_draft where product_id = $1 order by lokasi`,
    [id],
  );
  const [mut] = drafts.length
    ? await db.query<{ n: number; net: number }>(
        `select count(*)::int as n, coalesce(sum(selisih), 0)::int as net from stock_opname_mutasi
         where product_id = $1 and tanggal >= (select min(diubah_pada) from stock_opname_draft where product_id = $1)`,
        [id],
      )
    : [{ n: 0, net: 0 }];
  const lokasiRows = await db.query<{ lokasi: string }>(
    `select lokasi from stock_opname_draft group by lokasi order by max(diubah_pada) desc limit 20`,
  );
  const lokasiList = [...new Set([...lokasiRows.map((r) => String(r.lokasi)).filter((l) => !/gudang/i.test(l)), "Toko", "Etalase"])];
  return {
    item,
    drafts: drafts.map((r) => ({ ...opEntry(r), catatan: String(r.catatan ?? "") })),
    draftMutasi: { n: Number(mut?.n ?? 0), net: Number(mut?.net ?? 0) },
    lokasiList,
    openedAt: new Date().toISOString(),
    recent: logs.map((r) => ({
      id: Number(r.id),
      stokSebelum: Number(r.stok_sebelum),
      stokFisik: Number(r.stok_fisik),
      selisih: Number(r.selisih),
      stokSesudah: Number(r.stok_sesudah),
      hasil: String(r.hasil) as OpnameLog["hasil"],
      catatan: String(r.catatan ?? ""),
      petugas: String(r.petugas_nama ?? ""),
      dicekPada: opIso(r.dicek_pada) ?? "",
    })),
  };
}

export async function opnameSave(data: {
  productId: number;
  fisik: number;
  catatan?: string;
  token: string;
  openedAt?: string;
  expectedStok: number;
}): Promise<OpnameSaveResult> {
  const me = await requireStaff();
  assertAdmin(me);
  const productId = Number(data?.productId);
  const fisik = Number(data?.fisik);
  const expected = Number(data?.expectedStok);
  if (!Number.isInteger(productId) || productId <= 0) throw new Error("Barang tidak valid.");
  if (!Number.isInteger(fisik) || fisik < 0 || fisik > 999_999_999) throw new Error("Jumlah fisik harus bilangan bulat 0 atau lebih.");
  if (!Number.isInteger(expected)) throw new Error("Data pemeriksaan tidak lengkap. Muat ulang halaman.");
  const token = String(data?.token ?? "").trim();
  if (!token || token.length > 100) throw new Error("Kode pemeriksaan tidak valid. Muat ulang halaman.");
  const db = await sql();
  let result: OpnameSaveResult;
  try {
    const [row] = await db.query<{ r: OpnameSaveResult | string }>(`select shop_opname_save($1::jsonb) as r`, [
      JSON.stringify({
        productId,
        fisik,
        catatan: String(data?.catatan ?? ""),
        token,
        openedAt: opIso(data?.openedAt) ?? "",
        expectedStok: expected,
        actor: me.username,
        actorName: me.name,
      }),
    ]);
    result = (typeof row?.r === "string" ? JSON.parse(row.r) : row?.r) as OpnameSaveResult;
  } catch (error) {
    throw new Error(cleanError(error));
  }
  if (!result) throw new Error("Pemeriksaan gagal disimpan. Coba lagi.");
  if (result.ok && !result.duplikat) {
    const [prod] = await db.query<{ kode: string; nama: string }>(`select kode, nama from products where id = $1`, [productId]);
    await audit(
      me,
      `Stok Opname ${prod?.kode ?? `#${productId}`} ${prod?.nama ?? ""}: sistem ${result.stokSebelum}, fisik ${result.stokFisik}, selisih ${result.selisih}${result.disesuaikan ? `, stok jadi ${result.stokSesudah}` : ""}`.trim(),
    );
  }
  return result;
}

/** Barang berikutnya untuk tombol "Lanjut ke Barang Berikutnya": utamakan yang belum dicek / perlu cek ulang, sesuai filter yang sedang dipakai. */
export async function opnameNext(data: { productId: number; q?: unknown; kategori?: unknown; merek?: unknown; filter?: unknown }) {
  const me = await requireStaff();
  assertOpnameView(me);
  const db = await sql();
  const current = Number(data?.productId);
  if (!Number.isInteger(current) || current <= 0) throw new Error("Barang tidak valid.");
  const params: unknown[] = [];
  const where = opnameWhere(data, params, { skipDate: true });
  let clause = "";
  if (where.length) {
    // Barang yang baru disimpan tetap ikut daftar (walau tak lagi cocok dengan filter) supaya posisinya diketahui.
    params.push(current);
    clause = `where (${where.join(" and ")}) or t.id = $${params.length}`;
  }
  const rows = await db.query<{ id: number; status_cek: string; rn: number }>(
    `select t.id, t.status_cek, row_number() over (order by ${OPNAME_ORDER})::int as rn
     from (${OPNAME_BASE}) t ${clause} order by ${OPNAME_ORDER}`,
    params,
  );
  const at = rows.find((r) => Number(r.id) === current);
  const others = rows.filter((r) => Number(r.id) !== current);
  if (!at || others.length === 0) return { nextId: null as number | null, sisa: 0 };
  const open = (r: { status_cek: string }) => r.status_cek !== "SUDAH_DICEK";
  const after = others.filter((r) => Number(r.rn) > Number(at.rn));
  const before = others.filter((r) => Number(r.rn) < Number(at.rn));
  const pick = after.find(open) ?? before.find(open) ?? after[0] ?? before[0] ?? null;
  return { nextId: pick ? Number(pick.id) : null, sisa: others.filter(open).length };
}

export async function opnameHistory(data: {
  q?: unknown;
  kategori?: unknown;
  productId?: unknown;
  onlyDiff?: unknown;
  belumDiterapkan?: unknown;
  dateFrom?: unknown;
  dateTo?: unknown;
  page?: unknown;
  all?: unknown;
}) {
  const me = await requireStaff();
  assertOpnameView(me);
  const db = await sql();
  const params: unknown[] = [];
  const where: string[] = [];
  const pid = Number(data?.productId);
  if (Number.isInteger(pid) && pid > 0) {
    params.push(pid);
    where.push(`l.product_id = $${params.length}`);
  }
  const categories = opKategori(data?.kategori);
  if (categories.length) {
    params.push(categories);
    where.push(`lower(btrim(p.kategori)) = any($${params.length}::text[])`);
  }
  const q = String(data?.q ?? "").trim();
  if (q) {
    where.push(
      ...tokenClauses(q, params, (m) =>
        m(`lower(concat_ws(' ', l.nama, l.kode, p.part_number, p.part_numbers_alt, p.merek, p.kode_pajak, l.petugas_nama, l.catatan))`),
      ),
    );
  }
  if (data?.onlyDiff) where.push(`l.hasil <> 'SESUAI'`);
  if (data?.belumDiterapkan) where.push(`(not l.disesuaikan and l.selisih <> 0)`);
  const from = opDate(data?.dateFrom);
  const to = opDate(data?.dateTo);
  if (from) {
    params.push(from);
    where.push(`l.dicek_pada >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`);
  }
  if (to) {
    params.push(to);
    where.push(`l.dicek_pada < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
  }
  const clause = where.length ? `where ${where.join(" and ")}` : "";
  const page = Math.max(1, Number(data?.page ?? 1) || 1);
  const perPage = data?.all ? 100000 : OPNAME_PER_PAGE;
  const from_ = `stock_opname_logs l left join products p on p.id = l.product_id`;
  const [countRow] = await db.query<{ n: number }>(`select count(*)::int as n from ${from_} ${clause}`, params);
  const rows = await db.query<Record<string, unknown>>(
    `select l.*, p.part_number, p.part_numbers_alt, p.merek, p.kategori, p.kode_pajak,
       (l.disesuaikan and p.id is not null and p.stok = l.stok_sesudah
         and l.id = (select x.id from stock_opname_logs x where x.product_id = l.product_id order by x.dicek_pada desc, x.id desc limit 1)) as bisa_kembali,
       (not l.disesuaikan and l.selisih <> 0 and p.id is not null and p.stok = l.stok_sesudah
         and l.id = (select y.id from stock_opname_logs y where y.product_id = l.product_id order by y.dicek_pada desc, y.id desc limit 1)) as bisa_terapkan
     from ${from_} ${clause} order by l.dicek_pada desc, l.id desc limit ${perPage} offset ${(page - 1) * perPage}`,
    params,
  );
  const items: OpnameLog[] = rows.map((r) => ({
    id: Number(r.id),
    productId: r.product_id == null ? null : Number(r.product_id),
    kode: String(r.kode ?? ""),
    nama: String(r.nama ?? ""),
    partNumber: String(r.part_number ?? ""),
    partNumbersAlt: String(r.part_numbers_alt ?? ""),
    merek: String(r.merek ?? ""),
    kategori: String(r.kategori ?? ""),
    kodePajak: String(r.kode_pajak ?? ""),
    satuan: String(r.satuan ?? "Pcs"),
    stokSebelum: Number(r.stok_sebelum),
    stokFisik: Number(r.stok_fisik),
    selisih: Number(r.selisih),
    stokSesudah: Number(r.stok_sesudah),
    hasil: String(r.hasil) as OpnameLog["hasil"],
    disesuaikan: Boolean(r.disesuaikan),
    alasan: String(r.alasan ?? "Stok Opname"),
    catatan: String(r.catatan ?? ""),
    petugas: String(r.petugas_nama ?? ""),
    dicekPada: opIso(r.dicek_pada) ?? "",
    dibukaPada: opIso(r.dibuka_pada),
    mutasi: Number(r.mutasi_selama_cek ?? 0),
    bisaKembali: Boolean(r.bisa_kembali),
    bisaTerapkan: Boolean(r.bisa_terapkan),
    diterapkanPada: opIso(r.diterapkan_pada),
    rincian: r.rincian == null ? null : opJson(r.rincian).map(opEntry),
  }));
  return { total: Number(countRow?.n ?? 0), page, perPage, items };
}

export async function opnameSettings() {
  const me = await requireStaff();
  assertOpnameView(me);
  const db = await sql();
  const [row] = await db.query<{ auto_sync: boolean }>(`select auto_sync from stock_opname_settings where id = 1`);
  return { autoSync: row ? Boolean(row.auto_sync) : true };
}

export async function opnameSaveSettings(data: { autoSync: boolean }) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const autoSync = Boolean(data?.autoSync);
  await db.query(
    `insert into stock_opname_settings (id, auto_sync, updated_at, updated_by) values (1, $1, now(), $2)
     on conflict (id) do update set auto_sync = excluded.auto_sync, updated_at = now(), updated_by = excluded.updated_by`,
    [autoSync, me.username],
  );
  await audit(me, `Pengaturan Stok Opname: sinkron stok otomatis ${autoSync ? "aktif" : "nonaktif"}`);
  return { autoSync };
}

/**
 * Tandai barang yang SUDAH DICEK sebagai "perlu cek ulang". Hanya status; stok dan riwayat tidak berubah.
 * mode: "barang" (satu barang), "filter" (barang yang tampil sesuai pencarian/kategori), "semua" (putaran baru).
 * preview = true hanya menghitung jumlahnya (untuk kotak konfirmasi).
 */
export async function opnameReset(data: {
  mode: "barang" | "filter" | "semua";
  productId?: unknown;
  q?: unknown;
  kategori?: unknown;
  merek?: unknown;
  filter?: unknown;
  preview?: unknown;
}) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const mode = data?.mode === "barang" || data?.mode === "semua" ? data.mode : "filter";
  const params: unknown[] = [];
  const where: string[] = [`t.status_cek = 'SUDAH_DICEK'`];
  let cakupan = "Semua barang (putaran baru)";
  if (mode === "barang") {
    const id = Number(data?.productId);
    if (!Number.isInteger(id) || id <= 0) throw new Error("Barang tidak valid.");
    params.push(id);
    where.push(`t.id = $${params.length}`);
    cakupan = "Satu barang";
  } else if (mode === "filter") {
    const f = opnameWhere({ q: data?.q, kategori: data?.kategori, merek: data?.merek, filter: data?.filter }, params, { skipDate: true });
    where.push(...f);
    const cats = opKategori(data?.kategori);
    const mrk = Array.isArray(data?.merek) ? (data.merek as unknown[]).map((v) => String(v).trim()).filter(Boolean) : [];
    const q = String(data?.q ?? "").trim();
    const parts = [cats.length ? `kategori ${cats.join(", ")}` : "", mrk.length ? `merek ${mrk.join(", ")}` : "", q ? `pencarian "${q}"` : "", String(data?.filter ?? "semua") !== "semua" ? `filter ${String(data?.filter)}` : ""].filter(Boolean);
    cakupan = parts.length ? parts.join(", ") : "Semua barang";
  }
  const clause = where.join(" and ");
  if (data?.preview) {
    const [row] = await db.query<{ n: number }>(`select count(*)::int as n from (${OPNAME_BASE}) t where ${clause}`, params);
    return { jumlah: Number(row?.n ?? 0), cakupan };
  }
  const batch = randomBytes(8).toString("hex");
  params.push(batch, cakupan.slice(0, 200), me.username, me.name);
  const b = params.length - 3;
  const inserted = await db.query<{ id: number }>(
    `insert into stock_opname_reset (product_id, batch_id, cakupan, oleh, oleh_nama)
     select t.id, $${b}, $${b + 1}, $${b + 2}, $${b + 3} from (${OPNAME_BASE}) t where ${clause}
     returning id`,
    params,
  );
  const jumlah = inserted.length;
  if (jumlah > 0) await audit(me, `Stok Opname: ${jumlah} barang ditandai perlu cek ulang (${cakupan})`);
  return { jumlah, cakupan };
}

/** Penandaan cek ulang terakhir yang masih bisa diurungkan. */
export async function opnameResetInfo() {
  const me = await requireStaff();
  assertOpnameView(me);
  const db = await sql();
  const [row] = await db.query<{ batch_id: string; cakupan: string; reset_pada: string; oleh_nama: string; n: number }>(
    `select r.batch_id, r.cakupan, r.reset_pada, r.oleh_nama,
            (select count(*)::int from stock_opname_reset x where x.batch_id = r.batch_id) as n
     from stock_opname_reset r order by r.id desc limit 1`,
  );
  if (!row) return null;
  return { jumlah: Number(row.n), cakupan: String(row.cakupan), pada: opIso(row.reset_pada), oleh: String(row.oleh_nama) };
}

/** Urungkan penandaan cek ulang terakhir (semua barang di batch itu). Status kembali mengikuti pemeriksaan sebelumnya. */
export async function opnameResetUndo() {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const [last] = await db.query<{ batch_id: string }>(`select batch_id from stock_opname_reset order by id desc limit 1`);
  if (!last) return { jumlah: 0 };
  const removed = await db.query<{ id: number }>(`delete from stock_opname_reset where batch_id = $1 returning id`, [last.batch_id]);
  await audit(me, `Stok Opname: urungkan penandaan cek ulang terakhir (${removed.length} barang)`);
  return { jumlah: removed.length };
}

/** Hapus satu catatan riwayat pemeriksaan (Admin). kembalikan = ikut mengembalikan stok ke angka sebelum pemeriksaan. */
export async function opnameDelete(data: { logId: number; kembalikan?: boolean }) {
  const me = await requireStaff();
  assertAdmin(me);
  const logId = Number(data?.logId);
  if (!Number.isInteger(logId) || logId <= 0) throw new Error("Catatan tidak valid.");
  const db = await sql();
  try {
    const [row] = await db.query<{ r: Record<string, unknown> | string }>(`select shop_opname_delete($1::jsonb) as r`, [
      JSON.stringify({ logId, kembalikan: Boolean(data?.kembalikan) }),
    ]);
    const r = (typeof row?.r === "string" ? JSON.parse(row.r) : row?.r) as Record<string, unknown>;
    if (r?.ok) {
      await audit(
        me,
        `Hapus riwayat Stok Opname ${String(r.kode ?? "")} ${String(r.nama ?? "")}${r.dikembalikan ? `, stok dikembalikan menjadi ${String(r.stokSekarang)}` : ""}`.trim(),
      );
    }
    return {
      ok: Boolean(r?.ok),
      dikembalikan: Boolean(r?.dikembalikan),
      stokSekarang: r?.stokSekarang == null ? null : Number(r.stokSekarang),
    };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

const OPNAME_APPLY_REASON: Record<string, string> = {
  tidak_ditemukan: "catatan tidak ditemukan",
  barang_hilang: "barang sudah tidak ada di Master Data",
  sudah_diterapkan: "sudah pernah diterapkan",
  tidak_ada_selisih: "tidak ada selisih",
  bukan_terbaru: "sudah ada pemeriksaan yang lebih baru",
  stok_berubah: "stok barang sudah berubah, periksa ulang barangnya",
};

/** Terapkan hasil pemeriksaan (yang dicatat tanpa sinkron otomatis) ke stok Master Data. Satu per satu, masing-masing atomik. */
export async function opnameApply(data: { logIds: number[] }) {
  const me = await requireStaff();
  assertAdmin(me);
  const ids = [...new Set((Array.isArray(data?.logIds) ? data.logIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
  if (!ids.length) throw new Error("Pilih catatan yang akan diterapkan.");
  const db = await sql();
  let berhasil = 0;
  const gagal: Array<{ nama: string; alasan: string }> = [];
  for (const logId of ids) {
    try {
      const [row] = await db.query<{ r: Record<string, unknown> | string }>(`select shop_opname_apply($1::jsonb) as r`, [JSON.stringify({ logId, actor: me.username })]);
      const r = (typeof row?.r === "string" ? JSON.parse(row.r) : row?.r) as Record<string, unknown>;
      if (r?.ok) {
        berhasil += 1;
        await audit(me, `Terapkan Stok Opname ke stok ${String(r.kode ?? "")} ${String(r.nama ?? "")}: stok jadi ${String(r.stokSesudah)}`.trim());
      } else {
        gagal.push({ nama: String(r?.nama ?? `Catatan #${logId}`), alasan: OPNAME_APPLY_REASON[String(r?.alasan)] ?? "tidak bisa diterapkan" });
      }
    } catch (error) {
      gagal.push({ nama: `Catatan #${logId}`, alasan: cleanError(error) });
    }
  }
  return { berhasil, gagal };
}

/* ----- Hitungan Sementara (draft per lokasi) ----- */

export async function opnameDraftSave(data: { productId: number; lokasi: string; qty: number; unit: "base" | "alt"; catatan?: string }) {
  const me = await requireStaff();
  assertAdmin(me);
  const productId = Number(data?.productId);
  const qty = Number(data?.qty);
  if (!Number.isInteger(productId) || productId <= 0) throw new Error("Barang tidak valid.");
  if (!Number.isInteger(qty) || qty < 0) throw new Error("Jumlah fisik harus bilangan bulat 0 atau lebih.");
  // Lokasi opsional: kosong disimpan sebagai "Tanpa lokasi" (kolom lokasi di database wajib terisi).
  const lokasiDraft = String(data?.lokasi ?? "").replace(/\s+/g, " ").trim() || "Tanpa lokasi";
  if (/gudang/i.test(lokasiDraft)) {
    throw new Error("Stok gudang dihitung terpisah. Pilih \"Gudang\" di atas daftar Stok Opname, jangan dicampur ke hitungan toko.");
  }
  const db = await sql();
  const rows = await db.query<Record<string, unknown>>(`select * from products where id = $1`, [productId]);
  if (!rows[0]) throw new Error("Barang tidak ditemukan.");
  const product = mapProduct(rows[0]);
  const useAlt = data?.unit === "alt" && Boolean(product.satuanAlt) && product.isiSatuanAlt > 0;
  const jumlah = qty * (useAlt ? product.isiSatuanAlt : 1);
  if (jumlah > 999_999_999) throw new Error("Jumlah fisik terlalu besar.");
  try {
    await db.query(`select shop_opname_draft_save($1::jsonb)`, [
      JSON.stringify({
        productId,
        lokasi: lokasiDraft,
        jumlah,
        qty,
        satuanInput: useAlt ? product.satuanAlt : product.satuan,
        catatan: String(data?.catatan ?? ""),
        actor: me.username,
        actorName: me.name,
      }),
    ]);
  } catch (error) {
    throw new Error(cleanError(error));
  }
  return { ok: true };
}

/** Hapus hitungan sementara: satu entri (draftId), semua lokasi satu barang (productId), atau satu lokasi untuk semua barang (lokasi). Stok tidak berubah. */
export async function opnameDraftDelete(data: { draftId?: number | null; productId?: number | null; lokasi?: string }) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const draftId = Number(data?.draftId);
  const productId = Number(data?.productId);
  const lokasi = String(data?.lokasi ?? "").replace(/\s+/g, " ").trim();
  let deleted: Array<{ id: number }> = [];
  if (Number.isInteger(draftId) && draftId > 0) {
    deleted = await db.query<{ id: number }>(`delete from stock_opname_draft where id = $1 returning id`, [draftId]);
  } else if (Number.isInteger(productId) && productId > 0) {
    deleted = await db.query<{ id: number }>(`delete from stock_opname_draft where product_id = $1 returning id`, [productId]);
  } else if (lokasi) {
    deleted = await db.query<{ id: number }>(`delete from stock_opname_draft where lokasi_key = $1 returning id`, [lokasi.toLowerCase()]);
    await audit(me, `Hapus semua hitungan sementara lokasi ${lokasi} (${deleted.length} barang)`);
  } else {
    throw new Error("Pilih hitungan yang akan dihapus.");
  }
  return { dihapus: deleted.length };
}

const DRAFT_BASE = `
  select p.*, d.total, d.jumlah_lokasi, d.tertua, d.rincian,
    (select count(*)::int from stock_opname_mutasi m where m.product_id = p.id and m.tanggal >= d.tertua) as mutasi_n,
    (select coalesce(sum(m.selisih), 0)::int from stock_opname_mutasi m where m.product_id = p.id and m.tanggal >= d.tertua) as mutasi_net
  from products p
  join (
    select product_id, sum(jumlah)::int as total, count(*)::int as jumlah_lokasi, min(diubah_pada) as tertua,
      jsonb_agg(jsonb_build_object('id', id, 'lokasi', lokasi, 'jumlah', jumlah, 'qty', qty_input, 'satuan', satuan_input,
        'petugas', petugas_nama, 'diubah', diubah_pada) order by lokasi) as rincian
    from stock_opname_draft group by product_id
  ) d on d.product_id = p.id`;

export async function opnameDraftList(data: { lokasi?: unknown; q?: unknown; kategori?: unknown; page?: unknown; all?: unknown }) {
  const me = await requireStaff();
  assertOpnameView(me);
  const db = await sql();
  const params: unknown[] = [];
  const where = opnameWhere({ q: data?.q, kategori: data?.kategori }, params, { skipFilter: true, skipDate: true });
  const lokasi = String(data?.lokasi ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (lokasi) {
    params.push(lokasi);
    where.push(`exists (select 1 from stock_opname_draft x where x.product_id = t.id and x.lokasi_key = $${params.length})`);
  }
  const clause = where.length ? `where ${where.join(" and ")}` : "";
  const page = Math.max(1, Number(data?.page ?? 1) || 1);
  const perPage = data?.all ? 100000 : OPNAME_PER_PAGE;
  const [countRow] = await db.query<{ n: number }>(`select count(*)::int as n from (${DRAFT_BASE}) t ${clause}`, params);
  const rows = await db.query<Record<string, unknown>>(
    `select t.* from (${DRAFT_BASE}) t ${clause} order by ${OPNAME_ORDER} limit ${perPage} offset ${(page - 1) * perPage}`,
    params,
  );
  const lokasiRows = await db.query<{ lokasi: string; n: number }>(
    `select min(lokasi) as lokasi, count(distinct product_id)::int as n from stock_opname_draft group by lokasi_key order by min(lokasi)`,
  );
  const items: OpnameDraftItem[] = rows.map((row) => ({
    ...mapProduct(row),
    total: Number(row.total ?? 0),
    jumlahLokasi: Number(row.jumlah_lokasi ?? 0),
    tertua: opIso(row.tertua),
    rincian: opJson(row.rincian).map(opEntry),
    mutasiN: Number(row.mutasi_n ?? 0),
    mutasiNet: Number(row.mutasi_net ?? 0),
  }));
  return {
    total: Number(countRow?.n ?? 0),
    page,
    perPage,
    lokasi: lokasiRows.map((r) => ({ lokasi: String(r.lokasi), n: Number(r.n) })),
    items,
  };
}

/** Konfirmasi total: tiap barang diproses sendiri-sendiri (atomik). Yang gagal tidak menghentikan yang lain. */
export async function opnameDraftConfirm(data: {
  items: Array<{ productId: number; expectedStok: number; token: string }>;
  force?: boolean;
  catatan?: string;
  openedAt?: string;
}) {
  const me = await requireStaff();
  assertAdmin(me);
  const list = (Array.isArray(data?.items) ? data.items : []).slice(0, 200);
  if (!list.length) throw new Error("Pilih barang yang akan dikonfirmasi.");
  const db = await sql();
  const out: Array<{ productId: number; nama: string; r: OpnameConfirmResult | null; error?: string }> = [];
  for (const it of list) {
    const productId = Number(it?.productId);
    const expected = Number(it?.expectedStok);
    const token = String(it?.token ?? "").trim();
    let nama = `Barang #${productId}`;
    try {
      if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(expected) || !token || token.length > 100) throw new Error("Data tidak valid. Muat ulang halaman.");
      const [prod] = await db.query<{ kode: string; nama: string }>(`select kode, nama from products where id = $1`, [productId]);
      if (prod?.nama) nama = prod.nama;
      const [row] = await db.query<{ r: OpnameConfirmResult | string }>(`select shop_opname_draft_confirm($1::jsonb) as r`, [
        JSON.stringify({
          productId,
          token,
          expectedStok: expected,
          force: Boolean(data?.force),
          catatan: String(data?.catatan ?? ""),
          openedAt: opIso(data?.openedAt) ?? "",
          actor: me.username,
          actorName: me.name,
        }),
      ]);
      const r = (typeof row?.r === "string" ? JSON.parse(row.r) : row?.r) as OpnameConfirmResult;
      if (r && r.ok && !("duplikat" in r && r.duplikat)) {
        await audit(
          me,
          `Stok Opname (hitungan sementara) ${prod?.kode ?? `#${productId}`} ${nama}: sistem ${r.stokSebelum}, fisik ${r.stokFisik}, selisih ${r.selisih}${r.disesuaikan ? `, stok jadi ${r.stokSesudah}` : ""}`.trim(),
        );
      }
      out.push({ productId, nama, r });
    } catch (error) {
      out.push({ productId, nama, r: null, error: cleanError(error) });
    }
  }
  return { items: out };
}

/* ===== Stok Gudang =====
   Gudang menyimpan stok berlebih (hanya barang yang ditambahkan ke daftar gudang). Stok toko tetap products.stok.
   Semua jumlah dalam satuan dasar; perubahan atomik dikerjakan fungsi SQL shop_gudang_* (migrasi 0051). */

/** Semua akun boleh melihat daftar stok gudang (seperti Daftar Sparepart); yang tidak diberi izin hanya melihat. */
async function requireGudangView() {
  const me = await readStaff();
  if (!me) throw new Error("Sesi habis. Masuk lagi.");
  return me;
}

/** Riwayat mutasi: Admin, Owner (lihat saja), dan staf yang diberi izin Stok Gudang. */
function gudangRiwayatAllowed(_me: Staff) {
  // Semua akun boleh MELIHAT riwayat; mengubah/menghapus tetap hanya Admin (dicek di fungsi masing-masing).
  return true;
}

/** Boleh menambah barang/stok dan mengambil dari gudang: Admin dan staf yang dipilih Admin. */
async function requireGudangOps() {
  const me = await requireGudangView();
  if (!me.canGudang) throw new Error("Akun Anda hanya dapat melihat Stok Gudang. Minta Admin memberi izin.");
  return me;
}

/** Edit, hapus, dan sesuaikan stok: hanya Admin. */
async function requireGudangAdmin() {
  const me = await requireGudangView();
  assertAdmin(me);
  return me;
}

function gudangJson<T>(value: unknown): T {
  return (typeof value === "string" ? JSON.parse(value) : value) as T;
}

type GudangUnits = { kode: string; nama: string; satuan: string; satuanAlt: string; isiSatuanAlt: number };

async function gudangProductUnits(productId: number): Promise<GudangUnits> {
  const db = await sql();
  const [p] = await db.query<{ kode: string; nama: string; satuan: string; satuan_alt: string; isi_satuan_alt: number }>(
    `select kode, nama, satuan, satuan_alt, isi_satuan_alt from products where id = $1`,
    [productId],
  );
  if (!p) throw new Error("Barang tidak ditemukan di Daftar Sparepart.");
  return { kode: p.kode, nama: p.nama, satuan: p.satuan, satuanAlt: p.satuan_alt, isiSatuanAlt: Number(p.isi_satuan_alt) };
}

/** Jumlah + satuan pilihan (dasar/besar) menjadi satuan dasar, memakai isi per Dus dari Master Data. */
async function gudangQty(productId: unknown, qty: unknown, unit: unknown) {
  const id = Number(productId);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Barang tidak valid.");
  const q = Number(qty);
  if (!Number.isInteger(q) || q < 0 || q > 999_999_999) throw new Error("Jumlah harus bilangan bulat 0 atau lebih.");
  const units = await gudangProductUnits(id);
  const alt = unit === "alt";
  if (alt && !hasAltUnit(units.satuanAlt, units.isiSatuanAlt)) throw new Error("Barang ini tidak punya satuan besar. Pakai satuan dasar.");
  const jumlah = toBaseQty(q, alt ? "alt" : "base", units.isiSatuanAlt);
  if (jumlah > 999_999_999) throw new Error("Jumlah terlalu besar.");
  return { productId: id, qty: q, unit: (alt ? "alt" : "base") as "alt" | "base", jumlah, units };
}

function gudangFmt(base: number, u: GudangUnits) {
  return formatQtyPack(base, u.satuan, u.satuanAlt, u.isiSatuanAlt);
}

function gudangFail(r: { alasan?: string; sisa?: number }, u: GudangUnits) {
  const sisa = gudangFmt(Number(r.sisa ?? 0), u);
  if (r.alasan === "gudang_kurang") return `Stok gudang tidak cukup. Sisa ${sisa}.`;
  if (r.alasan === "toko_kurang") return `Stok toko tidak cukup untuk dibatalkan (sisa ${sisa}); sebagian barang sudah terjual. Pakai Sesuaikan stok.`;
  return "Perubahan tidak dapat diproses.";
}

function gudangWhere(data: { q?: unknown; kategori?: unknown; merek?: unknown; hanyaStok?: unknown }, params: unknown[], opts: { skipMerek?: boolean } = {}) {
  const where: string[] = [];
  const q = String(data?.q ?? "").trim();
  if (q) {
    const kataSql = kataClause(q, params, (n) => `(p.nama ilike $${n} or p.part_number ilike $${n} or p.part_numbers_alt ilike $${n} or p.kode ilike $${n} or p.merek ilike $${n} or p.kode_pajak ilike $${n})`);
    if (kataSql) where.push(kataSql);
  }
  const kategori = String(data?.kategori ?? "").trim();
  if (kategori) {
    params.push(kategori.toLowerCase());
    where.push(`lower(btrim(p.kategori)) = $${params.length}`);
  }
  where.push(...katMerekSql({ merek: data?.merek }, params, "p.kategori", "p.merek", { skipKategori: true, skipMerek: opts.skipMerek }));
  if (data?.hanyaStok) where.push(`g.stok > 0`);
  return where;
}

const GUDANG_PER_PAGE = 30;

export async function gudangList(data: { q?: unknown; kategori?: unknown; merek?: unknown; hanyaStok?: unknown; page?: unknown }) {
  const me = await requireGudangView();
  const db = await sql();
  const params: unknown[] = [];
  const where = gudangWhere(data, params);
  const clause = where.length ? `where ${where.join(" and ")}` : "";
  const page = Math.max(1, Number(data?.page ?? 1) || 1);
  const [count] = await db.query<{ n: number; ada_stok: number }>(
    `select count(*)::int as n, count(*) filter (where g.stok > 0)::int as ada_stok
     from gudang_items g join products p on p.id = g.product_id ${clause}`,
    params,
  );
  const rowParams = [...params];
  const rankGudang = relevanceCase(data?.q, rowParams, "p.");
  const rows = await db.query<Record<string, unknown>>(
    `select g.product_id, p.kode, p.part_number, p.part_numbers_alt, p.nama, p.kategori, p.merek, p.kode_pajak,
            p.satuan, p.satuan_alt, p.isi_satuan_alt, p.harga_jual, p.harga_jual_alt, g.stok as stok_gudang, p.stok as stok_toko,
            (select l.tanggal from gudang_log l where l.product_id = g.product_id and l.tipe = 'OPNAME' order by l.tanggal desc, l.id desc limit 1) as opname_pada,
            (select l.jumlah from gudang_log l where l.product_id = g.product_id and l.tipe = 'OPNAME' order by l.tanggal desc, l.id desc limit 1) as opname_selisih
     from gudang_items g join products p on p.id = g.product_id
     ${clause}
     order by (btrim(coalesce(p.kategori, '')) = '') asc, lower(btrim(coalesce(p.kategori, ''))), ${rankGudang}, lower(p.nama), p.id
     limit ${GUDANG_PER_PAGE} offset ${(page - 1) * GUDANG_PER_PAGE}`,
    rowParams,
  );
  const cats = await db.query<{ kategori: string }>(
    `select distinct btrim(p.kategori) as kategori from gudang_items g join products p on p.id = g.product_id
     where btrim(coalesce(p.kategori, '')) <> '' order by 1`,
  );
  // Pilihan merek = merek yang ada di hasil saat ini (kata cari, kategori, hanya yang ada stok), tanpa filter merek itu sendiri.
  const optParams: unknown[] = [];
  const optWhere = gudangWhere(data, optParams, { skipMerek: true });
  const optClause = optWhere.length ? `and ${optWhere.join(" and ")}` : "";
  const mereksG = await db.query<{ merek: string }>(
    `select merek from (select distinct btrim(p.merek) as merek from gudang_items g join products p on p.id = g.product_id where btrim(coalesce(p.merek, '')) <> '' ${optClause}) m order by lower(merek)`,
    optParams,
  );
  const [tanpaG] = await db.query<{ n: number }>(
    `select count(*)::int as n from gudang_items g join products p on p.id = g.product_id where btrim(coalesce(p.merek, '')) = '' ${optClause}`,
    optParams,
  );
  const items: GudangItem[] = rows.map((row) => ({
    productId: Number(row.product_id),
    kode: String(row.kode ?? ""),
    partNumber: String(row.part_number ?? ""),
    partNumbersAlt: String(row.part_numbers_alt ?? ""),
    nama: String(row.nama ?? ""),
    kategori: String(row.kategori ?? ""),
    merek: String(row.merek ?? ""),
    kodePajak: String(row.kode_pajak ?? ""),
    satuan: String(row.satuan ?? "Pcs"),
    satuanAlt: String(row.satuan_alt ?? ""),
    isiSatuanAlt: Number(row.isi_satuan_alt ?? 0),
    stokGudang: Number(row.stok_gudang ?? 0),
    stokToko: Number(row.stok_toko ?? 0),
    hargaJual: Number(row.harga_jual ?? 0),
    hargaJualAlt: Number(row.harga_jual_alt ?? 0),
    opnamePada: row.opname_pada ? new Date(String(row.opname_pada)).toISOString() : null,
    opnameSelisih: row.opname_pada ? Number(row.opname_selisih ?? 0) : null,
  }));
  return {
    items,
    total: Number(count?.n ?? 0),
    adaStok: Number(count?.ada_stok ?? 0),
    page,
    perPage: GUDANG_PER_PAGE,
    kategori: cats.map((c) => String(c.kategori)).filter(Boolean),
    mereks: mereksG.map((r) => String(r.merek)),
    adaTanpaMerek: Number(tanpaG?.n ?? 0) > 0,
    bisaUbah: Boolean(me.canGudang),
    admin: me.role === "Admin",
  };
}

/** Cari barang di Master Data untuk ditambahkan ke gudang (barang yang sudah ada di gudang ditandai). */
export async function gudangSearchMaster(data: { q: string; limit?: number; kategori?: string[]; merek?: string[] }): Promise<GudangPickItem[]> {
  await requireGudangOps();
  const q = String(data?.q ?? "").trim();
  const db = await sql();
  const limit = Math.min(Math.max(Number(data?.limit ?? 40) || 40, 1), 5000);
  // Tanpa kata kunci: tampilkan semua barang (urut kategori, nama). Dengan kata kunci: tiap kata harus cocok
  // di salah satu kolom, urutannya bebas ("meditran 6x4l" menemukan "MEDITRAN SX 15W-40 6X4L").
  const words = q.split(/\s+/).filter(Boolean).slice(0, 6);
  const params: unknown[] = [];
  const conds = words.map((word) => {
    params.push(`%${word}%`);
    const n = params.length;
    return `(p.nama ilike $${n} or p.part_number ilike $${n} or p.part_numbers_alt ilike $${n} or p.kode ilike $${n} or p.merek ilike $${n} or p.kode_pajak ilike $${n} or p.kategori ilike $${n})`;
  });
  const kategori = Array.isArray(data?.kategori) ? data.kategori.map((v) => String(v).trim().toLowerCase()).filter(Boolean) : [];
  if (kategori.length) {
    params.push(kategori);
    conds.push(`lower(btrim(p.kategori)) = any($${params.length}::text[])`);
  }
  conds.push(...katMerekSql({ merek: data?.merek }, params, "p.kategori", "p.merek", { skipKategori: true }));
  let orderBy = "lower(p.kategori), lower(p.nama)";
  if (q) {
    orderBy = `${relevanceCase(q, params, "p.")}, lower(p.nama)`;
  }
  params.push(limit);
  const rows = await db.query<Record<string, unknown>>(
    `select p.id, p.kode, p.part_number, p.part_numbers_alt, p.nama, p.kategori, p.merek, p.kode_pajak,
            p.satuan, p.satuan_alt, p.isi_satuan_alt, p.stok,
            exists (select 1 from gudang_items g where g.product_id = p.id) as sudah,
            (select g.stok from gudang_items g where g.product_id = p.id) as stok_gudang
     from products p
     where ${conds.length ? conds.join(" and ") : "true"}
     order by ${orderBy}
     limit $${params.length}`,
    params,
  );
  return rows.map((row) => ({
    productId: Number(row.id),
    kode: String(row.kode ?? ""),
    partNumber: String(row.part_number ?? ""),
    partNumbersAlt: String(row.part_numbers_alt ?? ""),
    nama: String(row.nama ?? ""),
    kategori: String(row.kategori ?? ""),
    merek: String(row.merek ?? ""),
    kodePajak: String(row.kode_pajak ?? ""),
    satuan: String(row.satuan ?? "Pcs"),
    satuanAlt: String(row.satuan_alt ?? ""),
    isiSatuanAlt: Number(row.isi_satuan_alt ?? 0),
    stokToko: Number(row.stok ?? 0),
    stokGudang: row.stok_gudang == null ? null : Number(row.stok_gudang),
    sudahDiGudang: Boolean(row.sudah),
  }));
}

/** Tambah barang ke daftar gudang dan/atau tambah stok gudang. Jumlah 0 hanya mendaftarkan barang baru. */
export async function gudangTambah(data: { productId: number; qty: number; unit: "base" | "alt"; catatan?: string }) {
  const me = await requireGudangOps();
  const c = await gudangQty(data?.productId, data?.qty, data?.unit);
  const db = await sql();
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_gudang_tambah($1::jsonb) as r`, [
      JSON.stringify({
        productId: c.productId,
        jumlah: c.jumlah,
        qty: c.qty,
        unit: c.unit,
        catatan: String(data?.catatan ?? ""),
        actor: me.username,
        actorName: me.name,
        autoCek: me.role === "Admin",
      }),
    ]);
    const r = gudangJson<{ ok: boolean; baru: boolean; stokGudang: number; logId: number | null }>(row?.r);
    await audit(
      me,
      c.jumlah > 0
        ? `Stok Gudang ${r.baru ? "tambah barang + " : ""}tambah stok ${c.units.kode} ${c.units.nama}: +${gudangFmt(c.jumlah, c.units)}, stok gudang ${gudangFmt(r.stokGudang, c.units)}`
        : `Stok Gudang tambah barang ${c.units.kode} ${c.units.nama}`,
    );
    return { ok: true as const, baru: Boolean(r.baru), stokGudang: Number(r.stokGudang), logId: r.logId == null ? null : Number(r.logId) };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Pesan push ke Admin / pemohon untuk permintaan pindah stok. Gagal kirim tidak membatalkan data. */
async function pushPindahReq(db: ChatDb, usernames: string[], id: number, title: string, body: string) {
  if (!usernames.length) return;
  try {
    await Promise.race([
      sendChatPush(db, usernames, { title, body, tag: `pindah-${id}`, target: "g:persetujuan", soft: true }),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
  } catch {
    /* notifikasi gagal tidak masalah; data tetap tersimpan */
  }
}

/**
 * Ambil dari gudang: stok gudang berkurang, stok toko bertambah.
 * Admin: langsung dipindahkan. Staf yang diberi izin: hanya MENGAJUKAN; stok baru berpindah setelah Admin menyetujui.
 */
export async function gudangPindah(data: { productId: number; qty: number; unit: "base" | "alt"; catatan?: string }) {
  const me = await requireGudangOps();
  const c = await gudangQty(data?.productId, data?.qty, data?.unit);
  if (c.jumlah <= 0) throw new Error("Jumlah harus lebih dari 0.");
  const db = await sql();
  try {
    if (me.role !== "Admin") {
      const [g] = await db.query<{ stok: number }>(`select stok from gudang_items where product_id = $1`, [c.productId]);
      if (!g) throw new Error("Barang ini belum ada di daftar gudang.");
      if (c.jumlah > Number(g.stok)) throw new Error(`Stok gudang tidak cukup. Sisa ${gudangFmt(Number(g.stok), c.units)}.`);
      const [ada] = await db.query<{ n: number }>(
        `select count(*)::int as n from gudang_pindah_req where product_id = $1 and diminta_oleh = $2 and status = 'menunggu'`,
        [c.productId, me.username],
      );
      if (Number(ada?.n ?? 0) > 0) throw new Error("Permintaan pindah untuk barang ini masih menunggu persetujuan Admin. Batalkan dulu kalau ingin mengubahnya.");
      const [req] = await db.query<{ id: number }>(
        `insert into gudang_pindah_req (product_id, jumlah, qty_input, satuan_input, catatan, diminta_oleh, diminta_nama)
         values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [c.productId, c.jumlah, c.qty, c.unit, String(data?.catatan ?? "").trim().slice(0, 300), me.username, me.name],
      );
      await audit(me, `Stok Gudang ajukan pindah ke toko ${c.units.kode} ${c.units.nama}: ${gudangFmt(c.jumlah, c.units)} (menunggu Admin)`);
      const admins = await db.query<{ username: string }>(`select username from staff where status = 'Aktif' and role = 'Admin'`);
      await pushPindahReq(db, admins.map((a) => String(a.username)), Number(req.id), "Permintaan pindah stok", `${me.name}: ${c.units.nama} ${gudangFmt(c.jumlah, c.units)} dari gudang ke toko.`);
      return { ok: true as const, menunggu: true as const, requestId: Number(req.id) };
    }
    const [row] = await db.query<{ r: unknown }>(`select shop_gudang_pindah($1::jsonb) as r`, [
      JSON.stringify({
        productId: c.productId,
        jumlah: c.jumlah,
        qty: c.qty,
        unit: c.unit,
        catatan: String(data?.catatan ?? ""),
        actor: me.username,
        actorName: me.name,
        autoCek: true,
      }),
    ]);
    const r = gudangJson<{ ok: boolean; alasan?: string; sisa?: number; stokGudang?: number; stokToko?: number }>(row?.r);
    if (!r?.ok) throw new Error(gudangFail(r ?? {}, c.units));
    await audit(me, `Stok Gudang ambil ke toko ${c.units.kode} ${c.units.nama}: ${gudangFmt(c.jumlah, c.units)}, sisa gudang ${gudangFmt(Number(r.stokGudang), c.units)}`);
    return { ok: true as const, menunggu: false as const, stokGudang: Number(r.stokGudang), stokToko: Number(r.stokToko) };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

function gudangReqRow(row: Record<string, unknown>) {
  const u: GudangUnits = {
    kode: String(row.kode ?? ""),
    nama: String(row.nama ?? ""),
    satuan: String(row.satuan ?? "Pcs"),
    satuanAlt: String(row.satuan_alt ?? ""),
    isiSatuanAlt: Number(row.isi_satuan_alt ?? 0),
  };
  const jumlah = Number(row.jumlah);
  const stokGudang = Number(row.stok_gudang ?? 0);
  const stokToko = Number(row.stok_toko ?? 0);
  const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : "");
  return {
    id: Number(row.id),
    productId: Number(row.product_id),
    kode: u.kode,
    nama: u.nama,
    kodePajak: String(row.kode_pajak ?? ""),
    partNumber: String(row.part_number ?? ""),
    partNumbersAlt: String(row.part_numbers_alt ?? ""),
    kategori: String(row.kategori ?? ""),
    merek: String(row.merek ?? ""),
    satuan: u.satuan,
    satuanAlt: u.satuanAlt,
    isiSatuanAlt: u.isiSatuanAlt,
    jumlah,
    jumlahLabel: gudangFmt(jumlah, u),
    stokGudang,
    stokToko,
    stokGudangLabel: gudangFmt(stokGudang, u),
    stokTokoLabel: gudangFmt(stokToko, u),
    /** Stok gudang sekarang kurang dari yang diminta: Admin perlu mengurangi jumlah atau menolak. */
    gudangKurang: String(row.status) === "menunggu" && jumlah > stokGudang,
    catatan: String(row.catatan ?? ""),
    status: String(row.status ?? "menunggu") as "menunggu" | "disetujui" | "ditolak" | "dibatalkan",
    dimintaOleh: String(row.diminta_oleh ?? ""),
    dimintaNama: String(row.diminta_nama ?? ""),
    dimintaPada: iso(row.diminta_pada),
    diprosesNama: String(row.diproses_nama ?? ""),
    diprosesPada: iso(row.diproses_pada),
    alasanTolak: String(row.alasan_tolak ?? ""),
  };
}

const GUDANG_REQ_SELECT = `select r.*, p.kode, p.nama, p.kode_pajak, p.part_number, p.part_numbers_alt, p.kategori, p.merek, p.satuan, p.satuan_alt, p.isi_satuan_alt,
       p.stok as stok_toko, coalesce(g.stok, 0) as stok_gudang
     from gudang_pindah_req r
     join products p on p.id = r.product_id
     left join gudang_items g on g.product_id = r.product_id`;

/** Permintaan pindah stok. Admin melihat semua; staf berizin hanya miliknya sendiri. */
export async function gudangReqList() {
  // Semua akun boleh melihat daftar permintaan; hanya Admin yang memproses, dan pemohon membatalkan miliknya sendiri.
  const me = await requireGudangView();
  const db = await sql();
  const own = "";
  const params: unknown[] = [];
  const menunggu = await db.query<Record<string, unknown>>(
    `${GUDANG_REQ_SELECT} where r.status = 'menunggu' ${own} order by r.diminta_pada asc, r.id asc`,
    params,
  );
  const selesai = await db.query<Record<string, unknown>>(
    `${GUDANG_REQ_SELECT} where r.status <> 'menunggu' ${own} order by coalesce(r.diproses_pada, r.diminta_pada) desc, r.id desc limit 30`,
    params,
  );
  const tandai = (rows: Array<Record<string, unknown>>) => rows.map((r) => ({ ...gudangReqRow(r), milikSaya: String(r.diminta_oleh) === me.username }));
  return { admin: me.role === "Admin", bisaAjukan: Boolean(me.canGudang), menunggu: tandai(menunggu), selesai: tandai(selesai) };
}

/** Jumlah permintaan yang menunggu (untuk penanda di tab). */
export async function gudangReqCount() {
  const me = await readStaff();
  if (!me) return { menunggu: 0 };
  const db = await sql();
  const [row] = await db.query<{ n: number }>(`select count(*)::int as n from gudang_pindah_req where status = 'menunggu'`);
  return { menunggu: Number(row?.n ?? 0) };
}

/**
 * Kotak masuk pindah stok untuk lencana menu dan kartu di dalam aplikasi (dipanggil berkala oleh shell).
 * Admin: jumlah permintaan yang menunggu + permintaan terbaru. Staf berizin: hasil terbaru permintaannya (disetujui/ditolak).
 */
export async function gudangReqInbox() {
  type Latest = { ts: number; id: number; kind: "baru" | "disetujui" | "ditolak"; nama: string; jumlahLabel: string; oleh: string; alasan: string };
  const none = { pending: 0, latest: null as Latest | null };
  const me = await readStaff();
  if (!me || (me.role !== "Admin" && !me.canGudang)) return none;
  const db = await sql();
  if (me.role === "Admin") {
    // Satu query: barang terbaru yang menunggu + total yang menunggu (count over) sebelum limit.
    const [row] = await db.query<Record<string, unknown>>(`${GUDANG_REQ_SELECT.replace("select r.*,", "select count(*) over() as total_menunggu, r.*,")} where r.status = 'menunggu' order by r.diminta_pada desc, r.id desc limit 1`);
    if (!row) return { pending: 0, latest: null as Latest | null };
    const r = gudangReqRow(row);
    return { pending: Number(row.total_menunggu ?? 1), latest: { ts: Date.parse(r.dimintaPada) || 0, id: r.id, kind: "baru" as const, nama: r.nama, jumlahLabel: r.jumlahLabel, oleh: r.dimintaNama, alasan: "" } };
  }
  const [row] = await db.query<Record<string, unknown>>(
    `${GUDANG_REQ_SELECT} where r.diminta_oleh = $1 and r.status in ('disetujui', 'ditolak') order by r.diproses_pada desc, r.id desc limit 1`,
    [me.username],
  );
  if (!row) return none;
  const r = gudangReqRow(row);
  return { pending: 0, latest: { ts: Date.parse(r.diprosesPada) || 0, id: r.id, kind: r.status as "disetujui" | "ditolak", nama: r.nama, jumlahLabel: r.jumlahLabel, oleh: r.diprosesNama, alasan: r.alasanTolak } };
}

/** Admin menyetujui: stok dipindahkan saat itu juga (dicek ulang di database). jumlah boleh dikurangi, tidak boleh ditambah. */
export async function gudangReqSetujui(data: { id: number; jumlah?: number }) {
  const me = await requireGudangAdmin();
  const id = Number(data?.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Permintaan tidak valid.");
  const db = await sql();
  try {
    const [req] = await db.query<Record<string, unknown>>(`${GUDANG_REQ_SELECT} where r.id = $1`, [id]);
    if (!req) throw new Error("Permintaan tidak ditemukan.");
    const units = gudangReqRow(req);
    const jumlah = data?.jumlah == null ? units.jumlah : Number(data.jumlah);
    if (!Number.isInteger(jumlah) || jumlah <= 0 || jumlah > units.jumlah) throw new Error(`Jumlah persetujuan harus 1 sampai ${units.jumlahLabel}.`);
    const [row] = await db.query<{ r: unknown }>(`select shop_gudang_req_setujui($1::jsonb) as r`, [
      JSON.stringify({ id, jumlah, actor: me.username, actorName: me.name }),
    ]);
    const r = gudangJson<{ ok: boolean; alasan?: string; sisa?: number; stokGudang?: number; stokToko?: number }>(row?.r);
    const u: GudangUnits = { kode: units.kode, nama: units.nama, satuan: units.satuan, satuanAlt: units.satuanAlt, isiSatuanAlt: units.isiSatuanAlt };
    if (!r?.ok) throw new Error(gudangFail(r ?? {}, u) + " Permintaan tetap menunggu: kurangi jumlahnya atau tolak.");
    await audit(me, `Stok Gudang setujui pindah ke toko ${units.kode} ${units.nama}: ${gudangFmt(jumlah, u)} (diajukan ${units.dimintaNama}), sisa gudang ${gudangFmt(Number(r.stokGudang), u)}`);
    await pushPindahReq(db, [units.dimintaOleh], id, "Permintaan pindah stok disetujui", `${units.nama}: ${gudangFmt(jumlah, u)} sudah dipindah ke toko.`);
    return { ok: true as const, stokGudang: Number(r.stokGudang), stokToko: Number(r.stokToko) };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

export async function gudangReqTolak(data: { id: number; alasan?: string }) {
  const me = await requireGudangAdmin();
  const id = Number(data?.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Permintaan tidak valid.");
  const alasan = String(data?.alasan ?? "").trim().slice(0, 300);
  const db = await sql();
  try {
    const [req] = await db.query<Record<string, unknown>>(
      `update gudang_pindah_req set status = 'ditolak', diproses_oleh = $2, diproses_nama = $3, diproses_pada = now(), alasan_tolak = $4
       where id = $1 and status = 'menunggu' returning id, product_id, diminta_oleh, jumlah`,
      [id, me.username, me.name, alasan],
    );
    if (!req) throw new Error("Permintaan sudah diproses atau tidak ditemukan.");
    const [p] = await db.query<{ nama: string }>(`select nama from products where id = $1`, [Number(req.product_id)]);
    await audit(me, `Stok Gudang tolak permintaan pindah ke toko ${p?.nama ?? ""}${alasan ? `: ${alasan}` : ""}`);
    await pushPindahReq(db, [String(req.diminta_oleh)], id, "Permintaan pindah stok ditolak", `${p?.nama ?? "Barang"}${alasan ? `: ${alasan}` : ""}`);
    return { ok: true as const };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Pemohon membatalkan permintaannya sendiri selama masih menunggu (Admin boleh membatalkan milik siapa pun). */
export async function gudangReqBatal(data: { id: number }) {
  const me = await requireGudangOps();
  const id = Number(data?.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Permintaan tidak valid.");
  const db = await sql();
  try {
    const [req] = await db.query<{ id: number }>(
      me.role === "Admin"
        ? `update gudang_pindah_req set status = 'dibatalkan', diproses_oleh = $2, diproses_nama = $3, diproses_pada = now() where id = $1 and status = 'menunggu' returning id`
        : `update gudang_pindah_req set status = 'dibatalkan', diproses_oleh = $2, diproses_nama = $3, diproses_pada = now() where id = $1 and status = 'menunggu' and diminta_oleh = $2 returning id`,
      [id, me.username, me.name],
    );
    if (!req) throw new Error("Permintaan sudah diproses atau bukan milik Anda.");
    await audit(me, `Stok Gudang batalkan permintaan pindah ke toko #${id}`);
    return { ok: true as const };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Simpan ke gudang: stok toko berkurang, stok gudang bertambah (kebalikan Ambil). */
export async function gudangSetor(data: { productId: number; qty: number; unit: "base" | "alt"; catatan?: string }) {
  const me = await requireGudangOps();
  const c = await gudangQty(data?.productId, data?.qty, data?.unit);
  if (c.jumlah <= 0) throw new Error("Jumlah harus lebih dari 0.");
  const db = await sql();
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_gudang_setor($1::jsonb) as r`, [
      JSON.stringify({
        productId: c.productId,
        jumlah: c.jumlah,
        qty: c.qty,
        unit: c.unit,
        catatan: String(data?.catatan ?? ""),
        actor: me.username,
        actorName: me.name,
        autoCek: me.role === "Admin",
      }),
    ]);
    const r = gudangJson<{ ok: boolean; alasan?: string; sisa?: number; stokGudang?: number; stokToko?: number }>(row?.r);
    if (!r?.ok) throw new Error(r?.alasan === "toko_kurang" ? `Stok toko tidak cukup. Sisa ${gudangFmt(Number(r.sisa ?? 0), c.units)}.` : gudangFail(r ?? {}, c.units));
    await audit(me, `Stok Gudang simpan ke gudang ${c.units.kode} ${c.units.nama}: ${gudangFmt(c.jumlah, c.units)}, stok gudang ${gudangFmt(Number(r.stokGudang), c.units)}, sisa toko ${gudangFmt(Number(r.stokToko), c.units)}`);
    return { ok: true as const, stokGudang: Number(r.stokGudang), stokToko: Number(r.stokToko) };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

const GUDANG_LOG_PER_PAGE = 15;

export async function gudangLogs(data: { q?: unknown; tipe?: unknown; belumDicek?: unknown; productId?: unknown; page?: unknown }) {
  const me = await requireGudangView();
  if (!gudangRiwayatAllowed(me)) throw new Error("Riwayat mutasi gudang hanya untuk Admin, Owner, dan staf yang diberi izin Stok Gudang.");
  const db = await sql();
  const params: unknown[] = [];
  const where: string[] = [];
  const q = String(data?.q ?? "").trim();
  if (q) {
    const kataSql = kataClause(q, params, (n) => `(p.nama ilike $${n} or p.part_number ilike $${n} or p.kode ilike $${n} or l.oleh_nama ilike $${n} or l.catatan ilike $${n})`);
    if (kataSql) where.push(kataSql);
  }
  const tipe = String(data?.tipe ?? "");
  if (tipe === "MASUK" || tipe === "PINDAH" || tipe === "SETOR" || tipe === "KOREKSI" || tipe === "OPNAME") {
    params.push(tipe);
    where.push(`l.tipe = $${params.length}`);
  }
  if (data?.belumDicek) where.push(`l.tipe in ('MASUK', 'PINDAH', 'SETOR') and not l.dicek`);
  const productId = Number(data?.productId);
  if (Number.isInteger(productId) && productId > 0) {
    params.push(productId);
    where.push(`l.product_id = $${params.length}`);
  }
  const clause = where.length ? `where ${where.join(" and ")}` : "";
  const page = Math.max(1, Number(data?.page ?? 1) || 1);
  const [count] = await db.query<{ n: number; belum: number }>(
    `select count(*)::int as n, (select count(*)::int from gudang_log where tipe in ('MASUK', 'PINDAH', 'SETOR') and not dicek) as belum
     from gudang_log l left join products p on p.id = l.product_id ${clause}`,
    params,
  );
  const rows = await db.query<Record<string, unknown>>(
    `select l.id, l.product_id, l.tipe, l.jumlah, l.qty_input, l.satuan_input, l.catatan, l.oleh, l.oleh_nama, l.tanggal,
            l.dicek, l.dicek_nama, l.dicek_pada, l.diubah_nama, l.diubah_pada,
            coalesce(p.kode, '') as kode, coalesce(p.nama, '(barang dihapus)') as nama, coalesce(p.part_number, '') as part_number,
            p.part_numbers_alt, p.merek, p.kode_pajak,
            coalesce(p.satuan, 'Pcs') as satuan, coalesce(p.satuan_alt, '') as satuan_alt, coalesce(p.isi_satuan_alt, 0) as isi_satuan_alt,
            exists (select 1 from gudang_items g where g.product_id = l.product_id) as item_ada
     from gudang_log l left join products p on p.id = l.product_id
     ${clause}
     order by l.tanggal desc, l.id desc
     limit ${GUDANG_LOG_PER_PAGE} offset ${(page - 1) * GUDANG_LOG_PER_PAGE}`,
    params,
  );
  const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
  const items: GudangLog[] = rows.map((row) => ({
    id: Number(row.id),
    productId: Number(row.product_id),
    kode: String(row.kode ?? ""),
    nama: String(row.nama ?? ""),
    partNumbersAlt: String(row.part_numbers_alt ?? ""), merek: String(row.merek ?? ""), kodePajak: String(row.kode_pajak ?? ""),
      partNumber: String(row.part_number ?? ""),
    satuan: String(row.satuan ?? "Pcs"),
    satuanAlt: String(row.satuan_alt ?? ""),
    isiSatuanAlt: Number(row.isi_satuan_alt ?? 0),
    tipe: row.tipe as GudangLog["tipe"],
    jumlah: Number(row.jumlah ?? 0),
    qtyInput: Number(row.qty_input ?? 0),
    satuanInput: row.satuan_input === "alt" ? "alt" : "base",
    catatan: String(row.catatan ?? ""),
    oleh: String(row.oleh ?? ""),
    olehNama: String(row.oleh_nama ?? ""),
    tanggal: iso(row.tanggal) ?? new Date().toISOString(),
    dicek: Boolean(row.dicek),
    dicekNama: String(row.dicek_nama ?? ""),
    dicekPada: iso(row.dicek_pada),
    diubahNama: String(row.diubah_nama ?? ""),
    diubahPada: iso(row.diubah_pada),
    itemAda: Boolean(row.item_ada),
  }));
  return {
    items,
    total: Number(count?.n ?? 0),
    belumDicek: Number(count?.belum ?? 0),
    page,
    perPage: GUDANG_LOG_PER_PAGE,
    admin: me.role === "Admin",
  };
}

/** Edit entri riwayat (Admin): selisih jumlah otomatis dikoreksi ke stok. */
export async function gudangEdit(data: { logId: number; qty: number; unit: "base" | "alt"; catatan?: string }) {
  const me = await requireGudangAdmin();
  const logId = Number(data?.logId);
  if (!Number.isInteger(logId) || logId <= 0) throw new Error("Catatan tidak valid.");
  const db = await sql();
  const [log] = await db.query<{ product_id: number; tipe: string; jumlah: number; qty_input: number; satuan_input: string }>(
    `select product_id, tipe, jumlah, qty_input, satuan_input from gudang_log where id = $1`,
    [logId],
  );
  if (!log) throw new Error("Catatan tidak ditemukan.");
  const units = await gudangProductUnits(Number(log.product_id));
  let jumlah = Number(log.jumlah);
  let qty = Number(log.qty_input);
  let unit: "base" | "alt" = log.satuan_input === "alt" ? "alt" : "base";
  if (log.tipe === "MASUK" || log.tipe === "PINDAH" || log.tipe === "SETOR") {
    const c = await gudangQty(log.product_id, data?.qty, data?.unit);
    jumlah = c.jumlah;
    qty = c.qty;
    unit = c.unit;
  }
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_gudang_edit($1::jsonb) as r`, [
      JSON.stringify({ logId, jumlah, qty, unit, catatan: String(data?.catatan ?? ""), actorName: me.name }),
    ]);
    const r = gudangJson<{ ok: boolean; alasan?: string; sisa?: number; stokGudang?: number }>(row?.r);
    if (!r?.ok) throw new Error(gudangFail(r ?? {}, units));
    await audit(me, `Edit riwayat Stok Gudang ${units.kode} ${units.nama}: ${log.tipe} ${gudangFmt(Number(log.jumlah), units)} jadi ${gudangFmt(jumlah, units)}`);
    return { ok: true as const, stokGudang: Number(r.stokGudang) };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Hapus entri riwayat (Admin) = membatalkan pengaruhnya pada stok. */
export async function gudangHapusLog(data: { logId: number }) {
  const me = await requireGudangAdmin();
  const logId = Number(data?.logId);
  if (!Number.isInteger(logId) || logId <= 0) throw new Error("Catatan tidak valid.");
  const db = await sql();
  const [log] = await db.query<{ product_id: number }>(`select product_id from gudang_log where id = $1`, [logId]);
  if (!log) throw new Error("Catatan tidak ditemukan.");
  const units = await gudangProductUnits(Number(log.product_id));
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_gudang_hapus_log($1::jsonb) as r`, [JSON.stringify({ logId })]);
    const r = gudangJson<{ ok: boolean; alasan?: string; sisa?: number; tipe?: string; stokGudang?: number }>(row?.r);
    if (!r?.ok) throw new Error(gudangFail(r ?? {}, units));
    await audit(me, `Hapus riwayat Stok Gudang ${units.kode} ${units.nama} (${String(r.tipe ?? "")}), stok gudang jadi ${gudangFmt(Number(r.stokGudang), units)}`);
    return { ok: true as const, stokGudang: Number(r.stokGudang) };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Sesuaikan stok gudang ke angka yang benar (Admin); alasan wajib. */
export async function gudangSesuaikan(data: { productId: number; qty: number; unit: "base" | "alt"; catatan: string }) {
  const me = await requireGudangAdmin();
  const c = await gudangQty(data?.productId, data?.qty, data?.unit);
  const db = await sql();
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_gudang_sesuaikan($1::jsonb) as r`, [
      JSON.stringify({ productId: c.productId, target: c.jumlah, catatan: String(data?.catatan ?? ""), actor: me.username, actorName: me.name }),
    ]);
    const r = gudangJson<{ ok: boolean; stokSebelum: number; stokGudang: number }>(row?.r);
    await audit(me, `Sesuaikan Stok Gudang ${c.units.kode} ${c.units.nama}: ${gudangFmt(Number(r.stokSebelum), c.units)} jadi ${gudangFmt(Number(r.stokGudang), c.units)}`);
    return { ok: true as const, stokGudang: Number(r.stokGudang) };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Hapus barang dari daftar gudang (Admin). Master Daftar Sparepart tidak ikut terhapus. */
export async function gudangHapusItem(data: { productId: number; force?: boolean }) {
  const me = await requireGudangAdmin();
  const productId = Number(data?.productId);
  if (!Number.isInteger(productId) || productId <= 0) throw new Error("Barang tidak valid.");
  const units = await gudangProductUnits(productId);
  const db = await sql();
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_gudang_hapus_item($1::jsonb) as r`, [
      JSON.stringify({ productId, force: Boolean(data?.force), actor: me.username, actorName: me.name }),
    ]);
    const r = gudangJson<{ ok: boolean; alasan?: string; sisa?: number; stokDihapus?: number }>(row?.r);
    if (!r?.ok) {
      if (r?.alasan === "masih_ada_stok") return { ok: false as const, masihAdaStok: true as const, sisa: gudangFmt(Number(r.sisa ?? 0), units) };
      throw new Error("Barang tidak dapat dihapus dari daftar gudang.");
    }
    await audit(me, `Hapus dari daftar Stok Gudang ${units.kode} ${units.nama}${Number(r.stokDihapus) > 0 ? `, stok ${gudangFmt(Number(r.stokDihapus), units)} ikut dihapus` : ""}`);
    return { ok: true as const };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Tandai mutasi sudah dicek Admin (nilai=false membatalkan tanda). */
export async function gudangCek(data: { logIds: number[]; nilai?: boolean }) {
  const me = await requireGudangAdmin();
  const ids = (Array.isArray(data?.logIds) ? data.logIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
  if (!ids.length) throw new Error("Pilih catatan yang akan ditandai.");
  const nilai = data?.nilai !== false;
  const db = await sql();
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_gudang_cek($1::jsonb) as r`, [
      JSON.stringify({ logIds: ids, nilai, actor: me.username, actorName: me.name }),
    ]);
    const r = gudangJson<{ jumlah: number }>(row?.r);
    if (Number(r?.jumlah) > 0) await audit(me, `Stok Gudang: ${nilai ? "tandai sudah dicek" : "batalkan tanda dicek"} ${r.jumlah} mutasi`);
    return { ok: true as const, jumlah: Number(r?.jumlah ?? 0) };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Stok Opname gudang (Admin): hasil hitung fisik dibandingkan dengan stok sistem; selisih langsung menyesuaikan stok gudang. */
export async function gudangOpname(data: { productId: number; qty: number; unit: "base" | "alt"; expected: number; catatan?: string }) {
  const me = await requireGudangAdmin();
  const c = await gudangQty(data?.productId, data?.qty, data?.unit);
  const expected = Number(data?.expected);
  if (!Number.isInteger(expected) || expected < 0) throw new Error("Data pemeriksaan tidak lengkap. Muat ulang halaman.");
  const db = await sql();
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_gudang_opname($1::jsonb) as r`, [
      JSON.stringify({ productId: c.productId, fisik: c.jumlah, expectedStok: expected, catatan: String(data?.catatan ?? ""), actor: me.username, actorName: me.name }),
    ]);
    const r = gudangJson<{ ok: boolean; alasan?: string; sisa?: number; stokSebelum?: number; stokFisik?: number; selisih?: number }>(row?.r);
    if (!r?.ok) {
      if (r?.alasan === "berubah") throw new Error(`Stok gudang berubah saat Anda menghitung (sekarang ${gudangFmt(Number(r.sisa ?? 0), c.units)}). Hitung ulang.`);
      throw new Error("Opname tidak dapat disimpan.");
    }
    const selisih = Number(r.selisih ?? 0);
    await audit(
      me,
      `Stok Opname Gudang ${c.units.kode} ${c.units.nama}: sistem ${gudangFmt(Number(r.stokSebelum), c.units)}, fisik ${gudangFmt(Number(r.stokFisik), c.units)}, selisih ${selisih > 0 ? "+" : ""}${selisih}`,
    );
    return { ok: true as const, stokSebelum: Number(r.stokSebelum), stokFisik: Number(r.stokFisik), selisih };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}


/* ===== Stok Opname Gudang (hitungan sementara) =====
   Gudang dan toko dihitung terpisah, tidak pernah dijumlahkan. Hitungan gudang disimpan sebagai draft
   (gudang_opname_draft) yang tidak mengubah stok. Admin menekan Konfirmasi Total, lalu shop_gudang_opname
   menyesuaikan stok gudang. Status: tidak ada opname = BELUM_DICEK; ada tambah/ambil/koreksi setelah opname
   terakhir = PERLU_CEK_ULANG; selain itu SUDAH_DICEK. Migrasi 0052. */

const GUDANG_OPNAME_BASE = `
  select g.product_id, p.kode, p.part_number, p.part_numbers_alt, p.nama, p.kategori, p.merek, p.kode_pajak,
    p.satuan, p.satuan_alt, p.isi_satuan_alt, p.harga_jual, p.harga_jual_alt, g.stok as stok_gudang, p.stok as stok_toko,
    o.id as opname_id, o.tanggal as opname_pada, o.jumlah as opname_selisih, o.qty_input as opname_fisik, o.oleh_nama as opname_oleh,
    (select count(*)::int from gudang_opname_draft d where d.product_id = g.product_id) as draft_n,
    (select coalesce(sum(d.jumlah), 0)::int from gudang_opname_draft d where d.product_id = g.product_id) as draft_total,
    case
      when o.id is null then 'BELUM_DICEK'
      when exists (select 1 from gudang_log m where m.product_id = g.product_id and m.tipe <> 'OPNAME' and m.id > o.id) then 'PERLU_CEK_ULANG'
      else 'SUDAH_DICEK'
    end as status_cek
  from gudang_items g
  join products p on p.id = g.product_id
  left join lateral (
    select l.id, l.tanggal, l.jumlah, l.qty_input, l.oleh_nama
    from gudang_log l where l.product_id = g.product_id and l.tipe = 'OPNAME' order by l.tanggal desc, l.id desc limit 1
  ) o on true`;

const GUDANG_OPNAME_FILTER: Record<string, string> = {
  belum: `t.status_cek = 'BELUM_DICEK'`,
  sudah: `t.status_cek = 'SUDAH_DICEK'`,
  ulang: `t.status_cek = 'PERLU_CEK_ULANG'`,
  draft: `t.draft_n > 0`,
};

function mapGudangOpnameItem(row: Record<string, unknown>): GudangOpnameItem {
  const checked = row.opname_id != null;
  return {
    productId: Number(row.product_id),
    kode: String(row.kode ?? ""),
    partNumber: String(row.part_number ?? ""),
    partNumbersAlt: String(row.part_numbers_alt ?? ""),
    nama: String(row.nama ?? ""),
    kategori: String(row.kategori ?? ""),
    merek: String(row.merek ?? ""),
    kodePajak: String(row.kode_pajak ?? ""),
    satuan: String(row.satuan ?? "Pcs"),
    satuanAlt: String(row.satuan_alt ?? ""),
    isiSatuanAlt: Number(row.isi_satuan_alt ?? 0),
    stokGudang: Number(row.stok_gudang ?? 0),
    stokToko: Number(row.stok_toko ?? 0),
    hargaJual: Number(row.harga_jual ?? 0),
    hargaJualAlt: Number(row.harga_jual_alt ?? 0),
    opnamePada: checked ? opIso(row.opname_pada) : null,
    opnameSelisih: checked ? Number(row.opname_selisih ?? 0) : null,
    statusCek: String(row.status_cek ?? "BELUM_DICEK") as GudangOpnameItem["statusCek"],
    opnameFisik: checked ? Number(row.opname_fisik ?? 0) : null,
    opnameOleh: String(row.opname_oleh ?? ""),
    draftN: Number(row.draft_n ?? 0),
    draftTotal: Number(row.draft_total ?? 0),
  };
}

export async function gudangOpnameList(data: { q?: unknown; kategori?: unknown; filter?: unknown; page?: unknown }) {
  const me = await requireGudangView();
  const db = await sql();
  const params: unknown[] = [];
  const where = gudangWhere({ q: data?.q, kategori: data?.kategori }, params);
  const base = `${GUDANG_OPNAME_BASE} ${where.length ? `where ${where.join(" and ")}` : ""}`;
  const filterSql = GUDANG_OPNAME_FILTER[String(data?.filter ?? "semua")];
  const outer = filterSql ? `where ${filterSql}` : "";
  const page = Math.max(1, Number(data?.page ?? 1) || 1);
  const perPage = 20;

  const [count] = await db.query<{ n: number }>(`select count(*)::int as n from (${base}) t ${outer}`, params);
  const rows = await db.query<Record<string, unknown>>(
    `select t.* from (${base}) t ${outer} order by lower(t.nama), t.product_id limit ${perPage} offset ${(page - 1) * perPage}`,
    params,
  );

  const sParams: unknown[] = [];
  const sWhere = gudangWhere({ kategori: data?.kategori }, sParams);
  const [sum] = await db.query<Record<string, number>>(
    `select count(*)::int as total,
            count(*) filter (where t.status_cek = 'SUDAH_DICEK')::int as sudah,
            count(*) filter (where t.status_cek = 'BELUM_DICEK')::int as belum,
            count(*) filter (where t.status_cek = 'PERLU_CEK_ULANG')::int as ulang,
            count(*) filter (where t.draft_n > 0)::int as draft
     from (${GUDANG_OPNAME_BASE} ${sWhere.length ? `where ${sWhere.join(" and ")}` : ""}) t`,
    sParams,
  );
  const total = Number(sum?.total ?? 0);
  const sudah = Number(sum?.sudah ?? 0);
  const summary: GudangOpnameSummary = {
    total,
    sudah,
    belum: Number(sum?.belum ?? 0),
    ulang: Number(sum?.ulang ?? 0),
    draft: Number(sum?.draft ?? 0),
    progress: total > 0 ? Math.floor((sudah / total) * 100) : 0,
  };
  const cats = await db.query<{ kategori: string }>(
    `select distinct btrim(p.kategori) as kategori from gudang_items g join products p on p.id = g.product_id
     where btrim(coalesce(p.kategori, '')) <> '' order by 1`,
  );
  return {
    items: rows.map(mapGudangOpnameItem),
    total: Number(count?.n ?? 0),
    page,
    perPage,
    summary,
    kategori: cats.map((c) => String(c.kategori)).filter(Boolean),
    bisaHitung: Boolean(me.canGudang),
    admin: me.role === "Admin",
  };
}

/** Satu barang gudang: stok, hitungan sementara, dan opname terakhir. */
export async function gudangOpnameItem(data: { productId: number }) {
  const me = await requireGudangView();
  const id = Number(data?.productId);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Barang tidak valid.");
  const db = await sql();
  const [row] = await db.query<Record<string, unknown>>(`select t.* from (${GUDANG_OPNAME_BASE}) t where t.product_id = $1`, [id]);
  if (!row) throw new Error("Barang ini sudah tidak ada di daftar gudang.");
  const item = mapGudangOpnameItem(row);
  const draftRows = await db.query<Record<string, unknown>>(
    `select id, lokasi, jumlah, qty_input, satuan_input, catatan, petugas, petugas_nama, diubah_pada
     from gudang_opname_draft where product_id = $1 order by lokasi`,
    [id],
  );
  const drafts: GudangDraftEntry[] = draftRows.map((r) => ({
    id: Number(r.id),
    lokasi: String(r.lokasi ?? ""),
    jumlah: Number(r.jumlah ?? 0),
    qty: Number(r.qty_input ?? 0),
    satuan: String(r.satuan_input ?? ""),
    petugas: String(r.petugas_nama ?? ""),
    petugasUsername: String(r.petugas ?? ""),
    diubah: opIso(r.diubah_pada) ?? "",
    catatan: String(r.catatan ?? ""),
  }));
  const [mut] = drafts.length
    ? await db.query<{ n: number }>(
        `select count(*)::int as n from gudang_log
         where product_id = $1 and tipe <> 'OPNAME' and tanggal >= (select min(diubah_pada) from gudang_opname_draft where product_id = $1)`,
        [id],
      )
    : [{ n: 0 }];
  const recentRows = await db.query<Record<string, unknown>>(
    `select id, tanggal, jumlah, qty_input, oleh_nama, catatan from gudang_log
     where product_id = $1 and tipe = 'OPNAME' order by tanggal desc, id desc limit 5`,
    [id],
  );
  const recent: GudangOpnameRecent[] = recentRows.map((r) => ({
    id: Number(r.id),
    tanggal: opIso(r.tanggal) ?? "",
    stokFisik: Number(r.qty_input ?? 0),
    selisih: Number(r.jumlah ?? 0),
    stokSebelum: Number(r.qty_input ?? 0) - Number(r.jumlah ?? 0),
    oleh: String(r.oleh_nama ?? ""),
    catatan: String(r.catatan ?? ""),
  }));
  const lokasiRows = await db.query<{ lokasi: string }>(`select lokasi from gudang_opname_draft group by lokasi order by max(diubah_pada) desc limit 20`);
  return {
    item,
    drafts,
    recent,
    mutasi: Number(mut?.n ?? 0),
    lokasiList: [...new Set(lokasiRows.map((r) => String(r.lokasi)))],
    bisaHitung: Boolean(me.canGudang),
    admin: me.role === "Admin",
    me: me.username,
  };
}

/** Admin dan staf berizin gudang: simpan hitungan satu lokasi. Stok gudang tidak berubah. */
export async function gudangDraftSave(data: { productId: number; lokasi: string; qty: number; unit: "base" | "alt"; catatan?: string }) {
  const me = await requireGudangOps();
  const lokasi = String(data?.lokasi ?? "").trim();
  if (/^(toko|etalase)$/i.test(lokasi)) throw new Error("Hitungan toko dilakukan di Stok Opname pilihan Toko. Di sini isi lokasi di dalam gudang, misalnya Rak A.");
  const c = await gudangQty(data?.productId, data?.qty, data?.unit);
  const db = await sql();
  try {
    await db.query(`select shop_gudang_draft_save($1::jsonb)`, [
      JSON.stringify({
        productId: c.productId,
        lokasi,
        jumlah: c.jumlah,
        qty: c.qty,
        satuanInput: c.unit === "alt" ? c.units.satuanAlt : c.units.satuan,
        catatan: String(data?.catatan ?? ""),
        actor: me.username,
        actorName: me.name,
      }),
    ]);
  } catch (error) {
    throw new Error(cleanError(error));
  }
  return { ok: true as const };
}

/** Hapus hitungan sementara: Admin boleh semua, staf hanya hitungan miliknya. */
export async function gudangDraftDelete(data: { draftId: number }) {
  const me = await requireGudangOps();
  const id = Number(data?.draftId);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Hitungan tidak valid.");
  const db = await sql();
  const rows = await db.query<{ id: number }>(
    `delete from gudang_opname_draft where id = $1 and ($2::boolean or petugas = $3) returning id`,
    [id, me.role === "Admin", me.username],
  );
  if (!rows.length) throw new Error("Hitungan tidak ditemukan, atau dibuat oleh orang lain.");
  return { ok: true as const };
}

/** Admin: konfirmasi total semua lokasi gudang. Di sinilah stok gudang berubah. */
export async function gudangDraftConfirm(data: { productId: number; expected: number; force?: boolean; catatan?: string }): Promise<GudangConfirmResult> {
  const me = await requireGudangAdmin();
  const id = Number(data?.productId);
  const expected = Number(data?.expected);
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(expected) || expected < 0) throw new Error("Data pemeriksaan tidak lengkap. Muat ulang halaman.");
  const units = await gudangProductUnits(id);
  const db = await sql();
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_gudang_draft_confirm($1::jsonb) as r`, [
      JSON.stringify({ productId: id, expectedStok: expected, force: Boolean(data?.force), catatan: String(data?.catatan ?? ""), actor: me.username, actorName: me.name }),
    ]);
    const r = gudangJson<{ ok: boolean; alasan?: string; sisa?: number; jumlahMutasi?: number; total?: number; stokSebelum?: number; stokFisik?: number; selisih?: number }>(row?.r);
    if (!r?.ok) {
      if (r?.alasan === "peringatan") return { ok: false, peringatan: true, jumlahMutasi: Number(r.jumlahMutasi ?? 0), total: Number(r.total ?? 0) };
      if (r?.alasan === "berubah") throw new Error(`Stok gudang berubah saat dihitung (sekarang ${gudangFmt(Number(r.sisa ?? 0), units)}). Muat ulang lalu konfirmasi lagi.`);
      throw new Error("Konfirmasi tidak dapat disimpan.");
    }
    const selisih = Number(r.selisih ?? 0);
    await audit(
      me,
      `Stok Opname Gudang ${units.kode} ${units.nama}: sistem ${gudangFmt(Number(r.stokSebelum), units)}, fisik ${gudangFmt(Number(r.stokFisik), units)}, selisih ${selisih > 0 ? "+" : ""}${selisih}`,
    );
    return { ok: true, stokSebelum: Number(r.stokSebelum), stokFisik: Number(r.stokFisik), selisih };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}


/* ===== Alokasi Faktur (migrasi 0053) =====
   Faktur barang masuk disimpan dulu (semua stok masuk ke toko). Admin / staf berizin Stok Gudang lalu mengatur
   berapa yang ke gudang; sisanya tetap di toko, jadi toko + gudang selalu sama dengan jumlah faktur.
   Alokasi staf berstatus "menunggu_cek" sampai Admin menyetujui atau mengembalikan dengan catatan.
   Perubahan stok atomik dikerjakan fungsi SQL shop_receipt_alokasi / shop_receipt_review. */

type AlokasiStatus = "perlu_alokasi" | "menunggu_cek" | "dikembalikan" | "selesai";

/** Admin dan staf/kasir yang diberi izin Stok Gudang. Owner tidak (hanya melihat laporan). */
async function requireAlokasi() {
  const me = await readStaff();
  if (!me) throw new Error("Sesi habis. Masuk lagi.");
  if (!me.canGudang) throw new Error("Alokasi Faktur hanya untuk Admin dan staf yang diberi izin Stok Gudang.");
  return me;
}

/** Status yang perlu ditindaklanjuti oleh akun ini. Admin: alokasi baru dan yang menunggu cek. Staf: alokasi baru dan yang dikembalikan kepadanya. */
function alokasiTindakanSql(me: Staff, params: unknown[]) {
  if (me.role === "Admin") return `r.alokasi_status in ('perlu_alokasi', 'menunggu_cek')`;
  params.push(me.username);
  return `(r.alokasi_status = 'perlu_alokasi' or (r.alokasi_status = 'dikembalikan' and r.alokasi_oleh = $${params.length}))`;
}

/** Kirim notifikasi HP; tidak boleh menggagalkan penyimpanan. Target "r:ID" membuka faktur di menu Alokasi Faktur. */
async function pushAlokasi(db: ChatDb, usernames: string[], id: number, title: string, body: string, target?: string) {
  if (!usernames.length || !id) return;
  try {
    await Promise.race([
      sendChatPush(db, usernames, { title, body, tag: `alk-${id}`, target: target ?? `r:${id}`, soft: true }),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
  } catch {
    /* notifikasi gagal tidak masalah; data tetap tersimpan */
  }
}

/** Faktur baru masuk: beri tahu Admin dan staf berizin (kecuali yang membuatnya). */
async function notifyFakturBaru(db: ChatDb, me: Staff, id: number, invoiceNo: string, supplierId: number) {
  try {
    const [sup] = await db.query<{ nama: string }>(`select nama from partners where id = $1`, [supplierId]);
    const users = await db.query<{ username: string }>(
      `select username from staff where status = 'Aktif' and username <> $1
         and (role = 'Admin' or (can_gudang and role in ('Kasir', 'Staf')))`,
      [me.username],
    );
    await pushAlokasi(db, users.map((u) => String(u.username)), id, "Faktur baru perlu alokasi", `${invoiceNo}${sup?.nama ? ` dari ${sup.nama}` : ""}: atur berapa yang ke gudang.`);
  } catch {
    /* abaikan */
  }
}

let alokasiRemindAt = 0;
/** Faktur yang belum ditindak lebih dari 1 hari: kirim pengingat (maksimal 1 per faktur per hari). Dicek paling sering tiap 5 menit. */
async function kirimPengingatAlokasi(db: ChatDb) {
  if (Date.now() - alokasiRemindAt < 5 * 60_000) return;
  alokasiRemindAt = Date.now();
  try {
    // Satu UPDATE mengklaim faktur yang jatuh tempo, jadi pengingat tidak terkirim dobel walau banyak akun membuka aplikasi.
    const due = await db.query<{ id: number; invoice_no: string; alokasi_status: string; alokasi_oleh: string }>(
      `update supplier_receipts set pengingat_pada = now()
       where alokasi_status <> 'selesai' and status_diubah < now() - interval '1 day'
         and (pengingat_pada is null or pengingat_pada < now() - interval '1 day')
       returning id, invoice_no, alokasi_status, alokasi_oleh`,
    );
    for (const r of due) {
      const status = String(r.alokasi_status);
      let users: string[];
      if (status === "dikembalikan" && r.alokasi_oleh) {
        users = [String(r.alokasi_oleh)];
      } else if (status === "menunggu_cek" || status === "dikembalikan") {
        users = (await db.query<{ username: string }>(`select username from staff where status = 'Aktif' and role = 'Admin'`)).map((u) => String(u.username));
      } else {
        users = (await db.query<{ username: string }>(
          `select username from staff where status = 'Aktif' and (role = 'Admin' or (can_gudang and role in ('Kasir', 'Staf')))`,
        )).map((u) => String(u.username));
      }
      const label = status === "menunggu_cek" ? "menunggu pengecekan Admin" : status === "dikembalikan" ? "dikembalikan dan belum dikoreksi" : "belum dialokasikan";
      await pushAlokasi(db, users, Number(r.id), "Pengingat: faktur belum selesai", `${r.invoice_no} masih ${label} lebih dari 1 hari.`);
    }
  } catch {
    /* pengingat gagal tidak masalah; dicoba lagi di pengecekan berikutnya */
  }
}

function alokasiRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    invoiceNo: String(row.invoice_no ?? ""),
    receivedAt: row.received_at ? new Date(String(row.received_at)).toISOString() : "",
    supplierName: String(row.supplier_name ?? ""),
    barangPertama: String(row.barang_pertama ?? ""),
    status: String(row.alokasi_status ?? "selesai") as AlokasiStatus,
    statusDiubah: row.status_diubah ? new Date(String(row.status_diubah)).toISOString() : "",
    alokasiOleh: String(row.alokasi_oleh ?? ""),
    alokasiNama: String(row.alokasi_nama ?? ""),
    alokasiPada: row.alokasi_pada ? new Date(String(row.alokasi_pada)).toISOString() : "",
    alokasiCatatan: String(row.alokasi_catatan ?? ""),
    cekNama: String(row.cek_nama ?? ""),
    cekPada: row.cek_pada ? new Date(String(row.cek_pada)).toISOString() : "",
    catatanKembali: String(row.catatan_kembali ?? ""),
    /** Belum selesai dan tidak ada perubahan status lebih dari 1 hari. */
    terlambat: String(row.alokasi_status ?? "selesai") !== "selesai" && row.status_diubah ? Date.now() - new Date(String(row.status_diubah)).getTime() > 86_400_000 : false,
    nItem: Number(row.n_item ?? 0),
    nGudang: Number(row.n_gudang ?? 0),
    nSelisih: Number(row.n_selisih ?? 0),
  };
}

/** Daftar faktur untuk menu Alokasi Faktur (tanpa harga). filter: tindakan (butuh saya), semua, selesai. */
export async function alokasiList(data: { filter?: string; q?: string; page?: number; supplierId?: number; start?: string; end?: string }) {
  const me = await requireAlokasi();
  const db = await sql();
  const filter = data?.filter === "semua" || data?.filter === "selesai" || data?.filter === "selisih" ? data.filter : "tindakan";
  const params: unknown[] = [];
  const where: string[] = ["1=1"];
  if (filter === "tindakan") where.push(alokasiTindakanSql(me, params));
  else if (filter === "selesai") where.push(`r.alokasi_status = 'selesai'`);
  else if (filter === "selisih") where.push(`exists (select 1 from supplier_receipt_lines ls where ls.receipt_id = r.id and ls.selisih > 0)`);
  const q = String(data?.q ?? "").trim();
  if (q) {
    const kataSql = kataClause(q, params, (n) => `(r.invoice_no ilike $${n} or p.nama ilike $${n} or exists (select 1 from supplier_receipt_lines lq join products pq on pq.id = lq.product_id where lq.receipt_id = r.id and (pq.nama ilike $${n} or pq.part_number ilike $${n})))`, true);
    if (kataSql) where.push(kataSql);
  }
  const supplierId = Number(data?.supplierId);
  if (Number.isInteger(supplierId) && supplierId > 0) {
    params.push(supplierId);
    where.push(`r.supplier_id = $${params.length}`);
  }
  const start = String(data?.start ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    params.push(start);
    where.push(`r.received_at >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`);
  }
  const end = String(data?.end ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    params.push(end);
    where.push(`r.received_at < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
  }
  const clause = where.join(" and ");
  const perPage = 20;
  const page = Math.max(1, Number(data?.page ?? 1) || 1);
  const [count] = await db.query<{ n: number }>(`select count(*)::int as n from supplier_receipts r join partners p on p.id = r.supplier_id where ${clause}`, params);
  const rows = await db.query<Record<string, unknown>>(
    `select r.id, r.invoice_no, r.received_at, r.alokasi_status, r.status_diubah, r.alokasi_oleh, r.alokasi_nama, r.alokasi_pada,
            r.alokasi_catatan, r.cek_nama, r.cek_pada, r.catatan_kembali, p.nama as supplier_name,
            (select count(*)::int from supplier_receipt_lines l where l.receipt_id = r.id) as n_item,
            (select count(*)::int from supplier_receipt_lines l where l.receipt_id = r.id and l.ke_gudang > 0) as n_gudang,
            (select count(*)::int from supplier_receipt_lines l where l.receipt_id = r.id and l.selisih > 0) as n_selisih,
            (select pr.nama from supplier_receipt_lines l join products pr on pr.id = l.product_id where l.receipt_id = r.id order by l.id limit 1) as barang_pertama
     from supplier_receipts r join partners p on p.id = r.supplier_id
     where ${clause}
     order by (r.alokasi_status = 'selesai') asc, r.received_at desc, r.id desc
     limit ${perPage} offset ${(page - 1) * perPage}`,
    params,
  );
  // Pemasok untuk filter, jumlah faktur per tahap alur, dan jumlah yang perlu ditindak akun ini (tidak terpengaruh filter).
  const suppliers = await db.query<{ id: number; nama: string }>(
    `select distinct p.id, p.nama from supplier_receipts r join partners p on p.id = r.supplier_id order by p.nama`,
  );
  const statusRows = await db.query<{ s: string; n: number }>(`select alokasi_status as s, count(*)::int as n from supplier_receipts group by 1`);
  const byStatus = Object.fromEntries(statusRows.map((r) => [String(r.s), Number(r.n)])) as Record<string, number>;
  const tp: unknown[] = [];
  const [tind] = await db.query<{ n: number }>(`select count(*)::int as n from supplier_receipts r where ${alokasiTindakanSql(me, tp)}`, tp);
  return {
    total: Number(count?.n ?? 0),
    page,
    perPage,
    isAdmin: me.role === "Admin",
    items: rows.map(alokasiRow),
    suppliers: suppliers.map((r) => ({ id: Number(r.id), nama: String(r.nama) })),
    counts: {
      perlu_alokasi: byStatus.perlu_alokasi ?? 0,
      menunggu_cek: byStatus.menunggu_cek ?? 0,
      dikembalikan: byStatus.dikembalikan ?? 0,
      selesai: byStatus.selesai ?? 0,
      tindakan: Number(tind?.n ?? 0),
    },
  };
}

/** Satu faktur dengan baris barangnya (tanpa harga): jumlah faktur, alokasi gudang, stok toko dan gudang saat ini. */
export async function alokasiGet(data: { id: number }) {
  const me = await requireAlokasi();
  const db = await sql();
  const id = Number(data?.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Faktur tidak ditemukan.");
  const [rec] = await db.query<Record<string, unknown>>(
    `select r.id, r.invoice_no, r.received_at, r.alokasi_status, r.status_diubah, r.alokasi_oleh, r.alokasi_nama, r.alokasi_pada,
            r.alokasi_catatan, r.cek_nama, r.cek_pada, r.catatan_kembali, p.nama as supplier_name
     from supplier_receipts r join partners p on p.id = r.supplier_id where r.id = $1`,
    [id],
  );
  if (!rec) throw new Error("Faktur tidak ditemukan.");
  const lines = await db.query<Record<string, unknown>>(
    `select l.id, l.product_id, l.qty, l.satuan, l.qty_dasar, l.ke_gudang, l.selisih, l.selisih_catatan,
            p.nama, p.part_number, p.part_numbers_alt, p.merek, p.kode_pajak, p.kategori,
            p.satuan as p_satuan, p.stok as stok_toko, g.stok as stok_gudang
     from supplier_receipt_lines l
     join products p on p.id = l.product_id
     left join gudang_items g on g.product_id = l.product_id
     where l.receipt_id = $1
     order by l.id`,
    [id],
  );
  const base = alokasiRow({ ...rec, n_item: lines.length, n_gudang: lines.filter((l) => Number(l.ke_gudang) > 0).length, n_selisih: lines.filter((l) => Number(l.selisih) > 0).length });
  return {
    ...base,
    isAdmin: me.role === "Admin",
    /** Staf hanya boleh mengatur saat status perlu_alokasi, atau dikembalikan kepadanya. Admin selalu boleh. */
    canEdit: me.role === "Admin" || base.status === "perlu_alokasi" || (base.status === "dikembalikan" && base.alokasiOleh === me.username),
    lines: lines.map((l) => {
      const qty = Number(l.qty);
      const qtyDasar = Number(l.qty_dasar);
      const faktor = Math.max(1, Math.round(qtyDasar / Math.max(qty, 1)));
      return {
        lineId: Number(l.id),
        productId: Number(l.product_id),
        nama: String(l.nama ?? ""),
        partNumber: String(l.part_number ?? ""),
        partNumbersAlt: String(l.part_numbers_alt ?? ""),
        merek: String(l.merek ?? ""),
        kodePajak: String(l.kode_pajak ?? ""),
        kategori: String(l.kategori ?? ""),
        qty,
        satuan: String(l.satuan ?? ""),
        satuanDasar: String(l.p_satuan ?? ""),
        faktor,
        qtyDasar,
        /** Dalam satuan baris faktur (mis. Dus). */
        keGudang: Math.floor(Number(l.ke_gudang) / faktor),
        /** Kurang / rusak, dalam satuan baris faktur. Stok toko dikurangi sebesar ini. */
        selisih: Math.floor(Number(l.selisih) / faktor),
        selisihCatatan: String(l.selisih_catatan ?? ""),
        stokToko: Number(l.stok_toko ?? 0),
        stokGudang: l.stok_gudang == null ? null : Number(l.stok_gudang),
      };
    }),
  };
}

/** Simpan alokasi. Admin: langsung selesai. Staf berizin: menunggu pengecekan Admin (Admin diberi notifikasi). */
export async function alokasiSave(data: { id: number; lines: Array<{ lineId: number; keGudang: number; selisih: number; selisihCatatan?: string }>; catatan?: string }) {
  const me = await requireAlokasi();
  const db = await sql();
  const id = Number(data?.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Faktur tidak ditemukan.");
  const lines = (Array.isArray(data?.lines) ? data.lines : []).map((l) => ({
    lineId: Number(l?.lineId),
    keGudang: Number(l?.keGudang),
    selisih: Number(l?.selisih ?? 0),
    selisihCatatan: String(l?.selisihCatatan ?? "").trim().slice(0, 300),
  }));
  if (!lines.length || lines.some((l) => !Number.isInteger(l.lineId) || !Number.isInteger(l.keGudang) || l.keGudang < 0 || !Number.isInteger(l.selisih) || l.selisih < 0)) {
    throw new Error("Jumlah ke gudang dan selisih harus bilangan bulat 0 atau lebih.");
  }
  if (lines.some((l) => l.selisih > 0 && !l.selisihCatatan)) throw new Error("Isi catatan untuk setiap barang yang ada selisihnya (mis. rusak, kurang kirim).");
  const isAdmin = me.role === "Admin";
  if (!isAdmin) {
    // Staf hanya boleh mengatur faktur yang memang menunggu alokasi atau dikembalikan kepadanya.
    const [r] = await db.query<{ alokasi_status: string; alokasi_oleh: string }>(`select alokasi_status, alokasi_oleh from supplier_receipts where id = $1`, [id]);
    if (!r) throw new Error("Faktur tidak ditemukan.");
    const ok = r.alokasi_status === "perlu_alokasi" || (r.alokasi_status === "dikembalikan" && r.alokasi_oleh === me.username);
    if (!ok) throw new Error("Faktur ini sedang menunggu pengecekan Admin atau sudah selesai.");
  }
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_receipt_alokasi($1::jsonb) as r`, [
      JSON.stringify({ receiptId: id, lines, catatan: String(data?.catatan ?? ""), isAdmin, actor: me.username, actorName: me.name }),
    ]);
    const r = gudangJson<{ ok: boolean; invoiceNo: string; status: AlokasiStatus; barangKeGudang: number; barangSelisih?: number }>(row?.r);
    await audit(me, `Alokasi faktur ${r.invoiceNo}: ${r.barangKeGudang > 0 ? `${r.barangKeGudang} barang ke gudang` : "semua di toko"}${Number(r.barangSelisih) > 0 ? `, ${r.barangSelisih} barang ada selisih (kurang/rusak)` : ""}${isAdmin ? " (Admin, selesai)" : " (menunggu cek Admin)"}`);
    if (!isAdmin) {
      const admins = await db.query<{ username: string }>(`select username from staff where status = 'Aktif' and role = 'Admin' and username <> $1`, [me.username]);
      await pushAlokasi(db, admins.map((a) => String(a.username)), id, "Alokasi faktur menunggu pengecekan", `${r.invoiceNo} sudah dialokasikan oleh ${me.name}. Silakan periksa.`);
    }
    return { ok: true as const, invoiceNo: r.invoiceNo, status: r.status };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Admin memeriksa alokasi staf: setuju (selesai) atau kembalikan dengan catatan (staf diberi notifikasi). */
export async function alokasiReview(data: { id: number; aksi: "setuju" | "kembalikan"; catatan?: string }) {
  const me = await requireAlokasi();
  assertAdmin(me);
  const db = await sql();
  const id = Number(data?.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Faktur tidak ditemukan.");
  const aksi = data?.aksi === "kembalikan" ? "kembalikan" : "setuju";
  const catatan = String(data?.catatan ?? "").trim();
  if (aksi === "kembalikan" && !catatan) throw new Error("Catatan wajib diisi saat mengembalikan ke staf.");
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_receipt_review($1::jsonb) as r`, [
      JSON.stringify({ receiptId: id, aksi, catatan, actor: me.username, actorName: me.name }),
    ]);
    const r = gudangJson<{ ok: boolean; invoiceNo: string; alokasiOleh: string; alokasiNama?: string }>(row?.r);
    await audit(me, aksi === "setuju" ? `Setujui alokasi faktur ${r.invoiceNo}` : `Kembalikan alokasi faktur ${r.invoiceNo} ke ${r.alokasiNama || r.alokasiOleh}: ${catatan}`);
    if (r.alokasiOleh && r.alokasiOleh !== me.username) {
      await pushAlokasi(
        db,
        [r.alokasiOleh],
        id,
        aksi === "setuju" ? "Alokasi faktur disetujui" : "Alokasi faktur dikembalikan",
        aksi === "setuju" ? `${r.invoiceNo} sudah dicek Admin.` : `${r.invoiceNo}: ${catatan}`,
      );
    }
    return { ok: true as const, invoiceNo: r.invoiceNo, aksi };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Untuk lencana menu dan kartu pemberitahuan: jumlah faktur yang perlu tindakan saya, dan peristiwa terbaru. */
export async function alokasiInbox() {
  type Latest = { ts: number; id: number; invoiceNo: string; supplierName: string; status: AlokasiStatus; fromName: string; catatan: string; pengingat: boolean };
  const none = { pending: 0, latest: null as Latest | null };
  const me = await readStaff();
  if (!me || !me.canGudang) return none;
  const db = await sql();
  await kirimPengingatAlokasi(db);
  const params: unknown[] = [];
  const cond = alokasiTindakanSql(me, params);
  const [n] = await db.query<{ n: number }>(`select count(*)::int as n from supplier_receipts r where ${cond}`, params);
  const rows = await db.query<Record<string, unknown>>(
    `select r.id, r.invoice_no, r.alokasi_status, r.alokasi_nama, r.cek_nama, r.catatan_kembali, p.nama as supplier_name,
            (extract(epoch from greatest(r.status_diubah, coalesce(r.pengingat_pada, r.status_diubah))) * 1000)::bigint as ts,
            (r.pengingat_pada is not null and r.pengingat_pada >= r.status_diubah) as pengingat
     from supplier_receipts r join partners p on p.id = r.supplier_id
     where ${cond}
     order by greatest(r.status_diubah, coalesce(r.pengingat_pada, r.status_diubah)) desc limit 1`,
    params,
  );
  const r = rows[0];
  if (!r) return { pending: Number(n?.n ?? 0), latest: null as Latest | null };
  const status = String(r.alokasi_status) as AlokasiStatus;
  return {
    pending: Number(n?.n ?? 0),
    latest: {
      ts: Number(r.ts),
      id: Number(r.id),
      invoiceNo: String(r.invoice_no),
      supplierName: String(r.supplier_name ?? ""),
      status,
      fromName: status === "menunggu_cek" ? String(r.alokasi_nama ?? "") : status === "dikembalikan" ? String(r.cek_nama ?? "") : "",
      catatan: String(r.catatan_kembali ?? ""),
      pengingat: Boolean(r.pengingat),
    } as Latest,
  };
}


/* ===== Perlu diambil dari gudang ===== */
/** Barang yang stok tokonya sudah di bawah (atau sama dengan) stok minimum tetapi masih ada di gudang.
 *  Saran jumlah: isi toko sampai 2x stok minimum, paling banyak sebesar stok gudang (satuan dasar). */
const GUDANG_PERLU_PER_PAGE = 12;
/** Jumlah barang yang perlu diambil dari gudang (untuk tanda di tab). Aturannya sama dengan daftar Perlu Diambil. Boleh dilihat semua akun. */
export async function gudangPerluCount() {
  const me = await readStaff();
  if (!me) return { habis: 0, menipis: 0 };
  const db = await sql();
  const [cnt] = await db.query<{ habis: number; menipis: number }>(
    `select (count(*) filter (where p.stok <= 0))::int as habis, (count(*) filter (where p.stok > 0))::int as menipis
     from gudang_items g join products p on p.id = g.product_id
     where g.stok > 0 and p.stok_min > 0 and p.stok <= p.stok_min`,
  );
  return { habis: Number(cnt?.habis ?? 0), menipis: Number(cnt?.menipis ?? 0) };
}

export async function gudangPerluDiambil(data: { q?: string; page?: number; status?: string }) {
  const me = await requireGudangView();
  const db = await sql();
  const params: unknown[] = [];
  const conds = String(data?.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 6).map((word) => {
    params.push(`%${word}%`);
    const n = params.length;
    return `(p.nama ilike $${n} or p.part_number ilike $${n} or p.part_numbers_alt ilike $${n} or p.kode ilike $${n} or p.merek ilike $${n} or p.kode_pajak ilike $${n} or p.kategori ilike $${n})`;
  });
  const baseExtra = conds.length ? ` and ${conds.join(" and ")}` : "";
  // Filter: "habis" = stok toko 0 (gudang masih ada, paling mendesak), "menipis" = stok toko masih ada tapi sudah di bawah/sama dengan minimum.
  const status = data?.status === "habis" || data?.status === "menipis" ? data.status : "";
  const extra = baseExtra + (status === "habis" ? " and p.stok <= 0" : status === "menipis" ? " and p.stok > 0" : "");
  const [cnt] = await db.query<{ habis: number; menipis: number }>(
    `select (count(*) filter (where p.stok <= 0))::int as habis, (count(*) filter (where p.stok > 0))::int as menipis
     from gudang_items g join products p on p.id = g.product_id
     where g.stok > 0 and p.stok_min > 0 and p.stok <= p.stok_min${baseExtra}`,
    params,
  );
  const page = Math.max(1, Math.floor(Number(data?.page ?? 1)) || 1);
  const rows = await db.query<Record<string, unknown>>(
    `select count(*) over()::int as total_rows, p.id as product_id, p.kode, p.part_number, p.part_numbers_alt, p.nama, p.kategori, p.merek, p.kode_pajak,
            p.satuan, p.satuan_alt, p.isi_satuan_alt, p.harga_jual, p.harga_jual_alt, p.stok as stok_toko, p.stok_min, g.stok as stok_gudang
     from gudang_items g join products p on p.id = g.product_id
     where g.stok > 0 and p.stok_min > 0 and p.stok <= p.stok_min${extra}
     order by (p.stok <= 0) desc, (p.stok::float / p.stok_min) asc, lower(p.nama) asc
     limit ${GUDANG_PERLU_PER_PAGE} offset ${(page - 1) * GUDANG_PERLU_PER_PAGE}`,
    params,
  );
  let total = Number(rows[0]?.total_rows ?? 0);
  // Halaman di luar jangkauan (mis. setelah barang terakhir di halaman itu diambil): total tetap dihitung agar halaman bisa dikoreksi.
  if (rows.length === 0 && page > 1) {
    const [c] = await db.query<{ n: number }>(
      `select count(*)::int as n from gudang_items g join products p on p.id = g.product_id
       where g.stok > 0 and p.stok_min > 0 and p.stok <= p.stok_min${extra}`,
      params,
    );
    total = Number(c?.n ?? 0);
  }
  return {
    page,
    total,
    perPage: GUDANG_PERLU_PER_PAGE,
    bisaUbah: Boolean(me.canGudang),
    jumlahHabis: Number(cnt?.habis ?? 0),
    jumlahMenipis: Number(cnt?.menipis ?? 0),
    items: rows.map((row) => {
      const stokToko = Number(row.stok_toko ?? 0);
      const stokMin = Number(row.stok_min ?? 0);
      const stokGudang = Number(row.stok_gudang ?? 0);
      return {
        productId: Number(row.product_id),
        kode: String(row.kode ?? ""),
        partNumber: String(row.part_number ?? ""),
        partNumbersAlt: String(row.part_numbers_alt ?? ""),
        nama: String(row.nama ?? ""),
        kategori: String(row.kategori ?? ""),
        merek: String(row.merek ?? ""),
        kodePajak: String(row.kode_pajak ?? ""),
        satuan: String(row.satuan ?? "Pcs"),
        satuanAlt: String(row.satuan_alt ?? ""),
        isiSatuanAlt: Number(row.isi_satuan_alt ?? 0),
        stokGudang,
        stokToko,
        hargaJual: Number(row.harga_jual ?? 0),
        hargaJualAlt: Number(row.harga_jual_alt ?? 0),
        opnamePada: null,
        opnameSelisih: null,
        stokMin,
        saran: Math.max(1, Math.min(stokGudang, stokMin * 2 - stokToko)),
      };
    }),
  };
}

/* ===== Laporan nilai stok toko dan gudang ===== */
/** Nilai stok (stok x harga beli satuan dasar) toko dan gudang terpisah, per kategori, plus barang gudang yang lama tidak bergerak.
 *  Hanya Admin dan Owner (memuat harga beli). "Bergerak" = ada tambah stok / ambil ke toko / koreksi di gudang; opname tidak dihitung. */
export async function laporanGudang(data: { hari?: number }) {
  const me = await readStaff();
  if (!me) throw new Error("Sesi habis. Masuk lagi.");
  if (me.role !== "Admin" && me.role !== "Owner") throw new Error("Laporan nilai stok hanya untuk Admin dan Owner.");
  const db = await sql();
  const hari = [30, 60, 90, 180, 365].includes(Number(data?.hari)) ? Number(data?.hari) : 90;
  const [sum] = await db.query<Record<string, unknown>>(
    `select coalesce(sum(p.stok * p.harga_beli) filter (where p.stok > 0), 0)::bigint as nilai_toko,
            count(*) filter (where p.stok > 0)::int as item_toko,
            (select coalesce(sum(g.stok * pg.harga_beli), 0)::bigint from gudang_items g join products pg on pg.id = g.product_id where g.stok > 0) as nilai_gudang,
            (select count(*)::int from gudang_items g where g.stok > 0) as item_gudang
     from products p`,
  );
  const kategori = await db.query<Record<string, unknown>>(
    `select kat, sum(nilai_toko)::bigint as nilai_toko, sum(nilai_gudang)::bigint as nilai_gudang from (
       select coalesce(nullif(btrim(p.kategori), ''), 'Tanpa kategori') as kat, greatest(p.stok, 0) * p.harga_beli as nilai_toko, 0 as nilai_gudang from products p
       union all
       select coalesce(nullif(btrim(p.kategori), ''), 'Tanpa kategori'), 0, g.stok * p.harga_beli from gudang_items g join products p on p.id = g.product_id
     ) x group by kat having sum(nilai_toko) + sum(nilai_gudang) > 0 order by sum(nilai_toko) + sum(nilai_gudang) desc limit 30`,
  );
  const diam = await db.query<Record<string, unknown>>(
    `select p.id as product_id, p.nama, p.kode, p.part_number, p.kategori, p.satuan, p.satuan_alt, p.isi_satuan_alt, g.stok as stok_gudang,
            (g.stok * p.harga_beli)::bigint as nilai, t.terakhir,
            floor(extract(epoch from (now() - t.terakhir)) / 86400)::int as hari_diam
     from gudang_items g
     join products p on p.id = g.product_id
     cross join lateral (
       select coalesce((select max(l.tanggal) from gudang_log l where l.product_id = g.product_id and l.tipe <> 'OPNAME'), g.ditambah_pada) as terakhir
     ) t
     where g.stok > 0 and t.terakhir < now() - ($1::int * interval '1 day')
     order by nilai desc, t.terakhir asc
     limit 300`,
    [hari],
  );
  const [diamTotal] = await db.query<{ n: number; nilai: number }>(
    `select count(*)::int as n, coalesce(sum(g.stok * p.harga_beli), 0)::bigint as nilai
     from gudang_items g join products p on p.id = g.product_id
     cross join lateral (
       select coalesce((select max(l.tanggal) from gudang_log l where l.product_id = g.product_id and l.tipe <> 'OPNAME'), g.ditambah_pada) as terakhir
     ) t
     where g.stok > 0 and t.terakhir < now() - ($1::int * interval '1 day')`,
    [hari],
  );
  return {
    hari,
    nilaiToko: Number(sum?.nilai_toko ?? 0),
    nilaiGudang: Number(sum?.nilai_gudang ?? 0),
    itemToko: Number(sum?.item_toko ?? 0),
    itemGudang: Number(sum?.item_gudang ?? 0),
    kategori: kategori.map((k) => ({ kategori: String(k.kat), nilaiToko: Number(k.nilai_toko ?? 0), nilaiGudang: Number(k.nilai_gudang ?? 0) })),
    diamJumlah: Number(diamTotal?.n ?? 0),
    diamNilai: Number(diamTotal?.nilai ?? 0),
    diam: diam.map((r) => ({
      productId: Number(r.product_id),
      nama: String(r.nama ?? ""),
      kode: String(r.kode ?? ""),
      partNumber: String(r.part_number ?? ""),
      kategori: String(r.kategori ?? ""),
      satuan: String(r.satuan ?? "Pcs"),
      satuanAlt: String(r.satuan_alt ?? ""),
      isiSatuanAlt: Number(r.isi_satuan_alt ?? 0),
      stokGudang: Number(r.stok_gudang ?? 0),
      nilai: Number(r.nilai ?? 0),
      terakhir: r.terakhir ? new Date(String(r.terakhir)).toISOString() : "",
      hariDiam: Number(r.hari_diam ?? 0),
    })),
  };
}

/**
 * Barang Tidak Laku: barang yang stok tokonya masih ada tetapi tidak ada transaksi sama sekali dalam N hari.
 * "Transaksi" = penjualan/barang keluar, barang masuk (manual atau faktur pemasok), dan pemindahan gudang ke toko.
 * Tanggal acuan = yang paling baru di antara semua itu, tanggal barang dibuat, dan tanggal sistem mulai mencatat transaksi.
 * Jadi barang yang belum pernah bertransaksi dihitung diam sejak sistem mulai dipakai (bukan dianggap diam selamanya),
 * dan baru masuk daftar setelah masa pantaunya genap N hari.
 * Dihitung di database dalam satu query; angka untuk Dashboard hanya menghitung jumlahnya.
 */
const TIDAK_LAKU_CTE = `
  with base as (
    select least((select min(tanggal) from invoices), (select min(received_at) from supplier_receipts)) as t
  ), keluar as (
    select l.product_id, max(i.tanggal) as t
    from invoice_lines l join invoices i on i.id = l.invoice_id
    where l.jenis = 'KELUAR' and l.product_id is not null
    group by l.product_id
  ), masuk as (
    select x.product_id, max(x.t) as t from (
      select l.product_id, i.tanggal as t
      from invoice_lines l join invoices i on i.id = l.invoice_id
      where l.jenis = 'MASUK' and l.product_id is not null
      union all
      select sl.product_id, r.received_at as t
      from supplier_receipt_lines sl join supplier_receipts r on r.id = sl.receipt_id
      union all
      select g.product_id, g.tanggal as t from gudang_log g where g.tipe = 'PINDAH'
    ) x group by x.product_id
  ), dasar as (
    select p.id, p.nama, p.kode, p.part_number, p.part_numbers_alt, p.kode_pajak, p.merek, p.kategori, p.satuan, p.stok, p.harga_beli,
           k.t as terakhir_keluar, m.t as terakhir_masuk, p.dibuat_pada,
           greatest(k.t, m.t, p.dibuat_pada, (select t from base)) as acuan
    from products p
    left join keluar k on k.product_id = p.id
    left join masuk m on m.product_id = p.id
    where p.stok > 0
  )`;

function cleanHari(value: unknown) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(730, Math.max(14, n)) : 90;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function listBarangTidakLaku(data: any) {
  const me = await requireStaff();
  if (me.role !== "Admin" && me.role !== "Owner") throw new Error("Laporan ini hanya untuk Admin dan Owner.");
  const db = await sql();
  const hari = cleanHari(data?.hari);
  const params: unknown[] = [hari];
  const where = [`acuan < now() - make_interval(days => $1::int)`];
  const q = String(data?.q ?? "").trim();
  if (q) {
    const kata = kataClause(q, params, (n) => `(nama ilike $${n} or part_number ilike $${n} or part_numbers_alt ilike $${n} or kode ilike $${n} or kode_pajak ilike $${n} or merek ilike $${n} or kategori ilike $${n})`);
    if (kata) where.push(kata);
  }
  // Filter kategori/merek; pilihan merek mengikuti kata cari, periode, dan kategori terpilih (tanpa filter merek itu sendiri).
  const optWhereKat = [...where];
  const optParamsKat = [...params];
  where.push(...katMerekSql(data, params, "kategori", "merek", { skipMerek: true }));
  const optWhere = [...where];
  const optParams = [...params];
  where.push(...katMerekSql(data, params, "kategori", "merek", { skipKategori: true }));
  // Urutan dipilih di server (bukan di browser) supaya "stok tertinggi/terkecil" benar di seluruh barang, bukan hanya 3.000 yang tampil.
  const ORDER: Record<string, string> = {
    lama: "acuan asc, lower(nama)",
    stok_tinggi: "stok desc, lower(nama)",
    stok_rendah: "stok asc, lower(nama)",
    modal: "modal desc, lower(nama)",
    nama: "lower(nama)",
  };
  const urut = ORDER[String(data?.urut ?? "")] ? String(data.urut) : "lama";
  // Layar hanya butuh satu halaman (25 baris); semua barang (maks. 3.000) hanya dikirim untuk unduh CSV / cetak (semua=true).
  const semua = data?.semua === true;
  const perPage = semua ? 3000 : 25;
  const runRows = (offset: number) => db.query<Record<string, unknown>>(
    `${TIDAK_LAKU_CTE}
     select * from (
       select id, nama, kode, part_number, part_numbers_alt, kode_pajak, merek, kategori, satuan, stok, harga_beli,
              (stok::numeric * harga_beli::numeric) as modal,
              terakhir_keluar, terakhir_masuk, acuan,
              floor(extract(epoch from (now() - acuan)) / 86400)::int as hari_diam,
              count(*) over() as total_semua,
              sum(stok::numeric * harga_beli::numeric) over() as modal_semua
       from dasar
       where ${where.join(" and ")}
     ) t
     order by ${ORDER[urut]}
     limit ${perPage} offset ${offset}`,
    params,
  );
  let page = semua ? 1 : Math.max(1, Math.floor(Number(data?.page)) || 1);
  let rows = await runRows((page - 1) * perPage);
  // Halaman diminta melewati jumlah data (mis. data menyusut): kembali ke halaman 1.
  if (!rows.length && page > 1) { page = 1; rows = await runRows(0); }
  // Pilihan Kategori/Merek dan tanggal mulai dipantau tidak berubah saat ganti halaman atau urutan,
  // jadi hanya dihitung bila browser memintanya (opsi=true) dan tidak untuk unduh/cetak.
  const opsi = !semua && data?.opsi !== false;
  const [info] = opsi ? await db.query<{ sejak: unknown }>(`select least((select min(tanggal) from invoices), (select min(received_at) from supplier_receipts)) as sejak`) : [undefined];
  const tlCats = !opsi ? [] : await db.query<{ kategori: string }>(
    `${TIDAK_LAKU_CTE} select distinct btrim(kategori) as kategori from dasar where ${optWhereKat.join(" and ")} and btrim(coalesce(kategori, '')) <> '' order by 1`,
    optParamsKat,
  );
  const tlMereks = !opsi ? [] : await db.query<{ merek: string }>(
    `${TIDAK_LAKU_CTE} select merek from (select distinct btrim(merek) as merek from dasar where ${optWhere.join(" and ")} and btrim(coalesce(merek, '')) <> '') m order by lower(merek)`,
    optParams,
  );
  const [tlTanpa] = !opsi ? [undefined] : await db.query<{ n: number }>(
    `${TIDAK_LAKU_CTE} select count(*)::int as n from dasar where ${optWhere.join(" and ")} and btrim(coalesce(merek, '')) = ''`,
    optParams,
  );
  const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : "");
  const items = rows.map((r) => ({
    id: Number(r.id),
    nama: String(r.nama ?? ""),
    kode: String(r.kode ?? ""),
    partNumber: String(r.part_number ?? ""),
    partNumbersAlt: String(r.part_numbers_alt ?? ""),
    kodePajak: String(r.kode_pajak ?? ""),
    merek: String(r.merek ?? ""),
    kategori: String(r.kategori ?? ""),
    satuan: String(r.satuan ?? ""),
    stok: Number(r.stok ?? 0),
    hargaBeli: Number(r.harga_beli ?? 0),
    modal: Number(r.modal ?? 0),
    terakhirKeluar: iso(r.terakhir_keluar),
    terakhirMasuk: iso(r.terakhir_masuk),
    hariDiam: r.hari_diam == null ? null : Number(r.hari_diam),
  }));
  return {
    hari,
    items,
    // Jumlah dan modal dihitung dari SEMUA barang yang cocok, bukan hanya yang tampil (maks. 3.000).
    jumlah: rows.length ? Number(rows[0].total_semua ?? 0) : 0,
    modal: rows.length ? Number(rows[0].modal_semua ?? 0) : 0,
    // Awal data transaksi yang tercatat: kalau lebih pendek dari periode, hasilnya perlu dibaca hati-hati.
    dataSejak: opsi ? iso(info?.sejak) : undefined,
    page,
    perPage,
    terpotong: semua && rows.length > 0 && Number(rows[0].total_semua ?? 0) > rows.length,
    categories: opsi ? tlCats.map((r) => String(r.kategori)) : undefined,
    mereks: opsi ? tlMereks.map((r) => String(r.merek)) : undefined,
    adaTanpaMerek: opsi ? Number(tlTanpa?.n ?? 0) > 0 : undefined,
  };
}

/** Hanya jumlahnya (untuk kartu Dashboard); ringan dan tidak memuat daftar barang. */
export async function countBarangTidakLaku(data: { hari?: number } | undefined) {
  const me = await requireStaff();
  if (me.role !== "Admin" && me.role !== "Owner") return { hari: cleanHari(data?.hari), jumlah: 0, modal: 0 };
  const db = await sql();
  const hari = cleanHari(data?.hari);
  const [row] = await db.query<{ jumlah: number; modal: unknown }>(
    `${TIDAK_LAKU_CTE}
     select count(*)::int as jumlah, coalesce(sum(stok::numeric * harga_beli::numeric), 0) as modal
     from dasar
     where acuan < now() - make_interval(days => $1::int)`,
    [hari],
  );
  return { hari, jumlah: Number(row?.jumlah ?? 0), modal: Number(row?.modal ?? 0) };
}

/** Backup & pemulihan data: hanya Admin 1 (yang boleh mengatur akun). Dipakai oleh backup.server.ts. */
export async function requireBackupAdmin() {
  const me = await readStaff();
  if (!me) throw new Error("Sesi habis. Masuk lagi.");
  if (me.role !== "Admin" || !me.canManageStaff) throw new Error("Hanya Admin 1 yang dapat membuat atau memulihkan backup.");
  return me;
}

// ---- Draf faktur pembelian (tidak menyentuh stok) ----
export async function listDrafFaktur() {
  const me = await requireStaff();
  if (me.role === 'Kasir') return [];
  const db = await sql();
  return db.query<{ id: number; isi: any; oleh: string; diubah: string }>(
    `select id::int as id, isi, dibuat_oleh as oleh, diubah_at::text as diubah from draf_faktur_pembelian order by diubah_at desc`,
  );
}

export async function saveDrafFaktur(data: { id: number | null; isi: string }) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  if (data.id) {
    const rows = await db.query(`update draf_faktur_pembelian set isi = $2::jsonb, diubah_at = now() where id = $1 returning id`, [data.id, data.isi]);
    if (!rows.length) throw new Error('Draf ini sudah disimpan atau dihapus di perangkat lain.');
    return;
  }
  await db.query(`insert into draf_faktur_pembelian (isi, dibuat_oleh) values ($1::jsonb, $2)`, [data.isi, String((me as any).nama ?? (me as any).name ?? '')]);
}

export async function deleteDrafFaktur(data: { id: number }) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  await db.query(`delete from draf_faktur_pembelian where id = $1`, [data.id]);
}

// ---- Draf kasir / manual / retur (tidak menyentuh stok maupun kas) ----
async function aksesDraf(jenis: string) {
  const me = await requireStaff();
  if (me.role === 'Owner') throw new Error('Akun Owner hanya melihat.');
  if (jenis === 'retur-pemasok') assertAdmin(me);
  return me;
}
export async function listDraf(data: { jenis: string }) {
  await aksesDraf(data.jenis);
  const db = await sql();
  return db.query<{ id: number; isi: any; oleh: string; tgl: string }>(
    `select id::int as id, isi, dibuat_oleh as oleh, (diubah_at at time zone 'Asia/Makassar')::date::text as tgl from draf_transaksi where jenis = $1 order by diubah_at desc`, [data.jenis]);
}
export async function saveDraf(data: { jenis: string; id: number | null; isi: string }) {
  const me = await aksesDraf(data.jenis);
  const db = await sql();
  if (data.id) {
    const rows = await db.query(`update draf_transaksi set isi = $3::jsonb, diubah_at = now() where id = $1 and jenis = $2 returning id`, [data.id, data.jenis, data.isi]);
    if (!rows.length) throw new Error('Draf ini sudah diproses atau dihapus di perangkat lain.');
    return;
  }
  await db.query(`insert into draf_transaksi (jenis, isi, dibuat_oleh) values ($1, $2::jsonb, $3)`, [data.jenis, data.isi, String((me as any).name ?? '')]);
}
export async function deleteDraf(data: { jenis: string; id: number }) {
  await aksesDraf(data.jenis);
  const db = await sql();
  await db.query(`delete from draf_transaksi where id = $1 and jenis = $2`, [data.id, data.jenis]);
}

/** Ukuran (lebar, tinggi) foto JPEG dari data URL; null bila tidak terbaca. */
function jpegSize(dataUrl: string): { w: number; h: number } | null {
  const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i += 1; continue; }
    const marker = buf[i + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

/**
 * Alamat foto latar halaman login (bukan isi fotonya), supaya halaman login tetap ringan: foto diambil browser
 * lewat /brand/login-bg dan disimpan di cache. Boleh dibaca tanpa masuk, karena dipakai di halaman login.
 * String kosong = tidak ada foto (dipakai latar bawaan).
 */
export async function getLoginBg() {
  const db = await sql();
  const [row] = await db.query<{ lv: string; hv: string }>(
    `select case when login_bg <> '' then left(md5(login_bg), 10) else '' end as lv,
            case when login_bg_hp <> '' then left(md5(login_bg_hp), 10) else '' end as hv
       from shop_profile where id = 1`,
  );
  const lv = String(row?.lv || "");
  const hv = String(row?.hv || "");
  return {
    laptop: lv ? `/brand/login-bg?k=laptop&v=${lv}` : "",
    hp: hv ? `/brand/login-bg?k=hp&v=${hv}` : "",
  };
}

/** Isi foto latar login untuk diunduh browser. null = tidak ada foto. */
export async function loginBgImage(kind: "laptop" | "hp") {
  const db = await sql();
  const column = kind === "hp" ? "login_bg_hp" : "login_bg";
  const [row] = await db.query<{ image: string }>(`select ${column} as image from shop_profile where id = 1`);
  const source = String(row?.image || "");
  const match = /^data:(image\/jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(source);
  if (!match) return null;
  return { type: match[1], bytes: Buffer.from(match[2], "base64"), version: brandVersion(source) };
}

/** Hanya Admin 1. String kosong = kembali ke foto bawaan. Foto laptop harus mendatar, foto HP harus tegak. */
export async function saveLoginBg(data: { laptop: string | null; hp: string | null }) {
  const me = await requireStaff();
  assertManageStaff(me);
  const db = await sql();
  // null = foto itu tidak diubah; string kosong = hapus; selain itu foto baru.
  const [cur] = await db.query<{ login_bg: string; login_bg_hp: string }>(`select login_bg, login_bg_hp from shop_profile where id = 1`);
  const laptop = data.laptop === null ? String(cur?.login_bg || "") : data.laptop;
  const hp = data.hp === null ? String(cur?.login_bg_hp || "") : data.hp;
  const check = (image: string, tegak: boolean) => {
    if (!image) return;
    if (image.length > 700000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)) throw new Error("Foto tidak valid atau terlalu besar.");
    const size = jpegSize(image);
    if (!size) throw new Error("Foto tidak bisa dibaca.");
    if (tegak ? size.h <= size.w : size.w <= size.h) throw new Error(tegak ? "Foto HP harus tegak (portrait)." : "Foto laptop harus mendatar (landscape).");
  };
  if (data.laptop !== null) check(laptop, false);
  if (data.hp !== null) check(hp, true);
  await db.query(
    `insert into shop_profile (id, nama, alamat, telepon, login_bg, login_bg_hp) values (1, 'MURIA JAYA SAKTI', 'Jl. Raja Alam RT.13 No.22', '0852-4717-7445', $1, $2)
     on conflict (id) do update set login_bg = excluded.login_bg, login_bg_hp = excluded.login_bg_hp`,
    [laptop, hp],
  );
  await audit(me, laptop || hp ? "Ganti foto latar login (laptop/HP)" : "Kembalikan foto latar login bawaan");
  return { ok: true };
}

/**
 * Data barang saat ini untuk satu baris Riwayat Aktivitas (hanya dipanggil saat "Lihat barang" ditekan).
 * Riwayat baru memakai product_id; riwayat lama dicocokkan lewat kode (Tambah) atau nama (Ubah).
 */
export async function getAuditProducts(data: { auditId: number }) {
  const me = await requireStaff();
  if (me.role === "Kasir") throw new Error("Kasir tidak dapat membuka jejak aktivitas.");
  const db = await sql();
  const [log] = await db.query<{ action: string; product_id: number | null }>(
    `select action, product_id from audit_log where id = $1`,
    [data.auditId],
  );
  if (!log) return [];
  const select = `select products.*, (select g.stok from gudang_items g where g.product_id = products.id) as stok_gudang from products`;
  let where = "";
  let param: unknown = null;
  if (log.product_id) {
    where = "id = $1";
    param = log.product_id;
  } else {
    const tambah = log.action.match(/^Tambah barang (\S+) /);
    const ubah = log.action.match(/^Ubah barang (.+?)(?: — |$)/);
    if (tambah) {
      where = "kode = $1";
      param = tambah[1];
    } else if (ubah) {
      where = "lower(btrim(nama)) = lower(btrim($1))";
      param = ubah[1];
    } else return [];
  }
  const rows = await db.query(`${select} where ${where} order by lower(merek), lower(part_number) limit 20`, [param]);
  return rows.map((row) => {
    const item = mapProduct(row as Record<string, unknown>);
    return me.role === "Staf" ? { ...item, hargaBeli: 0 } : item;
  });
}

/** Retur barang dari faktur penjualan. */
export async function returFaktur(data: { nomor: string; alasan: string; items: Array<{ id: number; qty: number }> }) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  try {
    const [row] = await db.query<{ r: unknown }>(`select shop_retur_faktur($1::jsonb) as r`, [JSON.stringify({ ...data, oleh: me.name })]);
    await audit(me, `Retur faktur ${data.nomor}`);
    return row?.r as { id: number; nomor: string; nilai: number; items: Array<{ nama: string; qty: number; satuan: string; harga: number }> };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Ubah faktur penjualan, atau jadikan nota manual sebagai faktur. */
export async function simpanFaktur(data: any) {
  const me = await requireStaff();
  assertAdmin(me);
  const db = await sql();
  const nomor = String(data.nomor ?? "");
  const sebelum = await potretNota(db, nomor);
  try {
    await db.query(`select shop_simpan_faktur($1::jsonb)`, [JSON.stringify(data)]);
    await audit(me, `Simpan faktur penjualan ${nomor}${rinci(bedaNota(sebelum, await potretNota(db, nomor)))}`);
    return { ok: true, nomor };
  } catch (error) {
    throw new Error(cleanError(error));
  }
}

/** Daftar retur dari faktur penjualan, terbaru dulu. */
export async function listReturFaktur(data: { q: string; start: string; end: string; page: number }) {
  await requireStaff();
  const db = await sql();
  const where = ["true"];
  const params: unknown[] = [];
  if (data.q) {
    where.push(...tokenClauses(data.q, params, (m) => m(`lower(concat_ws(' ', r.nomor, i.tujuan, r.alasan, r.items::text))`)));
  }
  if (data.start) {
    params.push(data.start);
    where.push(`r.tanggal >= ($${params.length}::date::timestamp at time zone 'Asia/Makassar')`);
  }
  if (data.end) {
    params.push(data.end);
    where.push(`r.tanggal < (($${params.length}::date + 1)::timestamp at time zone 'Asia/Makassar')`);
  }
  const from = `from faktur_retur r join invoices i on i.nomor = r.nomor where ${where.join(" and ")}`;
  const [count] = await db.query<{ n: number }>(`select count(*)::int as n ${from}`, params);
  const perPage = 15;
  const items = await db.query<{ id: number; nomor: string; tanggal: string; alasan: string; oleh: string; nilai: number; tujuan: string | null; items: Array<{ nama: string; qty: number; satuan: string; harga: number }> }>(
    `select r.*, i.tujuan ${from} order by r.id desc limit ${perPage} offset ${(Math.max(1, data.page) - 1) * perPage}`, params);
  return { total: Number(count?.n ?? 0), perPage, items };
}

/** Rekening aktif untuk dicetak di faktur penjualan (dari master bank). */
export async function rekeningFaktur() {
  await requireStaff();
  const db = await sql();
  return db.query<{ id: number; nama: string; rekening: string; atas_nama: string }>(
    `select id, nama, rekening, atas_nama from master_bank where aktif and btrim(rekening) <> '' order by id`,
  );
}
