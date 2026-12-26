export type PriceCategory = { id: number; name: string; markupPct: number; unitPct: number };
export type PriceItem = {
  id: number; categoryId: number; name: string; packaging: string; perPack: number; basePrice: number;
  markupPct: number | null; unitPct: number | null; baseUnit?: number | null; manualUnit: number | null; manualPack: number | null;
  /** Harga beli sparepart yang tersambung (0 = tidak ada). */
  beli?: number; bisaKembali?: boolean;
  partNumber?: string | null; partNumbersAlt?: string | null; merek?: string | null; kodePajak?: string | null;
};

/** Keterangan sparepart yang tersambung: kode, part number, part number alt, merek. */
export function rincian(i: PriceItem, pdf = false, pilih?: string[]) {
  const [kode, alt, merek] = pdf ? ["KDP", "PNA", "MRK"] : ["Kode", "PN Alt", "Merek"];
  return [[kode, i.kodePajak], ["PN", i.partNumber], [alt, i.partNumbersAlt], [merek, i.merek]]
    // Urutan baris di atas sama dengan kunci pilihan cetak.
    .filter(([, v], n) => v && (!pilih || pilih.includes(["kode", "pn", "pna", "merek"][n]))).map(([k, v]) => `${k}: ${v}`).join(" · ");
}

/** num/den dibulatkan ke ribuan (500 ke atas naik). BigInt supaya pas di angka ,500. */
function ribuan(num: bigint, den: bigint) {
  const d = den * BigInt(1000);
  return Number((num * BigInt(2) + d) / (d * BigInt(2))) * 1000;
}
const faktor = (pct: number) => BigInt(10000 + Math.round(pct * 100));

/** null = kolom itu memang tidak dipakai, atau harga modal belum diisi. */
export function hitungHarga(item: PriceItem, cat: PriceCategory) {
  const naik = faktor(item.markupPct ?? cat.markupPct);
  const isi = item.perPack;
  const modalDus = item.basePrice;
  const modalPcs = isi > 1 ? (item.baseUnit ?? 0) : 0;
  let unit: number | null = null;
  let pack: number | null = null;
  if (isi === 0) {
    if (modalDus > 0) unit = ribuan(BigInt(modalDus) * naik, BigInt(10000));
  } else {
    // Modal dus kosong: dihitung dari modal per pcs x isi.
    const dus = modalDus > 0 ? modalDus : modalPcs * isi;
    if (dus > 0) pack = ribuan(BigInt(dus) * naik, BigInt(10000));
    if (isi > 1) {
      const eceran = naik * faktor(item.unitPct ?? cat.unitPct);
      // Modal per pcs diutamakan; kalau kosong, modal dus dibagi isi.
      if (modalPcs > 0) unit = ribuan(BigInt(modalPcs) * eceran, BigInt(100_000_000));
      else if (modalDus > 0) unit = ribuan(BigInt(modalDus) * eceran, BigInt(isi) * BigInt(100_000_000));
    }
  }
  return { unit: isi === 1 ? null : (item.manualUnit ?? unit), pack: isi === 0 ? null : (item.manualPack ?? pack) };
}

/** Item sesudah mengikuti persen kategori (modal dari harga beli sparepart). null = tidak ada harga modal. */
export function pakaiPersen(item: PriceItem): PriceItem | null {
  const beli = item.beli ?? 0;
  const basePrice = beli > 0 ? Math.round(beli * Math.max(item.perPack, 1)) : item.basePrice;
  const baseUnit = beli > 0 ? null : (item.baseUnit ?? null);
  if (!(basePrice > 0 || (item.perPack > 1 && (baseUnit ?? 0) > 0))) return null;
  return { ...item, basePrice, baseUnit, markupPct: null, unitPct: null, manualUnit: null, manualPack: null };
}
