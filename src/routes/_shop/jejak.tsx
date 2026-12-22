import { SearchInput } from "@/components/shop/search-input";
import { createFileRoute } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { AlertTriangle, ChevronDown, Download, LogIn, Package, ReceiptText, RotateCcw, Settings, Truck, Wallet } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { inputClass, Panel } from "@/components/shop/shell";
import { PageBar, usePaged } from "@/components/shop/page-bar";
import { toast } from "sonner";
import { confirmDialog } from "@/lib/confirm";
import { getAuditProducts, listAudit, restoreDeleted } from "@/lib/shop/api";
import { ProductDetailModal } from "@/components/shop/product-detail";
import type { Product } from "@/lib/shop/types";

export const Route = createFileRoute("/_shop/jejak")({ component: JejakPage });

type Row = { id: unknown; ts: string; name: string; username: string; action: string; trash_id?: number | null; trash_kind?: string | null; trash_restored_at?: string | null };
const PAGE = 20;
const TZ = "Asia/Makassar";

/* ---------- tanggal & waktu ---------- */
const dayKey = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: TZ }); // YYYY-MM-DD
const shiftDay = (n: number) => dayKey(new Date(Date.now() + n * 86400000));
const timeOnly = (ts: string) =>
  new Date(ts).toLocaleTimeString("id-ID", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).replace(".", ":");
