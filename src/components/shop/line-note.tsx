import { useEffect, useRef, useState, type ReactNode } from "react";

/** Batas panjang catatan per barang (sama dengan batas di fungsi SQL). */
export const CATATAN_MAKS = 300;

/**
 * Catatan per barang. Awalnya hanya tombol kecil "+ Catatan"; kalau diklik muncul kolom ketik
 * (mis. "retak" untuk kaca). Catatan yang sudah terisi langsung tampil sebagai kolom.
 * Dikosongkan lalu ditinggal = kembali jadi tombol "+ Catatan".
 */
export function CatatanBarang({
  value,
  onChange,
  disabled = false,
  name = "barang",
  className = "",
}: {
  value: string | undefined;
  onChange: (next: string) => void;
  disabled?: boolean;
  /** Nama barang, untuk label aksesibilitas. */
  name?: string;
  className?: string;
}) {
  const text = value ?? "";
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const tampil = open || text !== "";

  useEffect(() => {
    if (open) ref.current?.focus();
  }, [open]);

  if (!tampil) {
    if (disabled) return null;
    return (
      <button
        type="button"
        className={`inline-flex h-8 items-center rounded-md border border-dashed border-slate-400 bg-white px-2 text-xs font-bold text-slate-700 hover:border-blue-500 hover:text-blue-700 ${className}`}
        onClick={() => setOpen(true)}
      >
        + Catatan
      </button>
    );
  }

  return (
    <label className={`flex items-center gap-1.5 ${className}`}>
      <span className="shrink-0 text-xs font-bold text-amber-800">Catatan</span>
      <input
        ref={ref}
        disabled={disabled}
        maxLength={CATATAN_MAKS}
        aria-label={`Catatan ${name}`}
        className="h-9 min-w-0 flex-1 rounded-lg border border-amber-300 bg-amber-50 px-2 text-sm text-slate-900 outline-none focus:border-amber-500"
        placeholder="mis. retak, bekas, warna merah"
        value={text}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => { if (!(value ?? "").trim()) { onChange(""); setOpen(false); } }}
      />
    </label>
  );
}

/** Catatan barang sebagai teks kecil (untuk tampilan baca di Riwayat). */
export function CatatanTeks({ text, children, className = "" }: { text: unknown; children?: ReactNode; className?: string }) {
  const t = String(text ?? "").trim();
  if (!t) return null;
  return (
    <p className={`mt-0.5 text-xs font-semibold text-amber-800 ${className}`}>
      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide">Catatan</span>{" "}
      {children ?? t}
    </p>
  );
}
