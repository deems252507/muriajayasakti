import { Inbox } from "lucide-react";
import type { ReactNode } from "react";

/** Kerangka abu-abu saat data masih dimuat (menggantikan tabel kosong atau tulisan "Memuat"). */
export function SkeletonBlock({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Memuat data" className="animate-pulse space-y-3 py-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="h-4 w-20 rounded bg-slate-200" />
          <div className="h-4 flex-1 rounded bg-slate-200" />
          <div className="h-4 w-24 rounded bg-slate-200" />
        </div>
      ))}
    </div>
  );
}

/** Baris kerangka di dalam <tbody> saat data tabel masih dimuat. */
export function TableSkeleton({ rows = 6, cols }: { rows?: number; cols: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r} className="animate-pulse" aria-hidden>
          {Array.from({ length: cols }).map((_, c) => (
            <td key={c} className="px-3 py-4">
              <div className={`h-4 rounded bg-slate-200 ${c === 0 ? "w-20" : c === 3 ? "w-full" : "w-3/4"}`} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/** Keadaan kosong yang mengajak: judul singkat, satu kalimat petunjuk, dan (opsional) tombol aksi. */
export function EmptyState({ title, hint, action }: { title: ReactNode; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 px-4 py-10 text-center">
      <div className="grid size-12 place-items-center rounded-full bg-slate-100 text-slate-500"><Inbox className="size-6" aria-hidden /></div>
      <p className="mt-2 text-sm font-bold text-slate-800">{title}</p>
      {hint ? <p className="max-w-md text-xs text-slate-600">{hint}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
