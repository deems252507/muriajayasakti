/**
 * Cache daftar pilihan Kategori dan Merek barang (hanya untuk dropdown filter, BUKAN data transaksi/stok/harga).
 *
 * Kenapa ada: daftar ini dulu dihitung ulang dari seluruh tabel products pada setiap pemuatan daftar barang,
 * setiap polling, dan setiap ketikan pencarian, sehingga ratusan baris yang sama terus ditarik dari Neon.
 *
 * Cara menjaga agar tidak pernah basi (tanpa mengubah struktur database):
 *  - Sebelum memakai cache, SELALU ditanyakan "sidik jari" tabel products ke database: satu baris kecil berisi
 *    jumlah barang + jumlah hash pasangan (kategori|merek) semua barang. Tambah, ubah, atau hapus barang
 *    (dari instance mana pun, termasuk impor dan fungsi SQL) mengubah sidik jari itu.
 *  - Sidik jari berbeda -> daftar diambil ulang dari database. Sama -> daftar dari cache dipakai.
 *  - Cadangan: entri cache dibuang paling lama 15 menit.
 * Database tetap satu-satunya sumber data; cache hanya menghindari pengiriman ulang daftar yang terbukti sama.
 */
import type { Sql } from "@/lib/db";

type Db = Pick<Sql, "query">;

const MAX_AGE_MS = 15 * 60 * 1000;
const MAX_MEREK_KEYS = 60;

type Entry<T> = { fp: string; at: number; value: T };
type MerekValue = { mereks: string[]; adaTanpaMerek: boolean };

const kategoriCache = new Map<"lower" | "plain", Entry<string[]>>();
const merekCache = new Map<string, Entry<MerekValue>>();

/** Satu baris kecil yang berubah bila ada barang ditambah/diubah/dihapus (kategori atau merek). */
async function fingerprint(db: Db): Promise<string> {
  const [row] = await db.query<{ fp: string }>(
    `select count(*)::text || ':' ||
            coalesce(sum(hashtextextended(btrim(coalesce(kategori, '')) || '|' || btrim(coalesce(merek, '')), 0)), 0)::text || ':' ||
            coalesce(sum(hashtextextended(btrim(coalesce(kategori, '')) || '|' || btrim(coalesce(merek, '')), 7)), 0)::text as fp
       from products`,
  );
  return String(row?.fp ?? "");
}

const fresh = (entry: Entry<unknown> | undefined, fp: string) =>
  Boolean(entry) && entry!.fp === fp && Date.now() - entry!.at < MAX_AGE_MS;

/**
 * Daftar kategori. `order` mengikuti pemanggil lama supaya urutan tampilan tidak berubah:
 *  - "lower": urut huruf kecil (daftar barang)
 *  - "plain": urut bawaan database (filter pencarian, pengaturan, opname)
 */
export async function kategoriList(db: Db, order: "lower" | "plain"): Promise<string[]> {
  const fp = await fingerprint(db);
  const hit = kategoriCache.get(order);
  if (fresh(hit, fp)) return hit!.value;
  const rows = await db.query<{ kategori: string }>(
    order === "lower"
      ? `select kategori from (select distinct btrim(kategori) as kategori from products where btrim(kategori) <> '') cats order by lower(kategori)`
      : `select distinct btrim(kategori) as kategori from products where btrim(coalesce(kategori, '')) <> '' order by 1`,
  );
  const value = order === "lower" ? rows.map((r) => r.kategori) : rows.map((r) => String(r.kategori ?? "")).filter(Boolean);
  kategoriCache.set(order, { fp, at: Date.now(), value });
  return value;
}

/**
 * Pilihan merek untuk dropdown, hanya untuk kasus tanpa kata cari/filter lain
 * (kosong atau hanya filter kategori). Kasus lain tetap dihitung langsung oleh pemanggil.
 * `categories` sudah huruf kecil dan sudah di-trim.
 */
export async function merekOptions(db: Db, categories: string[]): Promise<MerekValue> {
  const fp = await fingerprint(db);
  const key = [...categories].sort().join("\u0001");
  const hit = merekCache.get(key);
  if (fresh(hit, fp)) return hit!.value;
  const params: unknown[] = [];
  let clause = "";
  if (categories.length) {
    params.push(categories);
    clause = `and lower(btrim(kategori)) = any($1::text[])`;
  }
  const rows = await db.query<{ merek: string }>(
    `select merek from (select distinct btrim(merek) as merek from products where btrim(coalesce(merek, '')) <> '' ${clause}) m order by lower(merek)`,
    params,
  );
  const [tanpa] = await db.query<{ n: number }>(
    `select count(*)::int as n from products where btrim(coalesce(merek, '')) = '' ${clause}`,
    params,
  );
  const value: MerekValue = { mereks: rows.map((r) => r.merek), adaTanpaMerek: Number(tanpa?.n ?? 0) > 0 };
  if (!merekCache.has(key) && merekCache.size >= MAX_MEREK_KEYS) {
    const oldest = merekCache.keys().next().value;
    if (oldest !== undefined) merekCache.delete(oldest);
  }
  merekCache.set(key, { fp, at: Date.now(), value });
  return value;
}

/** Hanya untuk pengujian: kosongkan cache. */
export function clearOptionsCache() {
  kategoriCache.clear();
  merekCache.clear();
}
