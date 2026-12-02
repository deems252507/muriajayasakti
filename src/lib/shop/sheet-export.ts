/**
 * Export CSV "sesuai sheet".
 *
 * Masalah export biasa: urutan baris mengikuti urutan aplikasi (kategori lalu nama) dan nama barang
 * disusun ulang dari bagian-bagiannya (spasi, urutan kurung, merek), sehingga kalau ditimpa ke Google
 * Sheet hampir semua baris tampak berubah.
 *
 * Di sini export aplikasi dicocokkan dengan CSV sheet yang sekarang:
 *  - baris tetap berurutan seperti di sheet, jadi baris ke-N di file = baris ke-N di sheet
 *  - nama yang hanya beda spasi / urutan kurung memakai tulisan asli sheet (bukan dianggap berubah)
 *  - stok, harga, dan jenis barang selalu mengikuti aplikasi
 *  - barang baru di aplikasi ditaruh paling bawah
 *  - hasilnya berisi data saja (tanpa judul dan header) supaya bisa ditempel mulai dari baris data pertama
 */

export type SheetExportResult = {
  csv: string;
  total: number;
  stokBerubah: number;
  hargaBerubah: number;
  namaBerubah: number;
  jenisBerubah: number;
  baru: string[];
  hilang: string[];
};

type Item = { kode: string; nama: string; jenis: string; stok: string; harga: string; baris?: number };

function parseRows(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/).find((line) => /KODE SPAREPART/i.test(line)) ?? "";
  const unquoted = first.replace(/"[^"]*"/g, "");
  const delim = unquoted.includes(",") || !unquoted.includes(";") ? "," : ";";
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cur += '"'; i += 1; } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i += 1;
      row.push(cur); cur = "";
      rows.push(row); row = [];
    } else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

function readItems(text: string, label: string): Item[] {
  const rows = parseRows(text);
  const headerAt = rows.findIndex((r) => r.some((c) => c.trim().toUpperCase() === "KODE SPAREPART"));
  if (headerAt < 0) throw new Error(`${label}: kolom KODE SPAREPART tidak ditemukan.`);
  const head = rows[headerAt].map((c) => c.trim().toUpperCase());
  const at = (name: string, fallback: number) => (head.indexOf(name) >= 0 ? head.indexOf(name) : fallback);
  const iKode = at("KODE SPAREPART", 0);
  const iNama = at("NAMA SPAREPART", 1);
  const iJenis = at("JENIS BARANG", 2);
  const iStok = at("STOK", 3);
  const iHarga = at("HARGA", 4);
  const out: Item[] = [];
  for (let at_ = headerAt + 1; at_ < rows.length; at_ += 1) {
    const r = rows[at_];
    if (!r.some((c) => c.trim())) continue;
    const kode = (r[iKode] ?? "").trim();
    const nama = r[iNama] ?? "";
    if (!kode && !nama.trim()) continue;
    out.push({ kode, nama, jenis: (r[iJenis] ?? "").trim(), stok: (r[iStok] ?? "").trim(), harga: (r[iHarga] ?? "").trim(), baris: at_ + 1 });
  }
  return out;
}

const keyOf = (kode: string) => kode.trim().toUpperCase();
const tokens = (nama: string) => nama.toUpperCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort();
const sig = (nama: string) => tokens(nama).join(" ");
const digits = (v: string) => String(v ?? "").replace(/\D/g, "");
const stokNum = (v: string) => Number(String(v ?? "").replace(/[^\d-]/g, "")) || 0;

function overlap(a: string, b: string) {
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  if (!ta.size || !tb.size) return 0;
  let same = 0;
  ta.forEach((t) => { if (tb.has(t)) same += 1; });
  return same / (ta.size + tb.size - same);
}

