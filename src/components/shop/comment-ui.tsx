import { useNavigate, useRouteContext, useRouterState } from "@tanstack/react-router";
import { Check, MessageSquare, MessageSquareText, RotateCcw, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ItemComments } from "@/components/shop/item-comments";
import { dateTime } from "@/components/shop/chat-time";
import { confirmDialog } from "@/lib/confirm";
import { itemCommentDelete, itemCommentDeleteTarget, itemCommentHistory, itemCommentPurgeDone, itemCommentResolve, itemCommentResolveTarget, itemCommentSummary, itemCommentTagged } from "@/lib/shop/api";

export type CommentTarget = { kind: string; ref: string; label: string };
/** count = komentar yang belum selesai (dipakai untuk warna), total = semua termasuk yang sudah selesai (riwayat). */
export type CommentMark = { count: number; total: number; tagged: number };

/** Buka jendela komentar dari mana saja (halaman, kartu pemberitahuan, notifikasi HP). */
export function openComment(target: CommentTarget) {
  window.dispatchEvent(new CustomEvent("mjs-open-comment", { detail: target }));
}

/**
 * Dipasang di halaman daftar yang punya pencarian/filter/halaman. Saat Admin diarahkan ke sebuah baris yang tidak tampil
 * (tersaring atau di halaman lain), halaman diminta mengosongkan filter dan mencari baris itu lewat apply(target).
 */
export function useCommentFinder(kind: string, apply: (target: CommentTarget) => void) {
  const ref = useRef(apply);
  ref.current = apply;
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent).detail as CommentTarget | undefined;
      if (d?.kind === kind) ref.current(d);
    };
    window.addEventListener("mjs-find-comment", h);
    return () => window.removeEventListener("mjs-find-comment", h);
  }, [kind]);
}

/** Halaman tempat tiap jenis komentar berada (untuk mengarahkan Admin yang di-tag ke lokasinya). */
export const COMMENT_ROUTE: Record<string, { to: string; name: string }> = {
  barang: { to: "/barang", name: "Daftar Sparepart" },
  nota: { to: "/riwayat", name: "Riwayat Transaksi" },
  mitra: { to: "/mitra", name: "Pelanggan / Supplier" },
  masuk: { to: "/pemasok", name: "Barang Masuk Pemasok" },
  retur: { to: "/retur", name: "Retur & Tukar" },
  shift: { to: "/kas", name: "Kas Kasir" },
};

/** Pergi ke halaman barisnya, gulir + sorot barisnya, lalu buka komentarnya (dipakai notifikasi, kotak komentar, klik notifikasi HP). */
export function goToComment(target: CommentTarget) {
  window.dispatchEvent(new CustomEvent("mjs-goto-comment", { detail: target }));
}

