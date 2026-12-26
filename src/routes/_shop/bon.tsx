import { BingkaiKaki, BingkaiKepala } from "@/components/shop/bingkai";
import { SearchInput } from "@/components/shop/search-input";
import { askDraft, confirmDialog } from "@/lib/confirm";
import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, Pencil, Printer, RotateCcw, Trash2 } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { useEffect, useRef, useState } from "react";
import { removePersisted, usePersistedState } from "@/lib/persist";
import { DraftBar, DraftList, useDraftList, useEditorDraft } from "@/components/shop/draft-ui";
import { toast } from "sonner";
import { inputClass, Panel, PrimaryButton } from "@/components/shop/shell";
import { CommentButton, useComments } from "@/components/shop/comment-ui";
import { editManual, editSale, getInvoice, listBon, listPartners, payoffBon, removeInvoice } from "@/lib/shop/api";
import { PartnerPicker } from "@/components/shop/partner-picker";
import type { Partner } from "@/lib/shop/types";
import { ItemEditor, editorPayload, editorSubtotal, rowFromLine, type EditorAdd, type EditorRow } from "@/components/shop/item-editor";
import { PeriodPicker } from "@/components/shop/period";
import { PageBar, usePaged } from "@/components/shop/page-bar";
import { digits, fromDateTimeInput, grouped, rupiah, toDateTimeInput, when } from "@/lib/shop/format";
import { printDebtReport, printStoredNota } from "@/lib/shop/print";

export const Route = createFileRoute("/_shop/bon")({ component: BonPage });

type EditState = { nomor: string; tanggal: string; manual: boolean; tujuan: string; keterangan: string; diskon: string; rows: EditorRow[]; adds: EditorAdd[] };

