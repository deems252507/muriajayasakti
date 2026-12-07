import { Check } from "lucide-react";

/** Utas belum selesai yang umurnya sudah segini hari diberi tanda merah (harus sama dengan COMMENT_OVERDUE_DAYS di server). */
export const OVERDUE_DAYS = 3;

/** Umur sebuah komentar dalam hari penuh, dan apakah sudah lewat batas. */
export function ageInfo(iso: string) {
  const t = Date.parse(iso);
  const days = Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 86400000)) : 0;
  return { days, overdue: days >= OVERDUE_DAYS, label: days < 1 ? "Baru hari ini" : `${days} hari belum selesai` };
}

/** Pengingat cek ulang: jatuh tempo atau masih nanti. */
export function remindInfo(iso: string | null | undefined) {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const due = t <= Date.now();
  const d = new Date(t);
  const date = d.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  const time = d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }).replace(":", ".");
  return { due, label: due ? "Waktunya dicek" : `Cek lagi ${date}, ${time}` };
}

/** Tanggal lokal (YYYY-MM-DD) n hari dari sekarang, untuk isian tanggal pengingat. */
export function localDate(offsetDays = 0, from?: string | null) {
  const d = from ? new Date(from) : new Date();
  if (!from) d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString("en-CA");
}

/** Jam lokal (HH:MM) dari sebuah waktu, untuk isian jam pengingat. */
export function localTime(from?: string | null) {
  if (!from) return "07:00";
  return new Date(from).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

const QUICK = ["Sudah dicek", "Stok sudah diperbarui", "Harga sudah diganti", "Tidak perlu tindakan"];

/**
 * Kotak kecil "hasilnya apa?" saat menandai selesai. Catatan boleh kosong. Dikendalikan dari luar (value/onChange)
 * supaya isian tidak hilang ketika daftar komentar disegarkan otomatis.
 */
export function NoteBox({ value, onChange, onSubmit, onCancel, busy, submitLabel = "Simpan selesai" }: { value: string; onChange: (v: string) => void; onSubmit: () => void; onCancel: () => void; busy?: boolean; submitLabel?: string }) {
  return (
    <div className="space-y-2 rounded-xl border border-emerald-300 bg-white p-2.5" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <p className="text-[11px] font-bold text-emerald-800">Hasilnya apa? (boleh dikosongkan)</p>
      <div className="flex flex-wrap gap-1.5">
        {QUICK.map((q) => (
          <button key={q} type="button" aria-label={q} className="h-7 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100" onClick={() => onChange(value && !value.endsWith(" ") ? `${value}. ${q}` : `${value}${q}`)}>{q}</button>
        ))}
      </div>
      <textarea
        rows={2}
        maxLength={300}
        value={value}
        placeholder="Contoh: Sudah dicek, stok fisik 5 pcs"
        className="min-h-[44px] w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="flex justify-end gap-2">
        <button type="button" aria-label="Batal" className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50" onClick={onCancel}>Batal</button>
        <button type="button" aria-label={submitLabel} disabled={busy} className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50" onClick={onSubmit}>
          <Check className="h-3.5 w-3.5" /> {submitLabel}
        </button>
      </div>
    </div>
  );
}
