import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { FilePlus2, ListPlus, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { confirmDialog } from "@/lib/confirm";
import { usePersistedState } from "@/lib/persist";
import { NumberPager } from "@/components/shop/page-ui";
import { PenjualanTabs } from "@/components/shop/penjualan-tabs";
import { PeriodPicker } from "@/components/shop/period";
import { SearchInput } from "@/components/shop/search-input";
import { inputClass, Panel } from "@/components/shop/shell";
import { AmbilTransaksi, FakturEditor } from "@/components/shop/faktur-editor";
import { TransaksiForm } from "./manual";
import { getInvoice, listInvoices, listPartners, rekeningFaktur, hapusFaktur } from "@/lib/shop/api";
import { rupiah, when } from "@/lib/shop/format";
import { lihatDulu, printSalesInvoice, printSuratJalan } from "@/lib/shop/print";

export const Route = createFileRoute("/_shop/penjualan")({ component: PenjualanPage });

type Nota = Record<string, unknown>;

function PenjualanPage() {
  const me = Route.useRouteContext().me;
  const [q, setQ] = useState("");
  const [source, setSource] = useState("Manual");
  const [status, setStatus] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [page, setPage] = useState(1);
  const [buat, setBuat] = useState(false);
  const [versi, setVersi] = useState(0);
  const [data, setData] = useState<{ total: number; perPage: number; items: Nota[] } | null>(null);

  useEffect(() => {
    if (me.role !== "Admin") return;
    let batal = false;
    setData(null);
    const timer = setTimeout(() => {
      void listInvoices({ data: { q, source, status, start, end, page, jenis: "KELUAR", ...(source === "Manual" ? { faktur: "ya" } : {}) } })
        .then((res) => { if (!batal) setData(res as { total: number; perPage: number; items: Nota[] }); })
        .catch((error: Error) => toast.error(error.message));
    }, 300);
    return () => { batal = true; clearTimeout(timer); };
  }, [me.role, q, source, status, start, end, page, versi]);

  const navigate = useNavigate();
  const [ambil, setAmbil] = useState(false);
  const [edit, setEdit] = useState<{ nomor: string; baru: boolean } | null>(null);
  const [banks, setBanks] = useState<Awaited<ReturnType<typeof rekeningFaktur>>>([]);
  // "" = rekening pertama, "0" = jangan dicetak.
  const [bankId, setBankId] = usePersistedState("faktur:bank", "");

  useEffect(() => {
    if (me.role === "Admin") void rekeningFaktur().then(setBanks).catch(() => toast.error("Data rekening gagal dimuat"));
  }, [me.role]);

  async function suratJalan(nomor: string) {
    try {
      const res = await getInvoice({ data: { nomor } });
      if (res) printSuratJalan(res.invoice as Nota, res.lines as Nota[]);
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  async function hapus(nomor: string, dariTransaksi: boolean) {
    const pesan = dariTransaksi
      ? `Hapus faktur ${nomor}? Nota di Transaksi Manual tetap ada dan stok tidak berubah.`
      : `Hapus faktur ${nomor}? Notanya ikut terhapus dari Riwayat Transaksi dan stok barang dikembalikan.`;
    if (!(await confirmDialog(pesan, { title: "Hapus faktur?", danger: true }))) return;
    try {
      const res = await hapusFaktur({ data: { nomor } });
      toast.success(res.notaTetap ? `Faktur ${nomor} dihapus, nota transaksi tetap ada` : `Faktur ${nomor} dihapus, stok sudah kembali`);
      setPage(1);
      setVersi((v) => v + 1);
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  async function cetak(nomor: string) {
    try {
      const res = await getInvoice({ data: { nomor } });
      if (!res) return toast.error("Nota tidak ditemukan");
      const invoice = res.invoice as Nota;
      const nama = String(invoice.tujuan || "").trim().toLowerCase();
      // Alamat pelanggan hanya pelengkap: kalau gagal diambil, faktur tetap dicetak.
      const partners = await listPartners().catch(() => []);
      const buyer = partners.find((p) => p.tipe === "Pelanggan" && p.nama.trim().toLowerCase() === nama);
      // Diambil ulang saat mencetak supaya rekening tidak tertinggal kalau daftar di layar belum termuat.
      const daftar = await rekeningFaktur();
      const bank = bankId === "0" ? undefined : (daftar.find((b) => String(b.id) === bankId) ?? daftar[0]);
      lihatDulu(() => printSalesInvoice(invoice, res.lines as Nota[], buyer, bank));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal menampilkan faktur");
    }
  }

  if (me.role !== "Admin") return <Panel><p>Halaman ini untuk Admin.</p></Panel>;
  return (
    <div className="space-y-4">
      <PenjualanTabs active="faktur" />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold">Faktur Penjualan</h2>
          <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setAmbil(true)} className="flex h-11 items-center gap-2 rounded-lg border border-line bg-white px-4 text-sm font-bold">
            <ListPlus className="size-4" /> Ambil dari Transaksi
          </button>
          <button type="button" onClick={() => setBuat(true)} className="flex h-11 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-bold text-white">
            <FilePlus2 className="size-4" /> Buat Faktur
          </button>
          </div>
        </div>
        <p className="mt-1 text-xs text-muted">Buat Faktur untuk penjualan baru. Ambil dari Transaksi untuk nota yang stoknya sudah keluar lewat Transaksi Manual.</p>
        <div className="mt-3 grid gap-2 md:grid-cols-[1fr_200px_160px]">
          <SearchInput className={inputClass} placeholder="Cari nomor, pelanggan, barang" value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} onClear={() => { setPage(1); setQ(""); }} />
          <select className={inputClass} value={source} onChange={(e) => { setPage(1); setSource(e.target.value); }}>
            <option value="Manual">Faktur Penjualan</option>
            <option value="Kasir">Penjualan Kasir</option>
          </select>
          <select className={inputClass} value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
            <option value="">Semua status</option>
            <option value="Lunas">LUNAS</option>
            <option value="Bon">BON</option>
          </select>
        </div>
        <label className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
          Rekening di faktur Bon
          <select className="h-11 rounded-lg border border-line bg-white px-2 text-sm font-bold text-slate-800" value={banks.some((b) => String(b.id) === bankId) || bankId === "0" ? bankId : String(banks[0]?.id ?? "0")} onChange={(e) => setBankId(e.target.value)}>
            {banks.map((b) => <option key={b.id} value={String(b.id)}>{b.nama} · {b.rekening}</option>)}
            <option value="0">Tidak dicetak</option>
          </select>
        </label>
        <div className="mt-3">
          <PeriodPicker start={start} end={end} onChange={(a, b) => { setPage(1); setStart(a); setEnd(b); }} />
        </div>
      </Panel>
      {buat ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-panel">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4">
            <h3 className="text-xl font-extrabold">Faktur Penjualan Baru</h3>
            <button type="button" className="h-11 rounded-lg border border-line bg-white px-4 text-sm font-bold" onClick={() => setBuat(false)}>Tutup</button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
            <TransaksiForm me={me} faktur onSaved={(nomor) => { setBuat(false); setSource("Manual"); setStatus(""); setStart(""); setEnd(""); setQ(""); setPage(1); setVersi((v) => v + 1); void cetak(nomor); }} />
          </div>
        </div>
      ) : null}
      {ambil ? <AmbilTransaksi onClose={() => setAmbil(false)} onPilih={(nomor) => { setAmbil(false); setEdit({ nomor, baru: true }); }} /> : null}
      {edit ? <FakturEditor nomor={edit.nomor} baru={edit.baru} onClose={() => setEdit(null)} onSaved={() => { const { nomor, baru } = edit; setEdit(null); setVersi((v) => v + 1); if (baru) void cetak(nomor); }} /> : null}
      <Panel className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-slate-50 text-[11px] tracking-wide text-muted uppercase">
            <tr><th className="px-3 py-2">Nomor</th><th>Tanggal</th><th>Pelanggan</th><th>Status</th><th className="text-right">Total</th><th className="px-3 text-right">Aksi</th></tr>
          </thead>
          <tbody>
            {data?.items.map((row) => (
              <tr key={String(row.id)} className="border-t border-line">
                <td className="px-3 py-3 font-mono text-xs font-bold">{String(row.nomor)}</td>
                <td className="whitespace-nowrap">{when(String(row.tanggal))}</td>
                <td className="font-semibold">{String(row.tujuan || "Umum")}</td>
                <td className="text-xs font-bold">{String(row.status_bayar) === "Bon" ? "BON" : "LUNAS"}
                  {String(row.status_bayar) === "Bon" && row.jatuh_tempo ? (() => { const tempo = new Date(String(row.jatuh_tempo)).toLocaleDateString("en-CA", { timeZone: "Asia/Makassar" }); const lewat = tempo < new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Makassar" }); return <span className={`block ${lewat ? "text-red-600" : "text-muted"}`}>{lewat ? "Lewat tempo" : "Tempo"} {tempo}</span>; })() : null}
                </td>
                <td className="num text-right font-bold">{rupiah(Number(row.total))}</td>
                <td className="px-3 py-2"><div className="flex items-center justify-end gap-1">
                  <button type="button" className="inline-flex h-10 whitespace-nowrap items-center gap-2 rounded-lg border border-line bg-white px-3 text-xs font-bold" onClick={() => void cetak(String(row.nomor))}>
                    <Printer className="size-4" /> Lihat Faktur
                  </button>
                  <button type="button" className="h-10 rounded-lg border border-line bg-white px-3 text-xs font-bold" onClick={() => void suratJalan(String(row.nomor))}>Surat Jalan</button>
                  {row.ppn_mode ? <>
                    <button type="button" className="h-10 rounded-lg border border-line bg-white px-3 text-xs font-bold" onClick={() => setEdit({ nomor: String(row.nomor), baru: false })}>Ubah</button>
                    <button type="button" className="h-10 rounded-lg border border-line bg-white px-3 text-xs font-bold" onClick={() => void navigate({ to: "/retur-penjualan", search: { faktur: String(row.nomor) } })}>Retur</button>
                    <button type="button" className="h-10 rounded-lg border border-red-200 bg-white px-3 text-xs font-bold text-red-700" onClick={() => void hapus(String(row.nomor), Boolean(row.dari_transaksi))}>Hapus</button>
                  </> : null}
                </div></td>
              </tr>
            ))}
            {!data || data.items.length === 0 ? (
              <tr><td colSpan={6} className="py-6 text-center text-muted">{data ? "Belum ada faktur." : "Memuat..."}</td></tr>
            ) : null}
          </tbody>
        </table>
        {data ? <NumberPager page={page} total={data.total} perPage={data.perPage} onPage={setPage} unit="Faktur" /> : null}
      </Panel>
    </div>
  );
}
