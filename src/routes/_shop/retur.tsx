import { SearchInput } from "@/components/shop/search-input";
import { AksiDraf, FilterStatus, labelDraf, useDraf } from "@/components/shop/draf";
import { confirmDialog } from "@/lib/confirm";
import { createFileRoute } from "@tanstack/react-router";
import { PenjualanTabs } from "@/components/shop/penjualan-tabs";
import { Printer, Trash2 } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { usePersistedState } from "@/lib/persist";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { isNetworkError, withTimeout } from "@/lib/shop/save-timeout";
import { newRequestToken } from "@/lib/shop/token";
import { Field, inputClass, Panel } from "@/components/shop/shell";
import { CommentButton, useComments } from "@/components/shop/comment-ui";
import { deleteRetur, getInvoice, listInvoices, listMasters, listShifts, returNota, searchProducts, shiftLedger } from "@/lib/shop/api";
import { BarangFilterBar, useBarangFilter } from "@/components/shop/barang-filter";
import { MoreHits, useSearchPaging } from "@/lib/shop/search-paging";
import { PeriodPicker } from "@/components/shop/period";
import { PageBar, usePaged } from "@/components/shop/page-bar";
import { rupiah, when } from "@/lib/shop/format";
import { printReturSlip, openModernPrint } from "@/lib/shop/print";
import type { Bank, Product, Shift } from "@/lib/shop/types";

export const Route = createFileRoute("/_shop/retur")({ component: ReturPage });

type Line = {
  id: number;
  nama: string;
  jumlah: number;
  returned_qty: number;
  satuan: string;
  harga_satuan: number;
  qty: number;
  tanggal: string;
};