/** Jendela yang dipasang di <body>: header Shell memakai backdrop-blur sehingga elemen "fixed" di dalamnya ikut terkurung di header. */
function Portal({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(children, document.body);
}

/** Baris yang benar-benar terlihat dengan penanda data-cmt (elemen display:none tidak bisa digulir). */
function findRow(target: CommentTarget) {
  const key = `${target.kind}:${target.ref}`;
  return Array.from(document.querySelectorAll<HTMLElement>("[data-cmt]")).find((n) => n.dataset.cmt === key && n.getClientRects().length > 0) ?? null;
}

/**
 * Gulir ke baris (tanpa animasi halus yang gampang terbatal) dan kedipkan. Digulir ulang beberapa kali karena tabel sering
 * bergeser tingginya saat data/tanda komentar selesai dimuat. Mengembalikan true bila barisnya ketemu.
 */
function flashRow(target: CommentTarget) {
  const el = findRow(target);
  if (!el) return false;
  const center = () => {
    const cur = findRow(target);
    if (cur) cur.scrollIntoView({ behavior: "auto", block: "center" });
  };
  center();
  el.classList.remove("mjs-cmt-flash");
  void el.offsetWidth; // mulai ulang animasi
  el.classList.add("mjs-cmt-flash");
  for (const ms of [200, 600, 1300]) window.setTimeout(center, ms);
  window.setTimeout(() => findRow(target)?.classList.remove("mjs-cmt-flash"), 4600);
  return true;
}

/** Tanda komentar untuk daftar baris: { ref: { count, tagged } }. Segar otomatis. */
export function useCommentMarks(kind: string, refs: Array<string | number>) {
  const [marks, setMarks] = useState<Record<string, CommentMark>>({});
  const key = refs.join("|");
  useEffect(() => {
    let alive = true;
    const run = () => {
      if (!refs.length) { setMarks({}); return; }
      void itemCommentSummary({ data: { kind, refs: refs.map(String) } })
        .then((rows) => { if (alive) setMarks(Object.fromEntries(rows.map((r) => [r.ref, { count: r.count, total: r.total, tagged: r.tagged }]))); })
        .catch(() => undefined);
    };
    run();
    const timer = window.setInterval(() => { if (!document.hidden) run(); }, 20000);
    window.addEventListener("mjs-comment-changed", run);
    window.addEventListener("focus", run);
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener("mjs-comment-changed", run); window.removeEventListener("focus", run); };
  }, [kind, key]);
  return marks;
}

/**
 * Ikon komentar di baris yang SUDAH punya komentar (baris kosong tidak ada tombol; komentar baru ditulis lewat klik kanan / tekan lama).
 * Kuning = ada komentar. Ungu berkedip = ada komentar yang men-tag Anda dan belum dibuka.
 */
export function CommentButton({ kind, refId, label, mark, size = "h-8 w-8" }: { kind: string; refId: string | number; label: string; mark?: CommentMark; size?: string }) {
  const count = mark?.count ?? 0;
  const total = mark?.total ?? count;
  const tagged = mark?.tagged ?? 0;
  if (total === 0) return null;
  // Semua komentarnya sudah selesai: tombol hijau kecil, hanya untuk membuka riwayat.
  if (count === 0) {
    return (
      <button
        type="button"
        title={`${total} komentar, semuanya sudah selesai (lihat riwayat)`}
        aria-label="Riwayat komentar selesai"
        className={`relative inline-grid ${size} shrink-0 place-items-center rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100`}
        onClick={(e) => { e.stopPropagation(); openComment({ kind, ref: String(refId), label }); }}
      >
        <Check className="h-4 w-4" />
      </button>
    );
  }
  return (
    <button
      type="button"
      title={tagged ? "Anda di-tag di komentar ini" : `${count} komentar`}
      aria-label="Komentar"
      className={`relative inline-grid ${size} shrink-0 place-items-center rounded-lg border ${tagged ? "mjs-attn border-violet-500 bg-violet-600 text-white hover:bg-violet-700" : "border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-200"}`}
      onClick={(e) => { e.stopPropagation(); openComment({ kind, ref: String(refId), label }); }}
    >
      <MessageSquare className="h-4 w-4" />
      <span className={`absolute -right-1.5 -top-1.5 grid min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold leading-4 text-white ${tagged ? "bg-red-500" : "bg-amber-600"}`}>{count}</span>
    </button>
  );
}

/* ---------- klik kanan (komputer) / tekan lama (HP) pada baris ---------- */

const INTERACTIVE = "button, a, input, select, textarea, label, summary, [role=button]";
const LONG_PRESS_MS = 550;
let pressTimer: ReturnType<typeof setTimeout> | null = null;
let pressX = 0;
let pressY = 0;
let lastLongPress = 0; // dipakai untuk membatalkan "klik" yang ikut muncul setelah tekan lama

function clearPress() {
  if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
}

function openMenu(x: number, y: number, target: CommentTarget, count: number) {
  window.dispatchEvent(new CustomEvent("mjs-comment-menu", { detail: { x, y, target, count } }));
}

