import { Fragment, useId, useState } from "react";

// Dropdown sortir berbentuk daftar centang (seperti dropdown Kategori).
// Urutan centang = urutan prioritas sortir. Pilihan yang saling berlawanan otomatis saling melepas.
export const SORT_OPTIONS = [
  { key: "nama", label: "Kategori A–Z, Nama A–Z", group: "nama", section: "Nama & kategori" },
  { key: "nama_desc", label: "Kategori A–Z, Nama Z–A", group: "nama", section: "Nama & kategori" },
  { key: "kategori_desc", label: "Kategori Z–A, Nama A–Z", group: "nama", section: "Nama & kategori" },
  { key: "kategori", label: "Kategori saja (untuk digabung)", group: "nama", section: "Nama & kategori" },
  { key: "merek", label: "Merek (A–Z)", group: "merek", section: "Nama & kategori" },
  { key: "part", label: "Nomor Part (A–Z)", group: "part", section: "Nama & kategori" },
  { key: "stok_desc", label: "Stok terbanyak", group: "stok", section: "Stok" },
  { key: "stok_asc", label: "Stok paling sedikit", group: "stok", section: "Stok" },
  { key: "harga_desc", label: "Harga tertinggi", group: "harga", section: "Harga jual" },
  { key: "harga_asc", label: "Harga terendah", group: "harga", section: "Harga jual" },
  { key: "pajak", label: "Hanya barang pajak (urut kode pajak)", group: "pajak", section: "Khusus" },
] as const;

export const DEFAULT_SORTS: string[] = ["nama"];

const SHORT: Record<string, string> = {
  kategori: "Kategori",
  nama: "Kategori A–Z, Nama A–Z",
  nama_desc: "Kategori A–Z, Nama Z–A",
  kategori_desc: "Kategori Z–A, Nama A–Z",
  merek: "Merek (A–Z)",
  part: "Nomor Part (A–Z)",
  stok_desc: "Stok terbanyak",
  stok_asc: "Stok paling sedikit",
  harga_desc: "Harga tertinggi",
  harga_asc: "Harga terendah",
  pajak: "Pajak",
};

export function sortLabel(sorts: string[]) {
  const list = sorts.length ? sorts : DEFAULT_SORTS;
  // "Pajak" saja = otomatis per kategori dulu (lihat listProducts).
  const shown = list.length === 1 && list[0] === "pajak" ? ["kategori", "pajak"] : list;
  return shown.map((k) => SHORT[k] ?? k).join(" + ");
}

// Judul kelompok kategori di tabel hanya masuk akal kalau urutan utamanya per kategori.
export function hideCategoryHeaders(sorts: string[], dupOnly = false) {
  if (dupOnly) return true;
  // "Pajak" saja tetap dikelompokkan per kategori, jadi judul kategori ditampilkan.
  const lead = sorts.find((k) => k !== "pajak") ?? "kategori";
  return !["kategori", "nama", "nama_desc", "kategori_desc", "stok_desc", "stok_asc"].includes(lead);
}

// Kalau urutan utamanya Merek, tabel dan PDF dikelompokkan per merek (judul kelompok = nama merek).
export function groupsByMerek(sorts: string[], dupOnly = false) {
  if (dupOnly) return false;
  return (sorts.find((k) => k !== "pajak") ?? "kategori") === "merek";
}

export function toggleSort(current: string[], key: string, on: boolean): string[] {
  if (!on) {
    const next = current.filter((k) => k !== key);
    return next.length ? next : DEFAULT_SORTS;
  }
  const group = SORT_OPTIONS.find((o) => o.key === key)?.group;
  const kept = current.filter((k) => k !== key && SORT_OPTIONS.find((o) => o.key === k)?.group !== group);
  // Kalau masih urutan bawaan saja, pilihan baru menggantikannya (supaya tidak "kalah" oleh urutan nama).
  const isDefaultOnly = current.length === 1 && current[0] === "nama" && !["kategori", "nama", "nama_desc", "kategori_desc", "part"].includes(key);
  return isDefaultOnly ? [key] : [...kept, key];
}

export function SortPicker({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  const id = useId();
  const [alignLeft, setAlignLeft] = useState(false);
  const label = value.length ? value.map((k) => SHORT[k] ?? k).join(" + ") : SHORT.nama;
  return (
    <details
      className="relative min-w-[200px]"
      id={id}
      onToggle={(e) => {
        // Buka ke kanan kalau di sisi kiri layar (supaya tidak terpotong), ke kiri kalau di sisi kanan.
        const r = (e.currentTarget as HTMLDetailsElement).getBoundingClientRect();
        setAlignLeft(r.left + 320 <= window.innerWidth);
      }}
    >
      <summary className="pill-ctl w-full cursor-pointer list-none justify-between">
        <span className="truncate">{label}</span>
        <span className="shrink-0 text-slate-500">▾</span>
      </summary>
      <div className={`absolute ${alignLeft ? "left-0" : "right-0"} top-12 z-20 w-full min-w-[300px] overflow-hidden rounded-xl border border-line bg-white shadow-xl`}>
        <div className="border-b border-line bg-blue-50/60 px-3 py-2">
          <p className="text-sm font-extrabold text-blue-800">Urutkan berdasarkan</p>
          <p className="text-[11px] text-slate-600">Bisa pilih lebih dari satu. Urutan centang menentukan prioritas.</p>
        </div>
        <div className="max-h-[60vh] space-y-0.5 overflow-y-auto p-2">
          {SORT_OPTIONS.map((o, i) => {
            const idx = value.indexOf(o.key);
            const checked = idx >= 0;
            return (
              <Fragment key={o.key}>
              {o.section !== SORT_OPTIONS[i - 1]?.section ? <p className="px-2 pb-0.5 pt-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">{o.section}</p> : null}
              <label
                className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-slate-50 ${checked ? "bg-blue-50 font-semibold text-blue-800" : ""}`}
              >
                <input type="checkbox" checked={checked} onChange={(e) => onChange(toggleSort(value, o.key, e.target.checked))} />
                <span className="flex-1">{o.label}</span>
                {o.key === "nama" ? <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">Bawaan</span> : null}
                {checked && value.length > 1 ? (
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-blue-600 text-[11px] text-white">{idx + 1}</span>
                ) : null}
              </label>
              </Fragment>
            );
          })}
        </div>
        <div className="flex gap-2 border-t border-line bg-slate-50 p-3">
          <button
            type="button"
            className="rounded-lg border border-line bg-white px-3 text-sm font-bold hover:bg-slate-100"
            onClick={() => onChange(DEFAULT_SORTS)}
          >
            Urutan awal
          </button>
          <button
            type="button"
            className="h-10 flex-1 rounded-lg bg-slate-800 text-sm font-bold text-white hover:bg-slate-900"
            onClick={() => {
              const el = document.getElementById(id) as HTMLDetailsElement | null;
              if (el) el.open = false;
            }}
          >
            Terapkan
          </button>
        </div>
      </div>
    </details>
  );
}