const fullTime = (ts: string) =>
  new Date(ts).toLocaleString("id-ID", {
    timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).replace(/\./g, ":");
const dayLabel = (key: string) => {
  if (key === shiftDay(0)) return "Hari ini";
  if (key === shiftDay(-1)) return "Kemarin";
  return new Date(`${key}T12:00:00`).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
};
const agoLabel = (ts: string) => {
  const m = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 1) return "baru saja";
  if (m < 60) return `${m} menit lalu`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.round(h / 24)} hari lalu`;
};

const RANGES = [
  { id: "today", label: "Hari ini", start: () => shiftDay(0), end: () => shiftDay(0) },
  { id: "yesterday", label: "Kemarin", start: () => shiftDay(-1), end: () => shiftDay(-1) },
  { id: "week", label: "7 hari", start: () => shiftDay(-6), end: () => shiftDay(0) },
  { id: "all", label: "Semua", start: () => "", end: () => "" },
] as const;
type RangeId = (typeof RANGES)[number]["id"] | "custom";

/* ---------- klasifikasi aktivitas ---------- */
type CatId = "transaksi" | "barang" | "pemasok" | "kas" | "sistem" | "akses";
const CATS: Record<CatId, { label: string; icon: LucideIcon; badge: string }> = {
  transaksi: { label: "Transaksi", icon: ReceiptText, badge: "bg-blue-50 text-blue-700" },
  barang: { label: "Barang & harga", icon: Package, badge: "bg-emerald-50 text-emerald-700" },
  pemasok: { label: "Barang masuk", icon: Truck, badge: "bg-amber-50 text-amber-700" },
  kas: { label: "Kas & shift", icon: Wallet, badge: "bg-violet-50 text-violet-700" },
  sistem: { label: "Akun & sistem", icon: Settings, badge: "bg-slate-100 text-slate-700" },
  akses: { label: "Login", icon: LogIn, badge: "bg-slate-100 text-slate-600" },
};
const CAT_ORDER: CatId[] = ["transaksi", "barang", "pemasok", "kas", "sistem", "akses"];

type Item = Row & { cat: CatId; title: string; changes: string[]; check: boolean; isLogin: boolean; day: string };

function classify(row: Row): Item {
  const raw = String(row.action ?? "");
  const [head, ...rest] = raw.split(" — ");
  const changes = rest.join(" — ").split("; ").map((x) => x.trim()).filter(Boolean);
  let cat: CatId = "sistem";
  let title = head;
  let isLogin = false;

  if (/^(Admin|Owner|Kasir|Staf) masuk$/.test(raw)) { cat = "akses"; title = "Masuk ke aplikasi"; isLogin = true; }
  else if (/^Login gagal/.test(raw)) cat = "akses";
  else if (/pemasok/i.test(raw)) cat = "pemasok";
  else if (/^(Nota|Retur|Pelunasan|Ubah nota|Edit struk|Edit bon|Hapus retur|Hapus nota|Pulihkan nota|Pulihkan retur)/.test(raw)) cat = "transaksi";
  else if (/^(Ubah barang|Tambah barang|Hapus barang|Pulihkan barang|Impor CSV)/.test(raw)) cat = "barang";
  else if (/^(Buka |Tutup shift|Hapus arsip shift|Kas keluar|Kas masuk|Hapus kas|Pulihkan kas|Pulihkan arsip shift)/.test(raw)) cat = "kas";

  const check = /^(Hapus|Edit |Ubah nota|Login gagal)/.test(raw) || changes.some((c) => /^harga/.test(c));
  return { ...row, cat, title, changes, check, isLogin, day: dayKey(new Date(row.ts)) };
}

/* ---------- pengelompokan ---------- */
type Entry = { first: Item; last: Item; count: number; all: Item[] };
type Group = { key: string; items: Entry[] };

function groupRows(rows: Item[]): Group[] {
  const groups: Group[] = [];
  for (const row of rows) {
    let g = groups[groups.length - 1];
    if (!g || g.key !== row.day) { g = { key: row.day, items: [] }; groups.push(g); }
    const prev = g.items[g.items.length - 1];
    // data urut terbaru dulu: gabungkan aksi yang sama persis oleh user yang sama
    if (prev && prev.first.username === row.username && prev.first.action === row.action) {
      prev.count += 1;
      prev.last = row;
      prev.all.push(row);
    } else {
      g.items.push({ first: row, last: row, count: 1, all: [row] });
    }
  }
  return groups;
}

/* ---------- ekspor ---------- */
function exportCsv(rows: Item[]) {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = [["Waktu", "Pengguna", "Kategori", "Aktivitas", "Status"].join(",")];
  for (const r of rows) {
    lines.push([
      esc(new Date(r.ts).toLocaleString("sv-SE", { timeZone: TZ })),
      esc(r.name),
      esc(CATS[r.cat].label),
      esc(r.action),
      esc(r.check ? "Perlu dicek" : "Biasa"),
    ].join(","));
  }
  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `riwayat-aktivitas-${shiftDay(0)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ---------- tampilan ---------- */
function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-xs font-bold transition ${active ? "border-transparent bg-slate-900 text-white" : "border-line bg-white text-muted hover:border-slate-300"}`}
    >
      {children}
    </button>
  );
}

// "nama "A" → "B"" atau "stok toko 10 → 8" dipecah jadi: label, isi lama, isi baru.
function pecahPerubahan(text: string) {
  const i = text.indexOf(" → ");
  if (i < 0) return null;
  const kiri = text.slice(0, i);
  const baru = text.slice(i + 3);
  const m =
    kiri.match(/^(.*?) (?:"(.*)"|(\(kosong\)))$/) ??
    kiri.match(/^(.*) (Rp-?[\d.,]+|-?\d+(?:\.\d+)?%|-?\d+(?: (?!→)[A-Za-z]+)?|aktif|nonaktif)$/);
  if (!m) return null;
  const bersih = (v: string) => v.replace(/^"(.*)"$/, "$1");
  return { label: m[1], lama: m[2] ?? m[3] ?? "", baru: bersih(baru) };
}

function Change({ text }: { text: string }) {
  const p = pecahPerubahan(text);
  if (!p) return <span className="block px-3 py-1.5 text-[13px] break-words">{text}</span>;
  return (
    <span className={`${KOLOM} gap-y-1 px-3 py-1.5 text-[13px]`}>
      <span className="font-bold text-slate-700 first-letter:uppercase">{p.label}</span>
      <span className="flex min-w-0 gap-2">
        <span className="w-14 shrink-0 py-1 text-xs font-bold text-slate-600 sm:sr-only">Sebelum</span>
        <span className="min-w-0 flex-1 rounded-md border border-slate-300 bg-slate-200/70 px-2 py-1 text-slate-900 [overflow-wrap:anywhere]">{p.lama}</span>
      </span>
      <span className="flex min-w-0 gap-2">
        <span className="w-14 shrink-0 py-1 text-xs font-bold text-slate-600 sm:sr-only">Sesudah</span>
        <b className="min-w-0 flex-1 rounded-md border border-emerald-400 bg-emerald-100 px-2 py-1 text-emerald-900 [overflow-wrap:anywhere]">{p.baru}</b>
      </span>
    </span>
  );
}

// Judul kolom cukup sekali per kartu; di HP labelnya menempel di tiap nilai.
const KOLOM = "grid gap-x-3 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)]";

function JudulKolom() {
  return (
    <span aria-hidden="true" className={"hidden gap-x-3 px-3 py-1 text-xs font-extrabold text-slate-700 sm:grid sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)]"}>
      <span />
      <span className="px-2">Sebelum</span>
      <span className="px-2">Sesudah</span>
    </span>
  );
}

const PULIH: Record<string, { nama: string; pesan: string }> = {
  barang: { nama: "barang", pesan: "Barang akan dikembalikan ke Daftar Sparepart beserta riwayat harganya." },
  nota: { nama: "nota", pesan: "Nota akan dikembalikan beserta isinya, dan stok barang disesuaikan lagi seperti sebelum dihapus." },
  faktur: { nama: "barang masuk", pesan: "Faktur barang masuk akan dikembalikan, dan stok toko serta gudang ditambah lagi seperti sebelum dihapus." },
  retur: { nama: "retur penjualan", pesan: "Retur akan dikembalikan. Stok, nota asal, dan nota tukar disesuaikan lagi seperti sebelum dihapus." },
  retur_pemasok: { nama: "retur ke pemasok", pesan: "Retur akan dikembalikan dan stok dikurangi lagi. Ditolak kalau stoknya tidak cukup." },
  kas: { nama: "transaksi kas", pesan: "Transaksi kas akan dikembalikan ke shift asalnya." },
  shift: { nama: "arsip shift", pesan: "Arsip shift dikembalikan beserta kas masuk/keluarnya." },
  mitra: { nama: "pelanggan/supplier", pesan: "Data pelanggan/supplier akan dikembalikan." },
};

function JejakPage() {
  const me = Route.useRouteContext().me;
  const canRestore = me.role === "Admin" && Boolean(me.canManageStaff);
  const [reloadKey, setReloadKey] = useState(0);
  const [restoring, setRestoring] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [range, setRange] = useState<RangeId>("today");
  const [from, setFrom] = useState(shiftDay(-6));
  const [to, setTo] = useState(shiftDay(0));
  const [user, setUser] = useState("");
  const [cat, setCat] = useState<CatId | "">("");
  const [onlyCheck, setOnlyCheck] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [all, setAll] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<string>("");
  const [detail, setDetail] = useState<Product | null>(null);
  const [pilihan, setPilihan] = useState<Product[]>([]);
  const [mencari, setMencari] = useState("");

  async function lihatBarang(id: string) {
    setMencari(id);
    try {
      const items = (await getAuditProducts({ data: { auditId: Number(id) } })) as Product[];
      if (items.length === 1) setDetail(items[0]);
      else if (items.length > 1) setPilihan(items);
      else toast.error("Barang tidak ditemukan. Mungkin sudah dihapus atau namanya sudah diubah lagi.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal mengambil data barang.");
    } finally {
      setMencari("");
    }
  }

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void listAudit({ data: { q: debouncedQ, noLogin: !showLogin } })
      .then((res) => { if (alive) setAll(res as Row[]); })
      .catch(() => { if (alive) setAll([]); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [debouncedQ, showLogin, reloadKey]);

  useEffect(() => { setOpen(""); }, [debouncedQ, range, from, to, user, cat, onlyCheck, showLogin]);

  async function pulihkan(row: Row) {
    if (!row.trash_id) return;
    const info = PULIH[row.trash_kind ?? "nota"] ?? PULIH.nota;
    const ok = await confirmDialog(info.pesan, { title: `Pulihkan ${info.nama}?` });
    if (!ok) return;
    setRestoring(row.trash_id);
    try {
      const res = await restoreDeleted({ data: { id: row.trash_id } });
      toast.success(`Berhasil dipulihkan: ${info.nama}`, { description: res.label || res.ref });
      setReloadKey((k) => k + 1);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRestoring(null);
    }
  }

  const items = useMemo(() => all.map(classify), [all]);

  const users = useMemo(() => {
    const m = new Map<string, string>();
    for (const it of items) if (!m.has(it.username)) m.set(it.username, it.name);
    return [...m.entries()];
  }, [items]);

  const inRange = useMemo(() => {
    let start = ""; let end = "";
    if (range === "custom") { start = from; end = to; }
    else { const r = RANGES.find((x) => x.id === range)!; start = r.start(); end = r.end(); }
    return items.filter((it) => (!start || it.day >= start) && (!end || it.day <= end) && (showLogin || !it.isLogin));
  }, [items, range, from, to, showLogin]);

  const summary = useMemo(() => {
    const work = inRange.filter((it) => !it.isLogin);
    const byUser = new Map<string, number>();
    for (const it of work) byUser.set(it.name, (byUser.get(it.name) ?? 0) + 1);
    const top = [...byUser.entries()].sort((a, b) => b[1] - a[1])[0];
    return { total: work.length, check: work.filter((it) => it.check).length, top };
  }, [inRange]);

  const catCount = useMemo(() => {
    const m: Partial<Record<CatId, number>> = {};
    for (const it of inRange) m[it.cat] = (m[it.cat] ?? 0) + 1;
    return m;
  }, [inRange]);

  const filtered = useMemo(
    () => inRange.filter((it) => (!user || it.username === user) && (!cat || it.cat === cat) && (!onlyCheck || it.check)),
    [inRange, user, cat, onlyCheck],
  );

  const paged = usePaged(filtered, PAGE, [debouncedQ, range, from, to, user, cat, onlyCheck, showLogin]);
  const shown = paged.slice;
  const groups = useMemo(() => groupRows(shown), [shown]);
  const filtering = Boolean(user || cat || onlyCheck || debouncedQ);

  return (
    <Panel className="mx-auto max-w-4xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="sr-only text-lg font-extrabold">Riwayat Aktivitas</h2>
          <p className="mt-1 text-xs text-muted">Pantau perubahan penting: transaksi, stok, harga, kas, dan shift.</p>
        </div>
        <ExpandGroup align="end">
          <ExpandButton icon={<Download />} label="Ekspor CSV" disabled={filtered.length === 0} onClick={() => exportCsv(filtered)} />
        </ExpandGroup>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
        <div className="rounded-xl border border-line px-3 py-2.5">
          <div className="text-xl font-extrabold">{summary.total}</div>
          <div className="text-[11px] text-muted">Aktivitas</div>
        </div>
        <button
          type="button"
          onClick={() => setOnlyCheck((v) => !v)}
          aria-pressed={onlyCheck}
          className={`rounded-xl border px-3 py-2.5 text-left transition ${onlyCheck ? "border-red-300 bg-red-50" : "border-line hover:border-slate-300"}`}
        >
          <div className={`text-xl font-extrabold ${summary.check ? "text-red-600" : ""}`}>{summary.check}</div>
          <div className="text-[11px] text-muted">Perlu dicek</div>
        </button>
        <div className="rounded-xl border border-line px-3 py-2.5">
          <div className="truncate text-sm font-extrabold leading-7">{summary.top ? summary.top[0] : "-"}</div>
          <div className="text-[11px] text-muted">{summary.top ? `Paling aktif (${summary.top[1]})` : "Paling aktif"}</div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {RANGES.map((r) => (
          <Chip key={r.id} active={range === r.id} onClick={() => setRange(r.id)}>{r.label}</Chip>
        ))}
        <Chip active={range === "custom"} onClick={() => setRange("custom")}>Pilih tanggal</Chip>
      </div>
      {range === "custom" ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
          <input type="date" aria-label="Dari tanggal" className={`${inputClass} !h-9 !w-auto`} value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          <span>sampai</span>
          <input type="date" aria-label="Sampai tanggal" className={`${inputClass} !h-9 !w-auto`} value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <SearchInput onClear={() => { setQ(""); }} wrapClassName="min-w-0 flex-1 basis-56" className={`${inputClass}`} placeholder="Cari aktivitas, pengguna, nomor nota..." value={q} onChange={(e) => setQ(e.target.value)} />
        <select className={`${inputClass} !w-auto`} aria-label="Filter pengguna" value={user} onChange={(e) => setUser(e.target.value)}>
          <option value="">Semua pengguna</option>
          {users.map(([u, n]) => <option key={u} value={u}>{n}</option>)}
        </select>
        <ExpandGroup align="end" className="self-start">
          <ExpandButton
            label="Reset"
            icon={<RotateCcw />}
            disabled={!(q.trim() || user || cat || onlyCheck || showLogin || range !== "today")}
            onClick={() => { setQ(""); setRange("today"); setFrom(shiftDay(-6)); setTo(shiftDay(0)); setUser(""); setCat(""); setOnlyCheck(false); setShowLogin(false); }}
          />
        </ExpandGroup>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Chip active={cat === ""} onClick={() => setCat("")}>Semua jenis</Chip>
        {CAT_ORDER.filter((c) => c !== "akses" || showLogin || catCount.akses).map((c) => (
          <Chip key={c} active={cat === c} onClick={() => setCat(cat === c ? "" : c)}>
            {CATS[c].label}{catCount[c] ? ` (${catCount[c]})` : ""}
          </Chip>
        ))}
        <label className="ml-auto inline-flex cursor-pointer items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={showLogin} onChange={(e) => setShowLogin(e.target.checked)} />
          Tampilkan login
        </label>
      </div>

      <div className="mt-4">
        {loading && groups.length === 0 ? <div className="py-8 text-center text-sm text-muted">Memuat aktivitas...</div> : null}
        {!loading && groups.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted">
            {filtering ? "Tidak ada aktivitas yang cocok dengan filter ini." : "Belum ada aktivitas penting pada periode ini."}
            {!showLogin && !filtering ? <div className="mt-1 text-xs">Centang "Tampilkan login" untuk melihat riwayat masuk.</div> : null}
          </div>
        ) : null}

        {groups.map((g) => (
          <section key={g.key} className="mb-4">
            <h3 className="sticky top-0 z-10 bg-white/95 py-1.5 text-xs font-extrabold text-muted backdrop-blur">{dayLabel(g.key)}</h3>
            <ul className="mt-1 space-y-3">
              {g.items.map((it) => {
                const id = String(it.first.id);
                const isOpen = open === id;
                const meta = CATS[it.first.cat];
                const Icon = meta.icon;
                return (
                  <li key={id} className={`overflow-hidden rounded-xl border border-l-4 shadow-md shadow-slate-900/5 ${it.first.check ? "border-red-300 border-l-red-600 bg-red-50/40" : "border-slate-300 border-l-slate-800 bg-white"}`}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? "" : id)}
                      className="flex w-full items-start gap-3 px-3 py-3 text-left hover:bg-slate-50"
                    >
                      <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg ${meta.badge}`} title={meta.label}>
                        <Icon size={16} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                          <span className="text-[15px] font-extrabold break-words text-slate-900">{it.first.title}</span>
                          {it.count > 1 ? <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold">×{it.count}</span> : null}
                          {it.first.check ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">
                              <AlertTriangle size={11} /> Perlu dicek
                            </span>
                          ) : null}
                        </span>
                        {it.first.changes.length ? (
                          <span className="mt-1.5 block divide-y divide-line rounded-lg border border-line bg-white">
                            {it.first.changes.some((c) => pecahPerubahan(c)) ? <JudulKolom /> : null}
                            {(isOpen ? it.first.changes : it.first.changes.slice(0, 5)).map((c, n) => <Change key={n} text={c} />)}
                            {!isOpen && it.first.changes.length > 5 ? <span className="block px-3 py-1.5 text-xs font-bold text-blue-700">+{it.first.changes.length - 5} rincian lain, klik untuk melihat semua</span> : null}
                          </span>
                        ) : null}
                        <span className="mt-1 block text-xs text-slate-600">
                          <b className="text-slate-800">{it.first.name}</b> · {meta.label}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-xs font-bold whitespace-nowrap text-slate-700">
                        {it.count > 1 ? `${timeOnly(it.last.ts)}–${timeOnly(it.first.ts)}` : timeOnly(it.first.ts)}
                        <ChevronDown size={14} className={`transition ${isOpen ? "rotate-180" : ""}`} />
                      </span>
                    </button>

                    {isOpen ? (
                      <dl className="mx-3 mb-3 sm:ml-14 grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1 rounded-2xl border border-slate-200/70 bg-slate-50 p-4 text-xs">
                        <dt className="text-muted">Waktu</dt>
                        <dd>{fullTime(it.first.ts)} <span className="text-muted">({agoLabel(it.first.ts)})</span></dd>
                        <dt className="text-muted">Pengguna</dt>
                        <dd>{it.first.name} <span className="text-muted">@{it.first.username}</span></dd>
                        {it.count > 1 ? (
                          <>
                            <dt className="text-muted">Terjadi pada</dt>
                            <dd>{it.all.map((x) => timeOnly(x.ts)).join(", ")}</dd>
                          </>
                        ) : null}
                        {/^(Ubah barang (?!masuk )|Tambah barang (?!ke ))/.test(it.first.action) ? (
                          <dd className="col-span-2 mt-1">
                            <button
                              type="button"
                              disabled={mencari === id}
                              onClick={() => void lihatBarang(id)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
                            >
                              <Package size={14} /> {mencari === id ? "Mengambil..." : "Lihat barang"}
                            </button>
                          </dd>
                        ) : null}
                        {it.all.some((x) => x.trash_id) ? (
                          <>
                            <dt className="text-muted">Pemulihan</dt>
                            <dd className="flex flex-col gap-2">
                              {it.all.filter((x) => x.trash_id).map((x) => (
                                x.trash_restored_at ? (
                                  <span key={String(x.id)} className="text-emerald-700">Sudah dipulihkan ({fullTime(x.trash_restored_at)})</span>
                                ) : canRestore ? (
                                  <button
                                    key={String(x.id)}
                                    type="button"
                                    disabled={restoring === x.trash_id}
                                    onClick={() => void pulihkan(x)}
                                    className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
                                  >
                                    <RotateCcw size={13} /> {restoring === x.trash_id ? "Memulihkan..." : `Pulihkan${it.count > 1 ? ` (${timeOnly(x.ts)})` : ""}`}
                                  </button>
                                ) : (
                                  <span key={String(x.id)} className="text-muted">Hanya Admin 1 yang bisa memulihkan</span>
                                )
                              ))}
                            </dd>
                          </>
                        ) : null}
                      </dl>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {filtered.length > 0 ? <PageBar page={paged.page} total={paged.total} perPage={paged.perPage} unit="aktivitas" onPage={paged.setPage} /> : null}
      </div>

      {pilihan.length ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={() => setPilihan([])}>
          <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-2xl bg-panel p-4" onClick={(e) => e.stopPropagation()}>
            <p className="mb-2 text-sm font-extrabold">Ada {pilihan.length} barang dengan nama ini, pilih salah satu</p>
            {pilihan.map((p) => (
              <button key={p.id} type="button" onClick={() => { setPilihan([]); setDetail(p); }} className="mb-2 block w-full rounded-xl border border-line px-3 py-2 text-left hover:bg-slate-50">
                <b className="block text-sm">{p.nama}</b>
                <span className="block text-xs text-slate-600">{p.partNumber || "-"} · {p.merek || "-"} · stok {p.stok} {p.satuan}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {detail ? <ProductDetailModal item={detail} onClose={() => setDetail(null)} showHargaBeli={me.role === "Admin"} /> : null}
    </Panel>
  );
}
