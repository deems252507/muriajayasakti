import { Plus } from "lucide-react";
import { Mark } from "@/components/shop/shell";
import { rupiah } from "@/lib/shop/format";
import type { Product } from "@/lib/shop/types";

/** Kartu hasil cari barang, tampilannya sama dengan Transaksi Manual. */
export function KartuHasil({ item, q, aktif, onHover, onTambah, pilihDus = false, gulir = false }: {
  item: Product;
  q: string;
  aktif: boolean;
  onHover: () => void;
  onTambah: (asDus: boolean) => void;
  /** true: tampilkan tombol Tambah Dus untuk barang yang punya satuan dus. */
  pilihDus?: boolean;
  /** true: kartu aktif ikut digulir saat dipilih dengan panah. */
  gulir?: boolean;
}) {
  const dusOk = Boolean(item.satuanAlt && item.isiSatuanAlt > 0);
  const duaTombol = pilihDus && dusOk;
  return (
    <div ref={(el) => { if (el && aktif && gulir) el.scrollIntoView({ block: "nearest" }); }} className={`flex flex-col border-b-2 border-slate-300 px-3 py-3 text-left md:border-r-2 ${aktif ? "border-l-8 border-l-blue-600 bg-blue-100" : "border-l-8 border-l-transparent bg-white"}`} onMouseEnter={onHover}>
      <p className="text-lg font-extrabold leading-snug text-slate-900"><Mark text={item.nama} q={q} />{item.merek ? <span className="ml-2 inline-block rounded-md bg-blue-100 px-2 py-0.5 align-middle text-xs font-bold text-blue-800"><Mark text={item.merek} q={q} /></span> : null}{item.kodePajak ? <span className="ml-2 inline-block rounded-md bg-slate-200 px-2 py-0.5 align-middle font-mono text-xs font-bold text-slate-800">[<Mark text={item.kodePajak} q={q} />]</span> : null}</p>
      {item.kategori ? <p className="mt-0.5 text-xs font-bold uppercase tracking-wide text-slate-600"><Mark text={item.kategori} q={q} /></p> : null}
      <p className="mt-1 text-sm font-semibold text-slate-700">PN: <Mark text={item.partNumber || item.kode || "-"} q={q} /></p>
      {item.partNumbersAlt ? <p className="mt-0.5 break-words font-mono text-xs text-slate-600">Alt: <Mark text={item.partNumbersAlt} q={q} /></p> : null}
      <p className="mt-0.5 text-base font-bold text-slate-900">Stok toko: <span className={item.stok <= 0 ? "text-red-700" : "text-slate-900"}>{item.stok} {item.satuan}</span>{dusOk ? ` · ${Math.floor(item.stok / item.isiSatuanAlt)} ${item.satuanAlt}` : ""}{item.stokGudang != null ? <span className="ml-2 text-sm font-semibold text-violet-800">· Gudang: {item.stokGudang} {item.satuan}</span> : null}</p>
      <p className="num mt-0.5 text-base font-extrabold text-emerald-700">{rupiah(item.hargaJual || 0)} / {item.satuan}{dusOk ? ` · ${rupiah(item.hargaJualAlt || 0)} / ${item.satuanAlt}` : ""}</p>
      <div className={`mt-auto grid gap-2 pt-2 ${duaTombol ? "grid-cols-2" : "grid-cols-1"}`}>
        <button type="button" className="inline-flex h-12 items-center justify-center gap-1.5 rounded-lg bg-slate-800 text-base font-extrabold text-white shadow-sm" onClick={() => onTambah(false)}><Plus size={18} aria-hidden />Tambah {item.satuan || "Pcs"}</button>
        {duaTombol ? <button type="button" className="inline-flex h-12 items-center justify-center gap-1.5 rounded-lg border-2 border-blue-600 bg-white text-base font-extrabold text-blue-700" onClick={() => onTambah(true)}><Plus size={18} aria-hidden />Tambah {item.satuanAlt || "Dus"}</button> : null}
      </div>
    </div>
  );
}