function cell(value: unknown) {
  const text = String(value ?? "");
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function buildSheetExport(appCsv: string, sheetCsv: string): SheetExportResult {
  const app = readItems(appCsv, "Export aplikasi");
  const sheet = readItems(sheetCsv, "CSV sheet");
  if (!sheet.length) throw new Error("CSV sheet kosong atau tidak dikenali.");

  const groups = new Map<string, Item[]>();
  for (const item of app) {
    const k = keyOf(item.kode);
    const list = groups.get(k);
    if (list) list.push(item); else groups.set(k, [item]);
  }
  const used = new Set<Item>();
  const result: SheetExportResult = { csv: "", total: 0, stokBerubah: 0, hargaBerubah: 0, namaBerubah: 0, jenisBerubah: 0, baru: [], hilang: [] };
  const lines: string[] = [];

  for (const row of sheet) {
    const candidates = (groups.get(keyOf(row.kode)) ?? []).filter((item) => !used.has(item));
    if (!candidates.length) { result.hilang.push(row.kode); continue; }
    const rowSig = sig(row.nama);
    const pick = candidates.find((item) => sig(item.nama) === rowSig)
      ?? [...candidates].sort((a, b) => overlap(b.nama, row.nama) - overlap(a.nama, row.nama))[0];
    used.add(pick);
    const samaNama = sig(pick.nama) === rowSig;
    if (!samaNama) result.namaBerubah += 1;
    if (stokNum(pick.stok) !== stokNum(row.stok)) result.stokBerubah += 1;
    if (digits(pick.harga) !== digits(row.harga)) result.hargaBerubah += 1;
    if (pick.jenis.trim().toUpperCase() !== row.jenis.trim().toUpperCase()) result.jenisBerubah += 1;
    lines.push([row.kode, samaNama ? row.nama : pick.nama, pick.jenis, pick.stok, pick.harga].map(cell).join(","));
  }

  for (const item of app) {
    if (used.has(item)) continue;
    result.baru.push(item.kode);
    lines.push([item.kode, item.nama, item.jenis, item.stok, item.harga].map(cell).join(","));
  }

  result.total = lines.length;
  result.csv = lines.join("\r\n");
  return result;
}


/**
 * Paket perubahan untuk Google Sheet yang stoknya dihitung dari Log (rumus) dan namanya dari Daftar Sparepart.
 * Tidak ada yang ditimpa: hasilnya daftar hal yang harus diketik / ditambah di sheet.
 * Nomor baris sheet = nomor baris di CSV sheet (judul di baris 1, header baris 3, data mulai baris 4).
 */
export type SheetChanges = {
  tanggal: string;
  baru: Array<{ kode: string; nama: string; jenis: string; harga: number; stok: number }>;
  nama: Array<{ kode: string; namaSheet: string; namaApp: string }>;
  harga: Array<{ kode: string; sel: string; lama: number; baru: number }>;
  log: Array<{ kode: string; transaksi: "MASUK" | "KELUAR"; jumlah: number; stokSheet: number; stokApp: number; catatan: string }>;
  hilang: string[];
  jumlahSheet: number;
  jumlahApp: number;
};

export function buildSheetChanges(appCsv: string, sheetCsv: string, today = new Date()): SheetChanges {
  const app = readItems(appCsv, "Export aplikasi");
  const sheet = readItems(sheetCsv, "CSV sheet");
  if (!sheet.length) throw new Error("CSV sheet kosong atau tidak dikenali.");
  // kode berupa angka murni bisa tampil "6200" di satu sisi dan "6200.0" di sisi lain
  const key = (kode: string) => keyOf(kode).replace(/^(\d+)\.0+$/, "$1");
  const appBy = new Map<string, Item>();
  for (const item of app) if (!appBy.has(key(item.kode))) appBy.set(key(item.kode), item);
  const sheetBy = new Map<string, Item>();
  for (const item of sheet) if (!sheetBy.has(key(item.kode))) sheetBy.set(key(item.kode), item);

  const pad = (n: number) => String(n).padStart(2, "0");
  const out: SheetChanges = {
    tanggal: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`,
    baru: [], nama: [], harga: [], log: [], hilang: [], jumlahSheet: sheet.length, jumlahApp: app.length,
  };
  sheetBy.forEach((row, k) => {
    const a = appBy.get(k);
    if (!a) { out.hilang.push(row.kode); return; }
    if (sig(a.nama) !== sig(row.nama)) out.nama.push({ kode: row.kode, namaSheet: row.nama, namaApp: a.nama });
    const hl = Number(digits(row.harga)) || 0;
    const hb = Number(digits(a.harga)) || 0;
    if (hl !== hb) out.harga.push({ kode: row.kode, sel: `E${row.baris ?? "?"}`, lama: hl, baru: hb });
    const sl = stokNum(row.stok);
    const sb = stokNum(a.stok);
    if (sl !== sb) out.log.push({ kode: row.kode, transaksi: sb > sl ? "MASUK" : "KELUAR", jumlah: Math.abs(sb - sl), stokSheet: sl, stokApp: sb, catatan: "" });
  });
  appBy.forEach((a, k) => {
    if (sheetBy.has(k)) return;
    const stok = stokNum(a.stok);
    out.baru.push({ kode: a.kode, nama: a.nama, jenis: a.jenis, harga: Number(digits(a.harga)) || 0, stok });
    if (stok > 0) out.log.push({ kode: a.kode, transaksi: "MASUK", jumlah: stok, stokSheet: 0, stokApp: stok, catatan: "barang baru (stok awal)" });
  });
  return out;
}
