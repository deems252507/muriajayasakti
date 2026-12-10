import { ChevronRight, History, RefreshCw } from "lucide-react";
import type React from "react";
import { MarkWords } from "@/components/shop/shell";
import {
  DraftTag,
  HargaJual,
  HasilBadge,
  ItemTitle,
  MetaLine,
  QtyDus,
  StatusBadge,
  TONE,
  itemTone,
  selisihClass,
  selisihText,
  waktuText,
} from "@/components/shop/opname-ui";
import type { OpnameItem } from "@/lib/shop/types";

const th = "px-2 py-2.5 text-[11px] leading-tight font-bold uppercase tracking-wide text-slate-600";
const td = "px-2 py-2.5 align-middle";

/** Stok sistem sudah disamakan dengan hasil fisik (Sesuaikan otomatis aktif): kolom Fisik tidak perlu mengulang angka yang sama. */
const samaSistem = (item: OpnameItem) => item.stokFisik != null && item.stokFisik === item.stok;
const FisikSama = () => <span className="inline-block whitespace-normal text-xs font-semibold leading-tight text-emerald-700">✓ Sama dengan sistem</span>;
const SelisihLama = ({ item }: { item: OpnameItem }) =>
  samaSistem(item) && item.selisih && item.stokSebelum != null ? <span className="block text-[11px] font-medium text-slate-500">sebelumnya {item.stokSebelum.toLocaleString("id-ID")} {item.satuan || "Pcs"}</span> : null;

function actionLabel(item: OpnameItem, canSave: boolean) {
  if (!canSave) return "Lihat Detail";
  if (item.statusCek === "BELUM_DICEK") return "Cek Barang";
  if (item.statusCek === "PERLU_CEK_ULANG") return "Cek Ulang";
  return "Lihat Detail";
}

/** Alasan barang berstatus Perlu Cek Ulang. */
export function staleNote(item: OpnameItem) {
  if (item.resetPada) return `Ditandai perlu cek ulang${item.resetOleh ? ` oleh ${item.resetOleh}` : ""} (${waktuText(item.resetPada)}). Hasil di atas adalah hasil lama.`;
  return `Jumlah di sistem berubah setelah dicek (${item.stokSesudah} → ${item.stok}). Hasil di atas adalah hasil lama.`;
}

/**
 * Daftar barang Stok Opname. Data dari Master Data; nama, part number, part number alt, dan kode pajak
 * tampil sama seperti di Daftar Sparepart.
 * HP / tablet (di bawah xl): kartu per barang. Layar lebar: tabel.
 */
