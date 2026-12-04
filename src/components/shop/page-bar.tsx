import { useEffect, useMemo, useState } from "react";
import { NumberPager } from "@/components/shop/page-ui";

/** True kalau layar selebar tablet/laptop. Dipakai untuk memilih tampilan tabel (lebar) atau kartu (HP). */
export function useIsWide(query = "(min-width: 768px)") {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return wide;
}

/** Pager seragam bergaya angka: chip "Total Faktur : 1.090" + « ‹ 1 2 3 › ». */
export function PageBar({ page, total, perPage, unit, onPage, scroll = true }: { page: number; total: number; perPage: number; unit: string; onPage: (page: number) => void; scroll?: boolean }) {
  const label = unit ? unit.charAt(0).toUpperCase() + unit.slice(1) : "Data";
  return (
    <div className="mt-3">
      <NumberPager page={page} total={total} perPage={perPage} unit={label} onPage={onPage} scroll={scroll} />
    </div>
  );
}

/**
 * Pembagi halaman untuk daftar yang sudah dimuat penuh di layar (tanpa panggilan server).
 * Halaman kembali ke 1 saat salah satu isi `resetOn` berubah (cari, filter, tab), dan otomatis
 * disesuaikan kalau jumlah data menyusut (mis. setelah hapus). Pasangannya: <PageBar page total perPage unit onPage />.
 */
export function usePaged<T>(items: readonly T[], perPage: number, resetOn: readonly unknown[] = []) {
  const [page, setPage] = useState(1);
  const sig = JSON.stringify(resetOn);
  useEffect(() => { setPage(1); }, [sig]);
  const pages = Math.max(1, Math.ceil(items.length / Math.max(1, perPage)));
  const current = Math.min(page, pages);
  const slice = useMemo(() => items.slice((current - 1) * perPage, current * perPage), [items, current, perPage]);
  return { page: current, setPage, slice, total: items.length, perPage, offset: (current - 1) * perPage };
}
