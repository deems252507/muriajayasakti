import { SearchInput } from "@/components/shop/search-input";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { usePersistedState } from "@/lib/persist";
import { toast } from "sonner";
import { Download, Printer, RotateCcw } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { MultiFilter } from "@/components/shop/multi-filter";
import { PeriodPicker } from "@/components/shop/period";
import { PageBar, useIsWide, usePaged } from "@/components/shop/page-bar";
import { inputClass, Panel } from "@/components/shop/shell";
import { listSalesNotes, listSoldItems, type SalesNote } from "@/lib/shop/api";
import { grouped, rupiah, todayInput, when } from "@/lib/shop/format";
import { printSalesReport } from "@/lib/shop/print";

export const Route = createFileRoute("/_shop/laporan-penjualan")({ component: LaporanPenjualanPage });

type Row = Record<string, string | number>;

const esc = (v: unknown) => String(v ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] as string);
const hariText = (iso: string) => new Date(`${iso}T12:00:00+08:00`).toLocaleDateString("id-ID", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });

function LaporanPenjualanPage() {
  const [start, setStart] = usePersistedState("lapjual:start", todayInput());
  const [end, setEnd] = usePersistedState("lapjual:end", todayInput());
  const [source, setSource] = usePersistedState("lapjual:source", "Kasir");
  const [q, setQ] = usePersistedState("lapjual:q", "");
  const [kategori, setKategori] = usePersistedState<string[]>("lapjual:kategori", []);
  const [merek, setMerek] = usePersistedState<string[]>("lapjual:merek", []);
  const [opsi, setOpsi] = useState<{ categories: string[]; mereks: string[]; adaTanpaMerek: boolean } | null>(null);
  const adaFilter = kategori.length > 0 || merek.length > 0;
  const [view, setView] = useState<"nota" | "barang" | "hari">("nota");
  const [items, setItems] = useState<Row[]>([]);
  const [days, setDays] = useState<Row[]>([]);
  const [summary, setSummary] = useState<Row>({});
  const [notes, setNotes] = useState<SalesNote[]>([]);
  const [loading, setLoading] = useState(false);
  const wide = useIsWide();

  useEffect(() => {
    setLoading(true);
    const timer = setTimeout(() => {
      void Promise.all([listSoldItems({ data: { start, end, source, q, kategori, merek } }), listSalesNotes({ data: { start, end, source, q, kategori, merek } })])
        .then(([res, nts]) => { setItems(res.items); setDays(res.days); setSummary(res.summary); setNotes(nts); setOpsi({ categories: res.categories, mereks: res.mereks, adaTanpaMerek: res.adaTanpaMerek }); })
        .catch((error: Error) => toast.error(error.message))
        .finally(() => setLoading(false));
    }, 200);
    return () => clearTimeout(timer);
  }, [start, end, source, q, kategori, merek]);

  // Merek terpilih yang tidak ada lagi di penjualan periode/kategori ini dibuang dari pilihan.
  useEffect(() => {
    if (!opsi) return;
    const ada = new Set(opsi.mereks.map((m) => m.toLowerCase()));
    if (opsi.adaTanpaMerek) ada.add("tanpa merek");
    const next = merek.filter((m) => ada.has(m.toLowerCase()));
    if (next.length !== merek.length) setMerek(next);
  }, [opsi]);

  const totalQty = useMemo(() => items.reduce((sum, row) => sum + Number(row.qty), 0), [items]);
  const totalNilai = useMemo(() => items.reduce((sum, row) => sum + Number(row.nilai), 0), [items]);
  const totalNota = useMemo(() => days.reduce((sum, row) => sum + Number(row.nota), 0), [days]);
  const periode = start === end ? start : `${start} s/d ${end}`;
  const notesPaged = usePaged(notes, 10, [start, end, source, q, kategori, merek]);
  const itemsPaged = usePaged(items, 20, [start, end, source, q, kategori, merek]);
  const daysPaged = usePaged(days, 15, [start, end, source, q, kategori, merek]);

  function exportCsv() {
    const lines = view === "barang"
      ? [["No", "Nama Barang", "Part Number", "Kode Pajak", "Terjual (satuan dasar)", "Satuan", "Jumlah Nota", "Nilai (Rp)"], ...items.map((r, i) => [i + 1, r.nama, r.part_number, r.kode_pajak, r.qty, r.satuan, r.nota, r.nilai])]
      : [["Tanggal", "Jumlah Nota", "Qty Terjual", "Nilai (Rp)"], ...days.map((r) => [r.hari, r.nota, r.qty, r.nilai])];
    const csv = lines.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `penjualan-${view}-${start || "awal"}_${end || "akhir"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function cetak() {
    try {
      printSalesReport(notes, summary, start, end, source === "Semua" ? "Kasir + Manual" : source === "Manual" ? "Transaksi Manual" : "Penjualan Kasir");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal mencetak");
    }
  }

  return (
    <div className="space-y-4">
      <Panel>
        <h2 className="sr-only text-lg font-extrabold">Laporan Barang Terjual</h2>
        <p className="text-xs text-muted">Semua barang yang keluar (terjual) pada periode yang dipilih, dijumlahkan per barang atau per hari. Retur belum dikurangkan.</p>
        <div className="mt-3 space-y-2">
          <PeriodPicker start={start} end={end} onChange={(s, e) => { setStart(s); setEnd(e); }} />
          <div className="grid gap-2 md:grid-cols-3">
            <SearchInput onClear={() => { setQ(""); }} className={inputClass} placeholder="Cari nama barang / part number / kode pajak" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className={inputClass} value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="Kasir">Penjualan Kasir saja</option>
              <option value="Manual">Keluar dari Transaksi Manual saja</option>
              <option value="Semua">Kasir + Manual</option>
            </select>
            <div className="flex gap-2">
              <ExpandGroup align="start" className="self-start">
                <ExpandButton size="md" label="Reset" icon={<RotateCcw />} disabled={!(q.trim() || adaFilter || source !== "Kasir" || start !== todayInput() || end !== todayInput())} onClick={() => { setQ(""); setKategori([]); setMerek([]); setSource("Kasir"); setStart(todayInput()); setEnd(todayInput()); }} />
              <ExpandButton size="md" label="Unduh Excel (CSV)" icon={<Download />} onClick={exportCsv} disabled={!items.length} />
                <ExpandButton size="md" label="Cetak / Simpan PDF" icon={<Printer />} onClick={cetak} disabled={!notes.length} />
              </ExpandGroup>
            </div>
          </div>
          <div className="grid gap-2 md:grid-cols-3">
            <MultiFilter allLabel="Semua Kategori" noun="kategori" options={opsi?.categories ?? []} value={kategori} onChange={setKategori} />
            <MultiFilter allLabel="Semua Merek" noun="merek" options={opsi?.mereks ?? []} extraOption={opsi?.adaTanpaMerek ? "Tanpa Merek" : undefined} value={merek} onChange={setMerek} />
          </div>
          {adaFilter ? <p className="text-xs font-semibold text-amber-700">Filter kategori/merek aktif: daftar Per Nota hanya memuat nota yang berisi barang tersebut. Per Barang, Per Hari, Jumlah Nota, dan Nilai Penjualan hanya menghitung barang itu. Kartu Total Penjualan, Tunai, Transfer, dan Bon tetap menghitung semua nota pada periode.</p> : null}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/70 bg-emerald-50 p-4"><p className="text-xs font-semibold text-slate-600">Total Penjualan Kasir</p><p className="num mt-0.5 text-lg font-extrabold text-slate-900">{rupiah(Number(summary.omzet ?? 0))}</p></div>
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Tunai</p><p className="num mt-0.5 text-lg font-extrabold text-slate-900">{rupiah(Number(summary.tunai ?? 0))}</p></div>
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Transfer / QRIS</p><p className="num mt-0.5 text-lg font-extrabold text-slate-900">{rupiah(Number(summary.transfer ?? 0))}</p></div>
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Bon</p><p className="num mt-0.5 text-lg font-extrabold text-slate-900">{rupiah(Number(summary.bon ?? 0))}</p></div>
        </div>
        {Number(summary.manual_nota ?? 0) > 0 ? (
          <div className="mt-2 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/70 bg-amber-50 p-4"><p className="text-xs font-semibold text-slate-600">Total Transaksi Manual</p><p className="num mt-0.5 text-lg font-extrabold text-slate-900">{rupiah(Number(summary.manual_total ?? 0))}</p></div>
            <div className="rounded-2xl border border-slate-200/70 bg-amber-50 p-4"><p className="text-xs font-semibold text-slate-600">Nota Manual</p><p className="num mt-0.5 text-lg font-extrabold text-slate-900">{grouped(Number(summary.manual_nota ?? 0))}</p></div>
            <div className="rounded-2xl border border-slate-200/70 bg-amber-50 p-4"><p className="text-xs font-semibold text-slate-600">Bon Manual</p><p className="num mt-0.5 text-lg font-extrabold text-slate-900">{rupiah(Number(summary.manual_bon ?? 0))}</p></div>
          </div>
        ) : null}
        <div className="mt-2 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Jenis Barang Terjual</p><p className="font-black">{grouped(items.length)}</p></div>
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Total Qty (satuan dasar)</p><p className="num mt-0.5 text-lg font-extrabold text-slate-900">{grouped(totalQty)}</p></div>
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Jumlah Nota</p><p className="num mt-0.5 text-lg font-extrabold text-slate-900">{grouped(totalNota)}</p></div>
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Nilai Penjualan</p><p className="num mt-0.5 text-lg font-extrabold text-slate-900">{rupiah(totalNilai)}</p></div>
        </div>
      </Panel>

      <Panel>
        <div className="flex gap-2">
          <button type="button" onClick={() => setView("nota")} className={`h-10 rounded-xl px-4 text-sm font-bold ${view === "nota" ? "bg-blue-600 text-white shadow-sm" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>Per Nota</button>
          <button type="button" onClick={() => setView("barang")} className={`h-10 rounded-xl px-4 text-sm font-bold ${view === "barang" ? "bg-blue-600 text-white shadow-sm" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>Per Barang</button>
          <button type="button" onClick={() => setView("hari")} className={`h-10 rounded-xl px-4 text-sm font-bold ${view === "hari" ? "bg-blue-600 text-white shadow-sm" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>Per Hari</button>
          {loading ? <span className="self-center text-xs text-muted">Memuat...</span> : null}
        </div>
        <div className="mt-3 overflow-x-auto rounded-lg border border-line">
          {view === "nota" ? (
            <div className="space-y-3 p-3">
              {notes.length === 0 ? <p className="py-10 text-center text-muted">Belum ada transaksi pada periode ini.</p> : notesPaged.slice.map((n) => (
                <div key={n.nomor} className="overflow-hidden rounded-xl border border-slate-300 bg-white">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-300 bg-slate-100 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 font-bold text-slate-900">{n.nomor}
                        <span className="rounded bg-slate-300 px-1.5 py-px text-[11px] font-bold text-slate-800">{n.source}</span>
                        {n.status_bayar === "Bon" ? <span className="rounded bg-rose-100 px-1.5 py-px text-[11px] font-bold text-rose-700">BON</span> : null}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">{when(n.tanggal)} · {n.source === "Manual" ? "Admin" : "Kasir"}: {n.kasir || "-"} · Pelanggan: {n.tujuan || "Umum"} · {n.metode_bayar || "-"}</p>
                    </div>
                    <p className="num text-lg font-extrabold text-slate-900">{rupiah(n.total)}</p>
                  </div>
                  {wide ? (
                    <table className="w-full table-fixed text-sm">
                      <colgroup><col /><col className="w-[14%]" /><col className="w-[20%]" /><col className="w-[22%]" /></colgroup>
                      <thead className="text-[11px] font-bold tracking-wide text-slate-600 uppercase">
                        <tr><th className="px-3 py-1.5 text-left">Barang</th><th className="px-2 py-1.5 text-right">Qty</th><th className="px-2 py-1.5 text-right">Harga</th><th className="px-3 py-1.5 text-right">Subtotal</th></tr>
                      </thead>
                      <tbody>
                        {n.lines.map((l, i) => (
                          <tr key={i} className="border-t border-line align-top">
                            <td className="px-3 py-2 font-medium break-words text-slate-900">{l.nama}{l.part_number ? <span className="block text-xs font-normal text-slate-500">PN: {l.part_number}</span> : null}</td>
                            <td className="num px-2 py-2 text-right whitespace-nowrap">{grouped(l.jumlah)} {l.satuan}</td>
                            <td className="num px-2 py-2 text-right whitespace-nowrap">{rupiah(l.harga_satuan)}</td>
                            <td className="num px-3 py-2 text-right font-semibold whitespace-nowrap">{rupiah(l.harga_satuan * l.jumlah)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div>
                      {n.lines.map((l, i) => (
                        <div key={i} className="border-t border-line px-3 py-2">
                          <p className="font-medium break-words text-slate-900">{l.nama}</p>
                          {l.part_number ? <p className="text-xs text-slate-500">PN: {l.part_number}</p> : null}
                          <div className="num mt-1 flex items-baseline justify-between gap-2 text-xs text-slate-700">
                            <span>{grouped(l.jumlah)} {l.satuan} × {rupiah(l.harga_satuan)}</span>
                            <b className="text-sm text-slate-900">{rupiah(l.harga_satuan * l.jumlah)}</b>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : view === "barang" ? (
            <table className="w-full min-w-[720px] text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] tracking-wide text-muted uppercase">
                <tr><th className="w-10 px-2 py-2 text-left">No</th><th className="px-2 py-2 text-left">Barang</th><th className="px-2 py-2 text-right">Terjual</th><th className="px-2 py-2 text-right">Nota</th><th className="px-2 py-2 text-right">Nilai</th></tr>
              </thead>
              <tbody>
                {items.length === 0 ? <tr><td colSpan={5} className="py-10 text-center text-muted">Belum ada barang terjual pada periode ini.</td></tr> : itemsPaged.slice.map((row, index) => (
                  <tr key={`${row.nama}-${row.part_number}-${itemsPaged.offset + index}`} className="border-t border-line">
                    <td className="px-2 py-2 text-muted">{itemsPaged.offset + index + 1}</td>
                    <td className="px-2 py-2"><b>{row.nama}</b><span className="block text-xs text-muted">PN: {row.part_number || "-"}{row.kode_pajak ? ` · Pajak ${row.kode_pajak}` : ""}</span></td>
                    <td className="num px-2 text-right font-semibold">{grouped(row.qty)} {row.satuan}</td>
                    <td className="num px-2 text-right">{row.nota}</td>
                    <td className="num px-2 text-right">{rupiah(Number(row.nilai))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[560px] text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] tracking-wide text-muted uppercase">
                <tr><th className="px-2 py-2 text-left">Tanggal</th><th className="px-2 py-2 text-right">Nota</th><th className="px-2 py-2 text-right">Qty Terjual</th><th className="px-2 py-2 text-right">Nilai</th></tr>
              </thead>
              <tbody>
                {days.length === 0 ? <tr><td colSpan={4} className="py-10 text-center text-muted">Belum ada penjualan pada periode ini.</td></tr> : daysPaged.slice.map((row) => (
                  <tr key={String(row.hari)} className="border-t border-line">
                    <td className="px-2 py-2 font-medium">{hariText(String(row.hari))}</td>
                    <td className="num px-2 text-right">{row.nota}</td>
                    <td className="num px-2 text-right">{grouped(row.qty)}</td>
                    <td className="num px-2 text-right">{rupiah(Number(row.nilai))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {view === "nota" && notes.length > 0 ? <PageBar page={notesPaged.page} total={notesPaged.total} perPage={notesPaged.perPage} unit="nota" onPage={notesPaged.setPage} /> : null}
        {view === "barang" && items.length > 0 ? <PageBar page={itemsPaged.page} total={itemsPaged.total} perPage={itemsPaged.perPage} unit="barang" onPage={itemsPaged.setPage} /> : null}
        {view === "hari" && days.length > 0 ? <PageBar page={daysPaged.page} total={daysPaged.total} perPage={daysPaged.perPage} unit="hari" onPage={daysPaged.setPage} /> : null}
      </Panel>
    </div>
  );
}