function BonPage() {
  const me = Route.useRouteContext().me;
  const canEdit = me.role === "Admin";
  const [status, setStatus] = usePersistedState("bon:status", "Bon");
  const [customer, setCustomer] = usePersistedState("bon:customer", "");
  const [start, setStart] = usePersistedState("bon:start", "");
  const [end, setEnd] = usePersistedState("bon:end", "");
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  // Draf edit bon: satu per nomor, disimpan otomatis di perangkat. Batal/tutup tidak membuangnya.
  const editD = useEditorDraft<EditState>("bon:draft:");
  const edit = editD.form;
  const setEdit = editD.setForm;
  const drafts = useDraftList("bon:draft:");
  const [editing, setEditing, editingReady] = usePersistedState("bon:editing", "");
  const [partners, setPartners] = useState<Partner[]>([]);
  useEffect(() => { void listPartners().then(setPartners).catch(() => setPartners([])); }, []);

  /** Tutup lewat Batal. Tanya dulu hanya kalau ada yang diubah. */
  async function closeEdit() {
    if (editD.dirty()) {
      const aksi = await askDraft("Perubahan pada bon ini belum disimpan.");
      if (!aksi) return;
      if (aksi === "buang") { editD.done(); setEditing(""); return; }
      toast.info("Perubahan disimpan sebagai draf", { description: "Klik Edit pada bon ini (atau Lanjutkan di atas daftar) untuk melanjutkan." });
    }
    editD.close();
    setEditing("");
  }

  /** fresh = abaikan draf dan mulai dari data server. */
  async function bukaEdit(nomor: string, fresh = false) {
    try {
      const res = await getInvoice({ data: { nomor } });
      if (!res) {
        removePersisted(`bon:draft:${nomor}`);
        setEditing("");
        return toast.error("Bon tidak ditemukan. Draf untuk bon ini dibuang.");
      }
      const invoice = res.invoice as Record<string, unknown>;
      const lines = res.lines as Array<Record<string, unknown>>;
      const sig = JSON.stringify([invoice.total, invoice.tujuan, invoice.diskon, invoice.tanggal, lines.map((l) => [l.id, l.jumlah, l.harga_satuan, l.jenis])]);
      const resumed = editD.open(nomor, {
        nomor,
        tanggal: toDateTimeInput(invoice.tanggal),
        manual: String(invoice.source) === "Manual",
        tujuan: String(invoice.tujuan || ""),
        keterangan: String(invoice.keterangan || ""),
        diskon: grouped(Number(invoice.diskon || 0)),
        rows: lines.map((line) => rowFromLine(line)),
        adds: [],
      }, sig, { fresh });
      setEditing(nomor);
      if (resumed) toast.info("Draf edit dilanjutkan", { description: "Isian terakhir Anda dipulihkan." });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal membuka bon");
    }
  }

  // Muat ulang halaman saat editor terbuka: buka lagi editornya (isinya dari draf).
  const reopened = useRef(false);
  useEffect(() => {
    if (!editingReady || reopened.current) return;
    reopened.current = true;
    if (editing) void bukaEdit(editing);
  }, [editingReady]);

  function load() {
    void listBon({ data: { status, customer, start, end } }).then((data) => setRows(data as Array<Record<string, unknown>>));
  }
  useEffect(() => { load(); }, [status, customer, start, end]);

  const groups = new Map<string, Array<Record<string, unknown>>>();
  for (const row of rows) {
    const name = String(row.tujuan || "Umum");
    groups.set(name, [...(groups.get(name) ?? []), row]);
  }

  const groupList = [...groups.entries()];
  const paged = usePaged(groupList, 10, [status, customer, start, end]);
  const belum = rows.filter((inv) => inv.status_bayar === "Bon");
  const piutangAll = belum.reduce((sum, inv) => sum + Number(inv.total), 0);
  const lunasAll = rows.filter((inv) => inv.status_bayar === "Lunas").reduce((sum, inv) => sum + Number(inv.total), 0);
  const pelangganBerutang = new Set(belum.map((inv) => String(inv.tujuan || "Umum"))).size;

  function hariLalu(value: unknown) {
    const t = new Date(String(value)).getTime();
    if (Number.isNaN(t)) return "";
    const d = Math.floor((Date.now() - t) / 86400000);
    return d <= 0 ? "hari ini" : `${d} hari lalu`;
  }

  function cetak(nomor: string) {
    void getInvoice({ data: { nomor } }).then((res) => {
      if (!res) return toast.error("Nota tidak ditemukan");
      printStoredNota(res.invoice as Record<string, unknown>, res.lines as Array<Record<string, unknown>>);
    }).catch((error: Error) => toast.error(error.message));
  }

  const statusTabs: Array<[string, string]> = [["Bon", "Belum Lunas"], ["Lunas", "Sudah Lunas"], ["Semua", "Semua"]];

  const comments = useComments("nota", rows.map((inv) => String(inv.nomor)));

  return (
    <div className="space-y-4">
      <DraftList
        drafts={drafts}
        label={(id) => `Edit bon ${id}`}
        onOpen={(id) => void bukaEdit(id)}
        onDiscard={async (id) => { if (await confirmDialog(`Buang draf edit bon ${id}? Perubahan yang belum disimpan akan hilang.`, { title: "Buang draf?", danger: true, confirmText: "Buang draf" })) editD.discard(id); }}
      />
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="sr-only text-lg font-extrabold">Bon / Piutang Pelanggan</h2>
            <p className="mt-1 max-w-xl text-xs text-muted">Nota yang belum dibayar. Tekan <b>Lunasi</b> saat pelanggan membayar, uangnya otomatis tercatat sebagai kas masuk.</p>
          </div>
          <ExpandGroup align="end" className="self-start"><ExpandButton label="Cetak Laporan" icon={<Printer />} onClick={() => {
            void listBon({ data: { status, customer, start, end } }).then((data) => {
              try { printDebtReport(data as Array<Record<string, unknown>>, start, end, status); }
              catch (error) { toast.error(error instanceof Error ? error.message : "Gagal mencetak"); }
            });
          }} /></ExpandGroup>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-red-200 bg-red-50 p-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-red-700">Sisa Piutang</p>
            <p className="num text-xl font-black text-danger">{rupiah(piutangAll)}</p>
            <p className="text-[11px] text-red-700/80">{belum.length} nota · {pelangganBerutang} pelanggan</p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">Sudah Dilunasi</p>
            <p className="num text-xl font-black text-emerald-700">{rupiah(lunasAll)}</p>
            <p className="text-[11px] text-emerald-700/80">{rows.length - belum.length} nota</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Total Bon</p>
            <p className="num text-xl font-black">{rupiah(piutangAll + lunasAll)}</p>
            <p className="text-[11px] text-muted">{rows.length} nota pada filter ini</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {statusTabs.map(([value, label]) => (
              <button key={value} type="button" onClick={() => setStatus(value)} className={`h-9 rounded-lg px-3 text-xs font-bold transition ${status === value ? "bg-white text-accent shadow-sm" : "text-slate-600"}`}>{label}</button>
            ))}
          </div>
          <SearchInput onClear={() => { setCustomer(""); }} wrapClassName="max-w-xs" className={`${inputClass}`} placeholder="Cari nama pelanggan" value={customer} onChange={(e) => setCustomer(e.target.value)} />
          <ExpandGroup align="end"><ExpandButton label="Reset" icon={<RotateCcw />} onClick={() => { setStatus("Bon"); setCustomer(""); setStart(""); setEnd(""); }} /></ExpandGroup>
        </div>
        <details className="mt-3 text-sm" open={Boolean(start || end)}>
          <summary className="cursor-pointer text-xs font-bold text-accent">Filter tanggal bon</summary>
          <div className="mt-2"><PeriodPicker start={start} end={end} onChange={(nextStart, nextEnd) => { setStart(nextStart); setEnd(nextEnd); }} /></div>
        </details>
      </Panel>
      {paged.slice.map(([name, invoices]) => {
        const piutang = invoices.filter((inv) => inv.status_bayar === "Bon").reduce((sum, inv) => sum + Number(inv.total), 0);
        const jmlBelum = invoices.filter((inv) => inv.status_bayar === "Bon").length;
        return (
          <Panel key={name}>
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
              <div>
                <h3 className="text-base font-extrabold uppercase">{name}</h3>
                <p className="text-xs text-muted">{invoices.length} nota{jmlBelum ? ` · ${jmlBelum} belum lunas` : " · semua lunas"}</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Total belum dibayar</p>
                <p className={`num text-xl font-black ${piutang > 0 ? "text-danger" : "text-emerald-700"}`}>{rupiah(piutang)}</p>
              </div>
            </div>
            <ul className="mt-3 space-y-3">
              {invoices.map((inv) => {
                const nomor = String(inv.nomor);
                const manual = String(inv.source) === "Manual";
                const lunas = inv.status_bayar === "Lunas";
                const items = (Array.isArray(inv.items) ? inv.items : []) as Array<{ nama: string; qty: number; satuan: string; harga: number }>;
                return (
                  <li key={nomor} {...comments.row(nomor, `Nota ${nomor} · ${String(inv.tujuan || "Umum")}`)} className={`rounded-xl border border-l-4 p-3 ${lunas ? "border-emerald-200 border-l-emerald-500 bg-emerald-50/40" : "border-red-200 border-l-red-500 bg-white"}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-sm font-extrabold">{nomor}</span>
                          <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${lunas ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"}`}>{lunas ? "Lunas" : "Belum lunas"}</span>
                          <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${manual ? "bg-amber-100 text-amber-800" : "bg-blue-100 text-blue-800"}`}>{manual ? "Dibuat Admin" : "Dibuat Kasir"}</span>
                          <CommentButton kind="nota" refId={nomor} label={`Nota ${nomor} · ${String(inv.tujuan || "Umum")}`} mark={comments.marks[nomor]} />
                        </div>
                        <p className="mt-1 text-xs text-muted">
                          {manual ? "Admin" : "Kasir"}: <b className="text-slate-700">{String(inv.kasir || "-")}</b> · {when(String(inv.tanggal))}
                          {!lunas ? <span className="font-semibold text-red-700"> · {hariLalu(inv.tanggal)}</span> : null}
                        </p>
                        {lunas && inv.tanggal_lunas ? <p className="text-xs font-semibold text-emerald-700">Dilunasi {when(String(inv.tanggal_lunas))}</p> : null}
                      </div>
                      <div className="text-right">
                        <p className={`num text-lg font-black ${lunas ? "text-emerald-700" : "text-danger"}`}>{rupiah(Number(inv.total))}</p>
                        {!lunas && Number(inv.total) <= 0 ? <p className="text-[11px] font-bold text-amber-700">Harga belum diisi</p> : null}
                      </div>
                    </div>
                    {items.length ? (
                      <ul className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                        {items.map((item, i) => (
                          <li key={i} className="flex justify-between gap-3 py-0.5">
                            <span className="min-w-0 truncate">{item.nama} <span className="text-muted">× {item.qty} {item.satuan}</span></span>
                            <span className="num shrink-0 text-slate-700">{Number(item.harga) > 0 ? rupiah(Number(item.harga) * Number(item.qty)) : "-"}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      <ExpandGroup align="end">
                      <ExpandButton label="Cetak Nota" icon={<Printer />} onClick={() => cetak(nomor)} />
                      {canEdit && !lunas ? (
                        <>
                          <ExpandButton label="Edit" icon={<Pencil />} onClick={() => void bukaEdit(nomor)} />
                          <ExpandButton variant="primary" label="Lunasi" icon={<CheckCircle2 />} onClick={async () => {
                            if (Number(inv.total) <= 0) return toast.error("Harga bon masih Rp 0. Klik Edit dulu untuk mengisi harga.");
                            if (!(await confirmDialog(`Lunasi ${nomor} atas nama ${name} sebesar ${rupiah(Number(inv.total))}?`, { title: "Lunasi bon?", confirmText: "Lunasi" }))) return;
                            void payoffBon({ data: { nomor } })
                              .then((res) => { toast.success(`Bon ${nomor} berhasil dilunasi`, { description: `${name} · kas masuk ${rupiah(Number((res as { total: number }).total))}` }); load(); })
                              .catch((error: Error) => toast.error(error.message));
                          }} />
                        </>
                      ) : null}
                      {canEdit ? (
                        <ExpandButton variant="danger" label="Hapus" icon={<Trash2 />} onClick={async () => {
                          const warn = lunas
                            ? `Hapus ${nomor} (${name})? Bon ini sudah lunas, catatan kas pelunasannya juga ikut dihapus. Stok barang dikembalikan.`
                            : `Hapus ${nomor} (${name})? Stok barang dikembalikan.`;
                          if (!(await confirmDialog(warn, { title: "Hapus bon?", danger: true }))) return;
                          void removeInvoice({ data: { nomor } })
                            .then(() => { removePersisted(`bon:draft:${nomor}`); toast.success(`Bon ${nomor} berhasil dihapus`, { description: "Stok barang dikembalikan." }); load(); })
                            .catch((error: Error) => toast.error(error.message));
                        }} />
                      ) : null}
                      </ExpandGroup>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Panel>
        );
      })}
      {groupList.length > 0 ? <PageBar page={paged.page} total={paged.total} perPage={paged.perPage} unit="pelanggan" onPage={paged.setPage} /> : null}
      {rows.length === 0 ? <Panel><p className="py-6 text-center text-sm text-muted">{status === "Bon" ? "Tidak ada bon yang belum lunas. 🎉" : "Tidak ada data bon sesuai filter."}</p></Panel> : null}
      {edit ? (() => {
        const subtotal = editorSubtotal(edit.rows, edit.adds);
        const total = Math.max(0, subtotal - (edit.manual ? 0 : digits(edit.diskon)));
        return (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-ink/40 p-4">
          <form className="flex max-h-[96dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-panel" onSubmit={(event) => {
            event.preventDefault();
            if (edit.rows.every((row) => row.removed) && edit.adds.length === 0) return toast.error("Bon tidak boleh kosong. Pakai tombol Hapus di daftar bon untuk membatalkan bon.");
            const { lines, add } = editorPayload(edit.rows, edit.adds);
            const save = edit.manual
              ? editManual({ data: { nomor: edit.nomor, tanggal: fromDateTimeInput(edit.tanggal), tujuan: edit.tujuan, keterangan: edit.keterangan, lines, add } })
              : editSale({ data: { nomor: edit.nomor, tanggal: fromDateTimeInput(edit.tanggal), tujuan: edit.tujuan, diskon: digits(edit.diskon), lines, add } });
            void save.then(() => { toast.success(`Bon ${edit.nomor} berhasil diubah`, { description: "Cetak ulang nota untuk kertas yang baru." }); editD.done(); setEditing(""); load(); }).catch((error: Error) => toast.error(error.message));
          }}>
            <BingkaiKepala judul={`Edit Bon ${edit.nomor}`} onClose={() => void closeEdit()} />
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <DraftBar className="mt-2" restoredAt={editD.meta?.at} savedAt={editD.savedAt} warning={editD.meta?.stale ? "Bon ini sudah berubah di server sejak draf dibuat. Periksa ulang jumlah dan harga sebelum menyimpan." : undefined} onDiscard={() => void bukaEdit(edit.nomor, true)} />
            <p className="mt-1 text-xs text-muted">Ubah nama pelanggan, jumlah, satuan, harga{edit.manual ? "" : ", diskon"}, hapus barang, {edit.manual ? "ganti barang, " : ""}atau tambah barang. Stok dan piutang ikut berubah. Setelah simpan, cetak bon lagi.</p>
            <label className="mt-3 block text-sm">Tanggal & jam bon
              <input type="datetime-local" className={`${inputClass} mt-1`} value={edit.tanggal ?? ""} max={toDateTimeInput(new Date().toISOString())} onChange={(e) => setEdit({ ...edit, tanggal: e.target.value })} />
            </label>
            <div className="mt-3 text-sm">
              <label htmlFor="bon-tujuan">Nama pelanggan</label>
              <div className="mt-1"><PartnerPicker id="bon-tujuan" partners={partners} tipe="Pelanggan" value={edit.tujuan} onChange={(tujuan) => setEdit({ ...edit, tujuan })} placeholder="Ketik atau pilih pelanggan" /></div>
            </div>
            <ItemEditor lega rows={edit.rows} adds={edit.adds} onRows={(rows) => setEdit({ ...edit, rows })} onAdds={(adds) => setEdit({ ...edit, adds })} withSwap={edit.manual} lockKeluar />
            {edit.manual ? null : (
              <label className="mt-3 block text-sm">Diskon
                <input className={`${inputClass} num mt-1`} value={edit.diskon} onChange={(e) => setEdit({ ...edit, diskon: grouped(digits(e.target.value)) })} />
              </label>
            )}
            <p className="num mt-3 rounded-xl bg-[#0b2a66] px-4 py-3 text-right text-lg font-extrabold text-white">Total: {rupiah(total)}</p>
            </div>
            <BingkaiKaki ramping>
              <span className="flex-1" />
              <button type="button" className="h-11 px-3" onClick={() => void closeEdit()}>Batal</button>
              <PrimaryButton type="submit">Simpan</PrimaryButton>
            </BingkaiKaki>
          </form>
        </div>
        );
      })() : null}
    </div>
  );
}
