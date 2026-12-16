import { SearchInput } from "@/components/shop/search-input";
import { EmptyState, SkeletonBlock } from "@/components/shop/states";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, Printer, RotateCcw } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { MultiFilter } from "@/components/shop/multi-filter";
import { PageBar, useContentWide } from "@/components/shop/page-bar";
import { inputClass, Panel } from "@/components/shop/shell";
import { useClampPage, usePersistedPage, usePersistedState } from "@/lib/persist";
import { listBarangTidakLaku, type BarangTidakLaku } from "@/lib/shop/api";
import { grouped, rupiah } from "@/lib/shop/format";
import { printBarangTidakLaku } from "@/lib/shop/print";

export const Route = createFileRoute("/_shop/barang-tidak-laku")({ component: BarangTidakLakuPage });

const PER_PAGE = 25;
const PERIODE: { hari: number; label: string }[] = [
  { hari: 30, label: "1 bulan (30 hari)" },
  { hari: 60, label: "2 bulan (60 hari)" },
  { hari: 90, label: "3 bulan (90 hari)" },
  { hari: 180, label: "6 bulan (180 hari)" },
];
const HARI_AWAL = 30;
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

function Chips({ r }: { r: BarangTidakLaku }) {
  if (!r.merek && !r.kodePajak && !r.kategori) return null;
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-1">
      {r.merek ? <span className="inline-block rounded bg-blue-100 px-1.5 py-px text-[11px] font-bold text-blue-800">{r.merek}</span> : null}
      {r.kodePajak ? <span className="inline-block rounded bg-slate-200 px-1.5 py-px font-mono text-[11px] font-bold text-slate-800">[{r.kodePajak}]</span> : null}
      {r.kategori ? <span className="inline-block rounded bg-amber-100 px-1.5 py-px text-[11px] font-bold text-amber-800">{r.kategori}</span> : null}
    </div>
  );
}

function HariBadge({ r, batas }: { r: BarangTidakLaku; batas: number }) {
  return <span className={`inline-block shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-extrabold ${hariClass(r.hariDiam, batas)}`}>{r.hariDiam == null ? "Tidak diketahui" : `${grouped(r.hariDiam)} hari`}</span>;
}

