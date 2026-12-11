import { useNavigate, useRouteContext } from "@tanstack/react-router";
import { ArrowRightLeft, ClipboardCheck, Clock } from "lucide-react";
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


/**
 * Petunjuk "stok toko menipis/habis tetapi masih ada di gudang". Warna amber disamakan di semua halaman
 * (Daftar Sparepart, Laporan Stok, Detail, Kasir). Kalau akun boleh memindahkan stok, tampil tombol Pindahkan ke toko.
 */
export const GUDANG_HINT_CLASS = "border-amber-200 bg-amber-50 text-amber-900";
export const GUDANG_HINT_BUTTON = "inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-bold text-amber-900 transition-colors hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-500";
/** Stok toko sudah 0: tombol solid supaya barang paling mendesak langsung terlihat. */
export const GUDANG_HINT_BUTTON_HABIS = "inline-flex items-center gap-1.5 rounded-lg border border-amber-600 bg-amber-600 px-2.5 py-1 text-xs font-bold text-white transition-colors hover:bg-amber-700 focus-visible:outline-2 focus-visible:outline-amber-500";

/** Tanda permintaan pindah stok yang masih menunggu persetujuan Admin (hanya untuk dilihat). */
export function PindahMenungguTanda({ item, className = "" }: { item: Product; className?: string }) {
  const m = item.pindahMenunggu;
  if (!m) return null;
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-800 ${className}`} title={`Diajukan ${m.nama}. Stok berpindah setelah Admin menyetujui.`}>
      <Clock className="size-3" aria-hidden />
      Menunggu persetujuan Admin ({m.jumlah.toLocaleString("id-ID")} {item.satuan})
    </span>
  );
}

/**
 * Tombol pindah stok Gudang -> Toko, menyesuaikan akun dan keadaan barang:
 * - Admin: "Pindahkan ke toko" (langsung pindah). Kalau ada permintaan staf yang menunggu: "Tinjau permintaan" (buka tab Persetujuan).
 * - Staf yang diberi izin: "Ajukan ke toko" (diajukan ke Admin). Kalau sudah ada permintaan menunggu: tanda "Menunggu persetujuan Admin".
 */
export function PindahTombol({ item, onAmbil, habis, className, children }: { item: Product; onAmbil: (item: Product) => void; habis?: boolean; className?: string; children?: ReactNode }) {
  const role = useRouteContext({ from: "/_shop", select: (c) => (c as unknown as { me: { role: string } }).me.role });
  const navigate = useNavigate();
  const admin = role === "Admin";
  const m = item.pindahMenunggu;
  const cls = className ?? (habis ?? item.stok <= 0 ? GUDANG_HINT_BUTTON_HABIS : GUDANG_HINT_BUTTON);
  if (m && admin) {
    return (
      <button
        type="button"
        className={cls}
        title={`${m.nama} mengajukan ${m.jumlah.toLocaleString("id-ID")} ${item.satuan}. Buka tab Persetujuan untuk menyetujui atau menolak.`}
        onClick={(event) => { event.stopPropagation(); void navigate({ to: "/gudang", search: { tab: "persetujuan" } }); }}
      >
        <ClipboardCheck className="size-3.5" aria-hidden />
        Tinjau permintaan ({m.jumlah.toLocaleString("id-ID")} {item.satuan})
      </button>
    );
  }
  if (m) return <PindahMenungguTanda item={item} />;
  return (
    <button
      type="button"
      className={cls}
      title={`Ada ${(item.stokGudang ?? 0).toLocaleString("id-ID")} ${item.satuan} di gudang. Kasir hanya bisa menjual stok toko.${admin ? "" : " Permintaan dikirim ke Admin untuk disetujui."}`}
      onClick={(event) => { event.stopPropagation(); onAmbil(item); }}
    >
      <ArrowRightLeft className="size-3.5" aria-hidden />
      {children ?? (admin ? "Pindahkan ke toko" : "Ajukan ke toko")}
    </button>
  );
}

export function GudangHint({ item, onAmbil }: { item: Product; onAmbil?: (item: Product) => void }) {
  return (
    <div className="mt-1.5 flex flex-col items-center gap-1">
      {onAmbil ? (
        <PindahTombol item={item} onAmbil={onAmbil} />
      ) : (
        <>
          <span className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-bold ${GUDANG_HINT_CLASS}`} title="Kasir hanya bisa menjual stok toko. Minta petugas gudang memindahkannya ke toko.">
            Ada di gudang: {(item.stokGudang ?? 0).toLocaleString("id-ID")} {item.satuan}
          </span>
          <PindahMenungguTanda item={item} />
        </>
      )}
    </div>
  );
}

