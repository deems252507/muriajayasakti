import type { ReactNode } from "react";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";

/**
 * Kerangka layar status gelap (404 dan error): angka/kata besar yang memudar ke bawah, satu kalimat penjelasan,
 * lalu tombol aksi. Latar memakai gradasi biru-tua yang sama dengan sidebar aplikasi.
 * `embedded` = tampil di dalam area halaman (kerangka menu tetap terlihat), bukan menutup seluruh layar.
 */
export function StatusScreen({
  code,
  visual,
  description,
  detail,
  actions,
  embedded = false,
}: {
  code: string;
  /** Gambar pengganti angka/kata besar (misal router saat koneksi bermasalah). */
  visual?: ReactNode;
  description: ReactNode;
  detail?: string;
  actions: ReactNode;
  embedded?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative flex w-full items-center justify-center overflow-hidden bg-gradient-to-b from-[#121a2b] to-[#0b1220] text-white",
        embedded ? "min-h-[65dvh] rounded-2xl" : "fixed inset-0 z-50 min-h-dvh overflow-y-auto",
      )}
    >
      <Empty>
        <EmptyHeader className={visual ? "max-w-md md:max-w-xl" : undefined}>
          {visual ? (
            <>
              {visual}
              <EmptyTitle className="mt-2 text-xl font-bold text-white md:mt-4 md:text-3xl">{code}</EmptyTitle>
              <EmptyDescription className="text-balance text-white/80 md:text-base/relaxed">{description}</EmptyDescription>
            </>
          ) : (
            <>
              <EmptyTitle className="mask-b-from-20% mask-b-to-80% text-7xl font-extrabold sm:text-9xl">{code}</EmptyTitle>
              <EmptyDescription className="-mt-6 text-balance text-white/80 sm:-mt-8">{description}</EmptyDescription>
            </>
          )}
          {detail ? <p className="mt-2 max-w-full text-xs break-words text-white/50">{detail}</p> : null}
        </EmptyHeader>
        <EmptyContent>
          <div className="flex flex-wrap justify-center gap-2">{actions}</div>
        </EmptyContent>
      </Empty>
    </div>
  );
}