/**
 * Tanda komentar + penangan klik kanan/tekan lama untuk daftar baris.
 *  - marks: { nomor: { count, tagged } } untuk CommentButton
 *  - row(ref, label): sebarkan ke <tr>/<li> ({...comments.row(ref, label)}); baris yang punya komentar diberi garis warna di tepi kiri
 * Hanya Admin yang mendapat klik kanan/tekan lama. Shift + klik kanan tetap membuka menu bawaan browser.
 */
export function useComments(kind: string, refs: Array<string | number>) {
  const marks = useCommentMarks(kind, refs);
  const role = useRouteContext({ from: "/_shop", select: (c) => (c as unknown as { me: { role: string } }).me.role });
  const isAdmin = role === "Admin";
  function row(ref: string | number, label: string): HTMLAttributes<HTMLElement> {
    const key = String(ref);
    const m = marks[key];
    const style: CSSProperties = {};
    if (m?.tagged) style.boxShadow = "inset 4px 0 0 #7c3aed";
    else if (m?.count) style.boxShadow = "inset 4px 0 0 #f59e0b";
    const attrs = { "data-cmt": `${kind}:${key}` } as HTMLAttributes<HTMLElement>;
    if (!isAdmin) return { ...attrs, style };
    const target: CommentTarget = { kind, ref: key, label };
    const count = m?.total ?? m?.count ?? 0;
    style.WebkitTouchCallout = "none";
    return {
      ...attrs,
      style,
      onContextMenu: (e) => {
        if (e.shiftKey || (e.target as HTMLElement).closest(INTERACTIVE)) return;
        e.preventDefault();
        openMenu(e.clientX, e.clientY, target, count);
      },
      onTouchStart: (e) => {
        clearPress();
        if (e.touches.length !== 1 || (e.target as HTMLElement).closest(INTERACTIVE)) return;
        const t = e.touches[0];
        pressX = t.clientX;
        pressY = t.clientY;
        pressTimer = setTimeout(() => {
          pressTimer = null;
          lastLongPress = Date.now();
          try { navigator.vibrate?.(30); } catch { /* abaikan */ }
          openMenu(pressX, pressY, target, count);
        }, LONG_PRESS_MS);
      },
      onTouchMove: (e) => {
        const t = e.touches[0];
        if (t && Math.hypot(t.clientX - pressX, t.clientY - pressY) > 10) clearPress();
      },
      onTouchEnd: clearPress,
      onTouchCancel: clearPress,
      onClickCapture: (e) => {
        if (Date.now() - lastLongPress < 800) { e.preventDefault(); e.stopPropagation(); }
      },
    };
  }
  return { marks, row };
}

