import { createFileRoute } from "@tanstack/react-router";
import { Plus, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { NumberPager } from "@/components/shop/page-ui";
import { PartnerPicker } from "@/components/shop/partner-picker";
import { PenjualanTabs } from "@/components/shop/penjualan-tabs";
import { PeriodPicker } from "@/components/shop/period";
import { SearchInput } from "@/components/shop/search-input";
import { inputClass, Panel, PrimaryButton } from "@/components/shop/shell";
import { getInvoice, listInvoices, listPartners, listReturFaktur, returFaktur } from "@/lib/shop/api";
import { rupiah, when } from "@/lib/shop/format";
import { printReturFaktur } from "@/lib/shop/print";
import type { Partner } from "@/lib/shop/types";

export const Route = createFileRoute("/_shop/retur-penjualan")({
  component: ReturPenjualanPage,
  // ?faktur=NOMOR: dibuka dari tombol Retur di daftar Faktur Penjualan.
  validateSearch: (search: Record<string, unknown>): { faktur?: string } => ({ faktur: search.faktur ? String(search.faktur) : undefined }),
});

type Nota = Record<string, unknown>;
type Pilihan = { nomor: string; tujuan: string; lines: Nota[] };

function ReturPenjualanPage() {
  const me = Route.useRouteContext().me;
  const { faktur } = Route.useSearch();
  const [q, setQ] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [page, setPage] = useState(1);
  const [versi, setVersi] = useState(0);
  const [data, setData] = useState<Awaited<ReturnType<typeof listReturFaktur>> | null>(null);
  const [open, setOpen] = useState(false);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [pelanggan, setPelanggan] = useState("");
  const [fakturQ, setFakturQ] = useState("");
  const [fakturs, setFakturs] = useState<Nota[]>([]);
  const [pilih, setPilih] = useState<Pilihan | null>(null);
  const [qty, setQty] = useState<Record<number, number>>({});
  const [alasan, setAlasan] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (me.role !== "Admin") return;
    let batal = false;
    const timer = setTimeout(() => {
      void listReturFaktur({ data: { q, start, end, page } })
        .then((res) => { if (!batal) setData(res); })
        .catch((error: Error) => toast.error(error.message));
    }, 300);
    return () => { batal = true; clearTimeout(timer); };
  }, [me.role, q, start, end, page, versi]);

  useEffect(() => {
    if (me.role === "Admin") void listPartners().then(setPartners).catch(() => setPartners([]));
  }, [me.role]);

  useEffect(() => {
    if (!open || pilih) return;
    let batal = false;
    const timer = setTimeout(() => {
      void listInvoices({ data: { q: fakturQ, tujuan: pelanggan.trim(), source: "Manual", status: "", start: "", end: "", page: 1, faktur: "ya" } })
        .then((res) => { if (!batal) setFakturs((res as { items: Nota[] }).items); })
        .catch((error: Error) => toast.error(error.message));
    }, 300);
    return () => { batal = true; clearTimeout(timer); };
  }, [open, pilih, pelanggan, fakturQ, versi]);

  async function bukaFaktur(nomor: string) {
    try {
      const res = await getInvoice({ data: { nomor } });
      if (!res) return toast.error("Faktur tidak ditemukan");
      setPilih({ nomor, tujuan: String((res.invoice as Nota).tujuan), lines: res.lines as Nota[] });
      setQty({});
      setAlasan("");
      setOpen(true);
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  useEffect(() => {
    if (faktur && me.role === "Admin") void bukaFaktur(faktur);
  }, [faktur]);

  async function simpan() {
    if (!pilih || busy) return;
    setBusy(true);
    try {
      const res = await returFaktur({ data: { nomor: pilih.nomor, alasan, items: Object.entries(qty).filter(([, n]) => n > 0).map(([id, n]) => ({ id: Number(id), qty: n })) } });
      toast.success("Retur tersimpan, stok sudah kembali");
      setPilih(null);
      setOpen(false);
      setVersi((v) => v + 1);
      printReturFaktur(pilih.nomor, pilih.tujuan, alasan, res.items);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (me.role !== "Admin") return <Panel><p>Halaman ini untuk Admin.</p></Panel>;

  return (
    <div className="space-y-4">
      <PenjualanTabs active="retur" />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold">Retur Penjualan</h2>
            <p className="mt-1 text-xs text-muted">Barang dikembalikan pelanggan dan dicatat terhadap faktur penjualannya. Stok bertambah, total faktur berkurang.</p>
          </div>
          <button type="button" onClick={() => { setPilih(null); setPelanggan(""); setFakturQ(""); setOpen(true); }} className="flex h-11 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-bold text-white">
            <Plus className="size-4" /> Retur Baru
          </button>
        </div>
        <SearchInput wrapClassName="mt-3" className={inputClass} placeholder="Cari no. faktur, pelanggan, barang, atau alasan" value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} onClear={() => { setPage(1); setQ(""); }} />
        <div className="mt-3"><PeriodPicker start={start} end={end} onChange={(a, b) => { setPage(1); setStart(a); setEnd(b); }} /></div>
      </Panel>

      {open ? (
        <Panel>
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-extrabold">{pilih ? `Retur faktur ${pilih.nomor} · ${pilih.tujuan}` : "Pilih pelanggan, lalu fakturnya"}</h3>
            <button type="button" className="h-11 px-3 text-sm" onClick={() => { setOpen(false); setPilih(null); }}>Batal</button>
          </div>
          {!pilih ? (
            <>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <PartnerPicker partners={partners} tipe="Pelanggan" value={pelanggan} onChange={setPelanggan} placeholder="Semua pelanggan" />
                <SearchInput className={inputClass} placeholder="Cari nomor faktur atau barang" value={fakturQ} onChange={(e) => setFakturQ(e.target.value)} onClear={() => setFakturQ("")} />
              </div>
              {fakturs.map((row) => (
                <button type="button" key={String(row.nomor)} className="flex w-full items-center justify-between gap-3 border-t border-line py-2 text-left text-sm" onClick={() => void bukaFaktur(String(row.nomor))}>
                  <span><b className="font-mono text-xs">{String(row.nomor)}</b> · {String(row.tujuan)}<span className="block text-xs text-muted">{when(String(row.tanggal))}</span></span>
                  <b className="num">{rupiah(Number(row.total))}</b>
                </button>
              ))}
              {fakturs.length === 0 ? <p className="py-4 text-center text-sm text-muted">Tidak ada faktur.</p> : null}
            </>
          ) : (
            <>
              {pilih.lines.map((l) => (
                <label key={String(l.id)} className="mt-2 flex items-center justify-between gap-3 text-sm">
                  <span>{String(l.custom_item || l.product_nama || "Barang")} (terjual {String(l.jumlah)} {String(l.satuan)})</span>
                  <input type="number" min={0} max={Number(l.jumlah)} className="h-11 w-24 rounded-lg border border-line px-2 text-center" placeholder="0" value={qty[Number(l.id)] || ""} onChange={(e) => setQty({ ...qty, [Number(l.id)]: Math.min(Number(l.jumlah), Math.max(0, Math.floor(Number(e.target.value)))) })} />
                </label>
              ))}
              <input className={`${inputClass} mt-3`} placeholder="Alasan retur" value={alasan} onChange={(e) => setAlasan(e.target.value)} />
              <p className="mt-2 text-xs text-muted">Kalau faktur sudah dibayar, kembalikan uangnya ke pelanggan secara terpisah.</p>
              <PrimaryButton className="mt-3" disabled={busy || !Object.values(qty).some((n) => n > 0)} onClick={() => void simpan()}>{busy ? "Menyimpan..." : "Simpan Retur"}</PrimaryButton>
            </>
          )}
        </Panel>
      ) : null}

      <Panel className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-slate-50 text-[11px] tracking-wide text-muted uppercase">
            <tr><th className="px-3 py-2">Tanggal</th><th>Pelanggan</th><th>Faktur Asal</th><th>Barang</th><th className="text-right">Nilai</th><th className="px-3 text-right">Aksi</th></tr>
          </thead>
          <tbody>
            {data?.items.map((row) => (
              <tr key={row.id} className="border-t border-line align-top">
                <td className="px-3 py-3 whitespace-nowrap">{when(String(row.tanggal))}</td>
                <td className="py-3 font-semibold">{row.tujuan || "-"}</td>
                <td className="py-3 font-mono text-xs font-bold">{row.nomor}</td>
                <td className="py-3">{row.items.map((item, i) => <p key={i}>{item.qty} {item.satuan} × {item.nama}</p>)}{row.alasan ? <p className="text-xs text-muted">{row.alasan}</p> : null}</td>
                <td className="num py-3 text-right font-bold">{rupiah(Number(row.nilai))}</td>
                <td className="px-3 py-2 text-right">
                  <button type="button" className="inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-white px-3 text-xs font-bold" onClick={() => printReturFaktur(row.nomor, row.tujuan || "", row.alasan, row.items, row.tanggal)}>
                    <Printer className="size-4" /> Cetak
                  </button>
                </td>
              </tr>
            ))}
            {!data?.items.length ? <tr><td colSpan={6} className="py-6 text-center text-muted">{data ? "Belum ada retur penjualan." : "Memuat..."}</td></tr> : null}
          </tbody>
        </table>
        {data ? <NumberPager page={page} total={data.total} perPage={data.perPage} onPage={setPage} unit="Retur" /> : null}
      </Panel>
    </div>
  );
}