const th = "whitespace-nowrap px-4 py-3.5 text-[15px] font-extrabold text-white";
const td = "px-4 py-3 align-middle";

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
  onAmbil,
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
  /** Diisi hanya untuk akun yang boleh memindahkan stok gudang ke toko. Kosong = hanya tampil info. */
  onAmbil?: (item: Product) => void;
  empty?: string;
}) {
  let previous = "";
  return (
    <div className="table-scroll rounded-2xl border border-slate-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-900">
          <tr>
            <th className={th}>Nama Barang</th>
            <th className={`${th} text-center`}>Kategori</th>
            <th className={th}>Part Number</th>
            <th className={`${th} text-center`}>Stok Gudang</th>
            <th className={`${th} text-center`}>Stok Toko</th>
            <th className={th}>Harga Jual</th>
            <th className={`${th} text-center`} title="Status dihitung dari Stok Toko">Status</th>
            <th className={`${th} text-center`}>Aksi</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 ? <tr><td colSpan={8} className="py-10 text-center text-slate-500">{empty}</td></tr> : null}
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
                    <td colSpan={8} className="group-cell border-y border-slate-300 bg-slate-200 px-4 py-2 text-sm font-extrabold tracking-wide text-slate-800">{category.toUpperCase()}</td>
                  </tr>
                ) : null}
                <tr {...rowProps?.(item)} className={`bg-white transition-colors ${onOpen ? "cursor-pointer" : ""}`} onClick={onOpen ? () => onOpen(item) : undefined}>
                  <td className={`${td} min-w-[240px] max-w-[340px]`}>
                    <div className="font-extrabold leading-snug text-blue-950">
                      <Mark text={item.nama} q={q} />
                    </div>
                    {item.merek || item.kodePajak ? (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800 ring-1 ring-blue-100">
                          {item.merek ? <Mark text={item.merek} q={q} /> : null}
                          {item.merek && item.kodePajak ? <span className="text-blue-300" aria-hidden>|</span> : null}
                          {item.kodePajak ? <span className="font-mono"><Mark text={item.kodePajak} q={q} /></span> : null}
                        </span>
                      </div>
                    ) : null}
                  </td>
                  <td className={`${td} text-center text-xs font-semibold text-slate-700`}><Mark text={item.kategori || "-"} q={q} /></td>
                  <td className={`${td} min-w-[160px]`}>
                    <div className="whitespace-nowrap text-sm text-slate-800"><Mark text={item.partNumber || item.kode || "-"} q={q} /></div>
                    {item.partNumbersAlt ? <div className="mt-0.5 break-words text-xs text-slate-500">Alt: <Mark text={item.partNumbersAlt} q={q} /></div> : null}
                  </td>
                  <td className={`${td} whitespace-nowrap text-center`} title="Stok di gudang (info, tidak ikut dijual lewat Kasir)">
                    {item.stokGudang != null ? (
                      <>
                        <div className="num font-bold text-amber-900">{item.stokGudang.toLocaleString("id-ID")} {item.satuan}</div>
                        {dus && item.stokGudang >= item.isiSatuanAlt ? (
                          <div className="text-[11px] font-medium text-amber-700">
                            {Math.floor(item.stokGudang / item.isiSatuanAlt)} {item.satuanAlt}
                            {variant === "barang" && item.stokGudang % item.isiSatuanAlt ? ` + ${item.stokGudang % item.isiSatuanAlt} ${item.satuan}` : ""}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-slate-400" aria-label="Tidak ada stok gudang">-</span>
                    )}
                  </td>
                  <td className={`${td} whitespace-nowrap text-center`} title="Stok toko = stok yang dijual lewat Kasir">
                    <span className={`stat-pill num ${level === "HABIS" ? "bg-red-50 text-red-600" : level === "MENIPIS" ? "bg-orange-50 text-orange-600" : "bg-slate-100 text-slate-800"}`}>{item.stok.toLocaleString("id-ID")} {item.satuan}</span>
                    {dus ? (
                      <div className="mt-0.5 text-[11px] font-medium text-blue-700">{dusQty} {item.satuanAlt}{variant === "barang" && sisa ? ` + ${sisa} ${item.satuan}` : ""}</div>
                    ) : null}
                    {level !== "AMAN" && (item.stokGudang ?? 0) > 0 ? <GudangHint item={item} onAmbil={onAmbil} /> : null}
                  </td>
                  <td className={`${td} num whitespace-nowrap font-extrabold text-slate-900`}>
                    {rupiah(item.hargaJual)}
                    {variant === "barang" && item.hargaJualAlt ? <div className="text-[11px] font-medium text-slate-500">{item.satuanAlt} {rupiah(item.hargaJualAlt)}</div> : null}
                    {variant === "barang" ? item.varian?.map((v) => (
                      <div key={v.id} className={`text-[11px] font-medium ${v.harga == null ? "text-amber-700" : "text-emerald-700"}`}>{v.nama} {v.harga == null ? "belum diisi" : rupiah(v.harga)}</div>
                    )) : null}
                  </td>
                  <td className={`${td} text-center`}>
                    <span className={`status-badge ${level === "HABIS" ? "bg-red-100 text-red-600" : level === "MENIPIS" ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"}`}>{statusText}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-center align-middle" onClick={(event) => event.stopPropagation()}>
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
