/** Centang / batalkan sekaligus semua pilihan yang muncul dari pencarian. */
export function PilihHasil({ hasil, value, onChange }: { hasil: string[]; value: string[]; onChange: (next: string[]) => void }) {
  if (hasil.length === 0) return null;
  const dipilih = new Set(value.map((v) => v.toLowerCase()));
  const cocok = new Set(hasil.map((v) => v.toLowerCase()));
  const semua = hasil.every((v) => dipilih.has(v.toLowerCase()));
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-bold text-blue-800">
      <input
        type="checkbox"
        checked={semua}
        onChange={() => onChange(semua ? value.filter((v) => !cocok.has(v.toLowerCase())) : [...value, ...hasil.filter((v) => !dipilih.has(v.toLowerCase()))])}
      />
      <span>Centang semua hasil ({hasil.length})</span>
    </label>
  );
}
