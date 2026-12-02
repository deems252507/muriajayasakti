import { Fragment, type HTMLAttributes, type ReactNode } from "react";
import { Mark } from "@/components/shop/shell";
import { rupiah } from "@/lib/shop/format";
import type { Product } from "@/lib/shop/types";

export type StockLevel = "HABIS" | "MENIPIS" | "AMAN";

export function stockLevel(item: Product): StockLevel {
  if (item.stok <= 0) return "HABIS";
  if (item.stokMin > 0 && item.stok <= item.stokMin) return "MENIPIS";
  return "AMAN";
}

const th = "whitespace-nowrap px-3 py-2.5 text-[11px] font-bold uppercase tracking-wide text-slate-600";
const td = "px-3 py-2.5 align-middle";

/**
 * Tabel stok Daftar Sparepart dan Laporan Stok.
 * Kolom: Nama Barang (kode pajak tampil di dalam kurung), Kategori, Part Number (Part Number Alt tampil di bawahnya),
 * Stok Gudang, Stok Toko (alur barang: gudang dulu, baru toko), Harga Jual, Status Stok (mengikuti stok toko), Aksi.
 */
export function StockTable({
  items,
  q,
  groupByPart,
  groupByMerek = false,
  onOpen,
  actions,
  rowProps,
  variant,
  empty = "Tidak ada barang pada filter yang dipilih.",
}: {
  items: Product[];
  q: string;
  groupByPart: boolean;
  /** Judul kelompok per merek (urutan utama Merek A-Z), bukan per kategori. */
  groupByMerek?: boolean;
  /** Kalau tidak diisi, klik baris tidak melakukan apa-apa (aksi lewat kolom Aksi). */
  onOpen?: (item: Product) => void;
  actions: (item: Product) => ReactNode;
  /** Atribut tambahan untuk baris (klik kanan / tekan lama untuk komentar). */
  rowProps?: (item: Product) => HTMLAttributes<HTMLElement>;
  /** "barang": status KRITIS, rincian dus lengkap, harga dus. "stok": status MENIPIS, dus ringkas. */
  variant: "barang" | "stok";
  empty?: string;
}) {
  let previous = "";
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 z-10 border-b border-slate-300 bg-slate-100">
          <tr>
            <th className={th}>Nama Barang</th>
            <th className={th}>Kategori</th>
            <th className={th}>Part Number</th>
            <th className={`${th} bg-violet-50 text-center text-violet-800`}>Stok Gudang</th>
            <th className={`${th} text-center`}>Stok Toko</th>
            <th className={`${th} text-right`}>Harga Jual</th>
            <th className={`${th} text-center`} title="Status dihitung dari Stok Toko">Status Toko</th>
            <th className={`${th} text-center`}>Aksi</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 ? <tr><td colSpan={8} className="py-8 text-center text-slate-500">{empty}</td></tr> : null}
          {items.map((item) => {
            const level = stockLevel(item);
            const category = groupByMerek ? (item.merek || "TANPA MEREK").trim() : (item.kategori || "TANPA KATEGORI").trim();
            const showCategory = (groupByMerek || !groupByPart) && category.toLowerCase() !== previous.toLowerCase();
            previous = category;
            const dus = Boolean(item.satuanAlt && item.isiSatuanAlt > 0);
            const dusQty = dus ? Math.floor(item.stok / item.isiSatuanAlt) : 0;
            const sisa = dus ? item.stok % item.isiSatuanAlt : 0;
            const statusText = level === "MENIPIS" && variant === "barang" ? "KRITIS" : level;
            return (
              <Fragment key={item.id}>
                {showCategory ? (
                  <tr>
                    <td colSpan={8} className="border-y border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-extrabold tracking-wide text-blue-900">{category.toUpperCase()}</td>
                  </tr>
                ) : null}
                <tr {...rowProps?.(item)} className={`border-b border-slate-100 bg-white transition-colors hover:bg-blue-50/70 ${onOpen ? "cursor-pointer" : ""}`} title={onOpen ? "Klik baris untuk melihat detail" : undefined} onClick={onOpen ? () => onOpen(item) : undefined}>
                  <td className={`${td} min-w-[220px] max-w-[320px]`}>
                    <div className="font-semibold leading-snug text-slate-900">
                      <Mark text={item.nama} q={q} />
                    </div>
                    {item.merek || item.kodePajak ? (
                      <div className="mt-0.5 flex flex-wrap items-center gap-1">
                        {item.merek ? <span className="inline-block rounded bg-blue-100 px-1.5 py-px text-[11px] font-bold text-blue-800"><Mark text={item.merek} q={q} /></span> : null}
                        {item.kodePajak ? <span className="inline-block rounded bg-slate-200 px-1.5 py-px font-mono text-[11px] font-bold text-slate-800">[<Mark text={item.kodePajak} q={q} />]</span> : null}
                      </div>
                    ) : null}
                  </td>
                  <td className={`${td} text-xs font-semibold text-slate-700`}><Mark text={item.kategori || "-"} q={q} /></td>
                  <td className={`${td} min-w-[150px]`}>
                    <div className="whitespace-nowrap font-mono text-xs"><Mark text={item.partNumber || item.kode || "-"} q={q} /></div>
                    {item.partNumbersAlt ? <div className="mt-0.5 break-words font-mono text-[11px] text-slate-500">Alt: <Mark text={item.partNumbersAlt} q={q} /></div> : null}
                  </td>
                  <td className={`${td} whitespace-nowrap bg-violet-50/40 text-center`} title="Stok di gudang (info, tidak ikut dijual lewat Kasir)">
                    {item.stokGudang != null ? (
                      <>
                        <div className="num font-bold text-violet-900">{item.stokGudang.toLocaleString("id-ID")} {item.satuan}</div>
                        {dus && item.stokGudang >= item.isiSatuanAlt ? (
                          <div className="text-[11px] font-medium text-violet-700">
                            {Math.floor(item.stokGudang / item.isiSatuanAlt)} {item.satuanAlt}
                            {variant === "barang" && item.stokGudang % item.isiSatuanAlt ? ` + ${item.stokGudang % item.isiSatuanAlt} ${item.satuan}` : ""}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-slate-300" aria-label="Tidak ada stok gudang">–</span>
                    )}
                  </td>
                  <td className={`${td} whitespace-nowrap text-center`} title="Stok toko = stok yang dijual lewat Kasir">
                    <div className={`num font-bold ${level === "HABIS" ? "text-red-700" : level === "MENIPIS" ? "text-amber-700" : "text-slate-900"}`}>{item.stok.toLocaleString("id-ID")} {item.satuan}</div>
                    {dus ? (
                      <div className="text-[11px] font-medium text-blue-700">{dusQty} {item.satuanAlt}{variant === "barang" && sisa ? ` + ${sisa} ${item.satuan}` : ""}</div>
                    ) : null}
                    {level !== "AMAN" && (item.stokGudang ?? 0) > 0 ? (
                      <div className="mt-1 inline-block rounded bg-violet-100 px-1.5 py-px text-[10px] font-bold text-violet-800" title="Kasir hanya bisa menjual stok toko. Pindahkan barang dari gudang ke toko lewat menu Stok Gudang.">Ada di gudang, pindahkan ke toko</div>
                    ) : null}
                  </td>
                  <td className={`${td} num whitespace-nowrap text-right font-semibold`}>
                    {rupiah(item.hargaJual)}
                    {variant === "barang" && item.hargaJualAlt ? <div className="text-[11px] font-medium text-slate-500">{item.satuanAlt} {rupiah(item.hargaJualAlt)}</div> : null}
                  </td>
                  <td className={`${td} text-center`}>
                    <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold leading-4 ${level === "HABIS" ? "bg-red-100 text-red-700" : level === "MENIPIS" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{statusText}</span>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-center align-middle" onClick={(event) => event.stopPropagation()}>
                    <div className="inline-flex items-center justify-center gap-1">{actions(item)}</div>
                  </td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
