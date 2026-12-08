import { useEffect, useRef, useState } from "react";
import { MultiFilter } from "@/components/shop/multi-filter";
import { listFilterBarang } from "@/lib/shop/api";

/**
 * Filter Kategori + Merek untuk kolom cari barang (Faktur Pembelian, Retur/Tukar, dll).
 * Pilihan merek mengikuti kategori dan kata cari: cari part number -> hanya merek barang itu yang tampil.
 * Merek terpilih yang tidak ada lagi di hasil otomatis dibuang dari pilihan.
 */
export function useBarangFilter(q: string, enabled = true) {
  const [kategori, setKategori] = useState<string[]>([]);
  const [merek, setMerek] = useState<string[]>([]);
  const [opsi, setOpsi] = useState<{ categories: string[]; mereks: string[]; adaTanpaMerek: boolean }>({ categories: [], mereks: [], adaTanpaMerek: false });
  const siap = useRef(false);
  const adaFilter = kategori.length > 0 || merek.length > 0;

  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => void listFilterBarang({ data: { kategori, q } }).then((res) => { siap.current = true; setOpsi(res); }).catch(() => undefined), 160);
    return () => clearTimeout(timer);
  }, [enabled, kategori, q]);

  useEffect(() => {
    if (!siap.current) return;
    const ada = new Set(opsi.mereks.map((m) => m.toLowerCase()));
    if (opsi.adaTanpaMerek) ada.add("tanpa merek");
    setMerek((prev) => { const next = prev.filter((m) => ada.has(m.toLowerCase())); return next.length === prev.length ? prev : next; });
  }, [opsi]);

  const reset = () => { setKategori([]); setMerek([]); };
  return { kategori, setKategori, merek, setMerek, opsi, adaFilter, reset };
}

/** `stack`: kategori, merek, dan reset ditumpuk ke bawah (untuk kotak sempit seperti Cari & Tambah Barang). */
export function BarangFilterBar({ filter, stack = false }: { filter: ReturnType<typeof useBarangFilter>; stack?: boolean }) {
  const { kategori, setKategori, merek, setMerek, opsi, adaFilter, reset } = filter;
  return (
    <div className={`mt-2 flex flex-col gap-2 ${stack ? "" : "sm:flex-row sm:items-center"}`}>
      <div className={`min-w-0 ${stack ? "" : "flex-1"}`}><MultiFilter allLabel="Semua Kategori" noun="kategori" options={opsi.categories} value={kategori} onChange={setKategori} /></div>
      <div className={`min-w-0 ${stack ? "" : "flex-1"}`}><MultiFilter allLabel="Semua Merek" noun="merek" options={opsi.mereks} extraOption={opsi.adaTanpaMerek ? "Tanpa Merek" : undefined} value={merek} onChange={setMerek} /></div>
      {adaFilter ? <button type="button" className={`h-11 shrink-0 rounded-lg border border-line bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 ${stack ? "w-full" : ""}`} onClick={reset}>Reset filter</button> : null}
    </div>
  );
}