/** Menu kecil "Komentar" yang muncul di titik klik kanan / tekan lama. */
function CommentMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; target: CommentTarget; count: number; at: number } | null>(null);
  const menuRef = useRef(menu);
  menuRef.current = menu;
  useEffect(() => {
    const onMenu = (e: Event) => {
      const d = (e as CustomEvent).detail as { x: number; y: number; target: CommentTarget; count: number };
      setMenu({ ...d, at: Date.now() });
    };
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    window.addEventListener("mjs-comment-menu", onMenu);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mjs-comment-menu", onMenu);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  if (!menu) return null;
  // Klik yang ikut muncul tepat setelah tekan lama jangan langsung menutup atau memilih menu.
  const tooSoon = () => Date.now() - (menuRef.current?.at ?? 0) < 500;
  const width = 232;
  const left = Math.max(8, Math.min(menu.x, window.innerWidth - width - 8));
  const top = Math.max(8, Math.min(menu.y + 14, window.innerHeight - 110));
  return (
    <Portal><div className="fixed inset-0 z-[60]" onClick={() => { if (!tooSoon()) setMenu(null); }} onContextMenu={(e) => { e.preventDefault(); if (!tooSoon()) setMenu(null); }}>
      <div className="absolute overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl" style={{ left, top, width }} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
        <p className="truncate border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] font-bold text-slate-500">{menu.target.label || "Komentar"}</p>
        <button
          type="button"
          className="flex h-11 w-full items-center gap-2 px-3 text-left text-sm font-semibold text-slate-800 hover:bg-violet-50"
          onClick={() => { if (tooSoon()) return; const t = menu.target; setMenu(null); openComment(t); }}
        >
          <MessageSquare className="h-4 w-4 text-violet-700" />
          {menu.count > 0 ? `Lihat / tulis komentar (${menu.count})` : "Tulis komentar"}
        </button>
      </div>
    </div></Portal>
  );
}

/** Dipasang sekali di Shell: jendela komentar + Kotak Komentar (daftar semua tag untuk saya). */
export function CommentHost({ unread }: { unread: number }) {
  const [target, setTarget] = useState<CommentTarget | null>(null);
  const [inbox, setInbox] = useState(false);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const runId = useRef(0);

  useEffect(() => {
    // Pindah ke halaman yang benar, sorot barisnya, baru buka komentarnya.
    const go = (d: CommentTarget, openAfter: boolean) => {
      const dest = COMMENT_ROUTE[d.kind];
      const id = ++runId.current;
      setInbox(false);
      setTarget(null);
      if (dest && pathRef.current !== dest.to) void navigate({ to: dest.to });
      const started = Date.now();
      let findSent = false;
      toast.loading("Mencari barisnya...", { id: "cmt-find" });
      // Baris tidak tampil (tersaring / halaman lain): minta halamannya mencari baris itu, dengan filter dikosongkan.
      const sendFind = async () => {
        let t = d;
        if (!t.label) {
          try {
            const inbox = await itemCommentTagged();
            const hit = inbox.find((r) => r.kind === d.kind && r.ref === d.ref);
            if (hit) t = { ...d, label: hit.label };
          } catch { /* abaikan */ }
        }
        if (id === runId.current) window.dispatchEvent(new CustomEvent("mjs-find-comment", { detail: t }));
      };
      const tryFind = () => {
        if (id !== runId.current) return; // ada perintah yang lebih baru (toast-nya dipakai perintah baru)
        const onPage = !dest || pathRef.current === dest.to;
        if (onPage && flashRow(d)) {
          toast.dismiss("cmt-find");
          if (openAfter) window.setTimeout(() => { if (id === runId.current) setTarget(d); }, 700);
          return;
        }
        const elapsed = Date.now() - started;
        if (onPage && !findSent && elapsed > 1200) { findSent = true; void sendFind(); }
        if (elapsed > 9000) {
          toast.dismiss("cmt-find");
          if (openAfter) setTarget(d);
          if (dest) toast.info(`Barisnya tidak ketemu di ${dest.name} (mungkin sudah dihapus). Komentarnya tetap dibuka.`);
          return;
        }
        window.setTimeout(tryFind, 200);
      };
      window.setTimeout(tryFind, 120);
    };
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent).detail as CommentTarget | undefined;
      if (d?.kind && d.ref) { runId.current++; setInbox(false); setTarget(d); }
    };
    const onGoto = (e: Event) => {
      const d = (e as CustomEvent).detail as CommentTarget | undefined;
      if (d?.kind && d.ref) go(d, true);
    };
    const onLocate = (e: Event) => {
      const d = (e as CustomEvent).detail as CommentTarget | undefined;
      if (d?.kind && d.ref) go(d, false);
    };
    window.addEventListener("mjs-open-comment", onOpen);
    window.addEventListener("mjs-goto-comment", onGoto);
    window.addEventListener("mjs-locate-comment", onLocate);
    // Dibuka dari klik notifikasi HP saat aplikasi belum terbuka: #komentar=jenis:nomor
    const m = /^#komentar=([a-z]+):(.+)$/.exec(decodeURIComponent(window.location.hash));
    if (m) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
      go({ kind: m[1], ref: m[2], label: "" }, true);
    }
    return () => {
      window.removeEventListener("mjs-open-comment", onOpen);
      window.removeEventListener("mjs-goto-comment", onGoto);
      window.removeEventListener("mjs-locate-comment", onLocate);
    };
  }, []);

  const dest = target ? COMMENT_ROUTE[target.kind] : undefined;
  return (
    <>
      <button
        type="button"
        title="Kotak komentar: tag untuk Anda dan riwayat komentar"
        aria-label="Kotak komentar"
        className={`relative grid size-10 place-items-center rounded-xl border transition-colors ${unread > 0 ? "mjs-attn border-violet-500 bg-violet-600 text-white" : "border-violet-200 bg-violet-50 text-violet-600 hover:bg-violet-100"}`}
        onClick={() => setInbox(true)}
      >
        <MessageSquareText className="size-5" strokeWidth={1.9} />
        {unread > 0 ? <span className="absolute -right-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-5 text-white">{unread > 99 ? "99+" : unread}</span> : null}
      </button>
      <CommentMenu />
      {inbox ? <InboxModal onClose={() => setInbox(false)} /> : null}
      {target ? (
        <Portal>
          <ItemComments
            kind={target.kind}
            refId={target.ref}
            label={target.label}
            locate={dest ? { name: dest.name, go: () => { const t = target; setTarget(null); window.dispatchEvent(new CustomEvent("mjs-locate-comment", { detail: t })); } } : undefined}
            onClose={() => { setTarget(null); window.dispatchEvent(new CustomEvent("mjs-comment-changed")); }}
            onChanged={() => window.dispatchEvent(new CustomEvent("mjs-comment-changed"))}
          />
        </Portal>
      ) : null}
    </>
  );
}

