import { X } from "lucide-react";
import type { ReactNode } from "react";
import { GUDANG_HINT_CLASS, PindahMenungguTanda, PindahTombol, stockLevel } from "@/components/shop/stock-table";
import { rupiah } from "@/lib/shop/format";
import type { Product } from "@/lib/shop/types";

/**
 * Detail sparepart (dipakai Daftar Sparepart dan Laporan Stok).
 * Urutan sengaja mengutamakan stok: angka STOK AKHIR toko besar di atas, stok gudang di sebelahnya,
 * baru rincian barang. Di HP kartu stok langsung terlihat tanpa menggulir.
 */
export function ProductDetailModal({ item, onClose, showHargaBeli = false, onAmbil }: { item: Product; onClose: () => void; showHargaBeli?: boolean; /** Diisi hanya untuk akun yang boleh memindahkan stok gudang ke toko. */ onAmbil?: (item: Product) => void }) {
  const level = stockLevel(item);
  const dus = Boolean(item.satuanAlt && item.isiSatuanAlt > 0);
  const dusQty = dus ? Math.floor(item.stok / item.isiSatuanAlt) : 0;
  const sisa = dus ? item.stok % item.isiSatuanAlt : 0;
  const gudang = item.stokGudang ?? 0;
  const tone =
    level === "HABIS"
      ? { card: "border-red-200 bg-red-50", num: "text-red-600", badge: "bg-red-100 text-red-700", text: "Habis. Stok akhir 0." }
      : level === "MENIPIS"
        ? { card: "border-amber-200 bg-amber-50", num: "text-orange-600", badge: "bg-amber-100 text-amber-800", text: `Menipis. Stok menyentuh atau di bawah minimum (${item.stokMin} ${item.satuan}).` }
        : { card: "border-emerald-200 bg-emerald-50", num: "text-emerald-700", badge: "bg-emerald-100 text-emerald-800", text: `Aman. Stok di atas minimum (${item.stokMin} ${item.satuan}).` };

  const rows: Array<[string, ReactNode]> = [
    ["Kategori", item.kategori || "-"],
    ["Merek", item.merek || "-"],
    ["Part number", item.partNumber || "-"],
    ["Part number lain", item.partNumbersAlt || "-"],
    ["Kode barang", item.kode || "-"],
    ["Satuan", item.satuan || "-"],
    ["Stok minimum", `${item.stokMin} ${item.satuan}`],
    ["Harga jual", `${rupiah(item.hargaJual)} / ${item.satuan}`],
    ...(dus
      ? ([
          [`Isi 1 ${item.satuanAlt}`, `${item.isiSatuanAlt} ${item.satuan}`],
          [`Harga jual 1 ${item.satuanAlt}`, item.hargaJualAlt ? rupiah(item.hargaJualAlt) : "-"],
        ] as Array<[string, ReactNode]>)
      : []),
    ...((item.varian ?? []).map((v) => [`Harga ${v.nama}`, v.harga == null ? "Belum diisi" : `${rupiah(v.harga)} / ${item.satuan}`]) as Array<[string, ReactNode]>),
    ...(showHargaBeli ? ([["Harga beli", rupiah(item.hargaBeli)]] as Array<[string, ReactNode]>) : []),
    ["Status pajak", item.pajakStatus === "Pajak" ? `Pajak${item.kodePajak ? ` · ${item.kodePajak}` : ""}` : "Non Pajak"],
    ["Keterangan", item.keterangan || "-"],
  ];

  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-ink/40 p-0 sm:place-items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-panel p-4 sm:max-w-lg sm:rounded-3xl sm:p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">Detail sparepart</p>
            <h2 className="mt-0.5 text-lg leading-snug font-extrabold text-blue-950">{item.nama}</h2>
            {item.merek || item.kodePajak ? (
              <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800 ring-1 ring-blue-100">
                {item.merek || null}
                {item.merek && item.kodePajak ? <span className="text-blue-300" aria-hidden>|</span> : null}
                {item.kodePajak ? <span className="font-mono">{item.kodePajak}</span> : null}
              </span>
            ) : null}
          </div>
          <button type="button" className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-white" onClick={onClose} aria-label="Tutup"><X className="size-4" /></button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div className={`rounded-2xl border p-3.5 text-center ${tone.card}`}>
            <p className="text-[11px] font-extrabold tracking-wide text-slate-700 uppercase">Stok akhir (toko)</p>
            <p className={`num mt-1 text-3xl leading-none font-extrabold ${tone.num}`}>{item.stok.toLocaleString("id-ID")}</p>
            <p className="mt-0.5 text-sm font-bold text-slate-700">{item.satuan}</p>
            {dus ? <p className="mt-1 text-xs font-semibold text-blue-700">= {dusQty} {item.satuanAlt}{sisa ? ` + ${sisa} ${item.satuan}` : ""}</p> : null}
            <span className={`status-badge mt-2 ${tone.badge}`}>{level === "MENIPIS" ? "MENIPIS" : level}</span>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-center">
            <p className="text-[11px] font-extrabold tracking-wide text-amber-800 uppercase">Stok gudang</p>
            <p className={`num mt-1 text-3xl leading-none font-extrabold ${gudang > 0 ? "text-amber-900" : "text-slate-300"}`}>{gudang.toLocaleString("id-ID")}</p>
            <p className="mt-0.5 text-sm font-bold text-amber-800">{item.satuan}</p>
            {dus && gudang >= item.isiSatuanAlt ? (
              <p className="mt-1 text-xs font-semibold text-amber-700">= {Math.floor(gudang / item.isiSatuanAlt)} {item.satuanAlt}{gudang % item.isiSatuanAlt ? ` + ${gudang % item.isiSatuanAlt} ${item.satuan}` : ""}</p>
            ) : null}
            <p className="mt-2 text-[10px] font-medium text-amber-700">Tidak dijual langsung</p>
          </div>
        </div>

        <p className={`mt-2.5 rounded-xl px-3 py-2 text-center text-xs font-bold ${tone.card} ${tone.num}`}>{tone.text}</p>
        {level !== "AMAN" && gudang > 0 ? (
          <div className={`mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${GUDANG_HINT_CLASS}`}>
            <span>{onAmbil ? `Masih ada ${gudang.toLocaleString("id-ID")} ${item.satuan} di gudang.` : "Masih ada di gudang. Minta dipindahkan ke toko."}</span>
            {onAmbil ? <PindahTombol item={item} onAmbil={onAmbil} habis={level === "HABIS"} /> : <PindahMenungguTanda item={item} />}
          </div>
        ) : null}

        <dl className="mt-3 divide-y divide-line text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-600">{label}</dt>
              <dd className="text-right font-semibold break-words text-slate-900">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4">
          <button type="button" className="h-12 w-full rounded-xl border border-line bg-white px-4 text-sm font-bold" onClick={onClose}>Tutup</button>
        </div>
      </div>
    </div>
  );
}
