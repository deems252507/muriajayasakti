import { X } from "lucide-react";
import type { ReactNode } from "react";

/** Kepala biru dan kaki bergelombang yang dipakai bersama. Ganti gambarnya cukup di sini. */
export function BingkaiKepala({ judul, ikon, onClose }: { judul: string; ikon?: ReactNode; onClose: () => void }) {
  return (
    <div className="relative flex min-h-16 shrink-0 items-center gap-3 overflow-hidden bg-[#0b2a66] px-4 py-2 text-white sm:px-5">
      <img src="/brand/detail-garis.webp" alt="" className="pointer-events-none absolute right-40 top-0 hidden h-full sm:block" />
      {ikon}
      <h2 className="relative mr-auto min-w-0 text-lg font-extrabold sm:text-xl">{judul}</h2>
      <img src="/brand/detail-mobil.webp" alt="" className="pointer-events-none relative -my-2 hidden h-16 sm:block" />
      <button type="button" aria-label="Tutup" onClick={onClose} className="relative grid size-10 shrink-0 place-items-center rounded-full bg-white text-[#0b2a66]"><X className="size-5" /></button>
    </div>
  );
}

export function BingkaiKaki({ children, ramping = false }: { children: ReactNode; /** Hiasan dibatasi tingginya, untuk dialog yang lebar. */ ramping?: boolean }) {
  return (
    <div className="shrink-0 bg-white">
      <div className="relative z-10 grid grid-cols-2 gap-2 px-3 pt-2 sm:flex sm:flex-wrap sm:items-center sm:px-4 [&>span]:hidden sm:[&>span]:block [&>button]:justify-center">{children}</div>
      <img src="/brand/detail-kaki.webp" alt="" className={`${ramping ? "h-14 object-cover " : ""}pointer-events-none mt-1 block w-full sm:-mt-5 [@media(max-height:700px)]:mt-0 [@media(max-height:700px)]:h-3 [@media(max-height:700px)]:object-cover`} />
    </div>
  );
}