type HistoryRow = Awaited<ReturnType<typeof itemCommentHistory>>[number];
type TagRow = Awaited<ReturnType<typeof itemCommentTagged>>[number];
type Status = "open" | "done" | "all";
const KIND_FILTERS: Array<[string, string]> = [["", "Semua jenis"], ["barang", "Barang"], ["nota", "Nota"], ["mitra", "Pelanggan/Supplier"], ["masuk", "Barang Masuk"], ["retur", "Retur"], ["shift", "Shift Kas"]];
const STATUS_FILTERS: Array<[Status, string]> = [["open", "Belum selesai"], ["done", "Selesai"], ["all", "Semua"]];

/** Kartu satu baris di Kotak Komentar. Memakai <div role="button">, BUKAN <button>: CSS global membuat semua <button> menjadi inline-flex sehingga isinya melebar keluar kotak. */
function InboxCard({ tone, onOpen, children }: { tone: "open" | "new" | "done"; onOpen: () => void; children: ReactNode }) {
  const style = tone === "new" ? "border-violet-300 bg-violet-50 shadow-[inset_4px_0_0_#7c3aed]" : tone === "open" ? "border-amber-200 bg-white shadow-[inset_4px_0_0_#f59e0b]" : "border-emerald-200 bg-emerald-50/40 shadow-[inset_4px_0_0_#10b981]";
  return (
    <div
      role="button"
      tabIndex={0}
      className={`block w-full min-w-0 cursor-pointer overflow-hidden rounded-xl border p-3 pl-4 text-left hover:brightness-95 ${style}`}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onOpen(); } }}
    >
      {children}
    </div>
  );
}