export function OpnameRows({
  items,
  q,
  canSave,
  onOpen,
  onHistory,
  onReset,
  readOnly = false,
  onGoGudang,
  empty = "Tidak ada barang pada filter yang dipilih.",
}: {
  items: OpnameItem[];
  q: string;
  canSave: boolean;
  onOpen?: (id: number) => void;
  /** Buka riwayat pemeriksaan barang itu. */
  onHistory?: (id: number) => void;
  /** Admin: tandai barang yang sudah dicek menjadi perlu cek ulang. */
  onReset?: (item: OpnameItem) => void;
  /** Mode laporan: tanpa tombol aksi. */
  readOnly?: boolean;
  /** Klik info stok gudang: buka Stok Opname Gudang untuk barang itu. */
  onGoGudang?: (item: OpnameItem) => void;
  empty?: string;
}) {
  if (items.length === 0) {
    return <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">{empty}</div>;
  }
  return (
    <>
      {/* HP & tablet: kartu */}
      <div className="grid gap-2.5 sm:grid-cols-2 xl:hidden">
        {items.map((item) => {
          const tone = itemTone(item);
          const stale = item.statusCek === "PERLU_CEK_ULANG";
          const checked = item.stokFisik != null;
          return (
            <article key={item.id} className={`flex flex-col rounded-xl border border-l-4 border-slate-200 bg-white p-3 shadow-sm ${TONE[tone].edge}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <ItemTitle item={item} q={q} className="text-[15px]" />
                </div>
                <StatusBadge status={item.statusCek} />
              </div>
              <div className="mt-1.5 space-y-0.5">
                <MetaLine label="Kategori" value={item.kategori} q={q} />
                <MetaLine label="Part Number" value={item.partNumber || item.kode} q={q} mono />
                <MetaLine label="Part Number Alt" value={item.partNumbersAlt} q={q} mono />
              </div>
              <DraftTag item={item} />
              <HargaJual item={item} className="mt-2.5" />
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <Cell label="Stok Sistem" node={<QtyDus item={item} value={item.stok} className="!items-center text-sm font-extrabold" />} />
                <Cell label="Stok Fisik" node={checked ? (samaSistem(item) ? <FisikSama /> : <QtyDus item={item} value={item.stokFisik ?? 0} className="text-sm font-extrabold" />) : <span className="text-sm font-extrabold text-slate-900">-</span>} dim={stale} />
                <Cell label="Selisih" node={checked ? <><QtyDus item={item} value={item.selisih ?? 0} signed showUnit={false} valueClass={`text-sm font-extrabold ${selisihClass(item.selisih)}`} /><SelisihLama item={item} /></> : <span className="text-sm font-extrabold text-slate-900">-</span>} dim={stale} />
              </div>
              <GudangInfo item={item} onGo={onGoGudang} className="mt-2" />
              <div className="mt-2 flex items-center justify-between gap-2">
                <HasilBadge hasil={item.hasil} stale={stale} />
                <span className="truncate text-[11px] text-slate-500">{item.dicekPada ? `${waktuText(item.dicekPada)}` : "Belum pernah dicek"}</span>
              </div>
              {stale ? <p className="mt-1 text-[11px] font-medium text-yellow-800">{staleNote(item)}</p> : null}
              {readOnly ? null : (
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    aria-label={`${actionLabel(item, canSave)} ${item.nama}`}
                    onClick={() => onOpen?.(item.id)}
                    className={`inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-xl text-sm font-extrabold active:scale-[.99] ${
                      canSave && item.statusCek !== "SUDAH_DICEK" ? "bg-accent text-white" : "border border-slate-300 bg-white text-slate-800"
                    }`}
                  >
                    {actionLabel(item, canSave)} <ChevronRight className="size-4" />
                  </button>
                  {onReset && item.statusCek === "SUDAH_DICEK" ? (
                    <button type="button" aria-label={`Tandai cek ulang ${item.nama}`} onClick={() => onReset(item)} className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800">
                      <RefreshCw className="size-4" /> Cek Ulang
                    </button>
                  ) : null}
                  {onHistory ? (
                    <button type="button" aria-label={`Riwayat ${item.nama}`} onClick={() => onHistory(item.id)} className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800">
                      <History className="size-4" /> Riwayat
                    </button>
                  ) : null}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Layar lebar: tabel */}
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white xl:block">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 z-10 bg-slate-900">
            <tr>
              <th className={th}>Nama Barang</th>
              <th className={`${th} hidden 2xl:table-cell`}>Kategori</th>
              <th className={th}>Part Number</th>
              <th className={`${th} text-center !bg-emerald-700 !text-white`}>Harga Jual</th>
              <th className={`${th} text-center !bg-blue-600 !text-white`}>Stok Sistem</th>
              <th className={`${th} text-center !bg-blue-600 !text-white`}>Stok Fisik</th>
              <th className={`${th} text-center !bg-blue-600 !text-white`}>Selisih</th>
              <th className={`${th} text-center !bg-amber-600 !text-white`}>Stok Gudang (info)</th>
              <th className={`${th} text-center`}>Status Pemeriksaan</th>
              <th className={`${th} text-center`}>Hasil</th>
              <th className={th}>Terakhir Dicek</th>
              {readOnly ? null : <th className={`${th} text-center`}>Aksi</th>}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const tone = itemTone(item);
              const stale = item.statusCek === "PERLU_CEK_ULANG";
              const checked = item.stokFisik != null;
              return (
                <tr
                  key={item.id}
                  className={`border-b border-slate-100 border-l-4 bg-white transition-colors hover:bg-blue-50/60 ${TONE[tone].edge} ${readOnly ? "" : "cursor-pointer"}`}
                  onClick={readOnly ? undefined : () => onOpen?.(item.id)}
                  title={readOnly ? undefined : "Klik baris untuk membuka"}
                >
                  <td className={`${td} min-w-[190px] max-w-[320px]`}>
                    <ItemTitle item={item} q={q} />
                    {item.kategori ? <div className="mt-0.5 text-[11px] text-slate-500 2xl:hidden"><MarkWords text={item.kategori} q={q} /></div> : null}
                    <DraftTag item={item} />
                  </td>
                  <td className={`${td} hidden text-xs font-semibold text-slate-700 2xl:table-cell`}><MarkWords text={item.kategori || "-"} q={q} /></td>
                  <td className={`${td} min-w-[130px]`}>
                    <div className="whitespace-nowrap font-mono text-xs"><MarkWords text={item.partNumber || item.kode || "-"} q={q} /></div>
                    {item.partNumbersAlt ? <div className="mt-0.5 break-words font-mono text-[11px] text-slate-500">Alt: <MarkWords text={item.partNumbersAlt} q={q} /></div> : null}
                  </td>
                  <td className={`${td} whitespace-nowrap bg-emerald-50/60 text-center`}><HargaJual item={item} variant="cell" /></td>
                  <td className={`${td} whitespace-nowrap bg-blue-50/60 text-center`}><QtyDus item={item} value={item.stok} /></td>
                  <td className={`${td} whitespace-nowrap bg-blue-50/60 text-center ${stale ? "opacity-50" : ""}`}>{checked ? (samaSistem(item) ? <FisikSama /> : <QtyDus item={item} value={item.stokFisik ?? 0} />) : "-"}</td>
                  <td className={`${td} whitespace-nowrap bg-blue-50/60 text-center ${stale ? "opacity-50" : ""}`}>{checked ? <><QtyDus item={item} value={item.selisih ?? 0} signed showUnit={false} valueClass={selisihClass(item.selisih)} /><SelisihLama item={item} /></> : "-"}</td>
                  <td className={`${td} whitespace-nowrap bg-amber-50 text-center`} onClick={(e) => e.stopPropagation()}><GudangInfo item={item} onGo={onGoGudang} compact /></td>
                  <td className={`${td} text-center`}><StatusBadge status={item.statusCek} /></td>
                  <td className={`${td} text-center`}><HasilBadge hasil={item.hasil} stale={stale} /></td>
                  <td className={`${td} text-xs text-slate-600`}>
                    {item.dicekPada ? (
                      <>
                        <div className="font-semibold text-slate-800">{waktuText(item.dicekPada)}</div>
                        {item.petugas ? <div>{item.petugas}</div> : null}
                      </>
                    ) : (
                      "-"
                    )}
                  </td>
                  {readOnly ? null : (
                    <td className="whitespace-nowrap px-2 py-2.5 text-center align-middle" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`${actionLabel(item, canSave)} ${item.nama}`}
                          onClick={() => onOpen?.(item.id)}
                          className={`inline-flex h-10 items-center justify-center rounded-xl px-3 text-xs font-extrabold ${
                            canSave && item.statusCek !== "SUDAH_DICEK" ? "bg-accent text-white" : "border border-slate-300 bg-white text-slate-800"
                          }`}
                        >
                          {actionLabel(item, canSave)}
                        </button>
                        {onReset && item.statusCek === "SUDAH_DICEK" ? (
                          <button type="button" aria-label={`Tandai cek ulang ${item.nama}`} title="Tandai perlu cek ulang" onClick={() => onReset(item)} className="grid size-10 place-items-center rounded-xl border border-slate-300 bg-white text-slate-700">
                            <RefreshCw className="size-4" />
                          </button>
                        ) : null}
                        {onHistory ? (
                          <button type="button" aria-label={`Riwayat ${item.nama}`} title="Riwayat pemeriksaan barang ini" onClick={() => onHistory(item.id)} className="grid size-10 place-items-center rounded-xl border border-slate-300 bg-white text-slate-700">
                            <History className="size-4" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Cell({ label, node, dim }: { label: string; node: React.ReactNode; dim?: boolean }) {
  return (
    <div className={`flex min-w-0 flex-col items-center rounded-lg bg-slate-50 px-1 py-1.5 ${dim ? "opacity-60" : ""}`}>
      <p className="truncate text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
      {node}
    </div>
  );
}

/** Info stok gudang di daftar toko. Barang yang tidak ada di gudang tampil "-". Klik = buka Stok Opname Gudang barang itu. */
function GudangInfo({ item, onGo, compact = false, className = "" }: { item: OpnameItem; onGo?: (item: OpnameItem) => void; compact?: boolean; className?: string }) {
  const ada = item.stokGudang != null;
  const body = ada ? <QtyDus item={item} value={item.stokGudang ?? 0} className={compact ? "text-amber-900" : "text-sm font-bold text-amber-900"} /> : <span className="text-slate-400">-</span>;
  if (!ada || !onGo) return compact ? body : <p className={`text-[11px] text-slate-500 ${className}`}>Stok gudang (info): {ada ? body : "tidak ada di gudang"}</p>;
  return (
    <button
      type="button"
      title="Buka Stok Opname Gudang untuk barang ini"
      onClick={() => onGo(item)}
      className={`${compact ? "inline-flex rounded-lg px-2 py-1 hover:bg-amber-100" : `flex w-full items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-left ${className}`} text-xs`}
    >
      {compact ? body : <><span className="text-[11px] font-bold text-amber-800">Stok gudang (info)</span><span className="flex items-center gap-1">{body}<ChevronRight className="size-4 text-slate-400" aria-hidden /></span></>}
    </button>
  );
}
