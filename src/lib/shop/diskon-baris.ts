/** Diskon persen per barang di Faktur Penjualan. harga_satuan yang disimpan selalu harga setelah diskon. */
export const persen = (v: unknown) => Math.min(100, Math.max(0, Number(String(v ?? "").replace(",", ".")) || 0));
export const hargaNet = (harga: number, diskon: unknown) => Math.round((harga * (100 - persen(diskon))) / 100);
export const ketikPersen = (v: string) => v.replace(/[^\d.,]/g, "").slice(0, 5);

/** Diskon baris tersimpan, hanya kalau masih cocok dengan harganya (harga bisa diubah dari menu lain). */
export function diskonBaris(line: Record<string, unknown>) {
  const awal = Number(line.harga_awal || 0);
  const diskon = Number(line.diskon_persen || 0);
  return awal > 0 && diskon > 0 && hargaNet(awal, diskon) === Number(line.harga_satuan) ? { awal, diskon } : null;
}
