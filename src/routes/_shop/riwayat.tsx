import { SearchInput } from "@/components/shop/search-input";
import { DrafRiwayat } from "@/components/shop/draf-riwayat";
import { NumberPager } from "@/components/shop/page-ui";
import { EmptyState, TableSkeleton } from "@/components/shop/states";
import { askDraft, confirmDialog } from "@/lib/confirm";
import { createFileRoute } from "@tanstack/react-router";
import { Eye, Pencil, Printer, RotateCcw, Trash2 } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { useEffect, useRef, useState } from "react";
import { removePersisted, useClampPage, usePersistedState } from "@/lib/persist";
import { toast } from "sonner";
import { inputClass, MarkWords, Panel } from "@/components/shop/shell";
import { CommentButton, useCommentFinder, useComments } from "@/components/shop/comment-ui";
import { editManual, editSale, findRetur, getInvoice, listHistoryItems, listHistoryLines, listInvoices, listMasters, listPartners, removeInvoice } from "@/lib/shop/api";
import { EditorTotal, ItemEditor, editorPayload, rowFromLine, type EditorAdd, type EditorRow } from "@/components/shop/item-editor";
import { PartnerPicker } from "@/components/shop/partner-picker";
import { DraftBar, DraftList, useDraftList, useEditorDraft } from "@/components/shop/draft-ui";
import { PeriodPicker } from "@/components/shop/period";
import { digits, fromDateTimeInput, grouped, ketPengguna, rupiah, toDateTimeInput, todayInput, when } from "@/lib/shop/format";
import { CatatanTeks } from "@/components/shop/line-note";
import { printHistoryReport, printReturSlip, printStoredManual, printStoredSale } from "@/lib/shop/print";
import type { Partner } from "@/lib/shop/types";

/** Warna jumlah barang: hijau = masuk, oranye = keluar/terjual, supaya jelas tanpa harus membaca jenisnya. */
const qtyWarna = (jenis: unknown) => (String(jenis) === "MASUK" ? "bg-emerald-100 text-emerald-900" : "bg-orange-100 text-orange-900");

export const Route = createFileRoute("/_shop/riwayat")({ component: RiwayatPage });