function Chip({ tone, children }: { tone: "open" | "new" | "done"; children: ReactNode }) {
  const c = tone === "done" ? "bg-emerald-100 text-emerald-800" : tone === "new" ? "bg-violet-600 text-white" : "bg-amber-100 text-amber-800";
  return <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${c}`}>{children}</span>;
}

function ActBtn({ label, tone, onClick, children }: { label: string; tone: "green" | "amber" | "red"; onClick: () => void; children: ReactNode }) {
  const c = tone === "green" ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100" : tone === "amber" ? "border-amber-300 bg-white text-amber-800 hover:bg-amber-50" : "border-red-200 bg-white text-danger hover:bg-red-50";
  return (
    <button type="button" aria-label={label} className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold ${c}`} onClick={(e) => { e.stopPropagation(); onClick(); }}>
      {children}
    </button>
  );
}

/** Kotak komentar: tab "Men-tag saya", "Komentar saya" (riwayat yang pernah saya tulis) dan "Semua" (semua Admin), bisa dicari dan disaring Belum selesai / Selesai. */
function InboxModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<"tag" | "mine" | "all">("tag");
  const [status, setStatus] = useState<Status>("open");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [tagRows, setTagRows] = useState<TagRow[] | null>(null);
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);

  const refresh = () => { setTick((n) => n + 1); window.dispatchEvent(new CustomEvent("mjs-comment-changed")); };

  useEffect(() => {
    void itemCommentTagged().then(setTagRows).catch((e: Error) => setError(e.message));
  }, [tick]);
  useEffect(() => {
    if (tab === "tag") return;
    let alive = true;
    const timer = window.setTimeout(() => {
      void itemCommentHistory({ data: { scope: tab, q, kind, status: status === "all" ? "" : status } })
        .then((rows) => { if (alive) { setError(""); setHistory(rows); } })
        .catch((e: Error) => { if (alive) setError(e.message); });
    }, q ? 250 : 0);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [tab, q, kind, status, tick]);
  useEffect(() => { setHistory(null); }, [tab, status]);

  async function run(fn: () => Promise<unknown>, okMsg?: string) {
    if (busy) return;
    setBusy(true);
    try { await fn(); if (okMsg) toast.success(okMsg); refresh(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  const tabs: Array<["tag" | "mine" | "all", string]> = [["tag", "Men-tag saya"], ["mine", "Komentar saya"], ["all", "Semua komentar"]];
  const needle = q.trim().toLowerCase();
  const tagOpen = (tagRows ?? []).filter((r) => !r.resolved).length;
  const shownTags = (tagRows ?? []).filter((r) =>
    (status === "all" || (status === "open" ? !r.resolved : r.resolved)) &&
    (!kind || r.kind === kind) &&
    (!needle || `${r.label} ${r.body} ${r.fromName}`.toLowerCase().includes(needle)));
  const doneGroups = history?.reduce((n, r) => n + (r.doneCount > 0 ? 1 : 0), 0) ?? 0;

  async function purge() {
    const ok = await confirmDialog("Anda akan menghapus SEMUA komentar yang sudah selesai" + (kind ? ` (khusus ${KIND_FILTERS.find(([v]) => v === kind)?.[1] ?? ""})` : "") + `, dari ${doneGroups} bagian. Komentar yang belum selesai tidak ikut terhapus. Hapus tidak bisa dibatalkan. Yakin sudah tidak dibutuhkan?`, { title: "Hapus semua komentar selesai?", danger: true, confirmText: "Ya, hapus", cancelText: "Batal, simpan dulu" });
    if (!ok) return;
    await run(async () => { const r = await itemCommentPurgeDone({ data: { kind } }); toast.success(`${r.deleted} utas komentar selesai dihapus.`); });
  }

  return (
    <Portal><div className="fixed inset-0 z-50 grid place-items-end bg-ink/40 p-0 sm:place-items-center sm:p-4" onClick={onClose}>
      <div className="flex max-h-[88dvh] w-full min-w-0 flex-col overflow-hidden rounded-t-2xl bg-panel sm:max-w-lg sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-line bg-white px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-violet-700">Kotak komentar</p>
            <p className="truncate text-sm font-extrabold text-slate-900">Tag untuk Anda dan riwayat komentar</p>
          </div>
          <button type="button" aria-label="Tutup" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" onClick={onClose}><X className="h-5 w-5" /></button>
        </div>
        <div className="space-y-2 border-b border-line bg-white px-3 py-2">
          <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
            {tabs.map(([key, name]) => (
              <button key={key} type="button" aria-label={name} className={`h-9 min-w-0 flex-1 rounded-lg px-1 text-xs font-bold ${tab === key ? "bg-white text-violet-800 shadow-sm" : "text-slate-600"}`} onClick={() => setTab(key)}>
                {name}{key === "tag" && tagRows ? ` (${tagOpen})` : ""}
              </button>
            ))}
          </div>
          <div className="flex gap-1.5">
            {STATUS_FILTERS.map(([key, name]) => {
              const on = status === key;
              const color = key === "done" ? (on ? "border-emerald-600 bg-emerald-600 text-white" : "border-emerald-200 bg-white text-emerald-800") : key === "open" ? (on ? "border-amber-500 bg-amber-500 text-white" : "border-amber-200 bg-white text-amber-800") : (on ? "border-slate-700 bg-slate-700 text-white" : "border-slate-200 bg-white text-slate-600");
              return <button key={key} type="button" aria-label={name} className={`h-8 flex-1 rounded-full border text-xs font-bold ${color}`} onClick={() => setStatus(key)}>{name}</button>;
            })}
          </div>
          <div className="flex gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari barang, nota, isi komentar, nama Admin..." className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-blue-100" />
            <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Jenis" className="h-10 w-28 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-xs">
              {KIND_FILTERS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
            </select>
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden p-3">
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          {tab !== "tag" && status === "done" && doneGroups > 0 ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2">
              <p className="min-w-0 text-xs text-red-900">{doneGroups} bagian punya komentar selesai. Sudah tidak perlu? Bersihkan sekaligus.</p>
              <ActBtn label="Bersihkan semua yang selesai" tone="red" onClick={() => void purge()}><Trash2 className="h-3.5 w-3.5" /> Bersihkan</ActBtn>
            </div>
          ) : null}
          {tab === "tag" ? (
            <>
              {tagRows && shownTags.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">{tagRows.length ? (status === "open" ? "Tidak ada yang belum selesai. Mantap!" : "Tidak ada yang cocok.") : "Belum ada komentar yang men-tag Anda."}</p> : null}
              {!tagRows && !error ? <p className="py-8 text-center text-sm text-slate-500">Memuat...</p> : null}
              {shownTags.map((r) => (
                <InboxCard key={r.id} tone={r.resolved ? "done" : r.unseen ? "new" : "open"} onOpen={() => goToComment({ kind: r.kind, ref: r.ref, label: r.label })}>
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">{r.kindName}</span>
                    <span className="min-w-0 flex-1" />
                    {r.unseen && !r.resolved ? <Chip tone="new">Baru</Chip> : null}
                    {r.resolved ? <Chip tone="done">Selesai</Chip> : <Chip tone="open">Belum selesai</Chip>}
                  </div>
                  <p className="mt-1 line-clamp-2 break-words text-sm font-extrabold text-slate-900 [overflow-wrap:anywhere]">{r.label}</p>
                  <p className="mt-1 line-clamp-2 break-words text-xs text-slate-700 [overflow-wrap:anywhere]"><b>{r.fromName}</b>: {r.body}</p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">{dateTime(r.createdAt)}</span>
                    <div className="flex gap-1.5">
                      {r.resolved ? (
                        <>
                          <ActBtn label="Buka lagi" tone="amber" onClick={() => void run(() => itemCommentResolve({ data: { id: r.rootId, done: false } }))}><RotateCcw className="h-3.5 w-3.5" /> Buka lagi</ActBtn>
                          <ActBtn label="Hapus" tone="red" onClick={() => void (async () => { if (await confirmDialog(`Hapus komentar selesai pada "${r.label}" beserta balasannya? Komentar: ${r.fromName}: ${r.body.slice(0, 80)}${r.body.length > 80 ? "..." : ""}. Hapus tidak bisa dibatalkan, pastikan sudah tidak dibutuhkan.`, { title: "Yakin hapus komentar ini?", danger: true, confirmText: "Ya, hapus", cancelText: "Batal, simpan dulu" })) await run(() => itemCommentDelete({ data: { id: r.rootId } }), "Komentar dihapus."); })()}><Trash2 className="h-3.5 w-3.5" /> Hapus</ActBtn>
                        </>
                      ) : (
                        <ActBtn label="Tandai selesai" tone="green" onClick={() => void run(() => itemCommentResolve({ data: { id: r.rootId, done: true } }), "Ditandai selesai.")}><Check className="h-3.5 w-3.5" /> Selesai</ActBtn>
                      )}
                    </div>
                  </div>
                </InboxCard>
              ))}
            </>
          ) : (
            <>
              {history && history.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">{q || kind ? "Tidak ada yang cocok." : status === "open" ? "Tidak ada komentar yang belum selesai. Mantap!" : status === "done" ? "Belum ada komentar yang selesai." : tab === "mine" ? "Anda belum pernah menulis komentar." : "Belum ada komentar."}</p> : null}
              {!history && !error ? <p className="py-8 text-center text-sm text-slate-500">Memuat...</p> : null}
              {history?.map((r) => {
                const allDone = r.openCount === 0;
                return (
                  <InboxCard key={`${r.kind}:${r.ref}`} tone={allDone ? "done" : "open"} onOpen={() => goToComment({ kind: r.kind, ref: r.ref, label: r.label })}>
                    <div className="flex items-center gap-2">
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">{r.kindName}</span>
                      <span className="min-w-0 flex-1" />
                      {r.openCount > 0 ? <Chip tone="open">{r.openCount} belum selesai</Chip> : null}
                      {r.doneCount > 0 ? <Chip tone="done">{r.openCount > 0 ? `${r.doneCount} selesai` : "Selesai"}</Chip> : null}
                    </div>
                    <p className="mt-1 line-clamp-2 break-words text-sm font-extrabold text-slate-900 [overflow-wrap:anywhere]">{r.label}</p>
                    <p className="mt-1 line-clamp-2 break-words text-xs text-slate-700 [overflow-wrap:anywhere]"><b>{r.fromName}</b>: {r.body}</p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">{dateTime(r.createdAt)} · {r.count} komentar{tab === "all" && r.mineCount ? ` · ${r.mineCount} milik Anda` : ""}</span>
                      <div className="flex gap-1.5">
                        {r.openCount > 0 ? <ActBtn label="Tandai semua selesai" tone="green" onClick={() => void run(() => itemCommentResolveTarget({ data: { kind: r.kind, ref: r.ref } }), "Ditandai selesai.")}><Check className="h-3.5 w-3.5" /> Selesai</ActBtn> : null}
                        {r.doneCount > 0 ? <ActBtn label="Hapus yang selesai" tone="red" onClick={() => void (async () => { if (await confirmDialog(`Hapus ${r.doneCount} komentar selesai pada "${r.label}"${r.openCount > 0 ? ` (${r.openCount} yang belum selesai tetap ada)` : ""}? Hapus tidak bisa dibatalkan, pastikan sudah tidak dibutuhkan.`, { title: "Yakin hapus komentar selesai?", danger: true, confirmText: "Ya, hapus", cancelText: "Batal, simpan dulu" })) await run(() => itemCommentDeleteTarget({ data: { kind: r.kind, ref: r.ref, onlyDone: true } }), "Komentar selesai dihapus."); })()}><Trash2 className="h-3.5 w-3.5" /> Hapus selesai</ActBtn> : null}
                      </div>
                    </div>
                  </InboxCard>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div></Portal>
  );
}
