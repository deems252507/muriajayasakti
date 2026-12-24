import { SearchInput } from "@/components/shop/search-input";
import { EmptyState, SkeletonBlock } from "@/components/shop/states";
import { askDraft, confirmDialog } from "@/lib/confirm";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useClampPage, usePersistedState } from "@/lib/persist";
import { SupplierFilter } from "@/components/shop/supplier-filter";
import { toast } from "sonner";
import { Pencil, Plus, Printer, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { Field, inputClass, Mark, Panel, PrimaryButton } from "@/components/shop/shell";
import { CommentButton, useCommentFinder, useComments } from "@/components/shop/comment-ui";
import { StatusBadge } from "@/components/shop/alokasi-badge";
import { deleteDrafFaktur, listDrafFaktur, saveDrafFaktur } from "@/lib/shop/draf-api";
import { PembelianTabs } from "@/components/shop/pembelian-tabs";
import { PageBar } from "@/components/shop/page-bar";
import { createSupplierReceipt, deleteSupplierReceipt, getPpnSetting, listPartners, listSupplierReceipts, searchProducts, updateSupplierReceipt } from "@/lib/shop/api";
import { BarangFilterBar, useBarangFilter } from "@/components/shop/barang-filter";
import { MoreHits, useSearchPaging } from "@/lib/shop/search-paging";
import { digits, fakturLineNet, grouped, rupiah, todayInput, tglPendek } from "@/lib/shop/format";
import { lihatDulu, printSupplierInvoice, printSupplierReceiptReport, shopBrand } from "@/lib/shop/print";
import type { Partner, Product, SupplierReceipt } from "@/lib/shop/types";
import { defaultPpnSetting, diskonDariPersen, diskonDariRp, hitungBaris, hitungNota, ketikDesimal, parseDesimal, rupiahNota, tampilDesimal, type PpnMode, type PpnSetting } from "@/lib/shop/nota";

export const Route = createFileRoute("/_shop/pemasok")({
  component: PemasokPage,
  // ?inv=NO-INVOICE: dibuka dari popup Asal Barang (Daftar Sparepart), langsung menyaring ke invoice itu.
  // ?edit=ID: dibuka dari menu Alokasi Faktur (Admin), langsung membuka form ubah faktur itu.
  validateSearch: (search: Record<string, unknown>): { inv?: string; edit?: number } => {
    const edit = Number(search.edit);
    return { inv: typeof search.inv === "string" && search.inv.trim() ? search.inv.trim() : undefined, edit: Number.isInteger(edit) && edit > 0 ? edit : undefined };
  },
});

type Draft = {
  key: string; product: Product; qty: number; satuan: string; hargaBeli: number; hargaJual: number; markup: string;
  /** Teks kolom harga beli (boleh koma: 1.293.513,51). Draft lama tanpa kolom ini memakai hargaBeli. */
  hargaText?: string;
  diskonPersen?: string; diskonRp?: string;
  /** Kolom diskon yang terakhir diketik; yang lain mengikuti otomatis. */
  diskonSumber?: "persen" | "rp";
};

/** Harga beli per satuan setelah diskon baris: dasar perhitungan harga jual dari persen. */
function efektifBeli(row: Pick<Draft, "qty" | "hargaBeli" | "diskonPersen" | "diskonRp">) {
  if (!(row.qty > 0)) return row.hargaBeli;
  return hitungBaris({ qty: row.qty, hargaBeli: row.hargaBeli, diskonPersen: row.diskonPersen ?? "", diskonRp: row.diskonRp ?? "" }).jumlah / row.qty;
}
/** Isi diskon baris dari ketikan: kolom yang diketik tetap, kolom lainnya (persen <-> rupiah) dihitung ulang. */
function setDiskonBaris(row: Draft, sumber: "persen" | "rp", text: string): Draft {
  const gross = Math.round(row.qty * row.hargaBeli * 100) / 100;
  const r = sumber === "rp" ? diskonDariRp(gross, text) : diskonDariPersen(gross, text);
  return { ...row, diskonSumber: sumber, diskonPersen: r.persen, diskonRp: r.rp };
}
/** Samakan diskon dua arah setelah qty / harga berubah: kolom yang terakhir diketik tetap, yang lain dihitung ulang. */
function syncDiskon(row: Draft): Draft {
  if (row.diskonSumber === "rp") return setDiskonBaris(row, "rp", row.diskonRp ?? "");
  if (row.diskonSumber === "persen") return setDiskonBaris(row, "persen", row.diskonPersen ?? "");
  return row;
}

/** Pembulatan harga jual ke ribuan terdekat: 250.399 -> 250.000, 250.550 -> 251.000. */
function roundThousand(n: number) { return Math.round(n / 1000) * 1000; }
function parsePct(text: string) { const n = Number(String(text).replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : 0; }
/** Harga jual dari harga beli + persen markup. Hasil 0 kalau persen/harga beli belum diisi. */
function jualFromMarkup(beli: number, pct: string) { const p = parsePct(pct); return p > 0 && beli > 0 ? roundThousand(beli * (1 + p / 100)) : 0; }
function hasAlt(product: Product) { return Boolean(product.satuanAlt) && product.isiSatuanAlt > 0; }
/** Pilihan satuan: satuan dasar (mis. Pcs) dan satuan kedua (mis. Dus) kalau barangnya punya. */
function unitOptions(product: Product, current: string) {
  const list = [product.satuan || "Pcs"];
  if (hasAlt(product) && product.satuanAlt !== list[0]) list.push(product.satuanAlt);
  if (current && !list.includes(current)) list.push(current);
  return list;
}
function isAltUnit(product: Product, satuan: string) { return hasAlt(product) && satuan === product.satuanAlt && satuan !== product.satuan; }
function masterJual(product: Product, satuan: string) { return isAltUnit(product, satuan) ? product.hargaJualAlt : product.hargaJual; }
function masterBeli(product: Product, satuan: string) { return isAltUnit(product, satuan) ? product.hargaBeli * product.isiSatuanAlt : product.hargaBeli; }

/**
 * Sidik jari isian form, HANYA hal yang bisa diubah pengguna. Dipakai untuk tahu apakah form benar-benar diubah.
 * Harga jual yang sama dengan harga master dianggap "tetap", supaya pengisian otomatis setelah form dibuka tidak terhitung.
 */
function sidikForm(f: { invoiceNo: string; receivedAt: string; tanggalFaktur?: string; supplierId: string; notes: string; tujuan: string; ppnMode: string; ppnPersen: unknown; ppnDpp11: boolean; notaDiskonPersen: string; notaDiskonRp: string; notaSumber: "persen" | "rp"; items: Draft[] }) {
  const notaNilai = parseDesimal(f.notaSumber === "rp" ? f.notaDiskonRp : f.notaDiskonPersen);
  return JSON.stringify([
    f.invoiceNo.trim(), f.receivedAt, f.tanggalFaktur || "", f.supplierId, f.notes.trim(), f.tujuan,
    f.ppnMode === "none" ? "none" : [f.ppnMode, f.ppnPersen, f.ppnDpp11],
    notaNilai ? [f.notaSumber, notaNilai] : 0,
    f.items.map((x) => [x.product.id, x.qty, x.satuan, x.hargaBeli, hitungBaris({ qty: x.qty, hargaBeli: x.hargaBeli, diskonPersen: x.diskonPersen ?? "", diskonRp: x.diskonRp ?? "" }).diskon, x.hargaJual === masterJual(x.product, x.satuan) ? 0 : x.hargaJual, parsePct(x.markup)]),
  ]);
}

/** Identitas barang: nama, merek, Kode (kode pajak/barang), part number, part number alt, kategori. */
function ProductInfo({ nama, partNumber, partNumbersAlt, merek, kodePajak, kategori, hidePn }: { nama: string; partNumber?: string; partNumbersAlt?: string; merek?: string; kodePajak?: string; kategori?: string; hidePn?: boolean }) {
  return (
    <div className="leading-snug">
      <b className="block text-sm">{nama}</b>
      {merek || kodePajak ? (
        <span className="mt-0.5 flex flex-wrap items-center gap-1">
          {merek ? <span className="inline-block rounded bg-blue-100 px-1.5 py-px text-[11px] font-bold text-blue-800">{merek}</span> : null}
          {kodePajak ? <span className="inline-block rounded bg-slate-200 px-1.5 py-px font-mono text-[11px] font-bold text-slate-800">[{kodePajak}]</span> : null}
        </span>
      ) : null}
      {hidePn ? null : <span className="mt-0.5 block text-xs text-slate-600">PN: <span className="font-mono font-semibold">{partNumber || "-"}</span></span>}
      {partNumbersAlt ? <span className="block text-xs text-slate-600">PN Alt: <span className="font-mono">{partNumbersAlt}</span></span> : null}
      {kategori ? <span className="block text-[11px] text-muted">{kategori}</span> : null}
    </div>
  );
}

/** Ke mana barang satu baris faktur dibagi: toko, gudang, dan kurang/rusak. Data server dalam satuan dasar. */
function AlokasiBaris({ item }: { item: SupplierReceipt["items"][number] }) {
  const gudang = item.keGudang ?? 0;
  const selisih = item.selisih ?? 0;
  const toko = Math.max(0, item.qtyDasar - gudang - selisih);
  const faktor = item.qty > 0 ? item.qtyDasar / item.qty : 1;
  const teks = (n: number) => (n % faktor === 0 ? `${grouped(n / faktor)} ${item.satuan}` : `${grouped(n)} ${item.satuanDasar || item.satuan}`);
  return (
    <>
      {toko > 0 ? <span className="block">Toko: <b>{teks(toko)}</b></span> : null}
      {gudang > 0 ? <span className="block text-blue-800">Gudang: <b>{teks(gudang)}</b></span> : null}
      {selisih > 0 ? <span className="block text-red-700">Kurang/rusak: <b>{teks(selisih)}</b></span> : null}
    </>
  );
}

/** Tampilan faktur pembelian per invoice (hanya untuk dilihat; Admin bisa lanjut ke Ubah). */
function FakturModal({ row, supplier, canEdit, onClose, onEdit, onRetur, onDelete }: { row: SupplierReceipt; supplier?: Partner; canEdit: boolean; onClose: () => void; onEdit: () => void; onRetur: () => void; onDelete: () => void }) {
  const brand = shopBrand();
  const returTotal = Number(row.returTotal ?? 0);
  const hasRetur = returTotal > 0 || row.items.some((item) => Number(item.returQtyDasar ?? 0) > 0);
  const adaDiskonBaris = row.items.some((item) => (item.diskonRp ?? 0) > 0);
  const adaRincian = (row.diskonNotaRp ?? 0) > 0 || (row.ppnMode ?? "none") !== "none";
  const nGudang = row.items.filter((item) => (item.keGudang ?? 0) > 0).length;
  const nSelisih = row.items.filter((item) => (item.selisih ?? 0) > 0).length;
  const status = row.alokasiStatus ?? "selesai";
  const tanggal = row.receivedAt ? new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "long", year: "numeric" }).format(new Date(row.receivedAt)) : "-";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-3" onClick={onClose}>
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col rounded-2xl bg-panel shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h3 className="text-lg font-extrabold">Faktur Pembelian</h3>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="h-10 rounded-lg border border-line px-4 text-sm font-medium" onClick={() => { try { lihatDulu(() => printSupplierInvoice(row, supplier)); } catch (error) { toast.error(error instanceof Error ? error.message : "Gagal menampilkan faktur"); } }}>Lihat Cetakan</button>
            {canEdit ? <button type="button" className="h-10 rounded-lg border border-line px-4 text-sm font-medium" onClick={onRetur}>Retur ke Pemasok</button> : null}
            {canEdit ? <button type="button" className="h-10 rounded-lg border border-line px-4 text-sm font-medium" onClick={onEdit}>Ubah</button> : null}
            {canEdit ? <button type="button" className="h-10 rounded-lg border border-red-200 px-4 text-sm font-bold text-red-700" onClick={onDelete}>Hapus</button> : null}
            <button type="button" className="h-10 rounded-lg border border-line px-4 text-sm font-medium" onClick={onClose}>Tutup</button>
          </div>
        </div>
        <div className="no-row-hover min-h-0 flex-1 overflow-auto bg-slate-100 p-3 sm:p-5">
          <div className="mx-auto max-w-3xl rounded-lg bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-xl font-extrabold tracking-wide">{brand.nama}</p>
                <p className="text-xs text-slate-600">{[brand.alamat, brand.telepon].filter(Boolean).join(" | ")}</p>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-xl font-bold">Faktur Pembelian{hasRetur ? <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 align-middle text-[11px] font-bold text-amber-800">ada retur</span> : null}</p>
                <p className="mt-1 text-sm">No. Invoice: <b className="font-mono">{row.invoiceNo}</b></p>
                <p className="text-sm">Tanggal Faktur (Invoice): <b>{row.tanggalFaktur ? new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "long", year: "numeric" }).format(new Date(row.tanggalFaktur)) : "-"}</b></p>
                <p className="text-sm">Tanggal Penerimaan: <b>{tanggal}</b></p>
                {row.createdBy ? <p className="text-xs text-slate-600">Dicatat oleh: {row.createdBy}</p> : null}
              </div>
            </div>
            <div className="mt-4 rounded-lg bg-slate-100 px-3 py-2 text-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Dari (Pemasok)</p>
              <p className="text-base font-extrabold">{row.supplierName}</p>
              {supplier?.alamat ? <p className="text-xs text-slate-600">{supplier.alamat}</p> : null}
              {supplier?.telp ? <p className="text-xs text-slate-600">Telp: {supplier.telp}</p> : null}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm">
              <span className="font-semibold">Alokasi barang:</span>
              <span>{nGudang ? `${nGudang} dari ${row.items.length} barang ke gudang` : "semua di toko"}{nSelisih ? `, ${nSelisih} barang kurang/rusak` : ""}</span>
              <StatusBadge status={status} />
              <Link to="/alokasi" search={{ faktur: row.id }} className="ml-auto text-xs font-bold text-blue-700 underline">Buka alokasi</Link>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-muted">
                  <tr><th className="w-10 px-2 py-2 text-left">No</th><th className="px-2 py-2 text-left">Kode</th><th className="px-2 py-2 text-left">Nama Barang</th><th className="px-2 py-2 text-right">Kts</th><th className="px-2 py-2 text-left">{hasRetur ? "Alokasi awal" : "Alokasi"}</th>{hasRetur ? <th className="px-2 py-2 text-right">Retur</th> : null}<th className="px-2 py-2 text-right">@Harga</th>{adaDiskonBaris ? <th className="px-2 py-2 text-right">Diskon</th> : null}<th className="px-2 py-2 text-right">{hasRetur ? "Total (Bersih)" : "Total Harga"}</th></tr>
                </thead>
                <tbody>
                  {row.items.map((item, index) => {
                    const net = fakturLineNet(item);
                    return (
                      <tr key={`${item.productId}-${index}`} className="align-top">
                        <td className="px-2 py-2 text-muted">{index + 1}</td>
                        <td className="px-2 py-2 font-mono text-xs font-semibold">{item.kodePajak || "-"}</td>
                        <td className="px-2 py-2"><ProductInfo nama={item.nama} partNumber={item.partNumber} partNumbersAlt={item.partNumbersAlt} merek={item.merek} kategori={item.kategori} /></td>
                        <td className="px-2 py-2 text-right font-semibold">{grouped(item.qty)} {item.satuan}</td>
                        <td className="px-2 py-2 text-xs whitespace-nowrap"><AlokasiBaris item={item} /></td>
                        {hasRetur ? <td className="px-2 py-2 text-right text-xs">{net.retur > 0 ? <><b className="block text-red-700">- {net.returText}</b><span className="block text-slate-600">sisa {net.netText}</span></> : <span className="text-muted">-</span>}</td> : null}
                        <td className="num px-2 py-2 text-right">{rupiahNota(item.hargaBeli)}</td>{adaDiskonBaris ? <td className="num px-2 py-2 text-right text-xs">{(item.diskonRp ?? 0) > 0 ? <>{rupiahNota(item.diskonRp ?? 0)}{(item.diskonPersen ?? 0) > 0 ? <span className="block text-slate-500">{tampilDesimal(item.diskonPersen ?? 0, 4)}%</span> : null}</> : <span className="text-muted">-</span>}</td> : null}
                        <td className="num px-2 py-2 text-right font-semibold">{hasRetur && net.returNilai > 0 ? <><span className="block text-xs font-normal text-slate-500 line-through">{rupiahNota(net.gross)}</span>{rupiahNota(net.net)}</> : rupiahNota(net.gross)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:justify-between">
              <div className="flex-1 text-sm"><p className="font-bold">Keterangan</p><p className="text-slate-700">{row.notes || "-"}</p></div>
              <div className="w-full rounded-lg border border-line sm:w-64">
                <div className="flex justify-between px-3 py-1.5 text-sm"><span>Total Qty</span><span>{grouped(row.totalQty)}</span></div>
                {adaRincian ? (
                  <>
                    <div className="flex justify-between border-t border-line px-3 py-1.5 text-sm"><span>Sub Total</span><span className="num">{rupiahNota(row.subtotal ?? row.totalValue)}</span></div>
                    {(row.diskonNotaRp ?? 0) > 0 ? <div className="flex justify-between px-3 py-1.5 text-sm"><span>Diskon{(row.diskonNotaPersen ?? 0) > 0 ? ` ${tampilDesimal(row.diskonNotaPersen ?? 0, 4)}%` : ""}</span><span className="num">- {rupiahNota(row.diskonNotaRp ?? 0)}</span></div> : null}
                    {row.ppnMode && row.ppnMode !== "none" ? <div className="flex justify-between px-3 py-1.5 text-sm"><span>PPN {row.ppnPersen ?? 12}%{row.ppnDpp11 === false ? "" : " [DPP 11/12]"}{row.ppnMode === "include" ? " (sudah termasuk)" : ""}</span><span className="num">{rupiahNota(row.ppnRp ?? 0)}</span></div> : null}
                  </>
                ) : null}
                {hasRetur ? (
                  <>
                    <div className="flex justify-between border-t border-line px-3 py-1.5 text-sm"><span>Total Faktur</span><span className="num">{rupiahNota(row.totalValue)}</span></div>
                    <div className="flex justify-between px-3 py-1.5 text-sm text-red-700"><span>Retur</span><span className="num">- {rupiahNota(returTotal)}</span></div>
                    <div className="flex justify-between border-t-2 border-slate-800 px-3 py-2 text-base font-extrabold"><span>Total Bersih</span><span className="num">{rupiahNota(row.totalValue - returTotal)}</span></div>
                  </>
                ) : (
                  <div className="flex justify-between border-t-2 border-slate-800 px-3 py-2 text-base font-extrabold"><span>Total</span><span className="num">{rupiahNota(row.totalValue)}</span></div>
                )}
              </div>
            </div>
            {hasRetur && row.returs?.length ? (
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">Retur ke pemasok dari faktur ini</p>
                {row.returs.map((t) => (
                  <p key={t.id} className="flex flex-wrap items-center gap-x-3"><Link to="/retur-pemasok" search={{}} className="font-mono font-bold text-blue-700 underline">{t.returNo}</Link><span className="text-xs text-slate-600">{tglPendek(t.returnedAt)}</span><span className="num ml-auto font-semibold">{rupiah(t.total)}</span></p>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Kolom pemasok: daftar muncul saat diklik, dan bisa disaring dengan mengetik. */
function SupplierPicker({ suppliers, value, onChange, placeholder }: { suppliers: Partner[]; value: string; onChange: (id: string) => void; placeholder: string }) {
  const selected = suppliers.find((row) => String(row.id) === value);
  const [text, setText] = useState("");
  const [focus, setFocus] = useState(false);
  useEffect(() => { setText(selected?.nama ?? ""); }, [value, suppliers]);
  const needle = text.trim().toLowerCase();
  const typing = needle !== "" && text !== (selected?.nama ?? "");
  const showList = focus;
  const matches = showList ? suppliers.filter((row) => !typing || row.nama.toLowerCase().includes(needle)).slice(0, 50) : [];
  return (
    <div className="relative">
      <input
        className={inputClass}
        placeholder={placeholder}
        value={text}
        onFocus={() => setFocus(true)}
        onBlur={() => { setFocus(false); setText(selected?.nama ?? ""); }}
        onChange={(e) => { setText(e.target.value); if (!e.target.value.trim() && value) onChange(""); }}
      />
      {showList ? (
        <div className="absolute left-0 top-12 z-30 max-h-64 w-full overflow-auto rounded-xl border border-line bg-white shadow-xl">
          {matches.length ? matches.map((row) => (
            <div
              key={row.id}
              role="option"
              aria-selected={String(row.id) === value}
              className="cursor-pointer truncate px-3 py-2 text-left text-sm font-medium text-slate-800 hover:bg-blue-50"
              onMouseDown={(e) => { e.preventDefault(); onChange(String(row.id)); setText(row.nama); setFocus(false); }}
            >
              {row.nama}
            </div>
          )) : <div className="px-3 py-2 text-sm text-muted">{suppliers.length ? "Pemasok tidak ditemukan" : "Belum ada pemasok. Tambahkan dulu di menu Mitra (tipe Supplier)."}</div>}
        </div>
      ) : null}
    </div>
  );
}

function PemasokPage() {
  const me = Route.useRouteContext().me;
  const { inv, edit: editParam } = Route.useSearch();
  const navigate = useNavigate();
  // Pilih tabel atau kartu berdasarkan lebar kotak konten yang sebenarnya (sudah dikurangi sidebar), bukan lebar layar.
  const boxRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const [lega, setLega] = useState(false);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ukur = () => { setWide(el.clientWidth >= 980); setLega(el.clientWidth >= 1240); };
    ukur();
    const ro = new ResizeObserver(ukur);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [suppliers, setSuppliers] = useState<Partner[]>([]);
  const [rows, setRows] = useState<SupplierReceipt[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [q, setQ, persistReady] = usePersistedState("pemasok:q", inv ?? "");
  const [supplierIds, setSupplierIds] = usePersistedState<number[]>("pemasok:supplierIds", []);
  const [start, setStart] = usePersistedState("pemasok:start", "");
  const [end, setEnd] = usePersistedState("pemasok:end", "");
  const [basis, setBasis] = usePersistedState<"terima" | "faktur">("pemasok:basis", "terima");
  const [page, setPage] = usePersistedState("pemasok:page", 1);
  const [total, setTotal] = useState(0);
  const [perPage, setPerPage] = useState(15);
  useClampPage(page, setPage, total, perPage);
  const [open, setOpen] = usePersistedState("pemasok:form:open", false);
  const [viewing, setViewing] = useState<SupplierReceipt | null>(null);
  const [editingId, setEditingId] = usePersistedState<number | null>("pemasok:form:editingId", null);
  const [productQ, setProductQ] = usePersistedState("pemasok:form:productQ", "");
  const [hits, setHits] = useState<Product[]>([]);
  const barangFilter = useBarangFilter(productQ, open);
  const { kategori: fKategori, merek: fMerek, adaFilter: fAda } = barangFilter;
  const paging = useSearchPaging(productQ, hits, setHits, { kategori: fKategori, merek: fMerek });
  const [items, setItems] = usePersistedState<Draft[]>("pemasok:form:items", []);
  const [invoiceNo, setInvoiceNo] = usePersistedState("pemasok:form:invoiceNo", "");
  const [receivedAt, setReceivedAt] = usePersistedState("pemasok:form:receivedAt", todayInput());
  const [tanggalFaktur, setTanggalFaktur] = usePersistedState("pemasok:form:tanggalFaktur", "");
  const [formSupplierId, setFormSupplierId] = usePersistedState("pemasok:form:supplierId", "");
  const [notes, setNotes] = usePersistedState("pemasok:form:notes", "");
  const [ppnSetting, setPpnSetting] = useState<PpnSetting>(defaultPpnSetting);
  const [ppnMode, setPpnMode] = usePersistedState<PpnMode>("pemasok:form:ppnMode", "none");
  const [ppnPersen, setPpnPersen] = usePersistedState("pemasok:form:ppnPersen", defaultPpnSetting.persen);
  const [ppnDpp11, setPpnDpp11] = usePersistedState("pemasok:form:ppnDpp11", defaultPpnSetting.dpp11);
  const [notaDiskonPersen, setNotaDiskonPersen] = usePersistedState("pemasok:form:notaDiskonPersen", "");
  const [notaDiskonRp, setNotaDiskonRp] = usePersistedState("pemasok:form:notaDiskonRp", "");
  const [notaSumber, setNotaSumber] = usePersistedState<"persen" | "rp">("pemasok:form:notaSumber", "persen");
  const [activeHit, setActiveHit] = useState(0);
  const [justAdded, setJustAdded] = useState<{ key: string; n: number } | null>(null);
  const [defaultMarkup, setDefaultMarkup] = usePersistedState("pemasok:form:markup", "");
  const [tujuan, setTujuan] = usePersistedState<"tetap" | "toko" | "gudang_semua" | "gudang_sekarang" | "gudang_staf">("pemasok:form:tujuan", "toko");
  const [editStatus, setEditStatus] = usePersistedState<{ status: string; nGudang: number } | null>("pemasok:form:editStatus", null);
  const [drafId, setDrafId] = usePersistedState<number | null>("pemasok:form:drafId", null);
  const [drafList, setDrafList] = useState<Awaited<ReturnType<typeof listDrafFaktur>>>([]);
  const [menyimpanDraf, setMenyimpanDraf] = useState(false);
  // Sidik jari form saat dibuka (faktur yang diubah / draf yang dibuka). Kosong = form baru.
  const [formBase, setFormBase] = usePersistedState("pemasok:form:base", "");
  const searchRef = useRef<HTMLInputElement>(null);
  const cellRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const canEdit = me.role === "Admin";
  // Owner boleh membuka dan melihat detail penerimaan, tetapi tidak bisa mengubah (server juga menolak).
  const readOnly = me.role === "Owner";

  function load(nextPage = page) {
    void listSupplierReceipts({ data: { q, supplierIds, start, end, basis, page: nextPage } })
      .then((res) => { setRows(res.items as SupplierReceipt[]); setTotal(res.total); setPerPage(res.perPage); setLoaded(true); })
      .catch((error: Error) => toast.error(error.message));
  }

  useEffect(() => {
    void listPartners().then((all) => setSuppliers(all.filter((row) => row.tipe === "Supplier"))).catch((error: Error) => toast.error(error.message));
  }, []);

  useEffect(() => { if (persistReady) load(page); }, [persistReady, q, supplierIds, start, end, basis, page]);
  // Dibuka dari Alokasi Faktur: ambil faktur itu lalu buka form ubah (hanya Admin), kemudian bersihkan ?edit dari alamat.
  useEffect(() => {
    if (!editParam) return;
    let alive = true;
    void listSupplierReceipts({ data: { id: editParam } })
      .then((res) => {
        if (!alive) return;
        const row = (res.items as SupplierReceipt[])[0];
        if (!row) toast.error("Faktur tidak ditemukan. Mungkin sudah dihapus.");
        else if (!canEdit) toast.error("Hanya Admin yang dapat mengubah faktur.");
        else openEdit(row);
      })
      .catch((error: Error) => toast.error(error.message))
      .finally(() => { if (alive) void navigate({ to: "/pemasok", search: {}, replace: true }); });
    return () => { alive = false; };
  }, [editParam]);
  useEffect(() => { if (inv) { setSupplierIds([]); setStart(""); setEnd(""); setPage(1); setQ(inv); } }, [inv]);

  useEffect(() => {
    if (!productQ.trim() && !fAda) { setHits([]); paging.setTotal(0); return; }
    const timer = setTimeout(() => void searchProducts({ data: { q: productQ, kategori: fKategori, merek: fMerek } }).then((res) => { setHits(res.items); paging.setTotal(res.total); }).catch((error: Error) => toast.error(error.message)), 160);
    return () => clearTimeout(timer);
  }, [productQ, fKategori, fMerek]);

  useEffect(() => { setActiveHit(0); }, [hits]);
  useEffect(() => {
    if (!justAdded) return;
    const el = cellRefs.current[`q-${justAdded.key}`];
    el?.focus();
    el?.select();
  }, [justAdded]);

  useEffect(() => { void getPpnSetting().then(setPpnSetting).catch(() => undefined); }, []);

  const nota = useMemo(() => hitungNota(
    items.map((item) => ({ qty: item.qty, hargaBeli: item.hargaBeli, diskonPersen: item.diskonPersen ?? "", diskonRp: item.diskonRp ?? "" })),
    { diskonPersen: notaDiskonPersen, diskonRp: notaDiskonRp },
    { mode: ppnMode, persen: ppnPersen, dpp11: ppnDpp11 },
  ), [items, notaDiskonPersen, notaDiskonRp, ppnMode, ppnPersen, ppnDpp11]);
  const grandTotal = nota.total;
  // Diskon dihitung per barang dulu; ringkasan bawah menjumlahkan semua baris baru menghitung total.
  const barisHitung = items.map((item) => hitungBaris({ qty: item.qty, hargaBeli: item.hargaBeli, diskonPersen: item.diskonPersen ?? "", diskonRp: item.diskonRp ?? "" }));
  const kotorBaris = barisHitung.reduce((sum, b) => sum + b.gross, 0);
  const diskonBarisTotal = barisHitung.reduce((sum, b) => sum + b.diskon, 0);
  // Subtotal berubah (qty / harga / diskon baris): kolom diskon nota yang tidak diketik mengikuti otomatis.
  useEffect(() => {
    if (notaSumber === "rp") { const r = diskonDariRp(nota.subtotal, notaDiskonRp); if (r.persen !== notaDiskonPersen) setNotaDiskonPersen(r.persen); }
    else { const r = diskonDariPersen(nota.subtotal, notaDiskonPersen); if (r.rp !== notaDiskonRp) setNotaDiskonRp(r.rp); }
  }, [nota.subtotal, notaSumber, notaDiskonPersen, notaDiskonRp]);

  const isiForm = { invoiceNo, receivedAt, tanggalFaktur, supplierId: formSupplierId, notes, tujuan, ppnMode, ppnPersen, ppnDpp11, notaDiskonPersen, notaDiskonRp, notaSumber, markup: defaultMarkup, items };
  // "Draf" = form benar-benar DIUBAH, bukan sekadar terisi (saat Ubah faktur form memang sudah terisi).
  const hasDraft = formBase ? sidikForm(isiForm) !== formBase : !!editingId || items.length > 0 || !!invoiceNo.trim() || !!formSupplierId || !!notes.trim();

  function loadDraf() {
    void listDrafFaktur().then(setDrafList).catch((error: Error) => toast.error(error.message));
  }
  useEffect(() => { loadDraf(); }, []);

  async function simpanDraf() {
    setMenyimpanDraf(true);
    try {
      const isi = JSON.stringify(isiForm);
      await saveDrafFaktur({ data: { id: drafId, isi } });
      setOpen(false); resetForm(); loadDraf();
      toast.success("Disimpan sebagai draf", { description: "Stok belum bertambah." });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal menyimpan draf");
    } finally { setMenyimpanDraf(false); }
  }

  async function bukaDraf(id: number, d: any) {
    if (hasDraft && drafId !== id && !(await confirmDialog("Isian form yang belum disimpan akan ditimpa. Lanjutkan?", { title: "Timpa isian?", confirmText: "Ya, timpa", danger: true }))) return;
    resetForm();
    setDrafId(id);
    setInvoiceNo(d.invoiceNo); setReceivedAt(d.receivedAt); setTanggalFaktur(d.tanggalFaktur ?? ""); setFormSupplierId(d.supplierId); setNotes(d.notes);
    setTujuan(d.tujuan); setPpnMode(d.ppnMode); setPpnPersen(d.ppnPersen); setPpnDpp11(d.ppnDpp11);
    setNotaDiskonPersen(d.notaDiskonPersen); setNotaDiskonRp(d.notaDiskonRp); setNotaSumber(d.notaSumber);
    setDefaultMarkup(d.markup); setItems(d.items);
    setFormBase(sidikForm(d));
    setOpen(true);
  }

  async function hapusDraf(id: number) {
    if (!(await confirmDialog("Hapus draf ini? Stok tidak terpengaruh.", { title: "Hapus draf?", danger: true }))) return;
    try {
      await deleteDrafFaktur({ data: { id } });
      if (drafId === id) { resetForm(); setOpen(false); }
      loadDraf();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Gagal menghapus draf"); }
  }

  const [statusDaftar, setStatusDaftar] = usePersistedState<"semua" | "draf" | "tersimpan">("pemasok:status", "semua");
  const cari = q.trim().toLowerCase();
  const tglDraf = (isi: { receivedAt: string; tanggalFaktur?: string }) => (basis === "faktur" ? isi.tanggalFaktur ?? "" : isi.receivedAt);
  const barisDraf = (statusDaftar === "tersimpan" || (statusDaftar === "semua" && page > 1) ? [] : drafList).map(({ id, isi, oleh }) => {
    const baris = isi.items as Draft[];
    return {
      id, isi, oleh, baris,
      nomor: `DFT.${String(id).padStart(5, "0")}`,
      pemasok: suppliers.find((s) => String(s.id) === isi.supplierId)?.nama ?? "Belum dipilih",
      umur: Math.max(0, Math.round((Date.parse(todayInput()) - Date.parse(isi.receivedAt)) / 86400000)) || 0,
      total: hitungNota(baris.map((x) => ({ qty: x.qty, hargaBeli: x.hargaBeli, diskonPersen: x.diskonPersen ?? "", diskonRp: x.diskonRp ?? "" })), { diskonPersen: isi.notaDiskonPersen, diskonRp: isi.notaDiskonRp }, { mode: isi.ppnMode, persen: isi.ppnPersen, dpp11: isi.ppnDpp11 }).total,
    };
  }).filter((d) => (!cari || [d.nomor, d.isi.invoiceNo, d.pemasok, ...d.baris.map((x) => x.product.nama)].join(" ").toLowerCase().includes(cari))
    && (!supplierIds.length || supplierIds.includes(Number(d.isi.supplierId)))
    && (!start || tglDraf(d.isi) >= start) && (!end || (!!tglDraf(d.isi) && tglDraf(d.isi) <= end)));
  const barisSimpan = statusDaftar === "draf" ? [] : rows;
  const cetakFakturDraf = (d: (typeof barisDraf)[number]) => {
    const isi = d.isi;
    const n = hitungNota(d.baris.map((x) => ({ qty: x.qty, hargaBeli: x.hargaBeli, diskonPersen: x.diskonPersen ?? "", diskonRp: x.diskonRp ?? "" })), { diskonPersen: isi.notaDiskonPersen, diskonRp: isi.notaDiskonRp }, { mode: isi.ppnMode, persen: isi.ppnPersen, dpp11: isi.ppnDpp11 });
    try {
      printSupplierInvoice({
        invoiceNo: isi.invoiceNo || d.nomor, receivedAt: isi.receivedAt, tanggalFaktur: isi.tanggalFaktur, supplierName: d.pemasok, notes: isi.notes, createdBy: d.oleh,
        totalQty: d.baris.reduce((sum, x) => sum + x.qty, 0), totalValue: n.total, subtotal: n.subtotal,
        diskonNotaPersen: parseDesimal(isi.notaDiskonPersen), diskonNotaRp: n.diskonNota, ppnMode: isi.ppnMode, ppnPersen: isi.ppnPersen, ppnDpp11: isi.ppnDpp11, ppnRp: n.ppn,
        items: d.baris.map((x) => ({ nama: x.product.nama, partNumber: x.product.partNumber, partNumbersAlt: x.product.partNumbersAlt, merek: x.product.merek, kodePajak: x.product.kodePajak, qty: x.qty, satuan: x.satuan, hargaBeli: x.hargaBeli, diskonPersen: parseDesimal(x.diskonPersen ?? ""), diskonRp: hitungBaris({ qty: x.qty, hargaBeli: x.hargaBeli, diskonPersen: x.diskonPersen ?? "", diskonRp: x.diskonRp ?? "" }).diskon })),
      }, suppliers.find((s) => String(s.id) === isi.supplierId), true);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Gagal mencetak"); }
  };
  const tombolDraf = (d: (typeof barisDraf)[number]) => canEdit ? (
    <div className="flex gap-2">
      <button type="button" className="h-9 rounded-lg bg-accent px-3 text-sm font-bold text-white" onClick={() => void bukaDraf(d.id, d.isi)}>Buka</button>
      <button type="button" className="h-9 rounded-lg border border-line px-3 text-sm font-bold" onClick={() => cetakFakturDraf(d)}>Cetak PDF</button>
      <button type="button" className="h-9 rounded-lg border border-red-200 px-3 text-sm font-bold text-red-700" onClick={() => void hapusDraf(d.id)}>Hapus</button>
    </div>
  ) : null;
  const isiDraf = (d: (typeof barisDraf)[number]) => (
    <details><summary className="cursor-pointer text-xs font-semibold text-blue-700">{d.baris.length} barang, lihat isi</summary>{d.baris.map((x) => <p key={x.key} className="text-xs">{x.qty} {x.satuan} × {x.product.nama}</p>)}</details>
  );
  const labelDraf = <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700">Draf</span>;

  async function discardDraft() {
    if (!(await confirmDialog("Buang draf barang masuk yang belum disimpan? Isian form akan dikosongkan.", { title: "Buang draf?", confirmText: "Ya, buang draf", danger: true }))) return;
    resetForm();
    setOpen(false);
    toast.success("Draf dibuang");
  }

  /** Tombol Tutup: tidak ada yang diubah = langsung tutup; ada perubahan = tanya simpan draf atau buang. */
  async function tutupForm() {
    if (!readOnly && hasDraft) {
      const aksi = await askDraft(editingId ? "Perubahan pada faktur ini belum disimpan." : "Barang masuk ini belum disimpan.");
      if (!aksi) return;
      if (aksi === "simpan") {
        // Barang masuk baru: jadi baris Draf di daftar. Ubah faktur: disimpan di perangkat ini.
        if (!editingId) return void simpanDraf();
        setOpen(false);
        toast.success("Disimpan sebagai draf", { description: "Stok belum berubah. Lanjutkan lewat tombol Barang Masuk." });
        return;
      }
    }
    setOpen(false);
    resetForm();
  }

  function resetForm() {
    setFormBase("");
    setDrafId(null);
    setEditingId(null);
    setInvoiceNo("");
    setReceivedAt(todayInput());
    setTanggalFaktur("");
    setFormSupplierId("");
    setNotes("");
    setProductQ("");
    setHits([]);
    setItems([]);
    setJustAdded(null);
    setDefaultMarkup("");
    setTujuan("toko");
    setEditStatus(null);
    setNotaDiskonPersen("");
    setNotaDiskonRp("");
    setNotaSumber("persen");
    setPpnMode(ppnSetting.mode);
    setPpnPersen(ppnSetting.persen);
    setPpnDpp11(ppnSetting.dpp11);
  }

  function dateInput(iso: string) {
    if (!iso) return todayInput();
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return todayInput();
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  }

  async function openEdit(row: SupplierReceipt) {
    if (hasDraft) {
      if (editingId === row.id) { setOpen(true); toast.info("Melanjutkan draf ubah faktur ini yang belum disimpan"); return; }
      if (!(await confirmDialog("Ada draf barang masuk yang belum disimpan. Membuka faktur ini akan menimpa draf tersebut. Lanjutkan?", { title: "Timpa draf?", confirmText: "Ya, timpa draf", danger: true }))) return;
    }
    setDrafId(null);
    setEditingId(row.id);
    setTujuan("tetap");
    setEditStatus({ status: row.alokasiStatus ?? "selesai", nGudang: row.nGudang ?? 0 });
    setInvoiceNo(row.invoiceNo);
    setReceivedAt(dateInput(row.receivedAt));
    setTanggalFaktur(row.tanggalFaktur ?? "");
    setFormSupplierId(String(row.supplierId));
    setNotes(row.notes || "");
    const barisEdit: Draft[] = row.items.map((item, i) => ({
      key: `edit-${item.productId}-${i}`,
      product: {
        id: item.productId,
        kode: "",
        partNumber: item.partNumber,
        partNumbersAlt: item.partNumbersAlt || "",
        nama: item.nama,
        kategori: item.kategori || "",
        merek: item.merek || "",
        satuan: item.satuan || "Pcs",
        stokMin: 0,
        stok: 0,
        hargaBeli: item.hargaBeli,
        hargaJual: 0,
        satuanAlt: "",
        isiSatuanAlt: 0,
        hargaJualAlt: 0,
        pajakStatus: "",
        kodePajak: item.kodePajak || "",
        keterangan: "",
      },
      qty: item.qty,
      satuan: item.satuan,
      hargaBeli: item.hargaBeli,
      hargaText: tampilDesimal(item.hargaBeli, 4),
      diskonPersen: tampilDesimal(item.diskonPersen ?? 0, 4),
      diskonRp: tampilDesimal(item.diskonRp ?? 0),
      diskonSumber: (item.diskonRp ?? 0) > 0 && !(item.diskonPersen ?? 0) ? "rp" : "persen",
      hargaJual: 0,
      markup: "",
    }));
    setItems(barisEdit);
    setNotaDiskonPersen(tampilDesimal(row.diskonNotaPersen ?? 0, 4));
    setNotaDiskonRp(tampilDesimal(row.diskonNotaRp ?? 0));
    setNotaSumber((row.diskonNotaPersen ?? 0) > 0 ? "persen" : "rp");
    setPpnMode(row.ppnMode ?? "none");
    setPpnPersen(row.ppnPersen ?? ppnSetting.persen);
    setPpnDpp11(row.ppnDpp11 !== false);
    setDefaultMarkup("");
    setProductQ("");
    setHits([]);
    setFormBase(sidikForm({
      invoiceNo: row.invoiceNo, receivedAt: dateInput(row.receivedAt), tanggalFaktur: row.tanggalFaktur ?? "", supplierId: String(row.supplierId), notes: row.notes || "", tujuan: "tetap",
      ppnMode: row.ppnMode ?? "none", ppnPersen: row.ppnPersen ?? ppnSetting.persen, ppnDpp11: row.ppnDpp11 !== false,
      notaDiskonPersen: tampilDesimal(row.diskonNotaPersen ?? 0, 4), notaDiskonRp: tampilDesimal(row.diskonNotaRp ?? 0),
      notaSumber: (row.diskonNotaPersen ?? 0) > 0 ? "persen" : "rp", items: barisEdit,
    }));
    setOpen(true);
    // Lengkapi data barang (satuan kedua & harga jual saat ini) supaya pilihan Pcs/Dus dan harga jual tampil.
    void Promise.allSettled(row.items.map((item) => searchProducts({ data: { q: item.partNumber || item.nama, limit: 200 } }).then((res) => res.items.find((hit) => hit.id === item.productId))))
      .then((results) => {
        const found = new Map<number, Product>();
        results.forEach((res) => { if (res.status === "fulfilled" && res.value) found.set(res.value.id, res.value); });
        if (!found.size) return;
        setItems((prev) => prev.map((draft) => {
          const full = found.get(draft.product.id);
          return full ? { ...draft, product: full, hargaJual: draft.hargaJual || masterJual(full, draft.satuan) } : draft;
        }));
      });
  }

  async function removeReceipt(row: SupplierReceipt) {
    const gudangNote = row.nGudang ? ` ${row.nGudang} barang yang sudah dialokasikan ke gudang akan ditarik dari gudang.` : "";
    const statusNote = row.alokasiStatus === "menunggu_cek" || row.alokasiStatus === "dikembalikan" ? " Faktur ini sedang dalam pengecekan alokasi; petugasnya akan diberi tahu." : "";
    if (!(await confirmDialog(`Hapus penerimaan ${row.invoiceNo}? Stok barang akan dikurangi sesuai faktur.${gudangNote}${statusNote}`, { title: "Hapus penerimaan?", danger: true }))) return;
    void deleteSupplierReceipt({ data: { id: row.id } })
      .then(() => { toast.success(`Penerimaan ${row.invoiceNo} berhasil dihapus`, { description: "Stok barang dikurangi sesuai penerimaan." }); load(page); })
      .catch((error: Error) => toast.error(error.message));
  }

  function patchItem(index: number, fn: (row: Draft) => Draft) {
    setItems((prev) => prev.map((row, i) => i === index ? syncDiskon(fn(row)) : row));
  }

  function changeUnit(index: number, satuan: string) {
    patchItem(index, (row) => {
      // Harga beli yang belum diubah ikut menyesuaikan satuan; yang sudah diketik tetap.
      const untouched = row.hargaBeli === masterBeli(row.product, row.satuan);
      const hargaBeli = untouched ? masterBeli(row.product, satuan) : row.hargaBeli;
      const hargaJual = jualFromMarkup(efektifBeli({ ...row, hargaBeli }), row.markup) || masterJual(row.product, satuan);
      return { ...row, satuan, hargaBeli, hargaText: untouched ? tampilDesimal(hargaBeli, 4) : row.hargaText, hargaJual };
    });
  }

  function changeMarkupAll(text: string) {
    const clean = text.replace(/[^\d.,]/g, "");
    setDefaultMarkup(clean);
    setItems((prev) => prev.map((row) => ({ ...row, markup: clean, hargaJual: jualFromMarkup(efektifBeli(row), clean) || row.hargaJual })));
  }

  function addProduct(product: Product) {
    // Setiap kali barang dipilih, muncul baris baru (bisa barang yang sama dengan satuan / harga beda, misal 2 Dus + 3 Pcs).
    const key = `${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const hargaJual = jualFromMarkup(product.hargaBeli, defaultMarkup) || product.hargaJual;
    setItems((prev) => [...prev, { key, product, qty: 1, satuan: product.satuan, hargaBeli: product.hargaBeli, hargaText: tampilDesimal(product.hargaBeli, 4), diskonPersen: "", diskonRp: "", hargaJual, markup: defaultMarkup }]);
    setProductQ("");
    setHits([]);
    setJustAdded({ key, n: Date.now() });
  }


  const comments = useComments("masuk", rows.map((r) => r.id));
  // Label komentar: "Barang masuk <no. invoice> · <supplier>". Cari lewat no. invoice, filter dikosongkan.
  useCommentFinder("masuk", (t) => {
    const m = /^Barang masuk (.+?) · /.exec(t.label);
    setSupplierIds([]); setStart(""); setEnd(""); setPage(1); setQ(m ? m[1] : "");
  });

  if (me.role === "Kasir") return <Panel><p>Halaman Barang Masuk Pemasok hanya untuk Admin.</p></Panel>;
  return (
    <div className="space-y-4">
      <PembelianTabs active="faktur" />
      <Panel>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-muted">Pembelian</p>
            <h2 className="text-xl font-extrabold">Faktur Pembelian (Barang Masuk)</h2>
            <p className="mt-1 text-sm text-muted">Penerimaan dari supplier dicatat terpisah dari Riwayat Transaksi. Stok barang otomatis bertambah setelah disimpan. Kalau ada barang yang dikembalikan, buat dari tombol Retur di faktur yang bersangkutan.</p>
          </div>
          {canEdit ? <ExpandGroup align="end" className="self-start"><ExpandButton size="md" variant="primary" label="Barang Masuk" icon={<Plus />} onClick={() => { if (hasDraft) toast.info("Melanjutkan draf yang belum disimpan"); else resetForm(); setOpen(true); }} /></ExpandGroup> : null}
        </div>
        {canEdit && hasDraft && !open ? (
          <div className="mt-3 flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-semibold text-amber-900">Draf belum disimpan: {editingId ? "ubah faktur " : "barang masuk baru "}{invoiceNo ? <span className="font-mono">{invoiceNo}</span> : null} · {items.length} barang</p>
            <div className="flex gap-2">
              <button type="button" className="h-10 rounded-lg bg-accent px-4 text-sm font-bold text-white" onClick={() => setOpen(true)}>Lanjutkan</button>
              <button type="button" className="h-10 rounded-lg border border-red-200 bg-white px-4 text-sm font-bold text-red-700" onClick={() => void discardDraft()}>Buang</button>
            </div>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-2 [&>select]:min-w-[11rem] [&>select]:flex-1 [&>input]:min-w-[11rem] [&>input]:flex-1">
          <select className={inputClass} aria-label="Status faktur" value={statusDaftar} onChange={(e) => { setPage(1); setStatusDaftar(e.target.value as typeof statusDaftar); }}>
            <option value="semua">Status: Semua</option>
            <option value="draf">Status: Draf ({drafList.length})</option>
            <option value="tersimpan">Status: Tersimpan</option>
          </select>
          <SearchInput onClear={() => { setPage(1); setQ(""); }} wrapClassName="min-w-[13rem] flex-[1.4_1_13rem]" className={`${inputClass}`} placeholder="Cari invoice, supplier, atau barang" value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} />
          <div className="min-w-[11rem] flex-1"><SupplierFilter suppliers={suppliers} value={supplierIds} onChange={(ids) => { setPage(1); setSupplierIds(ids); }} /></div>
          <select className={inputClass} aria-label="Cari menurut tanggal" value={basis} onChange={(e) => { setPage(1); setBasis(e.target.value as typeof basis); }}>
            <option value="terima">Menurut: Tanggal Penerimaan</option>
            <option value="faktur">Menurut: Tanggal Faktur</option>
          </select>
          <input className={inputClass} aria-label="Dari tanggal" type="date" value={start} onChange={(e) => { setPage(1); setStart(e.target.value); }} />
          <input className={inputClass} aria-label="Sampai tanggal" type="date" value={end} onChange={(e) => { setPage(1); setEnd(e.target.value); }} />
          <ExpandGroup align="start" className="flex-nowrap">
            <ExpandButton size="md" label="Reset" icon={<RotateCcw />} onClick={() => { setQ(""); setSupplierIds([]); setStart(""); setEnd(""); setBasis("terima"); setStatusDaftar("semua"); setPage(1); }} />
            </ExpandGroup>
          <ExpandGroup align="start" className="flex-nowrap">
            <ExpandButton size="md" label="Cetak PDF" icon={<Printer />} onClick={() => {
              void listSupplierReceipts({ data: { q, supplierIds, start, end, basis, page: 1, all: true } }).then((res) => {
                try { printSupplierReceiptReport(res.items as SupplierReceipt[], { start, end, basis }); } catch (error) { toast.error(error instanceof Error ? error.message : "Gagal mencetak"); }
              }).catch((error: Error) => toast.error(error.message));
            }} />
            </ExpandGroup>
        </div>
      </Panel>

      <Panel className="overflow-x-auto">
        <div ref={boxRef}>
        {!loaded ? <SkeletonBlock rows={7} /> : barisSimpan.length + barisDraf.length === 0 ? <EmptyState title="Belum ada faktur pembelian" hint={q || supplierIds.length || start || end ? "Tidak ada faktur yang cocok. Coba ubah filter atau tanggal." : "Klik Barang Masuk untuk mencatat penerimaan barang dari pemasok."} /> : null}
        {barisSimpan.length + barisDraf.length > 0 && !wide ? <div className="space-y-3">
            {barisDraf.map((d) => (
              <div key={`draf-${d.id}`} className="rounded-xl border border-dashed border-slate-400 p-3">
                <div className="flex justify-between gap-2 text-sm font-extrabold"><p>{d.pemasok}</p><p className="num">{rupiahNota(d.total)}</p></div>
                <p className="my-1 font-mono text-xs">{d.nomor} · {d.isi.invoiceNo || "tanpa no. invoice"} · Faktur: {d.isi.tanggalFaktur || "-"} · Diterima: {d.isi.receivedAt}</p>
                <p className="text-xs">{labelDraf} stok belum masuk · umur {d.umur} hari</p>
                {isiDraf(d)}
                <div className="mt-2">{tombolDraf(d)}</div>
              </div>
            ))}
            {barisSimpan.map((row) => (
              <div
                key={row.id}
                {...comments.row(row.id, `Barang masuk ${row.invoiceNo} · ${row.supplierName}`)}
                role="button"
                tabIndex={0}
                className="rounded-xl border border-line bg-white p-3 active:bg-blue-50"
                onClick={() => { if (!window.getSelection()?.toString()) setViewing(row); }}
                onKeyDown={(e) => { if (e.key === "Enter") setViewing(row); }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold">{row.supplierName}</p>
                    <p className="font-mono text-xs font-bold text-slate-600">{row.invoiceNo}</p>
                    <p className="text-[11px] text-slate-600">Faktur: <b>{row.tanggalFaktur ? tglPendek(row.tanggalFaktur) : "-"}</b> · Diterima: {tglPendek(row.receivedAt)}</p>
                  </div>
                  <p className="num shrink-0 text-right text-sm font-extrabold">{row.returTotal ? <><span className="block text-[11px] font-normal text-slate-500 line-through">{rupiah(row.totalValue)}</span>{rupiah(row.totalValue - row.returTotal)}</> : rupiah(row.totalValue)}</p>
                </div>
                {row.items[0] ? <p className="mt-2 truncate text-sm font-semibold">{row.items[0].nama}{row.items.length > 1 ? <span className="ml-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700">+{row.items.length - 1} lainnya</span> : null}</p> : null}
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]" onClick={(e) => e.stopPropagation()}>
                  <Link to="/alokasi" search={{ faktur: row.id }} className="inline-flex items-center gap-1"><StatusBadge status={row.alokasiStatus ?? "selesai"} /><span className="text-slate-600">{row.nGudang ? `${row.nGudang} ke gudang` : "semua di toko"}</span></Link>
                  {row.nRetur ? <Link to="/retur-pemasok" search={{}} className="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-800">↩ {row.nRetur} retur · - {rupiah(row.returTotal ?? 0)}</Link> : null}
                </div>
                <div className="mt-2 flex items-center justify-between gap-2" onClick={(e) => e.stopPropagation()}>
                  <span className="text-xs text-muted">{row.items.length} item · {grouped(row.totalQty)} qty · {row.createdBy || "-"}</span>
                  <div className="flex items-center gap-1.5">
                    <CommentButton kind="masuk" refId={row.id} label={`Barang masuk ${row.invoiceNo} · ${row.supplierName}`} mark={comments.marks[String(row.id)]} />
                    {canEdit ? <ExpandGroup align="end"><ExpandButton size="md" label="Retur" icon={<Undo2 />} onClick={() => void navigate({ to: "/retur-pemasok", search: { faktur: row.id } })} /><ExpandButton size="md" label="Edit" icon={<Pencil />} onClick={() => openEdit(row)} /><ExpandButton size="md" variant="danger" label="Hapus" icon={<Trash2 />} onClick={() => removeReceipt(row)} /></ExpandGroup> : null}
                  </div>
                </div>
              </div>
            ))}
          </div> : null}
        {barisSimpan.length > 0 && wide ? <p className="mb-2 text-xs text-slate-600">Klik baris untuk melihat faktur.</p> : null}
        {barisSimpan.length + barisDraf.length > 0 && wide ? <div className="table-scroll"><table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-muted">
            <tr><th className="px-2 py-3">Tanggal</th><th className="px-2 py-3">Pemasok</th><th className="px-2 py-3">No. Invoice</th><th className="px-2 py-3">Barang</th><th className="px-2 py-3 text-center">Item</th><th className="px-2 py-3 text-center">Qty</th><th className="px-2 py-3 text-right">Nilai</th><th className="px-2 py-3">Alokasi</th>{lega ? <th className="px-2 py-3">Dicatat Oleh</th> : null}<th className="px-2 py-3">Aksi</th></tr>
          </thead>
          <tbody>
            {barisDraf.map((d) => (
              <tr key={`draf-${d.id}`} className="border-t border-line bg-slate-50 align-top">
                <td className="px-2 py-3 whitespace-nowrap"><span className="block font-semibold">Faktur: {d.isi.tanggalFaktur ? d.isi.tanggalFaktur.split("-").reverse().join("/") : "-"}</span><span className="block text-xs text-slate-600">Diterima: {d.isi.receivedAt.split("-").reverse().join("/")}</span></td>
                <td className="px-2 py-3 font-semibold">{d.pemasok}</td>
                <td className="px-2 py-3 font-mono text-xs font-bold">{d.isi.invoiceNo || "-"}<span className="block font-normal text-slate-600">{d.nomor}</span></td>
                <td className="max-w-[360px] px-2 py-3">{isiDraf(d)}</td>
                <td className="px-2 py-3 text-center">{d.baris.length}</td>
                <td className="px-2 py-3 text-center">{d.baris.reduce((n, x) => n + x.qty, 0)}</td>
                <td className="num px-2 py-3 text-right font-semibold">{rupiahNota(d.total)}</td>
                <td className="px-2 py-3">{labelDraf}<span className="block text-[11px] text-slate-600">stok belum masuk · {d.umur} hari</span></td>
                {lega ? <td className="px-2 py-3 text-xs">{d.oleh || "-"}</td> : null}
                <td className="px-2 py-3">{tombolDraf(d)}</td>
              </tr>
            ))}
            {barisSimpan.map((row) => (
              <tr
                key={row.id}
                {...comments.row(row.id, `Barang masuk ${row.invoiceNo} · ${row.supplierName}`)}
                className="cursor-pointer border-t border-line align-top"
                onClick={() => { if (!window.getSelection()?.toString()) setViewing(row); }}
              >
                <td className="px-2 py-3 whitespace-nowrap"><span className="block font-semibold">Faktur: {row.tanggalFaktur ? tglPendek(row.tanggalFaktur) : "-"}</span><span className="block text-xs text-slate-600">Diterima: {tglPendek(row.receivedAt)}</span></td>
                <td className="px-2 py-3 font-semibold">{row.supplierName}{!lega && row.createdBy ? <span className="block text-[11px] font-normal text-slate-500">oleh {row.createdBy}</span> : null}</td>
                <td className="px-2 py-3 font-mono text-xs font-bold">{row.invoiceNo}{row.nRetur ? <Link to="/retur-pemasok" search={{}} onClick={(e) => e.stopPropagation()} title="Faktur ini sudah punya retur ke pemasok" className="mt-1 block w-fit rounded-full bg-amber-100 px-2 py-0.5 font-sans text-[11px] font-bold text-amber-800">↩ {row.nRetur} retur</Link> : null}</td>
                <td className="max-w-[320px] min-w-[200px] px-2 py-3">
                  {row.items[0] ? (
                    <div className="leading-snug">
                      <p className="line-clamp-2 break-words text-sm font-bold" title={row.items.map((i) => i.nama).join("\n")}>{row.items[0].nama}</p>
                      {row.items[0].kodePajak ? <span className="mt-0.5 inline-block rounded bg-slate-200 px-1.5 py-px font-mono text-[11px] font-bold text-slate-800">[{row.items[0].kodePajak}]</span> : null}
                      <p className="truncate text-xs text-slate-600">PN: <span className="font-mono">{row.items[0].partNumber || "-"}</span></p>
                      {row.items.length > 1 ? <span className="mt-1 inline-block rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700">+{row.items.length - 1} barang lainnya</span> : null}
                    </div>
                  ) : "-"}
                </td>
                <td className="px-2 py-3 text-center text-xs font-semibold text-slate-600">{row.items.length}</td>
                <td className="px-2 py-3 text-center font-semibold">{row.totalQty}</td>
                <td className="num px-2 py-3 text-right font-semibold">{row.returTotal ? <><span className="block text-xs font-normal text-slate-500 line-through">{rupiah(row.totalValue)}</span>{rupiah(row.totalValue - row.returTotal)}<span className="block text-[11px] font-bold text-red-700">retur - {rupiah(row.returTotal)}</span></> : rupiah(row.totalValue)}</td>
                <td className="px-2 py-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                  <Link to="/alokasi" search={{ faktur: row.id }} title="Buka alokasi faktur" className="inline-flex flex-col items-start gap-0.5">
                    <StatusBadge status={row.alokasiStatus ?? "selesai"} />
                    <span className="text-[11px] text-slate-600">{row.nGudang ? `${row.nGudang} barang ke gudang` : "semua di toko"}</span>
                  </Link>
                </td>
                {lega ? <td className="px-2 py-3 text-xs">{row.createdBy || "-"}</td> : null}
                <td className="px-2 py-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}><span className="mr-2 inline-block align-middle"><CommentButton kind="masuk" refId={row.id} label={`Barang masuk ${row.invoiceNo} · ${row.supplierName}`} mark={comments.marks[String(row.id)]} /></span>{canEdit ? <ExpandGroup align="start"><ExpandButton label="Retur" icon={<Undo2 />} onClick={() => void navigate({ to: "/retur-pemasok", search: { faktur: row.id } })} /><ExpandButton label="Edit" icon={<Pencil />} onClick={() => openEdit(row)} /><ExpandButton variant="danger" label="Hapus" icon={<Trash2 />} onClick={() => removeReceipt(row)} /></ExpandGroup> : null}</td>
              </tr>
            ))}
          </tbody>
        </table></div> : null}
        {statusDaftar !== "draf" ? <PageBar page={page} total={total} perPage={perPage} unit="penerimaan" onPage={setPage} /> : null}
        </div>
      </Panel>

      {viewing ? (
        <FakturModal
          row={viewing}
          supplier={suppliers.find((s) => s.id === viewing.supplierId)}
          canEdit={canEdit}
          onClose={() => setViewing(null)}
          onEdit={() => { const r = viewing; setViewing(null); openEdit(r); }}
          onDelete={() => { const r = viewing; setViewing(null); void removeReceipt(r); }}
          onRetur={() => { const r = viewing; setViewing(null); void navigate({ to: "/retur-pemasok", search: { faktur: r.id } }); }}
        />
      ) : null}

      {open ? (
        <div className="fixed inset-0 z-50 flex bg-ink/40">
          <div className="flex h-full w-full max-w-none flex-col bg-panel shadow-2xl">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <h3 className="text-xl font-extrabold">{readOnly ? "Detail Barang Masuk Pemasok" : editingId ? "Ubah Barang Masuk Pemasok" : "Penerimaan Barang dari Pemasok"}</h3>
                <p className="text-sm text-muted">{readOnly ? "Hanya untuk dilihat. Akun Owner tidak dapat mengubah penerimaan." : editingId ? "Stok lama dikembalikan, lalu stok baru ditambahkan sesuai form ini." : "Simpan penerimaan untuk menambah stok secara otomatis."}</p>
              </div>
              <button className="h-11 rounded-lg border border-line px-4 text-sm font-medium" onClick={() => void tutupForm()}>Tutup</button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <fieldset disabled={readOnly} className="m-0 min-w-0 border-0 p-0">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
                <Field label="Pemasok *"><SupplierPicker suppliers={suppliers} value={formSupplierId} onChange={setFormSupplierId} placeholder="Ketik nama pemasok" /></Field>
                <Field label="Nomor Invoice *"><input className={inputClass} value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} placeholder="Contoh: INV-SUP-00125" /></Field>
                <Field label="Tanggal Faktur (Invoice)"><input className={inputClass} type="date" value={tanggalFaktur} onChange={(e) => setTanggalFaktur(e.target.value)} /></Field>
                <Field label="Tanggal Penerimaan *"><input className={inputClass} type="date" value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} /></Field>
                <Field label="Keterangan"><input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opsional" /></Field>
              </div>

              <div className="mt-5 grid gap-5">
                <section className="rounded-xl border border-line bg-slate-50 p-4">
                  <h4 className="text-base font-extrabold">1. Cari & Tambah Barang</h4>
                  <SearchInput onClear={() => { setProductQ(""); }} wrapClassName="mt-3"
                    ref={searchRef}
                    className="h-12 w-full rounded-lg border border-line bg-white px-3 text-base outline-none focus:border-blue-500"
                    placeholder="Ketik nama / part number, lalu Enter"
                    value={productQ}
                    onChange={(e) => setProductQ(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown") { e.preventDefault(); setActiveHit((i) => Math.min(hits.length - 1, i + 1)); if (activeHit >= hits.length - 2) void paging.loadMore(); }
                      else if (e.key === "ArrowUp") { e.preventDefault(); setActiveHit((i) => Math.max(0, i - 1)); }
                      else if (e.key === "Enter" && hits[activeHit]) { e.preventDefault(); addProduct(hits[activeHit]); }
                    }}
                  />
                  <BarangFilterBar filter={barangFilter} />
                  <p className="mt-2 text-xs text-muted">Tips: panah atas/bawah untuk memilih, Enter untuk menambah. Kursor langsung pindah ke kolom Qty.</p>
                  <div className="mt-3 max-h-[34vh] overflow-y-auto rounded-lg border border-line bg-white">
                    {!productQ.trim() && !fAda ? <p className="px-3 py-6 text-center text-sm text-muted">Hasil pencarian muncul di sini. Pilih kategori / merek untuk menyaring.</p> : null}
                    {(productQ.trim() || fAda) && hits.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted">Barang tidak ditemukan.</p> : null}
                    {hits.map((product, index) => (
                      <div
                        key={product.id}
                        role="button"
                        tabIndex={-1}
                        className={`grid cursor-pointer gap-x-4 gap-y-0.5 border-b border-line px-3 py-2.5 text-left sm:grid-cols-[minmax(0,2fr)_minmax(0,1.7fr)_minmax(0,0.9fr)] sm:items-center ${index === activeHit ? "bg-blue-50" : "hover:bg-blue-50"}`}
                        onMouseEnter={() => setActiveHit(index)}
                        onClick={() => addProduct(product)}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold"><Mark text={product.nama} q={productQ} />{product.merek ? <span className="ml-2 inline-block rounded bg-blue-100 px-1.5 py-px align-middle text-[11px] font-bold text-blue-800">{product.merek}</span> : null}{product.kodePajak ? <span className="ml-1 inline-block rounded bg-slate-200 px-1.5 py-px align-middle font-mono text-[11px] font-bold text-slate-800">[{product.kodePajak}]</span> : null}</p>
                        </div>
                        <p className="min-w-0 break-words text-xs text-muted">PN: <Mark text={product.partNumber || product.kode || "-"} q={productQ} />{product.partNumbersAlt ? <> · Alt: <Mark text={product.partNumbersAlt} q={productQ} /></> : null}</p>
                        <p className="text-xs font-semibold sm:text-right">Stok: <span className={product.stok <= 0 ? "text-red-700" : ""}>{product.stok} {product.satuan}</span></p>
                      </div>
                    ))}
                    <MoreHits paging={paging} count={hits.length} />
                  </div>
                </section>

                <section className="rounded-xl border border-line bg-white p-4">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="text-base font-extrabold">2. Isi Penerimaan <span className="ml-1 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-700">{items.length} barang</span></h4>
                    <span className="text-base font-extrabold">{rupiahNota(grandTotal)}</span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-slate-50 px-3 py-2 text-sm">
                    <span className="font-semibold">Persen harga jual untuk semua barang</span>
                    <input
                      className="num h-10 w-20 rounded-lg border border-line bg-white text-center"
                      inputMode="decimal"
                      placeholder="0"
                      value={defaultMarkup}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => changeMarkupAll(e.target.value)}
                    />
                    <span className="font-semibold">%</span>
                    <span className="text-xs text-muted">Harga jual = harga beli + persen, dibulatkan ke ribuan terdekat. Tiap barang tetap bisa diubah sendiri.</span>
                  </div>
                  <div className="no-row-hover mt-3 max-h-[60vh] overflow-auto rounded-lg border border-line">
                    <table className="stack-table w-full text-sm">
                      <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] tracking-wide text-muted uppercase">
                        <tr><th className="w-10 px-2 py-2 text-left">No</th><th className="px-2 py-2 text-left">Barang</th><th className="px-2 py-2">Satuan</th><th className="px-2 py-2">Qty</th><th className="px-2 py-2 text-right">Harga Beli</th><th className="px-2 py-2 text-center">Diskon</th><th className="px-2 py-2 text-center">Persen Jual</th><th className="px-2 py-2 text-right">Harga Jual</th><th className="px-2 py-2 text-right">Subtotal</th><th className="w-20"></th></tr>
                      </thead>
                      <tbody>
                        {items.length === 0 ? <tr><td colSpan={10} className="py-10 text-center text-muted">Belum ada barang. Cari barang di kotak pencarian atas lalu tekan Enter.</td></tr> : items.map((item, index) => (
                          <tr key={item.key} className={`border-t border-line ${justAdded?.key === item.key ? "bg-yellow-50" : ""}`}>
                            <td data-label="No" className="px-2 py-2 text-muted">{index + 1}</td>
                            <td data-label="Barang" className="min-w-[200px] px-2 py-2"><ProductInfo nama={item.product.nama} partNumber={item.product.partNumber || item.product.kode} partNumbersAlt={item.product.partNumbersAlt} merek={item.product.merek} kodePajak={item.product.kodePajak} kategori={item.product.kategori} /></td>
                            <td data-label="Satuan" className="px-2 text-center">
                              {unitOptions(item.product, item.satuan).length > 1 ? (
                                <select
                                  className="h-12 rounded-lg border border-line bg-white px-2 text-sm font-semibold"
                                  value={item.satuan}
                                  onChange={(e) => changeUnit(index, e.target.value)}
                                >
                                  {unitOptions(item.product, item.satuan).map((unit) => (
                                    <option key={unit} value={unit}>{isAltUnit(item.product, unit) ? `${unit} (isi ${item.product.isiSatuanAlt} ${item.product.satuan})` : unit}</option>
                                  ))}
                                </select>
                              ) : item.satuan}
                            </td>
                            <td data-label="Qty" className="px-2">
                              <input
                                ref={(el) => { cellRefs.current[`q-${item.key}`] = el; }}
                                className="num h-12 w-20 rounded-lg border border-line text-center text-base selection:bg-amber-200 selection:text-slate-900"
                                inputMode="numeric"
                                value={item.qty}
                                onFocus={(e) => e.target.select()}
                                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const el = cellRefs.current[`h-${item.key}`]; el?.focus(); el?.select(); } }}
                                onChange={(e) => patchItem(index, (row) => ({ ...row, qty: Math.max(1, digits(e.target.value)) }))}
                              />
                            </td>
                            <td data-label="Harga Beli" className="px-2">
                              <input
                                ref={(el) => { cellRefs.current[`h-${item.key}`] = el; }}
                                className="num h-12 w-32 rounded-lg border border-line text-right text-base selection:bg-amber-200 selection:text-slate-900"
                                inputMode="decimal"
                                title="Boleh memakai koma, mis. 1.293.513,51"
                                value={item.hargaText ?? tampilDesimal(item.hargaBeli, 4)}
                                onFocus={(e) => e.target.select()}
                                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const el = cellRefs.current[`d-${item.key}`]; el?.focus(); el?.select(); } }}
                                onChange={(e) => { const hargaText = ketikDesimal(e.target.value, 4); const hargaBeli = parseDesimal(hargaText); patchItem(index, (row) => { const next = { ...row, hargaText, hargaBeli }; return { ...next, hargaJual: jualFromMarkup(efektifBeli(syncDiskon({ ...next, diskonSumber: next.diskonSumber ?? "persen" })), row.markup) || row.hargaJual }; }); }}
                              />
                            </td>
                            <td data-label="Diskon" className="px-2">
                              {(() => {
                                const mode = item.diskonSumber === "rp" ? "rp" : "persen";
                                return (
                                  <div className="flex items-center justify-center gap-1">
                                    <input
                                      ref={(el) => { cellRefs.current[`d-${item.key}`] = el; }}
                                      className={`num h-12 ${mode === "rp" ? "w-28 text-right" : "w-20 text-center"} rounded-lg border border-line text-base selection:bg-amber-200 selection:text-slate-900`}
                                      inputMode="decimal"
                                      placeholder="0"
                                      title={mode === "rp" ? "Diskon baris ini dalam rupiah (total)" : "Diskon baris ini dalam persen"}
                                      value={mode === "rp" ? (item.diskonRp ?? "") : (item.diskonPersen ?? "")}
                                      onFocus={(e) => e.target.select()}
                                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const el = cellRefs.current[`m-${item.key}`]; el?.focus(); el?.select(); } }}
                                      onChange={(e) => {
                                        const text = ketikDesimal(e.target.value, mode === "rp" ? 2 : 4);
                                        patchItem(index, (row) => {
                                          const next = setDiskonBaris(row, mode, text);
                                          return { ...next, hargaJual: jualFromMarkup(efektifBeli(next), row.markup) || row.hargaJual };
                                        });
                                      }}
                                    />
                                    <button
                                      type="button"
                                      title={mode === "rp" ? "Diskon dalam Rupiah. Klik untuk ganti ke Persen (%)" : "Diskon dalam Persen. Klik untuk ganti ke Rupiah (Rp)"}
                                      aria-label={mode === "rp" ? "Diskon dalam Rupiah, klik untuk ganti ke persen" : "Diskon dalam persen, klik untuk ganti ke rupiah"}
                                      className="flex h-12 w-14 shrink-0 items-center justify-center gap-1 rounded-lg border border-blue-300 bg-blue-50 text-sm font-extrabold text-blue-800 hover:bg-blue-100"
                                      onClick={() => patchItem(index, (row) => ({ ...row, diskonSumber: mode === "rp" ? "persen" : "rp" }))}
                                    >
                                      {mode === "rp" ? "Rp" : "%"}<span aria-hidden="true" className="text-xs font-bold text-blue-500">⇄</span>
                                    </button>
                                  </div>
                                );
                              })()}
                            </td>
                            <td data-label="Persen Jual" className="px-2">
                              <div className="flex items-center justify-center gap-1">
                                <input
                                  ref={(el) => { cellRefs.current[`m-${item.key}`] = el; }}
                                  className="num h-12 w-16 rounded-lg border border-line text-center text-base selection:bg-amber-200 selection:text-slate-900"
                                  inputMode="decimal"
                                  placeholder="0"
                                  value={item.markup}
                                  onFocus={(e) => e.target.select()}
                                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const el = cellRefs.current[`j-${item.key}`]; el?.focus(); el?.select(); } }}
                                  onChange={(e) => { const markup = e.target.value.replace(/[^\d.,]/g, ""); patchItem(index, (row) => ({ ...row, markup, hargaJual: jualFromMarkup(efektifBeli(row), markup) || row.hargaJual })); }}
                                />
                                <span className="text-sm font-semibold">%</span>
                              </div>
                            </td>
                            <td data-label="Harga Jual" className="px-2">
                              <input
                                ref={(el) => { cellRefs.current[`j-${item.key}`] = el; }}
                                className="num h-12 w-32 rounded-lg border border-line text-right text-base selection:bg-amber-200 selection:text-slate-900"
                                inputMode="numeric"
                                placeholder="Tetap"
                                title="Kosong = harga jual barang tidak diubah"
                                value={item.hargaJual ? grouped(item.hargaJual) : ""}
                                onFocus={(e) => e.target.select()}
                                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); searchRef.current?.focus(); } }}
                                onChange={(e) => { const hargaJual = digits(e.target.value); patchItem(index, (row) => ({ ...row, hargaJual, markup: "" })); }}
                              />
                            </td>
                            <td data-label="Subtotal" className="num px-2 text-right font-semibold">{rupiahNota(hitungBaris({ qty: item.qty, hargaBeli: item.hargaBeli, diskonPersen: item.diskonPersen ?? "", diskonRp: item.diskonRp ?? "" }).jumlah)}</td>
                            <td data-label="" className="px-2 text-right"><ExpandGroup align="end"><ExpandButton type="button" variant="danger" label="Hapus" icon={<Trash2 />} onClick={() => setItems((prev) => prev.filter((_, i) => i !== index))} /></ExpandGroup></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 flex justify-end">
                    <div className="w-full max-w-md rounded-lg border border-line bg-slate-50 p-3 text-sm">
                      {diskonBarisTotal > 0 ? (
                        <>
                          <div className="flex justify-between py-1"><span>Sub Total</span><span className="num font-semibold">{rupiahNota(kotorBaris)}</span></div>
                          <div className="flex justify-between py-1 text-red-700"><span>Diskon barang (jumlah per baris)</span><span className="num font-semibold">- {rupiahNota(diskonBarisTotal)}</span></div>
                          <div className="flex justify-between border-t border-line py-1"><span>Setelah diskon barang</span><span className="num font-semibold">{rupiahNota(nota.subtotal)}</span></div>
                        </>
                      ) : <div className="flex justify-between py-1"><span>Sub Total</span><span className="num font-semibold">{rupiahNota(nota.subtotal)}</span></div>}
                      <div className="flex items-center justify-between gap-2 py-1">
                        <span>Diskon nota</span>
                        <span className="flex items-center gap-1">
                          <input className="num h-10 w-16 rounded-lg border border-line bg-white text-center" inputMode="decimal" placeholder="0" aria-label="Diskon nota persen" value={notaDiskonPersen}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => { const r = diskonDariPersen(nota.subtotal, ketikDesimal(e.target.value, 4)); setNotaSumber("persen"); setNotaDiskonPersen(r.persen); setNotaDiskonRp(r.rp); }} />
                          <span className="font-semibold">%</span>
                          <input className="num h-10 w-32 rounded-lg border border-line bg-white text-right" inputMode="decimal" placeholder="0" aria-label="Diskon nota rupiah" value={notaDiskonRp}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => { const r = diskonDariRp(nota.subtotal, ketikDesimal(e.target.value, 2)); setNotaSumber("rp"); setNotaDiskonRp(r.rp); setNotaDiskonPersen(r.persen); }} />
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-1">
                        <span>PPN</span>
                        <select className="h-10 rounded-lg border border-line bg-white px-2 text-sm font-semibold" value={ppnMode} onChange={(e) => setPpnMode(e.target.value as PpnMode)}>
                          <option value="none">Tanpa PPN</option>
                          <option value="include">Sudah termasuk di harga ({ppnPersen}%)</option>
                          <option value="exclude">Ditambahkan di atas harga ({ppnPersen}%)</option>
                        </select>
                      </div>
                      {ppnMode !== "none" ? (
                        <div className="flex justify-between py-1 text-xs text-slate-600">
                          <span>PPN {ppnPersen}%{ppnDpp11 ? " [DPP 11/12]" : ""}{ppnMode === "include" ? " (sudah di dalam total)" : ""}</span>
                          <span className="num">{rupiahNota(nota.ppn)}</span>
                        </div>
                      ) : null}
                      <div className="mt-1 flex justify-between border-t-2 border-slate-800 pt-2 text-base font-extrabold"><span>Total</span><span className="num">{rupiahNota(nota.total)}</span></div>
                    </div>
                  </div>
                </section>
              </div>
              </fieldset>
            </div>

            <div className="flex shrink-0 flex-col gap-3 border-t border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:gap-4">
                <div>
                  <span className="text-muted">{items.length} barang · {items.reduce((sum, item) => sum + item.qty, 0)} qty · Total</span>
                  <b className="ml-2 text-lg">{rupiahNota(grandTotal)}</b>
                </div>
                {!readOnly ? (
                  <label className="flex flex-col gap-0.5 text-xs font-semibold text-slate-700">
                    Tujuan barang
                    <select className={`${inputClass} !h-10 sm:!w-72`} value={tujuan} onChange={(e) => setTujuan(e.target.value as typeof tujuan)}>
                      {editingId ? <option value="tetap">Tetap seperti sekarang{editStatus ? (editStatus.nGudang > 0 ? ` (${editStatus.nGudang} barang ke gudang)` : " (semua di toko)") : ""}</option> : null}
                      <option value="toko">{editingId ? "Semua ke toko (tarik dari gudang)" : "Semua ke toko (tanpa alokasi)"}</option>
                      <option value="gudang_semua">{editingId ? "Semua ke gudang (pindah dari toko)" : "Semua ke gudang (stok toko tidak bertambah)"}</option>
                      <option value="gudang_sekarang">Ada ke gudang, atur sekarang</option>
                      <option value="gudang_staf">Ada ke gudang, serahkan ke staf</option>
                    </select>
                  </label>
                ) : null}
              </div>
              <div className="flex justify-end gap-2">
                {!readOnly && hasDraft ? <button type="button" className="h-12 rounded-lg border border-red-200 px-5 text-red-700" onClick={() => void discardDraft()}>Kosongkan Isian</button> : null}
                <button className="h-12 rounded-lg border border-line px-5" onClick={() => void tutupForm()}>Tutup</button>
                {!readOnly && !editingId ? <button type="button" disabled={!hasDraft || menyimpanDraf} className="h-12 rounded-lg border border-slate-400 px-5 font-bold disabled:opacity-50" onClick={() => void simpanDraf()}>Simpan sebagai Draf</button> : null}
                {!readOnly ? <PrimaryButton disabled={menyimpanDraf || !invoiceNo.trim() || !formSupplierId || !items.length} onClick={async () => {
                  // Cegah stok masuk dua kali: draf mungkin sudah disimpan dari perangkat lain.
                  if (drafId && !(await listDrafFaktur()).some((d) => d.id === drafId)) { toast.error("Draf ini sudah disimpan atau dihapus di perangkat lain."); loadDraf(); return; }
                  const payload = { invoiceNo, supplierId: Number(formSupplierId), receivedAt, tanggalFaktur, notes, tujuan, ppnMode, ppnPersen, ppnDpp11, diskonNotaPersen: parseDesimal(notaDiskonPersen), diskonNotaRp: notaSumber === "rp" ? parseDesimal(notaDiskonRp) : 0, items: items.map((item) => ({ productId: item.product.id, qty: item.qty, satuan: item.satuan, hargaBeli: item.hargaBeli, hargaJual: item.hargaJual, diskonPersen: parseDesimal(item.diskonPersen ?? ""), diskonRp: item.diskonSumber === "rp" ? parseDesimal(item.diskonRp ?? "") : 0 })) };
                  const run = editingId ? updateSupplierReceipt({ data: { id: editingId, ...payload } }) : createSupplierReceipt({ data: { ...payload, tujuan: tujuan === "tetap" ? "toko" : tujuan } });
                  void run
                    .then((res) => {
                      const deskripsi = editingId
                        ? tujuan === "tetap" ? "Stok disesuaikan." : tujuan === "toko" ? "Stok disesuaikan. Semua barang faktur ini ada di toko." : tujuan === "gudang_semua" ? "Stok disesuaikan. Semua barang faktur ini ada di gudang." : tujuan === "gudang_sekarang" ? "Stok disesuaikan. Lanjut atur barang yang ke gudang." : "Stok disesuaikan. Staf gudang diberi notifikasi untuk alokasi."
                        : tujuan === "toko" ? "Stok toko bertambah. Tidak perlu alokasi gudang." : tujuan === "gudang_semua" ? "Semua barang faktur ini langsung masuk stok gudang." : tujuan === "gudang_sekarang" ? "Stok toko bertambah. Lanjut atur barang yang ke gudang." : "Stok toko bertambah. Staf gudang diberi notifikasi untuk alokasi.";
                      const warning = "warning" in res ? String((res as { warning?: string }).warning ?? "") : "";
                      if (warning) toast.warning(`Barang masuk ${invoiceNo} tersimpan`, { description: warning, duration: 9000 });
                      else toast.success(editingId ? `Penerimaan ${invoiceNo} berhasil diubah` : `Barang masuk ${invoiceNo} berhasil disimpan`, { description: deskripsi });
                      const goAlokasi = tujuan === "gudang_sekarang" && res.id > 0;
                      if (drafId) void deleteDrafFaktur({ data: { id: drafId } }).then(loadDraf).catch(() => toast.warning("Faktur tersimpan, tetapi drafnya belum terhapus. Hapus manual, jangan disimpan lagi."));
                      setOpen(false); resetForm(); setPage(1); load(1);
                      if (goAlokasi) void navigate({ to: "/alokasi", search: { faktur: res.id } });
                    })
                    .catch((error: Error) => { toast.error(error.message); if (editingId) load(page); });
                }}>{editingId ? "Simpan Perubahan" : "Simpan Barang Masuk"}</PrimaryButton> : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
