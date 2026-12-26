import { Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { MultiFilter } from "@/components/shop/multi-filter";

export const KOLOM_HARGA = [
  { key: "no", label: "No" },
  { key: "kemasan", label: "Kemasan" },
  { key: "satuan", label: "Harga satuan" },
  { key: "dus", label: "Harga per dus" },
  { key: "kode", label: "Kode (KDP)" },
  { key: "pn", label: "Part Number (PN)" },
  { key: "pna", label: "PN Alternatif (PNA)" },
  { key: "merek", label: "Merek (MRK)" },
];
const KUNCI = "kolom-cetak-daftar-harga";

/** Kotak pilih isi sebelum cetak Daftar Harga. Pilihan kolom diingat di komputer ini. */
export function PricePrintDialog({ kategori, dicentang, onCancel, onConfirm }: {
  /** Lebih dari satu = tampil pilihan kategori (Cetak semua). */
  kategori: string[];
  /** Jumlah barang yang dicentang di tabel. */
  dicentang: number;
  onCancel: () => void;
  onConfirm: (kolom: string[], kategori: string[], hanyaDicentang: boolean) => void;
}) {
  const [picked, setPicked] = useState<string[]>(() => {
    try {
      const simpan: unknown = JSON.parse(localStorage.getItem(KUNCI) ?? "null");
      if (Array.isArray(simpan)) return simpan as string[];
    } catch { /* pakai pilihan awal */ }
    return KOLOM_HARGA.map((k) => k.key);
  });
  const [kat, setKat] = useState<string[]>([]);
  const [hanya, setHanya] = useState(dicentang > 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); onCancel(); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const toggle = (key: string) => setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));
  const lanjut = () => {
    try { localStorage.setItem(KUNCI, JSON.stringify(picked)); } catch { /* tidak diingat */ }
    onConfirm(picked, kat, hanya);
  };

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-ink/45 p-4" onClick={onCancel}>
      <div role="dialog" aria-modal="true" aria-labelledby="price-print-title" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 id="price-print-title" className="text-lg font-bold text-ink">Pilih yang dicetak</h2>
        <p className="mt-1 text-sm text-muted">Nama item selalu dicetak. Sisanya hanya yang dicentang.</p>
        {kategori.length > 1 ? (
          <div className="mt-3">
            <p className="mb-1 text-sm font-bold">Kategori</p>
            <MultiFilter allLabel="Semua Kategori" noun="kategori" options={kategori} value={kat} onChange={setKat} />
          </div>
        ) : null}
        {dicentang > 0 ? (
          <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-4" checked={hanya} onChange={(e) => setHanya(e.target.checked)} />
            Hanya {dicentang} barang yang dicentang
          </label>
        ) : null}
        <div className="mt-3 flex gap-4 text-sm">
          <button type="button" className="btn-inline text-accent" onClick={() => setPicked(KOLOM_HARGA.map((k) => k.key))}>Pilih semua</button>
          <button type="button" className="btn-inline text-slate-600" onClick={() => setPicked([])}>Kosongkan</button>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {KOLOM_HARGA.map((k) => (
            <label key={k.key} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-semibold text-ink">
              <input type="checkbox" className="size-4" checked={picked.includes(k.key)} onChange={() => toggle(k.key)} />
              {k.label}
            </label>
          ))}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="h-10 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-slate-700" onClick={onCancel}>Batal</button>
          <button type="button" className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-white" onClick={lanjut}><Printer className="size-4" /> Lihat cetakan</button>
        </div>
      </div>
    </div>
  );
}