function BarangTidakLakuPage() {
  const navigate = useNavigate();
  const [hari, setHari] = usePersistedState("tl:hari", HARI_AWAL);
  const [q, setQ] = usePersistedState("tl:q", "");
  const [urut, setUrut] = usePersistedState<Urut>("tl:urut", "lama");
  const [kategori, setKategori] = usePersistedState<string[]>("tl:kategori", []);
  const [merek, setMerek] = usePersistedState<string[]>("tl:merek", []);
  const [page, setPage, pageReady] = usePersistedPage("tl:page", [hari, q, urut, kategori, merek]);
  const [data, setData] = useState<{ hari: number; items: BarangTidakLaku[]; jumlah: number; modal: number; dataSejak: string; page: number; categories?: string[]; mereks?: string[]; adaTanpaMerek?: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const wide = useContentWide();
  // Pilihan periode lama yang masih tersimpan di tab (mis. 14 hari) dikembalikan ke pilihan awal.
  useEffect(() => { if (!PERIODE.some((d) => d.hari === hari)) setHari(HARI_AWAL); }, [hari, setHari]);
  // Pilihan Kategori/Merek hanya diminta ke server saat periode, kata cari, atau kategori berubah (bukan saat ganti halaman/urutan).
  const optSig = JSON.stringify([hari, q, kategori]);
  const optSeen = useRef<string | null>(null);

  // Cari diberi jeda singkat supaya tidak memanggil server di tiap ketikan. Server hanya mengirim satu halaman (25 barang).
  useEffect(() => {
    if (!pageReady) return;
    let alive = true;
    setLoading(true);
    const wantOpsi = optSeen.current !== optSig;
    const timer = setTimeout(() => {
      void listBarangTidakLaku({ data: { hari, q, urut, kategori, merek, page, opsi: wantOpsi } })
        .then((res) => {
          if (!alive) return;
          if (wantOpsi) optSeen.current = optSig;
          setData((prev) => ({
            hari: res.hari,
            items: res.items,
            jumlah: res.jumlah,
            modal: res.modal,
            page: res.page,
            dataSejak: res.dataSejak ?? prev?.dataSejak ?? "",
            categories: res.categories ?? prev?.categories,
            mereks: res.mereks ?? prev?.mereks,
            adaTanpaMerek: res.adaTanpaMerek ?? prev?.adaTanpaMerek,
          }));
          if (res.page !== page) setPage(res.page);
          setError("");
        })
        .catch((err: Error) => { if (alive) setError(err.message || "Gagal memuat laporan."); })
        .finally(() => { if (alive) setLoading(false); });
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [pageReady, hari, q, urut, kategori, merek, page, optSig]);

  // Merek terpilih yang tidak ada lagi di hasil (mis. kategori atau kata cari berganti) dibuang dari pilihan.
  useEffect(() => {
    if (!data?.mereks) return;
    const ada = new Set(data.mereks.map((m) => m.toLowerCase()));
    if (data.adaTanpaMerek) ada.add("tanpa merek");
    const next = merek.filter((m) => ada.has(m.toLowerCase()));
    if (next.length !== merek.length) setMerek(next);
  }, [data?.mereks, data?.adaTanpaMerek]);

  // Urutan dan pembagian halaman dikerjakan server; di sini tinggal dipakai.
  const rows = data?.items ?? [];
  const total = data?.jumlah ?? 0;
  useClampPage(page, setPage, data ? total : undefined, PER_PAGE);
  const current = data?.page ?? page;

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

  /** Unduh/cetak butuh semua barang yang cocok (maks. 3.000), jadi diambil sekali saat tombolnya ditekan. */
  async function ambilSemua() {
    return listBarangTidakLaku({ data: { hari, q, urut, kategori, merek, page: 1, semua: true, opsi: false } });
  }

  async function exportCsv() {
    if (!total || exporting) return;
    setExporting(true);
    try {
      const all = (await ambilSemua()).items;
      const lines = [
        ["No", "Nama Barang", "Kode Pajak", "Part Number", "Part Number Alt", "Merek", "Kategori", "Stok", "Satuan", "Harga Beli", "Modal Tertahan", "Terakhir Terjual", "Terakhir Masuk", "Hari Tanpa Transaksi"],
        ...all.map((r, i) => [i + 1, r.nama, r.kodePajak, r.partNumber || r.kode, r.partNumbersAlt, r.merek, r.kategori, r.stok, r.satuan, r.hargaBeli, r.modal, tgl(r.terakhirKeluar), tgl(r.terakhirMasuk), r.hariDiam ?? "belum ada catatan"]),
      ];
      const csv = lines.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")).join("\r\n");
      const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `barang-tidak-laku-${hari}-hari.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("File Excel (CSV) diunduh.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal mengunduh");
    } finally {
      setExporting(false);
    }
  }

  async function cetak() {
    if (!data || exporting) return;
    setExporting(true);
    try {
      const all = await ambilSemua();
      printBarangTidakLaku(all.items, {
        periode: PERIODE.find((d) => d.hari === hari)?.label ?? `${hari} hari`,
        urutan: URUTAN_LABEL[urut],
        dataSejak: data.dataSejak,
        jumlah: all.jumlah,
        modal: all.modal,
        terpotong: all.terpotong,
        q: q.trim(),
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal mencetak");
    } finally {
      setExporting(false);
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
          <ExpandButton size="md" label="Reset" icon={<RotateCcw />} disabled={!(q.trim() || hari !== HARI_AWAL || urut !== "lama" || kategori.length > 0 || merek.length > 0)} onClick={() => { setQ(""); setHari(HARI_AWAL); setUrut("lama"); setKategori([]); setMerek([]); setPage(1); }} />
        </ExpandGroup>
        <div className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200/70 bg-rose-50 p-4"><p className="text-xs font-semibold text-slate-600">Barang Tidak Laku</p><p className="num font-black text-rose-700">{data ? grouped(data.jumlah) : "-"}</p></div>
          <div className="rounded-2xl border border-slate-200/70 bg-amber-50 p-4"><p className="text-xs font-semibold text-slate-600">Modal Tertahan</p><p className="num font-black text-amber-700">{data ? rupiah(data.modal) : "-"}</p></div>
          <div className="rounded-2xl border border-slate-200/70 bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-600">Mulai dipantau sejak</p><p className="font-black">{data?.dataSejak ? tgl(data.dataSejak) : "-"}{data?.dataSejak ? <span className="ml-1 text-[11px] font-semibold text-muted">({hariPantau} hari)</span> : null}</p></div>
        </div>
        <ExpandGroup align="start" className="mt-3 flex-wrap self-start">
          <ExpandButton size="md" label="Unduh Excel (CSV)" icon={<Download />} onClick={() => void exportCsv()} disabled={!total || exporting} />
          <ExpandButton size="md" label="Cetak / Simpan PDF" icon={<Printer />} onClick={() => void cetak()} disabled={!total || exporting} />
        </ExpandGroup>
        {data && !data.dataSejak ? (
          <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">Belum ada transaksi tercatat di sistem, jadi belum ada yang bisa dinilai.</p>
        ) : null}
        {data && data.dataSejak && sisaHari > 0 ? (
          <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">Sistem baru memantau {hariPantau} hari (sejak {tgl(data.dataSejak)}). Barang yang belum pernah bertransaksi baru bisa dinilai tidak laku {hari} hari setelah itu, yaitu mulai {tglSiap} ({sisaHari} hari lagi). Sebelum tanggal itu, daftar hanya berisi barang yang pernah bertransaksi lalu berhenti.</p>
        ) : null}
        {total > 3000 ? <p className="mt-2 text-xs font-semibold text-amber-800">Unduh dan cetak hanya memuat 3.000 barang pertama. Persempit dengan pencarian atau filter.</p> : null}
      </Panel>

      <Panel>
        {error ? <p className="text-danger">{error}</p> : null}
        {loading && !data ? <SkeletonBlock rows={7} /> : null}
        {data && !error ? (
          total === 0 ? (
            <EmptyState title={q ? "Tidak ada barang yang cocok dengan pencarian ini." : (sisaHari > 0 ? `Belum ada barang yang bisa dinilai untuk periode ${hari} hari. Cek lagi mulai ${tglSiap}.` : `Tidak ada barang yang tanpa transaksi selama ${hari} hari. Semua barang berstok masih bergerak.`)} hint="Daftar ini terisi otomatis saat ada barang yang lama tidak bergerak." />
          ) : (
            <div className={loading ? "opacity-60 transition-opacity" : ""}>
              {wide ? (
                <div className="table-scroll">
                  <table className="w-full text-sm">
                    <thead className="text-left text-[11px] font-bold uppercase tracking-wide text-slate-600">
                      <tr>
                        <th className="px-2 py-2">Barang</th>
                        <th className="px-2 py-2 text-right">Stok / Modal</th>
                        <th className="px-2 py-2">Terakhir</th>
                        <th className="px-2 py-2 text-center">Tanpa Transaksi</th>
                        <th className="px-2 py-2"><span className="sr-only">Aksi</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id} className="border-t border-line align-middle">
                          <td className="px-2 py-2.5">
                            <div className="font-semibold leading-snug text-slate-900 break-words">{r.nama}</div>
                            <Chips r={r} />
                            <div className="mt-1 break-words font-mono text-xs text-slate-700">{r.partNumber || r.kode || "-"}{r.partNumbersAlt ? <span className="ml-1 text-[11px] text-slate-500">Alt: {r.partNumbersAlt}</span> : null}</div>
                          </td>
                          <td className="num px-2 py-2.5 text-right">
                            <div className="font-bold">{grouped(r.stok)} <span className="text-[11px] font-normal text-muted">{r.satuan}</span></div>
                            <div className="text-xs text-slate-600">{rupiah(r.modal)}</div>
                          </td>
                          <td className="px-2 py-2.5 text-xs">
                            <div><span className="text-muted">Terjual: </span>{r.terakhirKeluar ? tgl(r.terakhirKeluar) : <span className="text-muted">belum ada</span>}</div>
                            <div className="mt-0.5"><span className="text-muted">Masuk: </span>{r.terakhirMasuk ? tgl(r.terakhirMasuk) : <span className="text-muted">-</span>}</div>
                          </td>
                          <td className="px-2 py-2.5 text-center"><HariBadge r={r} batas={hari} /></td>
                          <td className="px-2 py-2.5 text-right">
                            <button type="button" className="h-9 whitespace-nowrap rounded-lg border border-line px-3 text-xs font-bold hover:bg-slate-50" onClick={() => lihatBarang(r.nama)}>Lihat barang</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {rows.map((r) => (
                    <div key={r.id} className="rounded-2xl border border-line p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold leading-snug text-slate-900 break-words">{r.nama}</div>
                          <Chips r={r} />
                        </div>
                        <HariBadge r={r} batas={hari} />
                      </div>
                      <div className="mt-1 break-words font-mono text-xs text-slate-700">{r.partNumber || r.kode || "-"}{r.partNumbersAlt ? <span className="ml-1 text-[11px] text-slate-500">Alt: {r.partNumbersAlt}</span> : null}</div>
                      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                        <div><span className="text-muted">Stok: </span><b className="num">{grouped(r.stok)} {r.satuan}</b></div>
                        <div><span className="text-muted">Modal: </span><b className="num">{rupiah(r.modal)}</b></div>
                        <div><span className="text-muted">Terjual: </span>{r.terakhirKeluar ? tgl(r.terakhirKeluar) : "belum ada"}</div>
                        <div><span className="text-muted">Masuk: </span>{r.terakhirMasuk ? tgl(r.terakhirMasuk) : "-"}</div>
                      </div>
                      <button type="button" className="mt-2.5 h-10 w-full rounded-lg border border-line text-xs font-bold hover:bg-slate-50" onClick={() => lihatBarang(r.nama)}>Lihat barang</button>
                    </div>
                  ))}
                </div>
              )}
              <PageBar page={current} total={total} perPage={PER_PAGE} unit="barang" onPage={setPage} />
            </div>
          )
        ) : null}
      </Panel>
    </div>
  );
}
