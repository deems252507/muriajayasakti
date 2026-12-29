import { createFileRoute, Link } from "@tanstack/react-router";
import { afterCurtain } from "@/lib/welcome-curtain";
import { ArrowLeftRight, ArrowRight, Banknote, CalendarDays, Download, Package, PackageCheck, PackagePlus, PackageX, Receipt, ShoppingCart, Store, TrendingDown, TrendingUp, TriangleAlert, Trophy, Wallet } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { iconAnim } from "@/components/shop/nav-icon";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { countBarangTidakLaku, getDashboard, getSalesTrend } from "@/lib/shop/api";
import { rupiah, when } from "@/lib/shop/format";
import { CountUp, Donut, MiniBars, pctText, Sparkline, TrendChart } from "@/components/shop/dash-widgets";

export const Route = createFileRoute("/_shop/dashboard")({ component: DashboardPage });

const HARI = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

function DashboardPage() {
  const me = Route.useRouteContext().me;
  const [data, setData] = useState<Awaited<ReturnType<typeof getDashboard>> | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const notice = sessionStorage.getItem("mjs-notice");
    if (notice) {
      sessionStorage.removeItem("mjs-notice");
      afterCurtain(() => toast.success(notice));
    }
    const timer = window.setTimeout(() => {
      if (!cancelled) setError((prev) => prev || "Ringkasan terlalu lama dimuat. Periksa koneksi, lalu muat ulang.");
    }, 20000);
    void getDashboard()
      .then((res) => {
        if (cancelled) return;
        setError("");
        setData(res);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error && e.message ? e.message : "Gagal memuat ringkasan.");
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tick]);

  if (error && !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-white p-5">
        <p className="text-danger">{error}</p>
        <button className="mt-3" onClick={() => { setError(""); setData(null); setTick((n) => n + 1); }}>Muat ulang</button>
      </div>
    );
  }
  if (!data) return <p className="text-muted">Memuat ringkasan...</p>;

  return me.role === "Kasir" ? <KasirDash data={data} name={me.name} /> : <AdminDash data={data} readOnly={me.role === "Owner"} />;
}

type Dash = NonNullable<Awaited<ReturnType<typeof getDashboard>>>;

function dayShort(dateText: string) {
  return HARI[new Date(`${dateText}T12:00:00`).getDay()];
}

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const RENTANG = [
  { days: 7, label: "7 Hari" },
  { days: 14, label: "14 Hari" },
  { days: 30, label: "1 Bulan" },
  { days: 90, label: "3 Bulan" },
] as const;

/** Tanggal pendek untuk sumbu grafik rentang panjang ("4 Des") dan tooltip ("Kam, 4 Des"). */
function dateShort(dateText: string) {
  const d = new Date(`${dateText}T12:00:00`);
  return `${d.getDate()} ${BULAN[d.getMonth()]}`;
}

