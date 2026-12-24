import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeft, FilePlus2, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { usePersistedState } from "@/lib/persist";
import { NumberPager } from "@/components/shop/page-ui";
import { PenjualanTabs } from "@/components/shop/penjualan-tabs";
import { PeriodPicker } from "@/components/shop/period";
import { SearchInput } from "@/components/shop/search-input";
import { inputClass, Panel } from "@/components/shop/shell";
import { TransaksiForm } from "./manual";
import { getInvoice, listInvoices, listPartners, rekeningFaktur, returFaktur } from "@/lib/shop/api";
import { rupiah, when } from "@/lib/shop/format";
import { printReturFaktur, printSalesInvoice, printSuratJalan } from "@/lib/shop/print";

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
      void listInvoices({ data: { q, source, status, start, end, page, jenis: "KELUAR" } })
        .then((res) => { if (!batal) setData(res as { total: number; perPage: number; items: Nota[] }); })
        .catch((error: Error) => toast.error(error.message));
    }, 300);
    return () => { batal = true; clearTimeout(timer); };
  }, [me.role, q, source, status, start, end, page, versi]);

  const [retur, setRetur] = useState<{ nomor: string; tujuan: string; lines: Nota[]; qty: Record<number, number>; alasan: string } | null>(null);
  const [kirim, setKirim] = useState(false);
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

  async function bukaRetur(nomor: string) {
    try {
      const res = await getInvoice({ data: { nomor } });
      if (res) setRetur({ nomor, tujuan: String((res.invoice as Nota).tujuan), lines: res.lines as Nota[], qty: {}, alasan: "" });
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  async function simpanRetur() {
    if (!retur || kirim) return;
    setKirim(true);
    try {
      const res = await returFaktur({ data: { nomor: retur.nomor, alasan: retur.alasan, items: Object.entries(retur.qty).map(([id, qty]) => ({ id: Number(id), qty })) } });
      toast.success("Retur tersimpan, stok sudah kembali");
      printReturFaktur(retur.nomor, retur.tujuan, retur.alasan, res.items);
      setRetur(null);
      setVersi((v) => v + 1);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setKirim(false);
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
      printSalesInvoice(invoice, res.lines as Nota[], buyer, bank);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal mencetak");
    }
  }

  if (me.role !== "Admin") return <Panel><p>Halaman ini untuk Admin.</p></Panel>;
  if (buat) {
    return (
      <div className="space-y-4">
        <button type="button" className="flex h-11 items-center gap-2 rounded-lg border border-line bg-white px-4 text-sm font-bold" onClick={() => setBuat(false)}>
          <ArrowLeft className="size-4" /> Kembali ke daftar faktur
        </button>
        <TransaksiForm me={me} faktur onSaved={(nomor) => { setBuat(false); setSource("Manual"); setStatus(""); setStart(""); setEnd(""); setQ(""); setPage(1); setVersi((v) => v + 1); void cetak(nomor); }} />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <PenjualanTabs active="faktur" />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold">Faktur Penjualan</h2>
          <button type="button" onClick={() => setBuat(true)} className="flex h-11 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-bold text-white">
            <FilePlus2 className="size-4" /> Buat Faktur
          </button>
        </div>
        <p className="mt-1 text-xs text-muted">Klik Buat Faktur untuk menjual ke pelanggan. Faktur bisa dicetak ulang dari daftar ini.</p>
        <div className="mt-3 grid gap-2 md:grid-cols-[1fr_200px_160px]">
          <SearchInput className={inputClass} placeholder="Cari nomor, pelanggan, barang" value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} onClear={() => { setPage(1); setQ(""); }} />
          <select className={inputClass} value={source} onChange={(e) => { setPage(1); setSource(e.target.value); }}>
            <option value="Manual">Faktur / Manual</option>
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
      {retur ? (
        <Panel>
          <h3 className="font-extrabold">Retur faktur {retur.nomor} · {retur.tujuan}</h3>
          {retur.lines.map((l) => (
            <label key={String(l.id)} className="mt-2 flex items-center justify-between gap-3 text-sm">
              <span>{String(l.custom_item || l.product_nama || "Barang")} (terjual {String(l.jumlah)} {String(l.satuan)})</span>
              <input type="number" min={0} max={Number(l.jumlah)} className="h-11 w-24 rounded-lg border border-line px-2 text-center" value={retur.qty[Number(l.id)] || ""} placeholder="0" onChange={(e) => setRetur({ ...retur, qty: { ...retur.qty, [Number(l.id)]: Math.min(Number(l.jumlah), Math.max(0, Math.floor(Number(e.target.value)))) } })} />
            </label>
          ))}
          <input className={`${inputClass} mt-3`} placeholder="Alasan retur" value={retur.alasan} onChange={(e) => setRetur({ ...retur, alasan: e.target.value })} />
          <p className="mt-2 text-xs text-muted">Jumlah, total, dan pajak di faktur ini akan dikurangi. Kalau sudah dibayar, kembalikan uangnya ke pelanggan secara terpisah.</p>
          <div className="mt-3 flex gap-2">
            <button type="button" disabled={kirim} className="h-11 rounded-lg bg-accent px-4 text-sm font-bold text-white" onClick={() => void simpanRetur()}>{kirim ? "Menyimpan..." : "Simpan Retur"}</button>
            <button type="button" className="h-11 rounded-lg border border-line bg-white px-4 text-sm font-bold" onClick={() => setRetur(null)}>Batal</button>
          </div>
        </Panel>
      ) : null}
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
                <td className="px-3 text-right">
                  <button type="button" className="inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-white px-3 text-xs font-bold" onClick={() => void cetak(String(row.nomor))}>
                    <Printer className="size-4" /> Cetak Faktur
                  </button>
                  <button type="button" className="ml-1 h-10 rounded-lg border border-line bg-white px-3 text-xs font-bold" onClick={() => void suratJalan(String(row.nomor))}>Surat Jalan</button>
                  {row.ppn_mode ? <button type="button" className="ml-1 h-10 rounded-lg border border-line bg-white px-3 text-xs font-bold" onClick={() => void bukaRetur(String(row.nomor))}>Retur</button> : null}
                </td>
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
