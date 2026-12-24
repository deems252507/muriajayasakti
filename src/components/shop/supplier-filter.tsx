import { PilihHasil } from "@/components/shop/pilih-hasil";
import { SearchInput } from "@/components/shop/search-input";
import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { inputClass } from "@/components/shop/shell";
import type { Partner } from "@/lib/shop/types";

/** Filter pemasok ala Accurate: kotak "Cari/Pilih...", daftar pemasok (kotak centang) baru muncul saat ikon cari diklik atau saat mengetik. Boleh pilih banyak. */
export function SupplierFilter({ suppliers, value, onChange }: { suppliers: Partner[]; value: number[]; onChange: (ids: number[]) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [showList, setShowList] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) { setOpen(false); setText(""); setShowList(false); } };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target instanceof HTMLInputElement && e.target.type !== "checkbox" && e.target.value)) return;
      e.preventDefault(); e.stopPropagation(); setOpen(false); setText(""); setShowList(false);
    };
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc, true); };
  }, [open]);
  const needle = text.trim().toLowerCase();
  const sorted = [...suppliers].sort((a, b) => a.nama.localeCompare(b.nama, "id", { sensitivity: "base" }));
  const picked = sorted.filter((s) => value.includes(s.id));
  const rest = sorted.filter((s) => (!needle || s.nama.toLowerCase().includes(needle)));
  const toggle = (id: number) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  const label = picked.length === 0 ? "Pemasok: Semua" : picked.length === 1 ? `Pemasok: ${picked[0].nama}` : `Pemasok: ${picked.length} dipilih`;
  return (
    <div className="relative" ref={box}>
      <button type="button" className={`${inputClass} field-btn`} onClick={() => { setOpen((v) => !v); setShowList(false); setText(""); }}>
        <span className={`min-w-0 flex-1 truncate text-left ${picked.length ? "font-medium text-slate-900" : "text-slate-500"}`}>{label}</span>
        <span className="shrink-0 text-slate-600">▾</span>
      </button>
      {open ? (
        <div className="absolute left-0 top-12 z-30 w-full min-w-[300px] overflow-hidden rounded-xl border border-line bg-white shadow-xl">
          <div className="border-b border-line p-2">
            <div className="relative">
              <SearchInput onClear={() => { setText(""); setShowList(true); }} buttonClassName="mr-10" autoFocus className="h-10 w-full rounded-lg border border-line px-3 pr-10 text-sm outline-none focus:border-blue-500" placeholder="Cari/Pilih..." value={text} onChange={(e) => { setText(e.target.value); setShowList(true); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setShowList(true); } }} />
              <button type="button" aria-label="Tampilkan daftar pemasok" title="Tampilkan daftar pemasok" className="absolute right-1 top-1 grid size-8 place-items-center rounded-md text-slate-700 hover:bg-slate-100" onClick={() => setShowList((v) => !v)}><Search className="size-4" /></button>
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto">
            {picked.length > 0 && !showList ? (
              <div className="border-b border-line bg-blue-50/60 p-2">
                <p className="mb-1 flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-blue-700">Dipilih ({picked.length})<button type="button" className="font-bold normal-case text-danger" onClick={() => onChange([])}>Hapus semua</button></p>
                {picked.map((s) => (
                  <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1.5 text-sm font-semibold text-blue-800 hover:bg-blue-50">
                    <input type="checkbox" checked onChange={() => toggle(s.id)} />{s.nama}
                  </label>
                ))}
              </div>
            ) : null}
            {showList && rest.length === 0 ? <p className="px-3 py-3 text-sm text-muted">{suppliers.length ? "Pemasok tidak ditemukan" : "Belum ada pemasok. Tambahkan dulu di menu Pelanggan & Supplier."}</p> : null}
            {showList && needle ? <div className="p-2"><PilihHasil hasil={rest.map((s) => String(s.id))} value={value.map(String)} onChange={(next) => onChange(next.map(Number))} /></div> : null}
            {showList ? rest.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-2 border-b border-slate-100 px-3 py-2 text-sm hover:bg-slate-50">
                <input type="checkbox" checked={value.includes(s.id)} onChange={() => toggle(s.id)} />{s.nama}
              </label>
            )) : null}
          </div>
          {showList && picked.length > 0 ? (
            <p className="flex items-center justify-between border-t border-line bg-blue-50/60 px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-blue-700">Dipilih ({picked.length})<button type="button" className="font-bold normal-case text-danger" onClick={() => onChange([])}>Hapus semua</button></p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
