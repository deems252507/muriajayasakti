import { useEffect, useState } from "react";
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
export function PageBar({ page, total, perPage, unit, onPage }: { page: number; total: number; perPage: number; unit: string; onPage: (page: number) => void }) {
  const label = unit ? unit.charAt(0).toUpperCase() + unit.slice(1) : "Data";
  return (
    <div className="mt-3">
      <NumberPager page={page} total={total} perPage={perPage} unit={label} onPage={onPage} />
    </div>
  );
}
