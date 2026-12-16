import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Database, Home, Info, Search, X } from "lucide-react";
import type { ComponentType, ReactNode } from "react";

/**
 * Kepala halaman: remah roti (Beranda / Grup / Halaman), kotak ikon biru, judul besar, dan lencana opsional di kanan.
 * Dipasang otomatis oleh shell untuk semua halaman, jadi tampilan judul seragam.
 */
export function PageHeader({
  crumbs,
  title,
  icon: Icon,
  badge,
}: {
  crumbs: string[];
  title: string;
  icon?: ComponentType<{ className?: string }>;
  badge?: string;
}) {
  return (
    <div className="no-print mb-4">
      <nav aria-label="Remah roti" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-500">
        <Home className="size-4 text-blue-800" aria-hidden />
        {crumbs.map((c, i) => (
          <span key={`${c}-${i}`} className="flex items-center gap-1.5">
            <span aria-hidden>/</span>
            <span className={i === crumbs.length - 1 ? "font-semibold text-blue-900" : ""}>{c}</span>
          </span>
        ))}
      </nav>
      <div className="mt-2 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {Icon ? (
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-blue-500 to-blue-700 text-white shadow-[0_6px_16px_rgba(37,99,235,0.35)]">
              <Icon className="size-6" />
            </span>
          ) : null}
          <h2 className="truncate text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[1.75rem]">{title}</h2>
        </div>
        {badge ? (
          <span className="hidden shrink-0 items-center gap-2 rounded-full bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-800 ring-1 ring-emerald-200 sm:inline-flex">
            <span className="size-2.5 rounded-full bg-emerald-500" aria-hidden />
            {badge}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Kolom cari lebar dengan ikon kaca pembesar di kiri. */
export function SearchField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const filled = value !== "";
  return (
    <label className="flex h-12 w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] focus-within:border-accent focus-within:ring-2 focus-within:ring-blue-100">
      <Search className="size-5 shrink-0 text-slate-500" aria-hidden />
      <input
        className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-500 [&::-webkit-search-cancel-button]:hidden"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // Esc pertama menghapus teks saja; dialog di belakangnya baru tertutup pada Esc berikutnya.
          if (e.key === "Escape" && filled) { e.preventDefault(); e.stopPropagation(); onChange(""); }
        }}
      />
      {filled ? (
        <button
          type="button"
          title="Hapus teks pencarian (Esc)"
          aria-label="Hapus teks pencarian"
          className="-mr-2 grid size-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          onClick={(e) => {
            e.preventDefault();
            onChange("");
            e.currentTarget.parentElement?.querySelector("input")?.focus();
          }}
        >
          <X className="mjs-ico size-4" aria-hidden />
        </button>
      ) : null}
    </label>
  );
}

/** Banner biru muda untuk catatan penting di atas tabel. */
export function InfoBanner({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl bg-blue-50 px-4 py-2.5 text-sm text-blue-950 ring-1 ring-blue-100">
      <Info className="mt-0.5 size-4 shrink-0 text-blue-700" aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function windowPages(page: number, pages: number): (number | "…")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: (number | "…")[] = [1];
  const from = Math.max(2, page - 1);
  const to = Math.min(pages - 1, page + 1);
  if (from > 2) out.push("…");
  for (let n = from; n <= to; n++) out.push(n);
  if (to < pages - 1) out.push("…");
  out.push(pages);
  return out;
}

/** Baris "Total Data : 45" di kiri dan pager angka « ‹ 1 2 3 › » di kanan. */
export function NumberPager({ page, total, perPage, onPage, unit = "Data", scroll = true, footer = false }: { page: number; total: number; perPage: number; onPage: (page: number) => void; unit?: string; scroll?: boolean; /** Mode bawah tabel: kiri tampil "Menampilkan 1 – 15 dari 45 data", pager tetap di kanan. */ footer?: boolean }) {
  const pages = Math.max(1, Math.ceil(total / Math.max(1, perPage)));
  const go = (next: number) => {
    const n = Math.min(pages, Math.max(1, next));
    if (n === page) return;
    onPage(n);
    if (scroll && typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const base = "grid size-9 place-items-center rounded-xl border text-sm font-bold transition-colors disabled:opacity-40";
  const idle = "border-slate-200 bg-white text-slate-700 hover:bg-slate-50";
  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-2">
      {footer ? (
        <span className="text-sm font-medium text-slate-600">
          {total === 0 ? "Tidak ada data" : `Menampilkan ${((Math.min(page, pages) - 1) * perPage + 1).toLocaleString("id-ID")} – ${Math.min(Math.min(page, pages) * perPage, total).toLocaleString("id-ID")} dari ${total.toLocaleString("id-ID")} ${unit.toLowerCase()}`}
        </span>
      ) : (
        <span className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-4 py-2 text-sm font-extrabold text-blue-900 ring-1 ring-blue-100">
          <Database className="size-4 text-blue-700" aria-hidden />
          Total {unit} : {total.toLocaleString("id-ID")}
        </span>
      )}
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label="Halaman pertama" className={`${base} ${idle}`} disabled={page <= 1} onClick={() => go(1)}><ChevronsLeft className="size-4" /></button>
        <button type="button" aria-label="Halaman sebelumnya" className={`${base} ${idle}`} disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft className="size-4" /></button>
        {windowPages(page, pages).map((n, i) =>
          n === "…" ? (
            <span key={`gap-${i}`} className="px-1 text-slate-500" aria-hidden>…</span>
          ) : (
            <button key={n} type="button" aria-label={`Halaman ${n}`} aria-current={n === page ? "page" : undefined} className={`${base} ${n === page ? "border-blue-600 bg-blue-600 text-white shadow-sm" : idle}`} onClick={() => go(n)}>{n}</button>
          ),
        )}
        <button type="button" aria-label="Halaman berikutnya" className={`${base} ${idle}`} disabled={page >= pages} onClick={() => go(page + 1)}><ChevronRight className="size-4" /></button>
        <button type="button" aria-label="Halaman terakhir" className={`${base} ${idle}`} disabled={page >= pages} onClick={() => go(pages)}><ChevronsRight className="size-4" /></button>
      </div>
    </div>
  );
}
