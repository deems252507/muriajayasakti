export type PriceCategory = { id: number; name: string; markupPct: number; unitPct: number };
export type PriceItem = {
  id: number; categoryId: number; name: string; packaging: string; perPack: number; basePrice: number;
  markupPct: number | null; unitPct: number | null; manualUnit: number | null; manualPack: number | null;
};

/** num/den dibulatkan ke ribuan (500 ke atas naik). BigInt supaya pas di angka ,500. */
function ribuan(num: bigint, den: bigint) {
  const d = den * BigInt(1000);
  return Number((num * BigInt(2) + d) / (d * BigInt(2))) * 1000;
}
const faktor = (pct: number) => BigInt(10000 + Math.round(pct * 100));

/** null = kolom itu memang tidak dipakai, atau harga dasar belum diisi. */
export function hitungHarga(item: PriceItem, cat: PriceCategory) {
  const dasar = BigInt(item.basePrice) * faktor(item.markupPct ?? cat.markupPct);
  const isi = item.perPack;
  let unit: number | null = null;
  let pack: number | null = null;
  if (item.basePrice > 0) {
    if (isi === 0) unit = ribuan(dasar, BigInt(10000));
    else pack = ribuan(dasar, BigInt(10000));
    if (isi > 1) unit = ribuan(dasar * faktor(item.unitPct ?? cat.unitPct), BigInt(isi) * BigInt(100_000_000));
  }
  return { unit: isi === 1 ? null : (item.manualUnit ?? unit), pack: isi === 0 ? null : (item.manualPack ?? pack) };
}