function KasirDash({ data, name }: { data: Dash; name: string }) {
  const aktif = Boolean(data.shift);
  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-blue-900 to-indigo-900 p-5 text-white md:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-bold tracking-wider uppercase">Dashboard Kasir</span>
              <span className={`size-2 rounded-full ${aktif ? "bg-emerald-400" : "bg-amber-400"}`} />
              <span className="text-[10px] font-semibold text-white/70">{aktif ? "SHIFT AKTIF" : "SHIFT BELUM AKTIF"}</span>
            </div>
            <h2 className="text-2xl font-black tracking-tight sm:text-3xl">Ringkasan Operasional, {name}</h2>
            <p className="mt-2 text-sm text-blue-100/80">Pantau penjualan dan kas shift Anda secara ringkas.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="min-w-[190px] rounded-2xl border border-white/10 bg-white/10 px-5 py-3">
              <p className="text-[10px] font-bold tracking-wider text-white/60 uppercase">Kas Laci Saat Ini</p>
              <p className="num mt-1 text-xl font-black">{rupiah(data.drawer ?? 0)}</p>
            </div>
            <Link to="/kasir" className="inline-flex items-center justify-center rounded-xl bg-white px-5 py-3 text-sm font-extrabold text-blue-700">Buka Kasir</Link>
          </div>
        </div>
      </section>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Penjualan Hari Ini" value={rupiah(data.today.sales)} hint={`${data.today.trx} transaksi`} />
        <Stat label="Tunai" value={rupiah(data.today.tunai)} hint="Nilai penjualan tunai" tone="ok" />
        <Stat label="Bon / Piutang" value={rupiah(data.today.bon)} hint="Belum lunas" tone="danger" />
        <Stat label="Barang Terjual" value={`${data.today.trx} trx`} hint="Setelah retur" tone="info" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <TrendCard data={data} title={(d) => `Penjualan ${d} Hari Terakhir`} hint="Ringkasan omzet berdasarkan transaksi kasir" className="lg:col-span-2" />
        <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.05)]">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="font-extrabold text-slate-800">Status Shift</h3>
              <p className="mt-1 text-[11px] text-muted">Kondisi kasir saat ini</p>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold ${aktif ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{aktif ? "AKTIF" : "BELUM AKTIF"}</span>
          </div>
          <div className="space-y-3 text-xs">
            <Mini label="Kas Awal" value={rupiah(data.shift?.kasAwal ?? 0)} />
            <Mini label="Kas Laci" value={rupiah(data.drawer ?? 0)} />
            <Mini label="Transaksi" value={`${data.today.trx} Trx`} />
          </div>
        </section>
      </div>
      <TopProducts items={data.top} />
    </div>
  );
}

const CARD = "rounded-2xl border border-slate-200/70 bg-white shadow-[0_8px_30px_rgba(15,23,42,0.05)]";

function pctChange(now: number, prev: number) {
  if (prev <= 0) return now > 0 ? null : 0;
  return ((now - prev) / prev) * 100;
}

function DeltaBadge({ now, prev, label = "vs kemarin" }: { now: number; prev: number; label?: string }) {
  const pct = pctChange(now, prev);
  if (pct === null) return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-extrabold text-emerald-700"><TrendingUp className="size-3.5" aria-hidden />Baru ada penjualan</span>;
  const up = pct >= 0;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-extrabold ${up ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
      {up ? <TrendingUp className="size-3.5" aria-hidden /> : <TrendingDown className="size-3.5" aria-hidden />}
      {Math.abs(pct).toLocaleString("id-ID", { maximumFractionDigits: 0 })}% <span className="font-semibold opacity-80">{label}</span>
    </span>
  );
}

function SectionHeader({ icon: Icon, title, hint, right }: { icon: LucideIcon; title: string; hint: string; right?: React.ReactNode }) {
  return (
    <header className="flex items-center justify-between gap-3 bg-gradient-to-r from-blue-800 to-blue-600 px-5 py-3.5 text-white">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15"><Icon className="size-5" aria-hidden /></span>
        <div className="min-w-0">
          <h3 className="truncate text-base font-extrabold">{title}</h3>
          <p className="truncate text-xs text-blue-100">{hint}</p>
        </div>
      </div>
      {right}
    </header>
  );
}