function ReturPage() {
  const me = Route.useRouteContext().me;
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [shiftId, setShiftId] = useState("");
  const [banks, setBanks] = useState<Bank[]>([]);
  const [nomor, setNomor] = usePersistedState("retur-jual:form:nomor", "");
  const [searchMode, setSearchMode] = useState<"invoice" | "transaksi">("invoice");
  const [transactionQuery, setTransactionQuery] = useState("");
  const [transactionStart, setTransactionStart] = useState("");
  const [transactionEnd, setTransactionEnd] = useState("");
  const [transactionHits, setTransactionHits] = useState<Array<Record<string, unknown>>>([]);
  const [searchingTransactions, setSearchingTransactions] = useState(false);
  const [customer, setCustomer] = usePersistedState("retur-jual:form:customer", "");
  const [tanggal, setTanggal] = usePersistedState("retur-jual:form:tanggal", "");
  const [found, setFound] = usePersistedState("retur-jual:form:found", false);
  const [lines, setLines] = usePersistedState<Line[]>("retur-jual:form:lines", []);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Product[]>([]);
  const barangFilter = useBarangFilter(q);
  const { kategori: fKategori, merek: fMerek, adaFilter: fAda } = barangFilter;
  const paging = useSearchPaging(q, hits, setHits, { kategori: fKategori, merek: fMerek });
  const [exchange, setExchange] = usePersistedState<Array<{ product: Product; qty: number; isAlt: boolean }>>("retur-jual:form:exchange", []);
  const [metode, setMetode] = usePersistedState("retur-jual:form:metode", "Tunai");
  const [bank, setBank] = usePersistedState("retur-jual:form:bank", "");
  const [busy, setBusy] = useState(false);
  const returLock = useRef(false);
  const attempt = useRef<{ key: string; token: string } | null>(null);
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  function loadHistory() {
    void shiftLedger({ data: {} }).then((res) => setHistory((res?.returs as Array<Record<string, unknown>>) ?? []));
  }

  useEffect(() => {
    void listShifts().then((res) => {
      const active = res.shifts.filter((s) => s.status === "AKTIF" && (me.role !== "Kasir" || s.username === me.username));
      setShifts(active);
      if (active[0]) setShiftId(active[0].id);
    });
    void listMasters().then((res) => setBanks(res.banks.filter((b) => b.aktif)));
    loadHistory();
  }, [me.role, me.username]);

  useEffect(() => {
    if (q.trim().length < 2 && !fAda) return setHits([]);
    const timer = setTimeout(() => {
      void searchProducts({ data: { q, kategori: fKategori, merek: fMerek } }).then((res) => { setHits(res.items); paging.setTotal(res.total); });
    }, 160);
    return () => clearTimeout(timer);
  }, [q, fKategori, fMerek]);

  const returValue = lines.reduce((sum, line) => sum + line.harga_satuan * line.qty, 0);
  const exchangeValue = exchange.reduce((sum, line) => {
    const harga = line.isAlt ? line.product.hargaJualAlt : line.product.hargaJual;
    return sum + harga * line.qty;
  }, 0);
  const net = returValue - exchangeValue;
  const shown = history.filter((row) => {
    const day = String(row.tanggal || "").slice(0, 10);
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  });
  const paged = usePaged(shown, 10, [from, to]);

  const draf = useDraf({
    jenis: "retur-jual", isi: { nomor, customer, tanggal, found, lines, exchange, metode, bank }, ada: found && (lines.some((l) => l.qty > 0) || exchange.length > 0),
    pasang: (d) => { setNomor(d.nomor); setCustomer(d.customer); setTanggal(d.tanggal); setFound(d.found); setLines(d.lines); setExchange(d.exchange); setMetode(d.metode); setBank(d.bank); },
    kosong: () => { setNomor(""); setLines([]); setExchange([]); setCustomer(""); setFound(false); },
    judul: (d) => `Nota ${d.nomor} · ${d.customer}`,
    baris: (d) => [...d.lines.filter((l) => l.qty > 0).map((l) => `Retur ${l.qty} × ${(l as any).nama ?? ""}`), ...d.exchange.map((x) => `Tukar ${x.qty} × ${x.product.nama}`)],
  });
  const [status, setStatus] = usePersistedState("retur-jual:status", "semua");
  const drafRows = draf.list.filter((d) => (!from || d.tgl >= from) && (!to || d.tgl <= to));
  const comments = useComments("retur", shown.map((r) => String(r.id)));

  if (me.role === "Owner") return <Panel><p>Halaman ini untuk operasional Admin/Kasir. Akun Owner hanya melihat laporan.</p></Panel>;
  return (
    <div className="space-y-4">
    {me.role === "Admin" ? <PenjualanTabs active="kasir" /> : null}
    <Panel>
      <h2 className="text-lg font-extrabold">Proses Retur / Tukar Barang</h2>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div>
          <Field label="Shift">
            <select className={inputClass} value={shiftId} onChange={(e) => setShiftId(e.target.value)}>
              {shifts.length === 0 ? <option value="">Tidak ada shift aktif</option> : null}
              {shifts.map((shift) => <option key={shift.id} value={shift.id}>{shift.shift} · {shift.cashierName}</option>)}
            </select>
          </Field>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={`rounded-lg px-3 py-2 text-xs font-bold ${searchMode === "invoice" ? "bg-accent text-white" : "border border-line bg-white"}`} onClick={() => setSearchMode("invoice")}>Ada Invoice</button>
            <button type="button" className={`rounded-lg px-3 py-2 text-xs font-bold ${searchMode === "transaksi" ? "bg-accent text-white" : "border border-line bg-white"}`} onClick={() => setSearchMode("transaksi")}>Tidak Bawa Invoice</button>
          </div>
          {searchMode === "invoice" ? (
            <form className="mt-3 flex gap-2" onSubmit={(event) => {
              event.preventDefault();
              setFound(false);
              void getInvoice({ data: { nomor } }).then((res) => {
                if (!res || (res.invoice as { source: string }).source !== "Kasir") {
                  toast.error("Invoice kasir tidak ditemukan.");
                  setLines([]);
                  setCustomer("");
                  return;
                }
                const inv = res.invoice as { tujuan: string; tanggal: string };
                setCustomer(inv.tujuan);
                setTanggal(inv.tanggal);
                setFound(true);
                setLines((res.lines as Array<Record<string, unknown>>).map((line) => ({
                  id: Number(line.id),
                  nama: String(line.custom_item || line.product_nama || "Barang"),
                  jumlah: Number(line.jumlah),
                  returned_qty: Number(line.returned_qty ?? 0),
                  satuan: String(line.satuan),
                  harga_satuan: Number(line.harga_satuan),
                  qty: 0,
                  tanggal: inv.tanggal,
                })));
              }).catch((error: Error) => toast.error(error.message));
            }}>
              <input className={inputClass} placeholder="Nomor invoice, contoh INV.123456" value={nomor} onChange={(e) => setNomor(e.target.value)} />
              <button className="h-11 rounded-lg bg-accent px-4 text-sm font-bold text-white" type="submit">Cari</button>
            </form>
          ) : (
            <div className="mt-3 rounded-xl border border-line bg-white p-3">
              <p className="text-xs text-muted">Cari transaksi penjualan tanpa harus mengetahui nomor invoice. Gunakan tanggal dan kata kunci barang, pelanggan, kasir, atau nominal.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <input className={inputClass} type="date" value={transactionStart} onChange={(e) => setTransactionStart(e.target.value)} aria-label="Tanggal mulai" />
                <input className={inputClass} type="date" value={transactionEnd} onChange={(e) => setTransactionEnd(e.target.value)} aria-label="Tanggal akhir" />
              </div>
              <form className="mt-2 flex gap-2" onSubmit={(event) => {
                event.preventDefault();
                setSearchingTransactions(true);
                void listInvoices({ data: { q: transactionQuery, source: "Kasir", start: transactionStart, end: transactionEnd, all: true } })
                  .then((res) => setTransactionHits((res?.items as Array<Record<string, unknown>>) ?? []))
                  .catch((error: Error) => toast.error(error.message))
                  .finally(() => setSearchingTransactions(false));
              }}>
                <SearchInput onClear={() => { setTransactionQuery(""); }} className={inputClass} placeholder="Cari barang / pelanggan / kasir / nomor invoice" value={transactionQuery} onChange={(e) => setTransactionQuery(e.target.value)} />
                <button className="h-11 shrink-0 rounded-lg bg-accent px-4 text-sm font-bold text-white" type="submit">{searchingTransactions ? "..." : "Cari"}</button>
              </form>
              {transactionHits.length > 0 ? (
                <div className="mt-3 max-h-72 overflow-auto rounded-lg border border-line">
                  {transactionHits.map((row) => (
                    <div key={String(row.nomor)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.click(); }} className="block w-full cursor-pointer border-b border-line px-3 py-3 text-left last:border-b-0 hover:bg-slate-50" onClick={() => {
                      const selected = String(row.nomor ?? "");
                      setNomor(selected);
                      setSearchMode("invoice");
                      setTransactionHits([]);
                      void getInvoice({ data: { nomor: selected } }).then((res) => {
                        if (!res || (res.invoice as { source: string }).source !== "Kasir") return;
                        const inv = res.invoice as { tujuan: string; tanggal: string };
                        setCustomer(inv.tujuan);
                        setTanggal(inv.tanggal);
                        setFound(true);
                        setLines((res.lines as Array<Record<string, unknown>>).map((line) => ({
                          id: Number(line.id),
                          nama: String(line.custom_item || line.product_nama || "Barang"),
                          jumlah: Number(line.jumlah),
                          returned_qty: Number(line.returned_qty ?? 0),
                          satuan: String(line.satuan),
                          harga_satuan: Number(line.harga_satuan),
                          qty: 0,
                          tanggal: inv.tanggal,
                        })));
                      }).catch((error: Error) => toast.error(error.message));
                    }}>
                      <span className="font-bold">{String(row.nomor ?? "-")}</span>
                      <span className="mt-1 block text-xs text-muted">{when(String(row.tanggal ?? ""))} · {String(row.tujuan || "Pelanggan umum")} · Kasir: {String(row.kasir || "-")}</span>
                      <span className="mt-1 block text-xs">Total: {rupiah(Number(row.total ?? 0))}</span>
                    </div>
                  ))}
                </div>
              ) : transactionQuery || transactionStart || transactionEnd ? (
                <p className="mt-3 text-center text-xs text-muted">Belum ada transaksi Kasir yang cocok. Perlebar tanggal atau ubah kata kunci.</p>
              ) : null}
            </div>
          )}
          {found ? (
            <div className="mt-3 space-y-3">
              <p className="text-sm">Pelanggan: <b>{customer}</b></p>
              <p className="text-xs text-muted">Tanggal: {when(tanggal)}</p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-[11px] text-muted uppercase"><tr><th className="py-2">Nama Barang</th><th>Qty Beli</th><th>Qty Retur</th><th className="text-right">Refund</th></tr></thead>
                  <tbody>
                    {lines.map((line) => {
                      const sisa = line.jumlah - line.returned_qty;
                      return (
                        <tr key={line.id} className="border-t border-line">
                          <td className="py-2">{line.nama}</td>
                          <td>{line.jumlah} {line.satuan}</td>
                          <td>
                            <input className="num h-10 w-16 rounded-lg border border-line text-center" value={line.qty} onChange={(e) => {
                              const qty = Math.min(sisa, Math.max(0, Number(e.target.value) || 0));
                              setLines((prev) => prev.map((item) => item.id === line.id ? { ...item, qty } : item));
                            }} />
                            <span className="ml-1 text-xs font-semibold text-slate-600">sisa {sisa}</span>
                          </td>
                          <td className="num text-right">{rupiah(line.harga_satuan * line.qty)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : searchMode === "invoice" && nomor ? <p className="mt-4 py-8 text-center text-sm text-muted">Invoice belum dicari atau tidak ditemukan.</p> : null}
        </div>
        <div>
          <h3 className="font-semibold">Tukar Dengan Barang (Opsional)</h3>
          <SearchInput onClear={() => { setQ(""); }} wrapClassName="mt-3" className={`${inputClass}`} placeholder="Cari barang pengganti" value={q} onChange={(e) => setQ(e.target.value)} />
          <BarangFilterBar filter={barangFilter} />
          {hits.length > 0 ? (
            <ul className="mt-1 max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
              {hits.map((item) => (
                <li key={item.id}>
                  <div role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.click(); }} className="block w-full cursor-pointer px-3 py-2 text-left text-sm hover:bg-blue-50" onClick={() => { setExchange((prev) => [...prev, { product: item, qty: 1, isAlt: false }]); setQ(""); setHits([]); }}>
                    <span className="font-medium">{item.nama}</span>
                    <span className="block text-xs font-semibold text-slate-600">PN: {item.partNumber || "-"}{item.partNumbersAlt ? ` · PN Alt: ${item.partNumbersAlt}` : ""}{item.merek ? ` · Merek: ${item.merek}` : ""} · Stok: {item.stok}</span>
                  </div>
                </li>
              ))}
              {hits.length < paging.total ? <li><MoreHits paging={paging} count={hits.length} /></li> : null}
            </ul>
          ) : null}
          <ul className="mt-3 divide-y divide-line">
            {exchange.map((line, index) => (
              <li key={`${line.product.id}-${index}`} className="row-hover-flat grid grid-cols-[1fr_auto_auto_auto] items-center gap-2 py-2 text-sm">
                <span>{line.product.nama}</span>
                <span className="text-xs">{line.isAlt ? line.product.satuanAlt : line.product.satuan}</span>
                {line.product.satuanAlt ? <button className="text-xs font-bold text-accent" onClick={() => setExchange((prev) => prev.map((item, i) => i === index ? { ...item, isAlt: !item.isAlt } : item))}>Satuan</button> : <span />}
                <input className="num h-10 w-14 rounded-lg border border-line text-center" value={line.qty} onChange={(e) => {
                  const qty = Math.max(1, Number(e.target.value) || 1);
                  setExchange((prev) => prev.map((item, i) => i === index ? { ...item, qty } : item));
                }} />
                <button className="text-xs text-danger" onClick={() => setExchange((prev) => prev.filter((_, i) => i !== index))}>Hapus</button>
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-1 text-sm">
            <div className="flex justify-between"><dt>Nilai retur</dt><dd className="num">{rupiah(returValue)}</dd></div>
            <div className="flex justify-between"><dt>Nilai tukar</dt><dd className="num">{rupiah(exchangeValue)}</dd></div>
          </dl>
          {net !== 0 ? (
            <div className="mt-4 rounded-lg border border-slate-200 bg-white p-3">
              <p className="text-xs font-semibold">Metode Pembayaran Selisih</p>
              <p className="mb-2 text-[11px] text-muted">Dipakai untuk pembayaran tambahan atau refund pada retur/tukar ini.</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select className={inputClass} value={metode} onChange={(e) => setMetode(e.target.value)}>
                  <option value="Tunai">Cash / Tunai</option>
                  <option value="Transfer">Transfer / TF</option>
                </select>
                {metode === "Transfer" ? (
                  <select className={inputClass} value={bank} onChange={(e) => setBank(e.target.value)}>
                    <option value="">Pilih Bank / Rekening</option>
                    {banks.map((item) => <option key={item.id} value={item.nama}>{item.nama}</option>)}
                  </select>
                ) : null}
              </div>
              <p className={`mt-3 text-sm font-bold ${net > 0 ? "text-emerald-700" : "text-red-600"}`}>
                Selisih Pembayaran: {rupiah(Math.abs(net))} {net > 0 ? "(Refund)" : "(Tambahan)"}
              </p>
            </div>
          ) : null}
          {draf.tombol}
          <button
            className="mt-4 w-full rounded-lg bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm disabled:opacity-40"
            disabled={busy}
            onClick={async () => {
              if (returLock.current) return;
              returLock.current = true;
              if (!(await draf.cek())) { returLock.current = false; return; }
              setBusy(true);
              const payload = {
                invoice: nomor,
                shiftId,
                metode,
                bank,
                returns: lines.filter((line) => line.qty > 0).map((line) => ({ lineId: line.id, qty: line.qty })),
                exchange: exchange.map((line) => ({ productId: line.product.id, qty: line.qty, isAlt: line.isAlt })),
              };
              const key = JSON.stringify(payload);
              if (attempt.current?.key !== key) attempt.current = { key, token: newRequestToken() };
              void withTimeout(returNota({ data: { ...payload, token: attempt.current.token } }))
                .then((result) => {
                  attempt.current = null;
                  const info = result as Record<string, unknown>;
                  toast.success(`Retur ${String(info.id)} berhasil disimpan`, { description: `Dicatat oleh ${me.name || me.role}. Nota retur dicetak.` });
                  try { printReturSlip(info); } catch (error) { toast.error(error instanceof Error ? error.message : "Nota retur gagal dicetak"); }
                  draf.selesai();
                  setLines([]);
                  setExchange([]);
                  setCustomer("");
                  setFound(false);
                  loadHistory();
                })
                .catch((error: unknown) => {
                  if (isNetworkError(error)) {
                    // Token sama saat dicoba lagi: server tidak menyimpan retur dua kali.
                    toast.error("Belum ada konfirmasi dari server.", {
                      description: "Jaringan bermasalah, retur mungkin sudah tersimpan. Tekan tombol proses sekali lagi: aman, tidak akan tercatat dobel.",
                      duration: 15000,
                    });
                  } else {
                    toast.error(error instanceof Error ? error.message : "Gagal menyimpan retur");
                  }
                })
                .finally(() => { setBusy(false); returLock.current = false; });
            }}
          >
            {busy ? "Menyimpan Retur..." : "Proses Retur/Tukar & Cetak"}
          </button>
        </div>
      </div>
      <div className="mt-8">
        <h3 className="font-extrabold">Histori Retur</h3>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <FilterStatus value={status} onChange={setStatus} />
          <PeriodPicker start={from} end={to} onChange={(nextStart, nextEnd) => { setFrom(nextStart); setTo(nextEnd); }} />
          <ExpandGroup align="end"><ExpandButton size="md" label="Cetak PDF" icon={<Printer />} onClick={() => printReturList(shown, from, to)} /></ExpandGroup>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] text-muted uppercase"><tr><th className="py-2">No Retur</th><th>Invoice Asal</th><th>Tanggal</th><th>Pelanggan</th><th className="text-right">Selisih</th><th></th></tr></thead>
            <tbody>
              {status !== "tersimpan" ? drafRows.map((d) => (
                <tr key={`draf-${d.id}`} className="border-t border-line bg-slate-50">
                  <td className="py-2">{labelDraf}</td>
                  <td>{d.isi.nomor}</td>
                  <td>{d.tgl.split("-").reverse().join("/")}</td>
                  <td>{d.isi.customer}</td>
                  <td className="text-right">-</td>
                  <td><AksiDraf cetak={() => draf.cetak(d.isi)} buka={() => draf.buka(d)} hapus={() => void draf.hapus(d.id)} /></td>
                </tr>
              )) : null}
              {(status === "draf" ? drafRows.length === 0 : shown.length === 0 && (status === "tersimpan" || drafRows.length === 0)) ? <tr><td colSpan={6} className="p-4 text-center text-muted">Tidak ada retur pada periode ini.</td></tr> : null}
              {(status === "draf" ? [] : paged.slice).map((row) => (
                <tr key={String(row.id)} {...comments.row(String(row.id), `Retur ${String(row.id)} · ${String(row.pelanggan || "-")}`)} className="border-t border-line">
                  <td className="py-2">{String(row.id)}</td>
                  <td>{String(row.parent_invoice)}</td>
                  <td>{when(String(row.tanggal))}</td>
                  <td>{String(row.pelanggan)}</td>
                  <td className="num text-right">{rupiah(Number(row.net_amount))}</td>
                  <td className="text-right">
                    <ExpandGroup align="end">
                    <CommentButton kind="retur" refId={String(row.id)} label={`Retur ${String(row.id)} · ${String(row.pelanggan || "-")}`} mark={comments.marks[String(row.id)]} />
                    <ExpandButton label="Cetak" icon={<Printer />} onClick={() => {
                      try { printReturSlip(row); } catch (error) { toast.error(error instanceof Error ? error.message : "Gagal mencetak"); }
                    }} />
                    {me.role !== "Kasir" ? (
                      <ExpandButton variant="danger" label="Hapus" icon={<Trash2 />} onClick={async () => {
                        if (!(await confirmDialog(`Hapus nota retur ${String(row.id)}? Stok dan uang laci dikembalikan.`, { title: "Hapus nota retur?", danger: true }))) return;
                        void deleteRetur({ data: { id: String(row.id) } })
                          .then(() => { toast.success(`Retur ${String(row.id)} berhasil dihapus`, { description: "Stok dan kas dikembalikan." }); loadHistory(); })
                          .catch((error: Error) => toast.error(error.message));
                      }} />
                    ) : null}
                    </ExpandGroup>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {status !== "draf" && shown.length > 0 ? <PageBar page={paged.page} total={paged.total} perPage={paged.perPage} unit="retur" onPage={paged.setPage} /> : null}
      </div>
    </Panel>
    </div>
  );
}

function printReturList(rows: Array<Record<string, unknown>>, start: string, end: string) {
  if (!rows.length) {
    toast.error("Tidak ada retur pada periode ini.");
    return;
  }
  const body = rows.map((row) => `<tr><td>${row.id}</td><td>${row.parent_invoice || "-"}</td><td>${when(String(row.tanggal || ""))}</td><td>${row.pelanggan || "-"}</td><td style="text-align:right">${rupiah(Number(row.net_amount || 0))}</td></tr>`).join("");
  const total = rows.reduce((sum, row) => sum + Number(row.net_amount || 0), 0);
  try {
    openModernPrint(
      "Laporan Retur",
      `<div class="doc-title"><div><h2>Laporan Retur & Tukar</h2><p>Periode: ${start || "Awal"} s/d ${end || "Sekarang"} · ${rows.length} retur</p></div></div>
      <table><thead><tr><th>No Retur</th><th>Invoice</th><th>Tanggal</th><th>Pelanggan</th><th class="right">Selisih</th></tr></thead><tbody>${body.replace(/style="text-align:right"/g, 'class="right"')}</tbody><tfoot><tr><td colspan="4" class="right">Total selisih</td><td class="right">${rupiah(total)}</td></tr></tfoot></table>`,
    );
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "Izinkan popup untuk mencetak.");
  }
}
