import { PilihHasil } from "@/components/shop/pilih-hasil";
import { SearchInput } from "@/components/shop/search-input";
import { useId, useState } from "react";

/** Dropdown centang banyak pilihan dengan kotak cari (dipakai untuk filter Merek). */
export function MultiFilter({
  allLabel,
  noun,
  options,
  value,
  onChange,
  extraOption,
}: {
  allLabel: string;
  noun: string;
  options: string[];
  value: string[];
  onChange: (next: string[]) => void;
  /** Pilihan tambahan di paling bawah daftar, mis. "Tanpa Merek". */
  extraOption?: string;
}) {
  const id = useId();
  const [search, setSearch] = useState("");
  const selected = new Set(value.map((v) => v.toLowerCase()));
  const all = extraOption ? [...options, extraOption] : options;
  const needle = search.trim().toLowerCase();
  const filtered = needle ? all.filter((item) => item.toLowerCase().includes(needle)) : all;
  const ordered = filtered; // urutan tetap: yang dicentang tidak pindah ke atas
  const toggle = (item: string, on: boolean) =>
    onChange(on ? [...value, item] : value.filter((v) => v.toLowerCase() !== item.toLowerCase()));
  return (
    <details className="relative min-w-[200px]" id={id}>
      <summary className="pill-ctl w-full cursor-pointer list-none justify-between">
        <span className="truncate">{value.length === 0 ? allLabel : value.length <= 2 ? value.join(", ") : `${value.length} ${noun} dipilih`}</span>
        <span className="shrink-0 text-slate-500">▾</span>
      </summary>
      <div className="absolute left-0 top-14 z-20 w-full min-w-[min(360px,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-line bg-white shadow-xl">
        <div className="space-y-2 border-b border-line bg-white p-3">
          <SearchInput onClear={() => { setSearch(""); }}
            className="h-12 w-full rounded-lg border border-slate-300 px-3 text-base outline-none focus:border-blue-500"
            placeholder={`Cari nama ${noun}...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClick={(e) => e.stopPropagation()}
          />
          <div className="flex gap-2">
            <button type="button" className="flex-1 rounded-lg border border-slate-300 px-3 py-3 text-left text-base font-bold hover:bg-slate-50" onClick={() => { onChange([]); setSearch(""); }}>
              ☑ {allLabel}
            </button>
            {value.length > 0 ? (
              <button type="button" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-base font-bold text-danger hover:bg-red-100" onClick={() => onChange([])}>
                Hapus semua
              </button>
            ) : null}
          </div>
        </div>
        <div className={`${value.length > 0 ? "max-h-56" : "max-h-72"} space-y-0.5 overflow-y-auto p-2`}>
          {needle ? <PilihHasil hasil={filtered} value={value} onChange={onChange} /> : null}
          {ordered.length === 0 ? <p className="px-2 py-4 text-center text-xs text-slate-600">Tidak ada {noun} cocok</p> : null}
          {ordered.map((item) => {
            const checked = selected.has(item.toLowerCase());
            return (
              <label key={item} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-base hover:bg-slate-50 ${checked ? "bg-blue-50 font-semibold text-blue-800" : ""}`}>
                <input type="checkbox" checked={checked} onChange={(e) => toggle(item, e.target.checked)} />
                <span>{item}</span>
              </label>
            );
          })}
        </div>
        {value.length > 0 ? (
          <div className="border-t border-line bg-blue-50/60 px-3 py-2">
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-blue-700">Dipilih ({value.length}), klik × untuk hapus</p>
            <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
              {value.map((v) => (
                <button key={v} type="button" aria-label={`Batal pilih ${v}`} className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700" onClick={() => toggle(v, false)}>
                  {v} <span aria-hidden>×</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="border-t border-line bg-slate-50 p-3">
          <button
            type="button"
            className="h-12 w-full rounded-lg bg-slate-800 text-base font-bold text-white hover:bg-slate-900"
            onClick={() => {
              const el = document.getElementById(id) as HTMLDetailsElement | null;
              if (el) el.open = false;
              setSearch("");
            }}
          >
            OK — Terapkan ({value.length || "Semua"})
          </button>
        </div>
      </div>
    </details>
  );
}