/** Dropdown pilihan rentang waktu (bentuk pil, daftar turun ke bawah), tutup otomatis saat memilih / klik di luar / tekan Esc. */
function RangeDropdown({ value, onChange }: { value: number; onChange: (days: number) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | TouchEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("touchstart", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("touchstart", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const current = RENTANG.find((r) => r.days === value) ?? RENTANG[0];
  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-1.5 text-xs font-extrabold text-blue-900 shadow-sm hover:bg-blue-50"
      >
        {current.label} Terakhir
        <span aria-hidden className={`text-[10px] transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open ? (
        <ul role="listbox" className="absolute right-0 top-full z-20 mt-2 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 text-slate-800 shadow-xl">
          {RENTANG.map((r) => (
            <li key={r.days} role="option" aria-selected={value === r.days}>
              <button
                type="button"
                onClick={() => { onChange(r.days); setOpen(false); }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-slate-50 ${value === r.days ? "bg-blue-50 text-blue-800" : ""}`}
              >
                {r.label} Terakhir
                {value === r.days ? <span aria-hidden className="text-blue-600">✓</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

type TrendText = string | ((days: number) => string);

function TrendCard({ data, title, hint, className = "" }: { data: Dash; title: TrendText; hint: TrendText; className?: string }) {
  const [range, setRange] = useState<number>(7);
  // 7 hari sudah ikut dimuat Dashboard; rentang lain diambil saat dipilih lalu disimpan agar pindah-pindah tidak memuat ulang.
  const [cache, setCache] = useState<Record<number, Array<{ date: string; total: number }>>>({ 7: data.week });
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const series = cache[range];
  const loaded = Boolean(series);

  useEffect(() => {
    if (loaded) return;
    let alive = true;
    setFailed(false);
    void getSalesTrend({ data: { days: range } })
      .then((res) => { if (alive) setCache((prev) => ({ ...prev, [range]: res.series })); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [range, loaded, retry]);

  const text = (t: TrendText) => (typeof t === "function" ? t(range) : t);
  const rangeLabel = RENTANG.find((r) => r.days === range)?.label ?? `${range} Hari`;
  const points = (series ?? []).map((day) => ({
    label: range <= 7 ? dayShort(day.date) : dateShort(day.date),
    tip: range <= 7 ? undefined : `${dayShort(day.date)}, ${dateShort(day.date)}`,
    value: day.total,
  }));
  const total = (series ?? []).reduce((sum, day) => sum + day.total, 0);
  const yesterday = data.week.length > 1 ? data.week[data.week.length - 2].total : 0;
  return (
    <section className={`overflow-hidden ${CARD} ${className}`}>
      <SectionHeader
        icon={TrendingUp}
        title={text(title)}
        hint={text(hint)}
        right={<RangeDropdown value={range} onChange={setRange} />}
      />
      <div className="p-5">
        <div className="flex flex-wrap items-center gap-3">
          <p className="num text-3xl font-black text-slate-900 sm:text-4xl"><CountUp key={range} value={total} format={rupiah} /></p>
          <DeltaBadge now={data.today.sales} prev={yesterday} />
        </div>
        <p className="mt-0.5 text-xs text-slate-600">Total penjualan {rangeLabel.toLowerCase()} terakhir · arahkan kursor ke titik untuk melihat nominal tiap hari</p>
        <div className="mt-2">
          {series ? (
            <TrendChart key={range} points={points} />
          ) : (
            <div className="grid h-[240px] place-items-center text-sm text-slate-600">
              {failed ? (
                <span>Gagal memuat grafik. <button type="button" className="font-bold text-accent underline" onClick={() => setRetry((n) => n + 1)}>Coba lagi</button></span>
              ) : "Memuat grafik..."}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function StatCard({ label, icon: Icon, tint, children, hint, visual, delay = 0 }: { label: string; icon: LucideIcon; tint: string; children: React.ReactNode; hint: React.ReactNode; visual?: React.ReactNode; delay?: number }) {
  return (
    <section className={`dash-card relative overflow-hidden p-4 ${CARD}`} style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-start gap-3">
        <span className={`grid size-11 shrink-0 place-items-center rounded-full ${tint}`} aria-hidden><Icon className="size-5" /></span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-700">{label}</p>
          <p className="num mt-0.5 text-xl leading-tight font-black text-slate-900 sm:text-[1.4rem]">{children}</p>
        </div>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <p className="min-w-0 text-xs leading-snug text-slate-600">{hint}</p>
        {visual ? <div className="shrink-0">{visual}</div> : null}
      </div>
    </section>
  );
}

function RatioBar({ pct, color }: { pct: number; color: string }) {
  return (
    <span className="mb-1 block h-2.5 w-24 overflow-hidden rounded-full bg-slate-100" aria-hidden>
      <span className="dash-grow block h-full rounded-full" style={{ width: `${Math.min(100, Math.max(2, pct))}%`, background: color }} />
    </span>
  );
}

function AdminDash({ data, readOnly = false }: { data: Dash; readOnly?: boolean }) {
  // Diambil terpisah setelah Dashboard tampil: Dashboard tidak menunggu angka ini, dan kalau gagal kartunya cukup tidak muncul.
  const [tidakLaku, setTidakLaku] = useState<{ hari: number; jumlah: number; modal: number } | null>(null);
  useEffect(() => {
    let alive = true;
    void countBarangTidakLaku({ data: { hari: 90 } })
      .then((res) => { if (alive) setTidakLaku(res); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const [activeSlice, setActiveSlice] = useState<number | null>(null);
  const weekTotals = data.week.map((day) => day.total);
  const yesterday = data.week.length > 1 ? data.week[data.week.length - 2].total : 0;
  const masukSeries = [...data.recentIn].reverse().slice(-7).map((item) => item.qty);
  const kasMasuk = data.today.tunai + data.today.cashIn;
  const kasBersih = kasMasuk - data.today.cashOut;
  const tersedia = Math.max(0, data.products - data.habis - data.kritis);
  const pctOf = (value: number) => (data.products > 0 ? Math.round((value / data.products) * 100) : 0);
  const slices = [
    { label: "Stok Tersedia", value: tersedia, color: "#2563eb" },
    { label: "Hampir Habis", value: data.kritis, color: "#f59e0b" },
    { label: "Stok Habis", value: data.habis, color: "#ef4444" },
  ];

  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-blue-950 via-blue-700 to-sky-500 p-5 text-white shadow-[0_14px_40px_rgba(29,78,216,0.28)] md:px-7 md:py-6">
        <div className="pointer-events-none absolute -top-24 right-1/4 size-72 rounded-full bg-sky-300/30 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -right-16 -bottom-28 size-80 rounded-full bg-indigo-400/40 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_85%_20%,rgba(255,255,255,0.18),transparent_45%)]" aria-hidden />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center">
          <div className="flex min-w-0 items-center gap-4 lg:gap-5">
            <span className="hidden size-20 shrink-0 place-items-center rounded-2xl bg-white/15 sm:grid"><TrendingUp className="size-10" aria-hidden /></span>
            <div className="min-w-0">
              <span className="inline-block rounded-full bg-white/20 px-3 py-1 text-[11px] font-extrabold tracking-wider uppercase">Sistem Manajemen Toko</span>
              <h2 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Ringkasan Bisnis</h2>
              <p className="mt-1 text-sm text-blue-100">Pantau penjualan, stok, kasir, dan kinerja operasional toko Anda.</p>
            </div>
          </div>
          {readOnly ? <p className="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-bold text-blue-50 lg:ml-auto">Mode Owner: lihat laporan saja, tanpa tambah, simpan, atau hapus.</p> : (
            <div className="flex flex-wrap gap-2.5 lg:ml-auto">
              <Link to="/kasir" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-extrabold text-blue-800 shadow-sm hover:bg-blue-50"><ShoppingCart className="size-4" aria-hidden />Transaksi Penjualan</Link>
              <Link to="/manual" className="inline-flex items-center gap-2 rounded-xl border border-white/50 bg-white/10 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-white/20"><PackagePlus className="size-4" aria-hidden />Barang Masuk</Link>
            </div>
          )}
        </div>
      </section>

      <LarisKosong data={data.laris} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Penjualan Hari Ini" icon={ShoppingCart} tint="bg-emerald-100 text-emerald-600" delay={0}
          hint={<><b className="text-slate-800">{data.today.trx}</b> transaksi · {pctChange(data.today.sales, yesterday) === null ? "naik dari kemarin" : `${(pctChange(data.today.sales, yesterday) ?? 0) >= 0 ? "naik" : "turun"} ${Math.abs(pctChange(data.today.sales, yesterday) ?? 0).toLocaleString("id-ID", { maximumFractionDigits: 0 })}%`}</>}
          visual={<Sparkline values={weekTotals} color="#16a34a" />}>
          <CountUp value={data.today.sales} format={rupiah} />
        </StatCard>
        <StatCard label="Penjualan Bulan Ini" icon={CalendarDays} tint="bg-blue-100 text-blue-600" delay={70}
          hint={<><b className="text-slate-800">{data.monthTrx}</b> transaksi bulan berjalan</>}
          visual={<MiniBars values={weekTotals} color="#3b82f6" />}>
          <CountUp value={data.month} format={rupiah} />
        </StatCard>
        <StatCard label="Barang Masuk" icon={PackagePlus} tint="bg-purple-100 text-purple-600" delay={140}
          hint={<><b className="text-slate-800">{data.monthIn.nota}</b> transaksi bulan ini</>}
          visual={<MiniBars values={masukSeries.length ? masukSeries : [0, 0, 0, 0]} color="#8b5cf6" />}>
          <CountUp value={data.monthIn.qty} format={(n) => `${n.toLocaleString("id-ID")} item`} />
        </StatCard>
        <StatCard label="Pengeluaran Kas" icon={ArrowLeftRight} tint="bg-amber-100 text-amber-600" delay={210}
          hint={<>Hari ini · kas masuk {rupiah(kasMasuk)}</>}
          visual={<RatioBar pct={kasMasuk + data.today.cashOut > 0 ? (data.today.cashOut / (kasMasuk + data.today.cashOut)) * 100 : 0} color="#f59e0b" />}>
          <CountUp value={data.today.cashOut} format={rupiah} />
        </StatCard>
        <StatCard label="Stok Tersedia" icon={Package} tint="bg-green-100 text-green-600" delay={280}
          hint={<>dari <b className="text-slate-800">{data.products.toLocaleString("id-ID")}</b> barang</>}
          visual={<RatioBar pct={pctOf(tersedia)} color="#16a34a" />}>
          <CountUp value={tersedia} format={(n) => `${n.toLocaleString("id-ID")} item`} />
        </StatCard>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <TrendCard data={data} title="Tren Penjualan" hint={(d) => `Performa penjualan ${d} hari terakhir`} />
        <section className={`overflow-hidden ${CARD}`}>
          <SectionHeader icon={Package} title="Ringkasan Stok" hint="Kondisi persediaan saat ini" />
          <div className="p-5">
            <div className="flex flex-col items-center gap-5 sm:flex-row">
              <Donut slices={slices} total={data.products} centerLabel="Total Item" active={activeSlice} onActive={setActiveSlice} />
              <ul className="w-full space-y-3 text-sm">
                {slices.map((slice, i) => (
                  <li
                    key={slice.label}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 transition ${activeSlice === i ? "bg-slate-100" : ""}`}
                    onMouseEnter={() => setActiveSlice(i)}
                    onMouseLeave={() => setActiveSlice(null)}
                    onClick={() => setActiveSlice(activeSlice === i ? null : i)}
                  >
                    <span className="size-3 shrink-0 rounded-full" style={{ background: slice.color }} aria-hidden />
                    <span className="min-w-0 flex-1 text-slate-700">{slice.label}</span>
                    <b className="num text-slate-900">{slice.value.toLocaleString("id-ID")}</b>
                    <span className="num w-16 text-right text-xs text-slate-600">({pctText(slice.value, data.products)})</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-4 grid gap-2 border-t border-slate-100 pt-4 text-xs">
              <Mini label="Total Stok (pcs)" value={data.stockPcs.toLocaleString("id-ID")} />
              <Mini label="Nilai Modal Stok" value={rupiah(data.stockValue)} />
              {tidakLaku ? (
                <Link to="/barang-tidak-laku" className="flex items-center justify-between gap-3 rounded-xl bg-rose-50 p-3 text-xs hover:bg-rose-100">
                  <span className="text-rose-700">Barang tidak laku {tidakLaku.hari} hari · modal {rupiah(tidakLaku.modal)}</span>
                  <b className="shrink-0 text-rose-700">{tidakLaku.jumlah.toLocaleString("id-ID")} barang →</b>
                </Link>
              ) : null}
            </div>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.3fr)]">
        <TopProducts items={data.top.slice(0, 5)} compact />
        <section className={`p-5 ${CARD}`}>
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-full bg-blue-100 text-blue-600"><Download className="size-5" aria-hidden /></span>
              <div>
                <h3 className="font-extrabold text-slate-900">Barang Masuk</h3>
                <p className="text-xs text-slate-600">Mengikuti transaksi masuk barang bulan ini</p>
              </div>
            </div>
            {readOnly ? null : <Link to="/manual" className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-accent">Buka Transaksi <ArrowRight className="size-3.5" aria-hidden /></Link>}
          </div>
          <div className="mb-3 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-xs font-semibold text-slate-600">Jumlah Barang Masuk</p>
              <p className="num mt-1 text-xl font-black text-amber-600">{data.monthIn.qty.toLocaleString("id-ID")}</p>
              <p className="text-xs text-slate-600">{data.monthIn.nota} transaksi</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-xs font-semibold text-slate-600">Estimasi Nilai Modal</p>
              <p className="num mt-1 text-lg font-black text-slate-900">{rupiah(data.monthIn.nilai)}</p>
              <p className="text-[11px] leading-tight text-slate-600">Harga beli master barang</p>
            </div>
          </div>
          {data.recentIn.length === 0 ? <p className="py-3 text-center text-xs text-slate-600">Belum ada barang masuk bulan ini.</p> : (
            <ul>
              {data.recentIn.slice(0, 3).map((item, index) => (
                <li key={`${item.nama}-${index}`} className="flex items-center justify-between gap-3 border-b border-slate-100 py-2 last:border-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{item.nama}</p>
                    <p className="truncate text-xs text-slate-600">{item.tujuan} · Manual</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xs font-bold text-emerald-600">+{item.qty} {item.satuan}</p>
                    <p className="text-[11px] text-slate-600">{when(item.tanggal)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={`p-5 ${CARD}`}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <div>
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full bg-indigo-100 text-indigo-600"><Wallet className="size-5" aria-hidden /></span>
                <div>
                  <h3 className="font-extrabold text-slate-900">Arus Kas Hari Ini</h3>
                  <p className="text-xs text-slate-600">Ringkasan nominal operasional</p>
                </div>
              </div>
              <ul className="mt-4 space-y-2.5 text-sm">
                {([
                  ["Penjualan Tunai", data.today.tunai, "#22c55e"],
                  ["Transfer", data.today.transfer, "#3b82f6"],
                  ["Tambahan Modal", data.today.cashIn, "#06b6d4"],
                  ["Pengeluaran Kas", data.today.cashOut, "#a855f7"],
                  ["Bon / Piutang", data.today.bon, "#f43f5e"],
                ] as const).map(([name, value, color]) => (
                  <li key={name} className="flex items-center gap-2.5">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
                    <span className="min-w-0 flex-1 text-slate-700">{name}</span>
                    <b className="num text-slate-900">{rupiah(value)}</b>
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col justify-between rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 p-4">
              <div>
                <p className="flex items-center gap-2 text-sm font-bold text-slate-800"><span className="grid size-9 place-items-center rounded-full bg-blue-100 text-blue-600"><Store className="size-4" aria-hidden /></span>Kas Bersih Hari Ini</p>
                <p className="num mt-3 text-2xl font-black text-slate-900"><CountUp value={kasBersih} format={rupiah} /></p>
                <p className="mt-1 text-[11px] leading-tight text-slate-600">Tunai + tambahan modal − pengeluaran kas</p>
              </div>
              <Link to="/laporan-kas" className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-blue-800">Lihat Detail <ArrowRight className="size-4" aria-hidden /></Link>
            </div>
          </div>
        </section>
      </div>

      <section className={`overflow-hidden ${CARD}`}>
        <SectionHeader
          icon={TriangleAlert}
          title="Stok Menipis & Perlu Perhatian"
          hint="Barang yang sebaiknya segera diperiksa / dibeli"
          right={<Link to="/barang" className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3.5 py-1.5 text-xs font-extrabold text-blue-900 hover:bg-blue-50">Lihat Stok <ArrowRight className="size-3.5" aria-hidden /></Link>}
        />
        {data.low.length === 0 ? <p className="py-8 text-center text-sm font-semibold text-emerald-600">Semua stok dalam kondisi aman.</p> : (
          <ul className="grid grid-cols-1 divide-slate-100 md:grid-cols-2 md:divide-x">
            {data.low.map((item, index) => {
              const habis = item.stok <= 0;
              const pn = item.partNumber && item.partNumber !== item.nama ? item.partNumber : "";
              return (
                <li key={item.id} className="flex items-center gap-3 border-b border-slate-100 px-5 py-3 hover:bg-slate-50">
                  <span className={`grid size-9 shrink-0 place-items-center rounded-full text-sm font-black ${habis ? "bg-red-100 text-red-600" : "bg-amber-100 text-amber-600"}`}>{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-slate-900">{item.nama}</p>
                    {pn ? <p className="truncate font-mono text-xs text-slate-600">{pn}</p> : null}
                  </div>
                  <span className={`num shrink-0 text-sm font-black ${habis ? "text-red-600" : "text-orange-500"}`}>{item.stok} {item.satuan}</span>
                  <span className={`w-16 shrink-0 rounded-full py-1 text-center text-[11px] font-extrabold ${habis ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>{habis ? "HABIS" : "KRITIS"}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function TopProducts({ items, compact = false }: { items: Array<{ nama: string; satuan: string; qty: number; total: number }>; compact?: boolean }) {
  return (
    <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.05)]">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-full bg-amber-100 text-amber-600"><Trophy className="size-5" aria-hidden /></span>
          <div>
            <h3 className="font-extrabold text-slate-900">Barang Terlaris</h3>
            <p className="text-xs text-slate-600">{compact ? "30 hari terakhir" : "Produk dengan penjualan tertinggi dalam 30 hari terakhir"}</p>
          </div>
        </div>
        {compact ? <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-600">TOP 5</span> : <Link to="/riwayat" className="text-xs font-bold text-accent">Lihat Riwayat</Link>}
      </div>
      {items.length === 0 ? (
        <div className="grid place-items-center gap-2 rounded-xl bg-slate-50 py-8 text-center">
          <Package className="size-9 text-blue-300" aria-hidden />
          <p className="text-xs text-slate-600">Belum ada data penjualan.</p>
        </div>
      ) : (
        <div className={compact ? "space-y-2" : "grid grid-cols-1 gap-2 md:grid-cols-2"}>
          {items.map((item, index) => (
            <div key={`${item.nama}-${index}`} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
              <div className="grid size-8 place-items-center rounded-full bg-blue-600 text-xs font-black text-white">{index + 1}</div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{item.nama}</p>
                <p className="mt-0.5 text-xs font-semibold text-slate-600">{item.qty} {item.satuan} · <span className="font-bold text-emerald-600">{rupiah(item.total)}</span></p>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const STAT_ICON: Record<string, LucideIcon> = {
  "Penjualan Hari Ini": ShoppingCart,
  "Penjualan Bulan": CalendarDays,
  Tunai: Banknote,
  "Tunai Hari Ini": Banknote,
  "Transfer Hari Ini": ArrowLeftRight,
  "Bon / Piutang": Receipt,
  "Barang Terjual": PackageCheck,
  "Stok Kritis": TriangleAlert,
  "Stok Habis": PackageX,
};

function StatIcon({ icon: Icon, bg, color }: { icon: LucideIcon; bg: string; color: string }) {
  return (
    <span className={`grid size-7 shrink-0 place-items-center rounded-lg sm:size-8 ${bg} ${color}`} aria-hidden>
      <Icon className={`size-[var(--mjs-ico-card)] ${iconAnim(Icon)}`} />
    </span>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: "ok" | "danger" | "warn" | "info" }) {
  const color = tone === "ok" ? "text-emerald-600" : tone === "danger" ? "text-rose-600" : tone === "warn" ? "text-orange-500" : tone === "info" ? "text-blue-600" : "text-ink";
  const bg = tone === "ok" ? "bg-emerald-50" : tone === "danger" ? "bg-rose-50" : tone === "warn" ? "bg-orange-50" : tone === "info" ? "bg-blue-50" : "bg-slate-100";
  const Icon = STAT_ICON[label];
  return (
    <section className="group rounded-xl border border-line bg-panel p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[9px] font-bold tracking-wider text-muted uppercase">{label}</p>
        {Icon ? <StatIcon icon={Icon} bg={bg} color={color} /> : null}
      </div>
      <p className={`num mt-2 text-sm leading-tight font-black break-words sm:text-lg ${color}`}>{value}</p>
      <p className="mt-1 text-[9px] text-muted">{hint}</p>
    </section>
  );
}

function Mini({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 text-xs">
      <span className="text-slate-500">{label}</span>
      <b className={danger ? "text-rose-600" : "text-slate-800"}>{value}</b>
    </div>
  );
}

/** Barang yang laku 30 hari terakhir tetapi stoknya habis / menipis. */
function LarisKosong({ data }: { data: Dash["laris"] }) {
  const [buka, setBuka] = useState(false);
  const total = data.habis + data.tipis;
  if (total === 0) return null;
  const angka = (n: number) => n.toLocaleString("id-ID");
  return (
    <section className="rounded-2xl border border-red-300 bg-red-50 shadow-sm">
      <button type="button" aria-expanded={buka} className="flex w-full items-center gap-4 p-4 text-left text-red-800" onClick={() => setBuka(!buka)}>
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-red-600 text-2xl font-black text-white">!</span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-extrabold">{[data.habis ? `${angka(data.habis)} barang laris stoknya habis` : "", data.tipis ? `${angka(data.tipis)} barang laris stoknya menipis` : ""].filter(Boolean).join(" · ")}</span>
          <span className="block text-xs">Terjual dalam 30 hari terakhir. Segera pesan ke pemasok.</span>
        </span>
        <span className="shrink-0 rounded-xl border border-red-300 bg-white px-4 py-2 text-sm font-extrabold">{buka ? "Tutup" : "Lihat"}</span>
      </button>
      {buka ? (
        <div className="border-t border-red-200 bg-white px-4 py-2">
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {data.items.map((item, i) => (
              <li key={item.id} className="flex items-center gap-3 py-2 text-sm">
                <b className="num w-7 shrink-0 text-right">{i + 1}.</b>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-slate-900">{item.nama}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1">
                    {item.merek ? <span className="rounded-md bg-blue-100 px-1.5 py-0.5 text-[11px] font-bold text-blue-800">{item.merek}</span> : null}
                    {item.kodePajak ? <span className="rounded-md bg-slate-200 px-1.5 py-0.5 text-[11px] font-bold text-slate-800">[{item.kodePajak}]</span> : null}
                  </span>
                  <span className="block text-xs text-slate-800">PN: <b>{item.partNumber || "-"}</b>{item.partNumbersAlt ? <> · Alt: <b>{item.partNumbersAlt}</b></> : null}</span>
                  <span className="block text-xs text-muted">Terjual {angka(item.qty)} {item.satuan}</span>
                </span>
                <span className={`num shrink-0 rounded-md px-2 py-1 text-xs font-extrabold ${item.stok <= 0 ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>{item.stok <= 0 ? "Habis" : `Sisa ${angka(item.stok)} ${item.satuan}`}</span>
              </li>
            ))}
          </ul>
          {total > data.items.length ? <p className="py-2 text-center text-xs text-muted">Menampilkan {data.items.length} terlaris dari {angka(total)} barang.</p> : null}
        </div>
      ) : null}
    </section>
  );
}
