import { SearchInput } from "@/components/shop/search-input";
import { EmptyState, SkeletonBlock } from "@/components/shop/states";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Download, Printer, RotateCcw } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { MultiFilter } from "@/components/shop/multi-filter";
import { PageBar } from "@/components/shop/page-bar";
import { inputClass, Panel } from "@/components/shop/shell";
import { useClampPage, usePersistedPage, usePersistedState } from "@/lib/persist";
import { listBarangTidakLaku, type BarangTidakLaku } from "@/lib/shop/api";
import { grouped, rupiah } from "@/lib/shop/format";
import { printBarangTidakLaku } from "@/lib/shop/print";

export const Route = createFileRoute("/_shop/barang-tidak-laku")({ component: BarangTidakLakuPage });

const PER_PAGE = 25;
const PERIODE: { hari: number; label: string }[] = [
  { hari: 14, label: "2 minggu (14 hari)" },
  { hari: 30, label: "1 bulan (30 hari)" },
  { hari: 60, label: "2 bulan (60 hari)" },
  { hari: 90, label: "3 bulan (90 hari)" },
];
type Urut = "lama" | "stok_tinggi" | "stok_rendah" | "modal" | "nama";
const DAY = 86400000;
const URUTAN_LABEL: Record<Urut, string> = { lama: "Paling lama tidak laku", stok_tinggi: "Stok terbanyak", stok_rendah: "Stok tersedikit", modal: "Modal tertahan terbesar", nama: "Nama A-Z" };

