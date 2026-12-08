/**
 * Hitungan nota pembelian (diskon baris, diskon nota, PPN). Rumus ini HARUS sama dengan fungsi SQL shop_hitung_nota
 * dan shop_receipt_simpan_baris (migrasi 0064): layar menampilkan hasil yang sama persis dengan yang disimpan.
 * Semua rupiah dibulatkan ke 2 desimal (sen) seperti Accurate; pembulatan tidak dilakukan per baris ke rupiah penuh.
 */
export type PpnMode = "none" | "include" | "exclude";
export type PpnSetting = { persen: number; mode: PpnMode; dpp11: boolean };
export const defaultPpnSetting: PpnSetting = { persen: 12, mode: "include", dpp11: true };

export function round2(n: number) { return Math.round((n + Number.EPSILON) * 100) / 100; }
export function clamp(n: number, lo: number, hi: number) { return Math.min(hi, Math.max(lo, n)); }

/** Angka dari ketikan "1.293.513,51" (titik = ribuan, koma = desimal). Kosong/tidak valid = 0. */
export function parseDesimal(text: string): number {
  const clean = String(text ?? "").replace(/[^\d,]/g, "");
  if (!clean) return 0;
  const [int = "", ...rest] = clean.split(",");
  const n = Number(`${int || "0"}${rest.length ? "." + rest.join("") : ""}`);
  return Number.isFinite(n) ? n : 0;
}

/** Ketikan yang disaring untuk kolom desimal: ribuan diberi titik, boleh satu koma dengan maks. `maxDesimal` angka di belakangnya. */
export function ketikDesimal(text: string, maxDesimal = 2): string {
  const raw = String(text ?? "").replace(/[^\d,]/g, "");
  const comma = raw.indexOf(",");
  const int = (comma >= 0 ? raw.slice(0, comma) : raw).replace(/^0+(?=\d)/, "");
  const frac = comma >= 0 ? raw.slice(comma + 1).replace(/,/g, "").slice(0, maxDesimal) : null;
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return frac === null ? grouped : `${grouped || "0"},${frac}`;
}

/** Angka -> teks kolom (tanpa desimal kalau bulat, selainnya sampai `maxDesimal` angka, tanpa nol di ujung). */
export function tampilDesimal(n: number, maxDesimal = 2): string {
  if (!Number.isFinite(n) || n === 0) return "";
  const fixed = n.toFixed(maxDesimal).replace(/\.?0+$/, "");
  const [int, frac] = fixed.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return frac ? `${grouped},${frac}` : grouped;
}

/** Rupiah untuk tampilan nota: bulat tanpa koma, selainnya dua angka di belakang koma (1.293.513,51). */
export function rupiahNota(n: number): string {
  const v = round2(Number.isFinite(n) ? n : 0);
  const neg = v < 0;
  const [int, frac] = Math.abs(v).toFixed(2).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "-" : ""}Rp ${grouped}${frac === "00" ? "" : "," + frac}`;
}

export type DiskonDua = { persen: string; rp: string };

/** Diskon dua arah: ketik persen -> rupiah terhitung; ketik rupiah -> persen terhitung. `dasar` = nilai yang didiskon. */
export function diskonDariPersen(dasar: number, persenText: string): DiskonDua {
  const p = clamp(parseDesimal(persenText), 0, 100);
  return { persen: persenText, rp: p > 0 ? tampilDesimal(round2(dasar * p / 100)) : "" };
}
export function diskonDariRp(dasar: number, rpText: string): DiskonDua {
  const rp = clamp(parseDesimal(rpText), 0, Math.max(0, dasar));
  return { rp: rpText, persen: rp > 0 && dasar > 0 ? tampilDesimal(Math.round((rp / dasar) * 1e4) / 1e2, 2) : "" };
}

export type BarisNota = { qty: number; hargaBeli: number; diskonPersen: string; diskonRp: string };

/** Jumlah satu baris: qty x harga - diskon. Diskon Rp yang diketik menang; kalau kosong dipakai persen. */
export function hitungBaris(b: BarisNota) {
  const gross = round2(b.qty * b.hargaBeli);
  let diskon = parseDesimal(b.diskonRp);
  if (diskon <= 0) diskon = round2(gross * clamp(parseDesimal(b.diskonPersen), 0, 100) / 100);
  diskon = Math.min(diskon, gross);
  return { gross, diskon: round2(diskon), jumlah: round2(gross - diskon) };
}

export type HasilNota = { subtotal: number; diskonNota: number; dpp: number; ppn: number; total: number; tarifEfektif: number };

export function hitungNota(
  baris: BarisNota[],
  nota: { diskonPersen: string; diskonRp: string },
  ppn: { mode: PpnMode; persen: number; dpp11: boolean },
): HasilNota {
  const subtotal = round2(baris.reduce((s, b) => s + hitungBaris(b).jumlah, 0));
  let dn = parseDesimal(nota.diskonRp);
  if (dn <= 0) dn = round2(subtotal * clamp(parseDesimal(nota.diskonPersen), 0, 100) / 100);
  dn = Math.min(round2(dn), subtotal);
  const base = round2(subtotal - dn);
  // Accurate: "PPN 12% [DPP 11/12]" -> tarif efektif 12% x 11/12 = 11%.
  const r = Math.max(0, ppn.persen) / 100 * (ppn.dpp11 ? 11 / 12 : 1);
  let ppnRp = 0;
  if (ppn.mode === "include") ppnRp = round2(base * r / (1 + r));
  else if (ppn.mode === "exclude") ppnRp = round2(base * r);
  const total = ppn.mode === "exclude" ? round2(base + ppnRp) : base;
  return { subtotal, diskonNota: dn, dpp: ppn.mode === "include" ? round2(base - ppnRp) : base, ppn: ppnRp, total, tarifEfektif: r * 100 };
}