function RiwayatPage() {
  const me = Route.useRouteContext().me;
  const [q, setQ] = usePersistedState("riwayat:q", "");
  const [source, setSource] = usePersistedState("riwayat:source", "");
  const [status, setStatus] = usePersistedState("riwayat:status", "");
  const [jenis, setJenis] = usePersistedState("riwayat:jenis", "");
  const [view, setView] = usePersistedState<"transaksi" | "barang">("riwayat:view2", "transaksi");
  const [tujuan, setTujuan] = usePersistedState("riwayat:tujuan", "");
  const [partners, setPartners] = useState<Partner[]>([]);
  const viewRef = useRef(view);
  viewRef.current = view;
  const [start, setStart] = usePersistedState("riwayat:start", "");
  const [end, setEnd] = usePersistedState("riwayat:end", "");
  const [page, setPage] = usePersistedState("riwayat:page", 1);
  const [data, setData] = useState<{ total: number; perPage: number; items: Array<Record<string, unknown>> } | null>(null);
  useClampPage(page, setPage, data?.total, data?.perPage);
  const [open, setOpen] = useState("");
  const [detail, setDetail] = useState<{ invoice: Record<string, unknown>; lines: Array<Record<string, unknown>> } | null>(null);
  const [banks, setBanks] = useState<string[]>([]);
  type ManualForm = { nomor: string; tanggal: string; tujuan: string; keterangan: string; bon: boolean; rows: EditorRow[]; adds: EditorAdd[] };
  type SaleForm = { nomor: string; tanggal: string; tujuan: string; diskon: string; metode: string; bank: string; bayar: string; rows: EditorRow[]; adds: EditorAdd[] };
  // Draf edit nota: satu per nomor nota, disimpan otomatis di perangkat. Batal/tutup tidak membuangnya.
  const manualD = useEditorDraft<ManualForm>("riwayat:draft:");
  const saleD = useEditorDraft<SaleForm>("riwayat:draft:");
  const manual = manualD.form;
  const sale = saleD.form;
  const setManual = manualD.setForm;
  const setSale = saleD.setForm;
  const drafts = useDraftList("riwayat:draft:");
  // Nota yang sedang dibuka di editor: diingat selama tab terbuka supaya muat ulang halaman langsung membuka editor lagi.
  const [editing, setEditing, editingReady] = usePersistedState("riwayat:editing", "");
  /** Sidik jari isi nota di server; kalau berubah sejak draf dibuat, form memberi peringatan. */
  const sigNota = (invoice: Record<string, unknown>, lines: Array<Record<string, unknown>>) =>
    JSON.stringify([invoice.total, invoice.tujuan, invoice.diskon, invoice.tanggal, lines.map((l) => [l.id, l.jumlah, l.harga_satuan, l.jenis])]);
  // Dibuka dari chat ("Buka di aplikasi"): langsung tampilkan detail nota itu, apa pun filter yang tersimpan.
  useEffect(() => {
    let nomor = "";
    try { nomor = sessionStorage.getItem("mjs-open-invoice") ?? ""; sessionStorage.removeItem("mjs-open-invoice"); } catch { /* abaikan */ }
    if (!nomor) return;
    setView("transaksi");
    setDetail(null);
    setOpen(nomor);
    void getInvoice({ data: { nomor } })
      .then((res) => {
        if (!res) { toast.error(`Nota ${nomor} tidak ditemukan`); setOpen(""); return; }
        setDetail({ invoice: res.invoice as Record<string, unknown>, lines: res.lines as Array<Record<string, unknown>> });
      })
      .catch((error: Error) => { toast.error(error.message || "Gagal memuat nota"); setOpen(""); });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !sale && !manual) setOpen(""); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, sale, manual]);

  /** Buka editor per item untuk nota Kasir / Manual. removeId = baris yang langsung ditandai hapus. fresh = abaikan draf, mulai dari data server. */
  async function openEditor(nomor: string, removeId?: number, fresh = false) {
    try {
      const res = await getInvoice({ data: { nomor } });
      if (!res) {
        removePersisted(`riwayat:draft:${nomor}`);
        setEditing("");
        return toast.error("Nota tidak ditemukan. Draf untuk nota ini dibuang.");
      }
      const invoice = res.invoice as Record<string, unknown>;
      const lines = res.lines as Array<Record<string, unknown>>;
      const source = String(invoice.source);
      const sig = sigNota(invoice, lines);
      const rows: EditorRow[] = lines.map((line) => rowFromLine(line, removeId === Number(line.id)));
      const tandaiHapus = removeId == null ? undefined : { map: <F extends { rows: EditorRow[] }>(f: F): F => ({ ...f, rows: f.rows.map((r) => (Number(r.id) === removeId ? { ...r, removed: true } : r)) }) };
      if (source === "Kasir") {
        void listMasters().then((m) => setBanks(m.banks.filter((bank) => bank.aktif).map((bank) => bank.nama)));
        const resumed = saleD.open(nomor, {
          nomor,
          tanggal: toDateTimeInput(invoice.tanggal),
          tujuan: String(invoice.tujuan || ""),
          diskon: grouped(Number(invoice.diskon || 0)),
          metode: String(invoice.metode_bayar || "Tunai"),
          bank: String(invoice.bank_transfer || ""),
          bayar: grouped(Number(invoice.bayar_tunai || 0)),
          rows,
          adds: [],
        }, sig, { fresh, map: tandaiHapus?.map });
        setEditing(nomor);
        if (resumed) toast.info("Draf edit dilanjutkan", { description: "Isian terakhir Anda dipulihkan." });
      } else if (source === "Manual") {
        const bon = String(invoice.metode_bayar) === "Bon";
        if (bon && String(invoice.status_bayar) !== "Bon") return toast.error("Bon sudah lunas dan tidak bisa diedit.");
        const resumed = manualD.open(nomor, { nomor, tanggal: toDateTimeInput(invoice.tanggal), tujuan: String(invoice.tujuan || ""), keterangan: String(invoice.keterangan || ""), bon, rows, adds: [] }, sig, { fresh, map: tandaiHapus?.map });
        setEditing(nomor);
        if (resumed) toast.info("Draf edit dilanjutkan", { description: "Isian terakhir Anda dipulihkan." });
      } else {
        toast.error("Nota retur tidak bisa diedit di sini. Hapus retur lalu proses ulang.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal membuka nota");
    }
  }

  // Muat ulang halaman saat editor terbuka: buka lagi editornya (isinya dari draf).
  const reopened = useRef(false);
  useEffect(() => {
    if (!editingReady || reopened.current) return;
    reopened.current = true;
    if (editing) void openEditor(editing);
  }, [editingReady]);

  /** Tutup editor lewat Batal. Tanya dulu hanya kalau ada yang diubah. */
  async function tutupEditor(kind: "sale" | "manual") {
    const editor = kind === "sale" ? saleD : manualD;
    if (editor.dirty()) {
      const aksi = await askDraft("Perubahan pada nota ini belum disimpan.");
      if (!aksi) return;
      if (aksi === "buang") { editor.done(); setEditing(""); return; }
      toast.info("Perubahan disimpan sebagai draf", { description: "Buka lagi nota ini (atau klik Lanjutkan di atas daftar) untuk melanjutkan." });
    }
    editor.close();
    setEditing("");
  }
  /** Berhasil disimpan ke server. */
  function selesaiEditor(kind: "sale" | "manual") {
    if (kind === "sale") saleD.done(); else manualD.done();
    setEditing("");
  }

  function load(next = page) {
    const asked = view;
    const request = asked === "barang"
      ? listHistoryItems({ data: { q, tujuan, source, status, jenis, start, end, page: next } })
      : listInvoices({ data: { q, tujuan, source, status, jenis, start, end, page: next } });
    void request
      .then((res) => { if (viewRef.current === asked) setData(res as { total: number; perPage: number; items: Array<Record<string, unknown>> }); })
      .catch((error: Error) => toast.error(error.message || "Gagal memuat riwayat."));
  }
  useEffect(() => { load(page); }, [q, tujuan, source, status, jenis, start, end, page, view]);
  useEffect(() => { void listPartners().then(setPartners).catch(() => setPartners([])); }, []);
  type BarangRingkas = { nama: string; merek: string; pn: string; alt: string; kp: string; qty: number; satuan: string; jenis: string; catatan?: string };
  /** Daftar barang ringkas dari server (json; bisa datang sebagai teks tergantung driver database). */
  function daftarBarang(inv: Record<string, unknown>): BarangRingkas[] {
    let raw = inv.daftar_barang;
    if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { raw = []; } }
    return Array.isArray(raw) ? (raw as BarangRingkas[]) : [];
  }
  /** Buka rincian satu nota (daftar barang di dalamnya). */
  function bukaDetail(nomor: string) {
    setDetail(null);
    setOpen(nomor);
    void getInvoice({ data: { nomor } }).then((res) => setDetail(res ? { invoice: res.invoice as Record<string, unknown>, lines: res.lines as Array<Record<string, unknown>> } : null));
  }
  function cetakNota(inv: Record<string, unknown>) {
    const nomor = String(inv.nomor);
    void getInvoice({ data: { nomor } }).then(async (res) => {
      if (!res) return toast.error("Nota tidak ditemukan");
      const invoice = res.invoice as Record<string, unknown>;
      const lines = res.lines as Array<Record<string, unknown>>;
      if (String(inv.source) === "Manual") printStoredManual(invoice, lines);
      else if (String(inv.source) === "Retur") {
        const retur = await findRetur({ data: { nomor: String(invoice.nomor) } });
        if (!retur) return toast.error("Nota retur tidak ditemukan");
        printReturSlip({ ...(retur as Record<string, unknown>), nomorTukar: invoice.nomor });
      } else printStoredSale(invoice, lines);
    }).catch((error: Error) => toast.error(error.message));
  }
  /** Dari tampilan Per Barang: pindah ke Per Nota dan langsung buka rincian nota itu. */
  function bukaNota(nomor: string) {
    setData(null);
    setPage(1);
    if (source === "Pemasok") setSource("");
    setView("transaksi");
    setDetail(null);
    setOpen(nomor);
    void getInvoice({ data: { nomor } })
      .then((res) => {
        if (!res) { toast.error(`Nota ${nomor} tidak ditemukan`); setOpen(""); return; }
        setDetail({ invoice: res.invoice as Record<string, unknown>, lines: res.lines as Array<Record<string, unknown>> });
      })
      .catch((error: Error) => { toast.error(error.message || "Gagal memuat nota"); setOpen(""); });
  }
  function pilihView(next: "transaksi" | "barang") {
    if (next === view) return;
    setData(null);
    setOpen("");
    setPage(1);
    if (next === "transaksi" && source === "Pemasok") setSource("");
    setView(next);
  }
  const sourceTabs: Array<[string, string]> = [["", "Semua"], ["Kasir", "Penjualan Kasir"], ["Manual", "Transaksi Manual"], ["Retur", "Retur / Tukar"]];
  if (view === "barang") sourceTabs.push(["Pemasok", "Barang Masuk Pemasok"]);
  const items = data?.items ?? [];
  const tunai = items.filter((i) => i.metode_bayar === "Tunai").reduce((s, i) => s + Number(i.total), 0);
  const transfer = items.filter((i) => i.metode_bayar === "Transfer" || i.metode_bayar === "Split").reduce((s, i) => s + Number(i.total), 0);

  const comments = useComments("nota", Array.from(new Set(items.map((r) => String(r.nomor)))));
  useCommentFinder("nota", (t) => { setView("transaksi"); setSource(""); setStatus(""); setJenis(""); setTujuan(""); setStart(""); setEnd(""); setPage(1); setQ(t.ref); });

  return (
    <Panel>
      <DraftList
        drafts={drafts}
        label={(id) => `Edit nota ${id}`}
        onOpen={(id) => void openEditor(id)}
        onDiscard={async (id) => { if (await confirmDialog(`Buang draf edit nota ${id}? Perubahan yang belum disimpan akan hilang.`, { title: "Buang draf?", danger: true, confirmText: "Buang draf" })) saleD.discard(id); }}
      />
      <div>
        <h2 className="sr-only text-lg font-extrabold">Laporan Riwayat Transaksi</h2>
        <p className="text-xs text-muted">{view === "barang" ? "Satu baris = satu barang (barang dari nota yang sama dikelompokkan). Cocok untuk mencari barang tertentu di semua nota. Untuk melihat satu nota utuh, pakai Per Nota atau klik Lihat Detail Nota." : "Satu kartu = satu nota. Klik Lihat Detail untuk melihat semua barang di dalam nota."}</p>
        <div className="mt-2 inline-flex rounded-lg bg-slate-100 p-1">
          <button type="button" onClick={() => pilihView("transaksi")} className={`h-9 rounded-md px-4 text-sm font-bold ${view === "transaksi" ? "bg-white text-slate-900 shadow" : "text-slate-600"}`}>Per Nota</button>
          <button type="button" onClick={() => pilihView("barang")} className={`h-9 rounded-md px-4 text-sm font-bold ${view === "barang" ? "bg-white text-slate-900 shadow" : "text-slate-600"}`}>Per Barang</button>
        </div>
      </div>
      <div className="mt-3 space-y-2">
        <div className="flex flex-wrap gap-2">
          {sourceTabs.map(([value, label]) => (
            <button key={value || "all"} type="button" onClick={() => { setPage(1); setSource(value); }} className={`h-10 rounded-xl px-4 text-sm font-bold ${source === value ? "bg-blue-600 text-white shadow-sm" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>{label}</button>
          ))}
        </div>
        <PeriodPicker start={start} end={end} onChange={(nextStart, nextEnd) => { setPage(1); setStart(nextStart); setEnd(nextEnd); }} />
        <div className="flex flex-wrap gap-2">
        <ExpandGroup align="end">
        <ExpandButton label="Reset" icon={<RotateCcw />} onClick={() => { setQ(""); setTujuan(""); setSource(""); setStatus(""); setJenis(""); setStart(""); setEnd(""); setPage(1); }} />
        <ExpandButton label="Cetak PDF" icon={<Printer />} onClick={() => {
          const report = view === "barang"
            ? listHistoryItems({ data: { q, tujuan, source, status, jenis, start, end, all: true } }).then((res) => (res as { items: Array<Record<string, unknown>> }).items)
            : listHistoryLines({ data: { q, tujuan, source, status, jenis, start, end } });
          void report.then((res) => {
            try { printHistoryReport(res as Array<Record<string, unknown>>, start, end); }
            catch (error) { toast.error(error instanceof Error ? error.message : "Gagal mencetak"); }
          });
        }} />
        </ExpandGroup>
        </div>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-3 xl:grid-cols-4">
        <SearchInput onClear={() => { setPage(1); setQ(""); }} className={inputClass} placeholder="Cari nota, barang, part number, merek, pemasok, keterangan, catatan (boleh beberapa kata)" value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} />
        <select className={inputClass} value={tujuan} onChange={(e) => { setPage(1); setTujuan(e.target.value); }}>
          <option value="">Semua Pelanggan / Supplier</option>
          {tujuan && !partners.some((row) => row.nama.toLowerCase() === tujuan.toLowerCase()) ? <option value={tujuan}>{tujuan}</option> : null}
          <optgroup label="Supplier">
            {partners.filter((row) => row.tipe === "Supplier").map((row) => <option key={`s-${row.id}`} value={row.nama}>{row.nama}</option>)}
          </optgroup>
          <optgroup label="Pelanggan">
            {partners.filter((row) => row.tipe === "Pelanggan").map((row) => <option key={`p-${row.id}`} value={row.nama}>{row.nama}</option>)}
          </optgroup>
        </select>
        <select className={inputClass} value={jenis} onChange={(e) => { setPage(1); setJenis(e.target.value); }}>
          <option value="">Semua jenis</option>
          <option value="MASUK">Barang Masuk</option>
          <option value="KELUAR">Barang Keluar</option>
        </select>
        <select className={inputClass} value={source} onChange={(e) => { setPage(1); setSource(e.target.value); }}>
          <option value="">Semua sumber</option>
          <option value="Kasir">Kasir / Penjualan</option>
          <option value="Manual">Manual</option>
          <option value="Retur">Retur / Tukar</option>
          {view === "barang" ? <option value="Pemasok">Barang Masuk Pemasok</option> : null}
        </select>
        <select className={inputClass} value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
          <option value="">Semua status</option>
          <option value="Lunas">Lunas</option>
          <option value="Bon">Bon</option>
          <option value="Draf">Draf</option>
        </select>
      </div>
      {(status === "" || status === "Draf") && me.role !== "Owner" ? <DrafRiwayat start={start} end={end} q={q} bolehManual={me.role === "Admin"} /> : null}
      <div className={status === "Draf" ? "hidden" : ""}>
      {view === "barang" ? (
        <div className="mt-3 grid grid-cols-1 gap-2 text-sm">
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Total Baris Barang</p><p className="font-black">{data?.total ?? 0}</p></div>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Total Transaksi</p><p className="font-black">{data?.total ?? 0}</p></div>
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Tunai (halaman ini)</p><p className="num mt-0.5 text-lg font-extrabold text-slate-900">{rupiah(tunai)}</p></div>
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Transfer / QRIS</p><p className="num mt-0.5 text-lg font-extrabold text-slate-900">{rupiah(transfer)}</p></div>
        </div>
      )}
      {view === "barang" ? (
        <div className="table-scroll mt-4 rounded-xl border border-line">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3 py-2">Tanggal</th>
                <th className="px-3 py-2">Nota</th>
                <th className="px-3 py-2">Barang</th>
                <th className="px-3 py-2">Jenis</th>
                <th className="px-3 py-2 text-right">Qty</th>
                <th className="px-3 py-2 text-right">Harga</th>
                <th className="px-3 py-2">Pelanggan / Supplier</th>
                {me.role === "Admin" ? <th className="px-3 py-2">Aksi</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.map((row, index) => {
                const same = index > 0 && String(items[index - 1].nomor) === String(row.nomor);
                const canDetail = String(row.source) === "Kasir" || String(row.source) === "Manual" || String(row.source) === "Retur";
                return (
                <tr key={`${String(row.nomor)}-${index}`} {...comments.row(String(row.nomor), `Nota ${String(row.nomor)}`)} className={`align-top ${same ? "border-t border-slate-200" : "border-t-4 border-slate-300"}`}>
                  <td className="whitespace-nowrap px-3 py-2 text-sm font-extrabold text-slate-900">{same ? <span className="text-slate-400">↳</span> : when(String(row.tanggal))}</td>
                  <td className="px-3 py-2">
                    {same ? <span className="text-xs text-slate-400">↳ nota yang sama</span> : null}
                    {!same ? <>
                    <span className={`mr-1 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${String(row.source) === "Manual" ? "bg-amber-100 text-amber-800" : String(row.source) === "Retur" ? "bg-red-100 text-red-700" : String(row.source) === "Pemasok" ? "bg-blue-100 text-blue-700" : "bg-emerald-100 text-emerald-700"}`}>{String(row.source)}</span>
                    <span className="font-semibold"><MarkWords text={String(row.nomor)} q={q} /></span>
                    {canDetail ? <button type="button" className="mt-1 block h-9 rounded-lg border border-blue-600 bg-white px-3 text-xs font-bold text-blue-700" onClick={() => bukaNota(String(row.nomor))}>Lihat Detail Nota</button> : null}
                    {ketPengguna(row.keterangan) ? <p className="mt-1 max-w-[220px] rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-800">Ket: <MarkWords text={ketPengguna(row.keterangan)} q={q} /></p> : null}
                    </> : null}
                  </td>
                  <td className="px-3 py-2">
                    <p className="text-base font-bold leading-snug text-slate-900"><MarkWords text={String(row.nama)} q={q} />{row.kode_pajak ? <span className="ml-1.5 inline-block rounded-md bg-slate-800 px-1.5 py-0.5 align-middle font-mono text-xs font-bold text-white">[<MarkWords text={String(row.kode_pajak)} q={q} />]</span> : null}</p>
                    {row.merek ? <div className="mt-0.5"><span className="inline-block rounded-md bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-800"><MarkWords text={String(row.merek)} q={q} /></span></div> : null}
                    <p className="mt-0.5 font-mono text-xs leading-snug text-slate-600">PN: <MarkWords text={String(row.part_number || "-")} q={q} />{row.pn_alt ? <> · Alt: <MarkWords text={String(row.pn_alt)} q={q} /></> : null}</p>
                    <CatatanTeks text={row.catatan}><MarkWords text={String(row.catatan ?? "")} q={q} /></CatatanTeks>
                  </td>
                  <td className={`px-3 py-2 text-xs font-bold ${String(row.jenis) === "MASUK" ? "text-emerald-700" : "text-red-600"}`}>{String(row.jenis)}</td>
                  <td className="num whitespace-nowrap px-3 py-2 text-right"><span className={`inline-block rounded-md px-2 py-0.5 text-sm font-extrabold ${qtyWarna(row.jenis)}`}>{grouped(Number(row.jumlah))} {String(row.satuan)}</span></td>
                  <td className="num whitespace-nowrap px-3 py-2 text-right">{Number(row.harga_satuan) ? rupiah(Number(row.harga_satuan)) : "-"}</td>
                  <td className="px-3 py-2 text-base font-black uppercase text-black"><MarkWords text={String(row.tujuan || "-")} q={q} /></td>
                  {me.role === "Admin" ? (
                    <td className="whitespace-nowrap px-3 py-2">
                      <div className="flex items-start gap-2">
                      <CommentButton kind="nota" refId={String(row.nomor)} label={`Nota ${String(row.nomor)}`} mark={comments.marks[String(row.nomor)]} size="h-9 w-9" />
                      {(String(row.source) === "Kasir" || String(row.source) === "Manual") && Number(row.line_id) > 0 ? (
                        <ExpandGroup align="end">
                          <ExpandButton label="Edit" icon={<Pencil />} onClick={() => void openEditor(String(row.nomor))} />
                          <ExpandButton variant="danger" label="Hapus" icon={<Trash2 />} onClick={() => void openEditor(String(row.nomor), Number(row.line_id))} />
                        </ExpandGroup>
                      ) : null}
                      </div>
                    </td>
                  ) : null}
                </tr>
                );
              })}
              {data === null ? <TableSkeleton rows={6} cols={8} /> : items.length === 0 ? <tr><td colSpan={8}><EmptyState title="Belum ada barang yang cocok" hint="Coba kata lain, kurangi filter, atau ubah tanggal." /></td></tr> : null}
            </tbody>
          </table>
        </div>
      ) : null}
      {view === "transaksi" ? (
        <div className="table-scroll mt-4 rounded-xl border border-line">
          <p className="border-b border-line bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-900">Klik baris nota untuk melihat semua barang di dalamnya.</p>
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3 py-2">Nomor #</th>
                <th className="px-3 py-2">Tanggal</th>
                <th className="px-3 py-2">Pelanggan / Supplier</th>
                <th className="px-3 py-2">Barang</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {items.map((inv) => {
                const nomor = String(inv.nomor);
                const src = String(inv.source);
                return (
                  <tr key={nomor} {...comments.row(nomor, `Nota ${nomor}`)} onClick={() => bukaDetail(nomor)} className="cursor-pointer border-t border-line align-top transition-colors hover:bg-blue-50">
                    <td className="px-3 py-3">
                      <span className={`mr-1 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${src === "Manual" ? "bg-amber-100 text-amber-800" : src === "Retur" ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}`}>{src || "Kasir"}</span>
                      <span className="font-bold"><MarkWords text={nomor} q={q} /></span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-sm font-extrabold text-slate-900">{when(String(inv.tanggal))}</td>
                    <td className="px-3 py-3 text-xs"><div className="text-base font-black uppercase text-black"><MarkWords text={String(inv.tujuan || "-")} q={q} /></div><div className="text-muted">{src === "Manual" ? "Admin" : "Kasir"}: <MarkWords text={String(inv.kasir || "-")} q={q} /></div>{ketPengguna(inv.keterangan) ? <p className="mt-1 max-w-[220px] rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-800">Ket: <MarkWords text={ketPengguna(inv.keterangan)} q={q} /></p> : null}</td>
                    <td className="px-3 py-3">
                      {Number(inv.jumlah_baris) > 0 ? (
                        <>
                          <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-extrabold text-white">{Number(inv.jumlah_baris)} barang</span>
                          {daftarBarang(inv).map((b, i) => (
                            <div key={i} className="mt-2 max-w-[540px]">
                              <p className="text-base font-bold leading-snug text-slate-900">{i + 1}. <MarkWords text={b.nama} q={q} /> <span className={`ml-1 inline-block rounded-md px-2 py-0.5 align-middle text-sm font-extrabold ${qtyWarna(b.jenis)}`}>{b.qty} {b.satuan}</span>{b.jenis === "MASUK" ? <span className="ml-1 rounded bg-emerald-600 px-1.5 py-0.5 align-middle text-[10px] font-extrabold text-white">MASUK</span> : null}</p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs leading-snug text-slate-600">
                                {b.merek ? <span className="rounded-md bg-blue-100 px-2 py-0.5 font-sans text-xs font-bold text-blue-800"><MarkWords text={b.merek} q={q} /></span> : null}
                                <span className="font-medium text-slate-700"><MarkWords text={b.pn || "-"} q={q} /></span>
                                {b.alt ? <span className="text-slate-500">/ <MarkWords text={b.alt} q={q} /></span> : null}
                                {b.kp ? <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-xs font-bold text-white">[<MarkWords text={b.kp} q={q} />]</span> : null}
                              </p>
                              <CatatanTeks text={b.catatan}><MarkWords text={String(b.catatan ?? "")} q={q} /></CatatanTeks>
                            </div>
                          ))}
                          {Number(inv.jumlah_baris) > 8 ? <p className="mt-1 text-xs font-semibold text-blue-700">+ {Number(inv.jumlah_baris) - 8} barang lain (klik untuk melihat semua)</p> : null}
                        </>
                      ) : "-"}
                    </td>
                    <td className="px-3 py-3 text-xs font-bold">{String(inv.status_bayar) === "Bon" ? <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-800">Bon</span> : String(inv.status_bayar)}</td>
                    <td className="num whitespace-nowrap px-3 py-3 text-right text-base font-black">{rupiah(Number(inv.total))}</td>
                    <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      <ExpandGroup align="end">
                        {me.role === "Admin" ? <CommentButton kind="nota" refId={nomor} label={`Nota ${nomor}`} mark={comments.marks[nomor]} size="h-8 w-8" /> : null}
                        <ExpandButton label="Lihat Detail" icon={<Eye />} onClick={() => bukaDetail(nomor)} />
                        <ExpandButton label="Cetak Nota" icon={<Printer />} onClick={() => cetakNota(inv)} />
                      </ExpandGroup>
                    </td>
                  </tr>
                );
              })}
              {data === null ? <TableSkeleton rows={6} cols={7} /> : items.length === 0 ? <tr><td colSpan={7}><EmptyState title="Belum ada transaksi yang cocok" hint="Coba ubah kata pencarian atau filter tanggal." /></td></tr> : null}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="mt-3"><NumberPager page={page} total={data?.total ?? 0} perPage={data?.perPage ?? (view === "barang" ? 30 : 12)} unit={view === "barang" ? "Baris" : "Transaksi"} onPage={setPage} /></div>
      {view === "transaksi" && open ? (() => {
        const inv = items.find((x) => String(x.nomor) === open) ?? (detail && String(detail.invoice.nomor).toLowerCase() === open.toLowerCase() ? detail.invoice : null);
        if (!inv) return null;
        return (
          <div className="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-ink/40 p-3 sm:p-4" onClick={() => setOpen("")}>
            <div className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-2xl bg-panel shadow-xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-start justify-between gap-3 border-b border-line p-4">
                <div className="min-w-0">
                  <p className="text-lg font-black">
                    <span className={`mr-2 rounded-md px-2 py-0.5 align-middle text-[10px] font-extrabold uppercase tracking-wide ${String(inv.source) === "Manual" ? "bg-amber-100 text-amber-800" : String(inv.source) === "Retur" ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}`}>{String(inv.source)}</span>
                    {String(inv.nomor)}
                  </p>
                  <p className="text-xs text-muted"><b className="text-sm font-extrabold text-slate-900">{when(String(inv.tanggal))}</b> · {String(inv.status_bayar)}</p>
                  <p className="text-xs text-muted">{String(inv.source) === "Manual" ? "Admin" : "Kasir"}: {String(inv.kasir || "-")} · Pelanggan/Supplier: <b className="text-base font-black uppercase text-black">{String(inv.tujuan || "-")}</b></p>
                  {ketPengguna(inv.keterangan) ? <p className="mt-1 text-xs font-semibold text-slate-800">Keterangan: <MarkWords text={ketPengguna(inv.keterangan)} q={q} /></p> : null}
                </div>
                <div className="flex shrink-0 items-start gap-2">
                  <p className="num text-xl font-black">{rupiah(Number(inv.total))}</p>
                  <button type="button" className="grid size-9 place-items-center rounded-lg border border-line text-lg font-bold hover:bg-slate-100" aria-label="Tutup" onClick={() => setOpen("")}>×</button>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-4">
{detail && String(detail.invoice.nomor).toLowerCase() === open.toLowerCase() ? (
              <div className="text-sm">
                <p className="text-base font-extrabold text-slate-900">{detail.lines.length} Barang <span className="font-semibold text-slate-600">({detail.lines.reduce((sum, line) => sum + Number(line.jumlah || 0), 0)} qty)</span></p>
                {detail.lines.map((line) => (
                  <div key={String(line.id)} className="row-hover mt-2 flex flex-col gap-3 rounded-xl border border-line bg-slate-50 p-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-base font-bold leading-snug text-slate-900">{String(line.jenis)} · <MarkWords text={String(line.custom_item || line.product_nama || "Barang")} q={q} />{line.kode_pajak ? <span className="ml-1.5 inline-block rounded-md bg-slate-800 px-1.5 py-0.5 align-middle font-mono text-xs font-bold text-white">[<MarkWords text={String(line.kode_pajak)} q={q} />]</span> : null}</p>
                      {line.merek || line.product_merek ? <div className="mt-0.5"><span className="inline-block rounded-md bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-800"><MarkWords text={String(line.merek || line.product_merek)} q={q} /></span></div> : null}
                      <p className="font-mono text-xs leading-snug text-slate-600">PN: <MarkWords text={String(line.part_number || line.product_part || "-")} q={q} />{line.part_numbers_alt || line.product_alt ? <> · Alt: <MarkWords text={String(line.part_numbers_alt || line.product_alt)} q={q} /></> : null}</p>
                      <p className="mt-1 text-xs">Qty <span className={`inline-block rounded-md px-2 py-0.5 text-sm font-extrabold ${qtyWarna(line.jenis)}`}>{String(line.jumlah)} {String(line.satuan)}</span> · Harga {rupiah(Number(line.harga_satuan))} · Nilai {rupiah(Number(line.harga_satuan) * Number(line.jumlah))}</p>
                      <CatatanTeks text={line.catatan}><MarkWords text={String(line.catatan ?? "")} q={q} /></CatatanTeks>
                    </div>
                    {me.role === "Admin" && (String(inv.source) === "Kasir" || String(inv.source) === "Manual") ? (
                      <ExpandGroup align="end">
                        <ExpandButton label="Edit" icon={<Pencil />} onClick={() => void openEditor(String(inv.nomor))} />
                        <ExpandButton variant="danger" label="Hapus" icon={<Trash2 />} onClick={() => void openEditor(String(inv.nomor), Number(line.id))} />
                      </ExpandGroup>
                    ) : null}
                  </div>
                ))}
                {(() => {
                  const nilai = detail.lines.filter((line) => String(line.jenis) !== "MASUK").reduce((sum, line) => sum + Number(line.harga_satuan || 0) * Number(line.jumlah || 0), 0);
                  const diskon = Number(inv.diskon || 0);
                  // Rincian Sub Total/Diskon hanya ditampilkan kalau hitungannya cocok dengan total nota (retur dll. tampil total saja).
                  const cocok = nilai - diskon === Number(inv.total);
                  return (
                    <div className="mt-3 rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm">
                      {cocok ? <div className="flex justify-between"><span className="text-slate-600">Sub Total</span><b className="num">{rupiah(nilai)}</b></div> : null}
                      {cocok && diskon > 0 ? <div className="flex justify-between"><span className="text-slate-600">Diskon</span><b className="num">− {rupiah(diskon)}</b></div> : null}
                      <div className="mt-1 flex justify-between border-t border-slate-300 pt-1 text-base"><span className="font-bold">Total</span><b className="num font-black">{rupiah(Number(inv.total))}</b></div>
                    </div>
                  );
                })()}
                <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs">Pembayaran: {String(inv.metode_bayar || "-")} {inv.bank_transfer ? `· ${String(inv.bank_transfer)}` : ""} · Tujuan: {String(inv.tujuan || "-")}</p>
                {String(inv.source) === "Retur" ? <p className="mt-2 text-xs text-muted">Kalau retur salah, hapus dulu. Stok dan uang kembali, lalu proses ulang dari nota asal.</p> : null}
                {me.role === "Admin" && (String(inv.source) === "Kasir" || String(inv.source) === "Manual") ? (
                  <ExpandGroup align="start" className="mt-2 mr-3"><ExpandButton label="Ubah Nota (per barang)" icon={<Pencil />} onClick={() => void openEditor(String(inv.nomor))} /></ExpandGroup>
                ) : null}
                {me.role === "Admin" ? (
                  <ExpandGroup align="start" className="mt-2"><ExpandButton variant="danger" label="Hapus Transaksi" icon={<Trash2 />} onClick={async () => {
                    if (!(await confirmDialog(String(inv.source) === "Kasir" ? `Hapus nota ${String(inv.nomor)} beserta retur yang terkait? Stok dan uang laci dikembalikan.` : `Hapus transaksi ${String(inv.nomor)} dan kembalikan stok?`, { title: "Hapus transaksi?", danger: true }))) return;
                    void removeInvoice({ data: { nomor: String(inv.nomor) } }).then(() => { removePersisted(`riwayat:draft:${String(inv.nomor)}`); toast.success(`Nota ${String(inv.nomor)} berhasil dihapus`, { description: "Stok dan kas yang terkait sudah dikembalikan." }); setOpen(""); load(); }).catch((error: Error) => toast.error(error.message));
                  }} /></ExpandGroup>
                ) : null}
              </div>
            ) : <p className="py-10 text-center text-sm text-muted">Memuat rincian...</p>}
              </div>
            </div>
          </div>
        );
      })() : null}
      {sale ? (() => {
        return (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-ink/40 p-4">
          <form className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-panel p-4" onSubmit={(e) => {
            e.preventDefault();
            if (sale.rows.every((row) => row.removed) && sale.adds.length === 0) return toast.error("Nota tidak boleh kosong. Pakai Hapus Transaksi untuk membatalkan nota.");
            void editSale({
              data: {
                nomor: sale.nomor,
                tanggal: fromDateTimeInput(sale.tanggal),
                tujuan: sale.tujuan,
                diskon: digits(sale.diskon),
                metode: sale.metode,
                bank: sale.bank,
                bayarTunai: digits(sale.bayar),
                ...editorPayload(sale.rows, sale.adds),
              },
            }).then(async () => {
              const res = await getInvoice({ data: { nomor: sale.nomor } });
              toast.success(`Nota ${sale.nomor} berhasil diubah`, { description: "Struk terbaru dicetak ulang." });
              if (res) printStoredSale(res.invoice as Record<string, unknown>, res.lines as Array<Record<string, unknown>>);
              selesaiEditor("sale");
              setOpen("");
              load();
            }).catch((error: Error) => toast.error(error.message));
          }}>
            <h3 className="font-semibold">Perbaiki {sale.nomor}</h3>
            <DraftBar className="mt-2" restoredAt={saleD.meta?.at} savedAt={saleD.savedAt} warning={saleD.meta?.stale ? "Nota ini sudah berubah di server sejak draf dibuat. Periksa ulang jumlah dan harga sebelum menyimpan." : undefined} onDiscard={() => void openEditor(sale.nomor, undefined, true)} />
            <p className="mt-1 text-xs text-muted">Ubah jumlah dan harga per barang, hapus barang, atau tambah barang. Stok, laci, dan pajak ikut menyesuaikan.</p>
            <label className="mt-3 block text-sm">Tanggal & jam nota
              <input type="datetime-local" className={`${inputClass} mt-1`} value={sale.tanggal ?? ""} max={toDateTimeInput(new Date().toISOString())} onChange={(e) => setSale({ ...sale, tanggal: e.target.value })} />
              <span className="mt-0.5 block text-xs text-muted">Bisa diubah ke tanggal lain (mundur). Laporan dan pajak ikut pindah ke tanggal ini.</span>
            </label>
            <div className="mt-3 text-sm">
              <label htmlFor="riwayat-sale-tujuan">Pelanggan</label>
              <div className="mt-1"><PartnerPicker id="riwayat-sale-tujuan" partners={partners} tipe="Pelanggan" value={sale.tujuan} onChange={(tujuan) => setSale({ ...sale, tujuan })} placeholder="Ketik atau pilih pelanggan" /></div>
            </div>
            <ItemEditor rows={sale.rows} adds={sale.adds} onRows={(rows) => setSale({ ...sale, rows })} onAdds={(adds) => setSale({ ...sale, adds })} lockKeluar />
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="text-sm">Diskon
                <input className={`${inputClass} num mt-1`} value={sale.diskon} onChange={(e) => setSale({ ...sale, diskon: grouped(digits(e.target.value)) })} />
              </label>
              <label className="text-sm">Bayar
                <select className={`${inputClass} mt-1`} value={sale.metode} onChange={(e) => setSale({ ...sale, metode: e.target.value })}>
                  <option>Tunai</option>
                  <option>Transfer</option>
                  <option>Split</option>
                  <option>Bon</option>
                </select>
              </label>
              {sale.metode === "Tunai" || sale.metode === "Split" ? (
                <label className="text-sm">Uang diterima
                  <input className={`${inputClass} num mt-1`} value={sale.bayar} onChange={(e) => setSale({ ...sale, bayar: grouped(digits(e.target.value)) })} />
                </label>
              ) : null}
              {sale.metode === "Transfer" || sale.metode === "Split" ? (
                <label className="text-sm">Bank
                  <select className={`${inputClass} mt-1`} value={sale.bank} onChange={(e) => setSale({ ...sale, bank: e.target.value })}>
                    <option value="">Pilih bank</option>
                    {banks.map((nama) => <option key={nama}>{nama}</option>)}
                  </select>
                </label>
              ) : null}
            </div>
            <EditorTotal rows={sale.rows} adds={sale.adds} diskon={digits(sale.diskon)} label="Total" />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="h-11 px-3" onClick={() => tutupEditor("sale")}>Batal</button>
              <button className="h-11 rounded-lg bg-accent px-4 text-sm font-bold text-white" type="submit">Simpan & Cetak</button>
            </div>
          </form>
        </div>
        );
      })() : null}
      {manual ? (() => {
        return (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-ink/40 p-4">
          <form className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-panel p-4" onSubmit={(e) => {
            e.preventDefault();
            if (manual.rows.every((row) => row.removed) && manual.adds.length === 0) return toast.error("Nota tidak boleh kosong. Pakai Hapus Transaksi untuk membatalkan nota.");
            void editManual({
              data: {
                nomor: manual.nomor,
                tanggal: fromDateTimeInput(manual.tanggal),
                tujuan: manual.tujuan,
                keterangan: manual.keterangan,
                ...editorPayload(manual.rows, manual.adds),
              },
            })
              .then(() => { toast.success(`Nota manual ${manual.nomor} berhasil diubah`, { description: "Stok dan pajak ikut disesuaikan." }); selesaiEditor("manual"); setOpen(""); load(); })
              .catch((error: Error) => toast.error(error.message));
          }}>
            <h3 className="font-semibold">Ubah {manual.nomor}{manual.bon ? " (Bon)" : ""}</h3>
            <DraftBar className="mt-2" restoredAt={manualD.meta?.at} savedAt={manualD.savedAt} warning={manualD.meta?.stale ? "Nota ini sudah berubah di server sejak draf dibuat. Periksa ulang jumlah dan harga sebelum menyimpan." : undefined} onDiscard={() => void openEditor(manual.nomor, undefined, true)} />
            <p className="mt-1 text-xs text-muted">Hanya nota manual. Uang kasir tidak berubah. Ubah jumlah, harga, atau jenis per barang, hapus barang, ganti barang, atau tambah barang. Stok dan pajak ikut menyesuaikan.{manual.bon ? " Bon hanya untuk barang Keluar." : ""}</p>
            <label className="mt-3 block text-sm">Tanggal & jam nota
              <input type="datetime-local" className={`${inputClass} mt-1`} value={manual.tanggal ?? ""} max={toDateTimeInput(new Date().toISOString())} onChange={(e) => setManual({ ...manual, tanggal: e.target.value })} />
              <span className="mt-0.5 block text-xs text-muted">Bisa diubah ke tanggal lain (mundur). Laporan dan pajak ikut pindah ke tanggal ini.</span>
            </label>
            <div className="mt-3 text-sm">
              <label htmlFor="riwayat-manual-tujuan">{manual.bon ? "Nama pelanggan" : "Supplier / pelanggan / gudang"}</label>
              <div className="mt-1"><PartnerPicker id="riwayat-manual-tujuan" partners={partners} tipe={manual.bon ? "Pelanggan" : undefined} value={manual.tujuan} onChange={(tujuan) => setManual({ ...manual, tujuan })} placeholder={manual.bon ? "Ketik atau pilih pelanggan" : "Opsional — pilih dari daftar atau ketik sendiri"} /></div>
            </div>
            <label className="mt-2 block text-sm">Keterangan
              <input className={`${inputClass} mt-1`} value={manual.keterangan} onChange={(e) => setManual({ ...manual, keterangan: e.target.value })} />
            </label>
            <ItemEditor rows={manual.rows} adds={manual.adds} onRows={(rows) => setManual({ ...manual, rows })} onAdds={(adds) => setManual({ ...manual, adds })} withJenis withSwap lockKeluar={manual.bon} />
            <EditorTotal rows={manual.rows} adds={manual.adds} />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="h-11 px-3" onClick={() => tutupEditor("manual")}>Batal</button>
              <button className="h-11 rounded-lg bg-accent px-4 text-sm font-bold text-white" type="submit">Simpan</button>
            </div>
          </form>
        </div>
        );
      })() : null}
    </div>
    </Panel>
  );
}