const tgl = (iso: string) => (iso ? new Date(iso).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Makassar" }) : "");

/** Warna penanda: makin lama tidak ada transaksi, makin merah. */
function hariClass(hari: number | null, batas: number) {
  if (hari == null || hari >= batas * 2) return "bg-rose-50 text-rose-700";
  if (hari >= batas * 1.5) return "bg-orange-50 text-orange-700";
  return "bg-amber-50 text-amber-700";
}

function BarangTidakLakuPage() {
  const navigate = useNavigate();
  const [hari, setHari] = usePersistedState("tl:hari", 14);
  const [q, setQ] = usePersistedState("tl:q", "");
  const [urut, setUrut] = usePersistedState<Urut>("tl:urut", "lama");
  const [kategori, setKategori] = usePersistedState<string[]>("tl:kategori", []);
  const [merek, setMerek] = usePersistedState<string[]>("tl:merek", []);
  const [page, setPage, pageReady] = usePersistedPage("tl:page", [hari, q, urut, kategori, merek]);
  const [data, setData] = useState<{ hari: number; items: BarangTidakLaku[]; jumlah: number; modal: number; dataSejak: string; terpotong: boolean; categories?: string[]; mereks?: string[]; adaTanpaMerek?: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Cari diberi jeda singkat supaya tidak memanggil server di tiap ketikan.
  useEffect(() => {
    if (!pageReady) return;
    let alive = true;
    setLoading(true);
    const timer = setTimeout(() => {
      void listBarangTidakLaku({ data: { hari, q, urut, kategori, merek } })
        .then((res) => { if (alive) { setData(res); setError(""); } })
        .catch((err: Error) => { if (alive) setError(err.message || "Gagal memuat laporan."); })
        .finally(() => { if (alive) setLoading(false); });
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [pageReady, hari, q, urut, kategori, merek]);

  // Merek terpilih yang tidak ada lagi di hasil (mis. kategori atau kata cari berganti) dibuang dari pilihan.
  useEffect(() => {
    if (!data?.mereks) return;
    const ada = new Set(data.mereks.map((m) => m.toLowerCase()));
    if (data.adaTanpaMerek) ada.add("tanpa merek");
    const next = merek.filter((m) => ada.has(m.toLowerCase()));
    if (next.length !== merek.length) setMerek(next);
  }, [data?.mereks, data?.adaTanpaMerek]);

  // Urutan sudah dikerjakan server (lihat listBarangTidakLaku), jadi di sini tinggal dipakai.
  const sorted = useMemo(() => data?.items ?? [], [data]);

  useClampPage(page, setPage, data ? sorted.length : undefined, PER_PAGE);
  const current = Math.min(page, Math.max(1, Math.ceil(sorted.length / PER_PAGE)));
  const rows = sorted.slice((current - 1) * PER_PAGE, current * PER_PAGE);

  // Sistem dianggap "memantau" sejak transaksi pertama tercatat. Barang yang belum pernah bertransaksi dihitung diam sejak saat itu,
  // jadi daftar baru terisi setelah masa pantau genap sesuai periode yang dipilih.
  const mulai = data?.dataSejak ? new Date(data.dataSejak).getTime() : 0;
  const hariPantau = mulai ? Math.max(0, Math.floor((Date.now() - mulai) / DAY)) : 0;
  const sisaHari = mulai ? Math.max(0, hari - hariPantau) : 0;
  const tglSiap = mulai ? tgl(new Date(mulai + hari * DAY).toISOString()) : "";

  function lihatBarang(nama: string) {
    try { sessionStorage.setItem("mjs-find", nama); } catch { /* abaikan */ }
    void navigate({ to: "/barang" });
  }

  function exportCsv() {
    if (!sorted.length) return;
    const lines = [
      ["No", "Nama Barang", "Kode Pajak", "Part Number", "Part Number Alt", "Merek", "Kategori", "Stok", "Satuan", "Harga Beli", "Modal Tertahan", "Terakhir Terjual", "Terakhir Masuk", "Hari Tanpa Transaksi"],
      ...sorted.map((r, i) => [i + 1, r.nama, r.kodePajak, r.partNumber || r.kode, r.partNumbersAlt, r.merek, r.kategori, r.stok, r.satuan, r.hargaBeli, r.modal, tgl(r.terakhirKeluar), tgl(r.terakhirMasuk), r.hariDiam ?? "belum ada catatan"]),
    ];
    const csv = lines.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `barang-tidak-laku-${hari}-hari.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("File Excel (CSV) diunduh.");
  }

  function cetak() {
    if (!data) return;
    try {
      printBarangTidakLaku(sorted, {
        periode: PERIODE.find((d) => d.hari === hari)?.label ?? `${hari} hari`,
        urutan: URUTAN_LABEL[urut],
        dataSejak: data.dataSejak,
        jumlah: data.jumlah,
        modal: data.modal,
        terpotong: data.terpotong,
        q: q.trim(),
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal mencetak");
    }
  }

  return (
    <div className="space-y-4">
      <Panel>
        <h2 className="sr-only text-lg font-extrabold">Barang Tidak Laku</h2>
        <p className="text-xs text-muted">Barang yang stok tokonya masih ada, tetapi tidak ada transaksi sama sekali (terjual, masuk, atau dipindah dari gudang) selama periode yang dipilih. Ini penanda untuk dicek: barangnya memang sepi, atau stok di sistem tidak sesuai kenyataan.</p>
        <div className="mt-3 grid gap-2 md:grid-cols-4">
          <select className={inputClass} aria-label="Tidak ada transaksi selama" value={hari} onChange={(e) => setHari(Number(e.target.value))}>
            {PERIODE.map((d) => <option key={d.hari} value={d.hari}>Tanpa transaksi {d.label}</option>)}
          </select>
          <SearchInput onClear={() => { setQ(""); }} wrapClassName="md:col-span-2" className={`${inputClass}`} placeholder="Cari nama, part number, alt, kode pajak, merek, atau kategori" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className={inputClass} aria-label="Urutan" value={urut} onChange={(e) => setUrut(e.target.value as Urut)}>
            <option value="lama">Paling lama tidak laku</option>
            <option value="stok_tinggi">Stok terbanyak</option>
            <option value="stok_rendah">Stok tersedikit</option>
            <option value="modal">Modal tertahan terbesar</option>
            <option value="nama">Nama A-Z</option>
          </select>
        </div>
        <div className="mt-2 grid gap-2 md:grid-cols-2">
          <MultiFilter allLabel="Semua Kategori" noun="kategori" options={data?.categories ?? []} value={kategori} onChange={(next) => { setPage(1); setKategori(next); }} />
          <MultiFilter allLabel="Semua Merek" noun="merek" options={data?.mereks ?? []} extraOption={data?.adaTanpaMerek ? "Tanpa Merek" : undefined} value={merek} onChange={(next) => { setPage(1); setMerek(next); }} />
        </div>
        <ExpandGroup align="start" className="mt-2 self-start">
          <ExpandButton size="md" label="Reset" icon={<RotateCcw />} disabled={!(q.trim() || hari !== 14 || urut !== "lama" || kategori.length > 0 || merek.length > 0)} onClick={() => { setQ(""); setHari(14); setUrut("lama"); setKategori([]); setMerek([]); setPage(1); }} />
        </ExpandGroup>
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/70 bg-rose-50 p-4"><p className="text-xs font-semibold text-slate-600">Barang Tidak Laku</p><p className="num font-black text-rose-700">{data ? grouped(data.jumlah) : "-"}</p></div>
          <div className="rounded-2xl border border-slate-200/70 bg-amber-50 p-4"><p className="text-xs font-semibold text-slate-600">Modal Tertahan</p><p className="num font-black text-amber-700">{data ? rupiah(data.modal) : "-"}</p></div>
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Mulai dipantau sejak</p><p className="font-black">{data?.dataSejak ? tgl(data.dataSejak) : "-"}{data?.dataSejak ? <span className="ml-1 text-[11px] font-semibold text-muted">({hariPantau} hari)</span> : null}</p></div>
          <div className="flex items-center">
            <ExpandGroup align="start" className="self-start">
              <ExpandButton size="md" label="Unduh Excel (CSV)" icon={<Download />} onClick={exportCsv} disabled={!sorted.length} />
              <ExpandButton size="md" label="Cetak / Simpan PDF" icon={<Printer />} onClick={cetak} disabled={!sorted.length} />
            </ExpandGroup>
          </div>
        </div>
        {data && !data.dataSejak ? (
          <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">Belum ada transaksi tercatat di sistem, jadi belum ada yang bisa dinilai.</p>
        ) : null}
        {data && data.dataSejak && sisaHari > 0 ? (
          <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">Sistem baru memantau {hariPantau} hari (sejak {tgl(data.dataSejak)}). Barang yang belum pernah bertransaksi baru bisa dinilai tidak laku {hari} hari setelah itu, yaitu mulai {tglSiap} ({sisaHari} hari lagi). Sebelum tanggal itu, daftar hanya berisi barang yang pernah bertransaksi lalu berhenti.</p>
        ) : null}
        {data?.terpotong ? <p className="mt-2 text-xs font-semibold text-amber-800">Hanya 3.000 barang pertama yang ditampilkan. Persempit dengan pencarian.</p> : null}
      </Panel>

      <Panel>
        {error ? <p className="text-danger">{error}</p> : null}
        {loading && !data ? <SkeletonBlock rows={7} /> : null}
        {data && !error ? (
          sorted.length === 0 ? (
            <EmptyState title={q ? "Tidak ada barang yang cocok dengan pencarian ini." : (sisaHari > 0 ? `Belum ada barang yang bisa dinilai untuk periode ${hari} hari. Cek lagi mulai ${tglSiap}.` : `Tidak ada barang yang tanpa transaksi selama ${hari} hari. Semua barang berstok masih bergerak.`)} hint="Daftar ini terisi otomatis saat ada barang yang lama tidak bergerak." />
          ) : (
            <div className={loading ? "opacity-60 transition-opacity" : ""}>
              <div className="table-scroll">
                <table className="w-full min-w-[1000px] text-sm">
                  <thead className="text-left text-[11px] font-bold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-2 py-2">Barang</th>
                      <th className="px-2 py-2">Kategori</th>
                      <th className="px-2 py-2">Part Number</th>
                      <th className="px-2 py-2 text-right">Stok</th>
                      <th className="px-2 py-2 text-right">Modal Tertahan</th>
                      <th className="px-2 py-2">Terakhir Terjual</th>
                      <th className="px-2 py-2">Terakhir Masuk</th>
                      <th className="px-2 py-2 text-center">Tanpa Transaksi</th>
                      <th className="px-2 py-2"><span className="sr-only">Aksi</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="border-t border-line align-middle">
                        <td className="min-w-[220px] max-w-[320px] px-2 py-2.5">
                          <div className="font-semibold leading-snug text-slate-900">{r.nama}</div>
                          {r.merek || r.kodePajak ? (
                            <div className="mt-0.5 flex flex-wrap items-center gap-1">
                              {r.merek ? <span className="inline-block rounded bg-blue-100 px-1.5 py-px text-[11px] font-bold text-blue-800">{r.merek}</span> : null}
                              {r.kodePajak ? <span className="inline-block rounded bg-slate-200 px-1.5 py-px font-mono text-[11px] font-bold text-slate-800">[{r.kodePajak}]</span> : null}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-2 py-2.5 text-xs font-semibold text-slate-700">{r.kategori || "-"}</td>
                        <td className="min-w-[150px] px-2 py-2.5">
                          <div className="whitespace-nowrap font-mono text-xs">{r.partNumber || r.kode || "-"}</div>
                          {r.partNumbersAlt ? <div className="mt-0.5 break-words font-mono text-[11px] text-slate-500">Alt: {r.partNumbersAlt}</div> : null}
                        </td>
                        <td className="num px-2 py-2.5 text-right font-bold">{grouped(r.stok)} <span className="text-[11px] font-normal text-muted">{r.satuan}</span></td>
                        <td className="num px-2 py-2.5 text-right">{rupiah(r.modal)}</td>
                        <td className="px-2 py-2.5">{r.terakhirKeluar ? tgl(r.terakhirKeluar) : <span className="text-muted">Belum ada sejak dipantau</span>}</td>
                        <td className="px-2 py-2.5">{r.terakhirMasuk ? tgl(r.terakhirMasuk) : <span className="text-muted">-</span>}</td>
                        <td className="px-2 py-2.5 text-center">
                          <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-extrabold ${hariClass(r.hariDiam, hari)}`}>{r.hariDiam == null ? "Tidak diketahui" : `${grouped(r.hariDiam)} hari`}</span>
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <button type="button" className="h-9 rounded-lg border border-line px-3 text-xs font-bold" onClick={() => lihatBarang(r.nama)}>Lihat barang</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PageBar page={current} total={sorted.length} perPage={PER_PAGE} unit="barang" onPage={setPage} />
            </div>
          )
        ) : null}
      </Panel>
    </div>
  );
}
