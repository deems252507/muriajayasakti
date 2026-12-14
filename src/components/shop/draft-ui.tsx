import { CloudOff, FileClock, Save, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askDraft } from "@/lib/confirm";
import { listDrafts, readPersistedAt, removePersisted, useDraftSaveFailed, writePersisted } from "@/lib/persist";

/** Jam:menit(:detik) WITA untuk penanda "tersimpan pukul ...". */
export function jamDraf(at: number | null | undefined) {
  if (!at) return "";
  return new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Makassar", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(at)).replace(/\./g, ":");
}

/** "tadi", "5 menit lalu", "2 jam lalu", "3 hari lalu". */
export function umurDraf(at: number) {
  const s = Math.max(0, Math.floor((Date.now() - at) / 1000));
  if (s < 60) return "baru saja";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} menit lalu`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
}

type Setter<V> = (next: V | ((prev: V) => V)) => void;

/**
 * Draf untuk dialog/form kecil. Isinya disimpan otomatis di perangkat (per akun) setiap kali berubah, jadi tetap aman
 * kalau dialog tertutup (Batal, Esc, klik di luar), halaman dimuat ulang, atau listrik mati. Dibuka lagi dengan
 * kunci yang sama = isian kembali. Draf hilang hanya lewat clear() (setelah berhasil disimpan) atau discard() ("Buang draf").
 *
 * key       : kunci draf, sebaiknya "<menu>:draft:<id>" (mis. "gudang:draft:ambil:12").
 * initial   : isi awal form. Kalau isi form sama dengan isi awal, draf tidak disimpan (tidak ada yang perlu diselamatkan).
 */
export function useDialogDraft<T extends Record<string, unknown>>(key: string | null, initial: T, opts?: { /** Isi form dianggap kosong (tidak perlu draf), mis. field pelengkap saja yang terisi. */ isEmpty?: (state: T) => boolean }) {
  const initialRef = useRef(initial);
  const first = useMemo(() => {
    if (typeof window === "undefined" || !key) return null;
    const saved = readPersistedAt<T>(key);
    return saved ? { value: { ...initialRef.current, ...saved.value } as T, at: saved.at } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const [state, setState] = useState<T>(first ? first.value : initial);
  const [restoredAt, setRestoredAt] = useState<number | null>(first ? first.at : null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const clearedJson = useRef<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const initialJson = useRef(JSON.stringify(initial));

  useEffect(() => {
    if (!key) return;
    const json = JSON.stringify(state);
    // Setelah clear(), isi form yang sama tidak ditulis ulang sebagai draf; draf baru muncul begitu ada perubahan lagi.
    if (clearedJson.current === json) return;
    if (json === initialJson.current || opts?.isEmpty?.(state)) { removePersisted(key); setSavedAt(null); return; }
    writePersisted(key, state);
    setSavedAt(Date.now());
  }, [state, key]);

  const field = useCallback(<K extends keyof T>(name: K): [T[K], Setter<T[K]>] => {
    const set: Setter<T[K]> = (next) => setState((prev) => ({ ...prev, [name]: typeof next === "function" ? (next as (p: T[K]) => T[K])(prev[name]) : next }));
    return [state[name], set];
  }, [state]);

  /** Dipanggil setelah data berhasil disimpan ke server: draf tidak diperlukan lagi. */
  const clear = useCallback(() => { clearedJson.current = JSON.stringify(stateRef.current); if (key) removePersisted(key); setSavedAt(null); }, [key]);
  /** "Buang draf": kembali ke isi awal dan hapus draf. */
  const discard = useCallback(() => {
    if (key) removePersisted(key);
    setRestoredAt(null);
    setSavedAt(null);
    setState(initialRef.current);
  }, [key]);

  /** True kalau ada isian yang berbeda dari isi awal (tersimpan sebagai cadangan di perangkat). */
  const dirty = useCallback(() => key != null && readPersistedAt(key) != null, [key]);

  return { state, setState, field, clear, discard, dirty, restoredAt, savedAt };
}

/**
 * Tutup dialog kecil. Tidak ada yang diubah: langsung tutup. Ada perubahan: tanya "Simpan draf" atau "Buang".
 */
export async function closeWithDraft(drafts: Array<{ dirty: () => boolean; discard: () => void }>, onClose: () => void) {
  if (drafts.some((d) => d.dirty())) {
    const aksi = await askDraft("Isian ini belum disimpan.");
    if (!aksi) return;
    if (aksi === "buang") drafts.forEach((d) => d.discard());
  } else drafts.forEach((d) => d.discard());
  onClose();
}

/**
 * Bilah status draf yang dipasang di dalam form/dialog:
 *  - penyimpanan gagal: peringatan merah (data TIDAK aman, jangan tutup dulu),
 *  - draf dilanjutkan: info + tombol "Buang draf",
 *  - sedang mengisi: "Draf tersimpan otomatis pukul ...".
 */
export function DraftBar({ restoredAt, savedAt, onDiscard, warning, className = "" }: {
  restoredAt?: number | null;
  savedAt?: number | null;
  onDiscard?: () => void;
  /** Peringatan tambahan, mis. "Nota ini sudah berubah sejak draf dibuat". */
  warning?: string;
  className?: string;
}) {
  const failed = useDraftSaveFailed();
  if (failed) {
    return (
      <div role="alert" className={`flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800 ${className}`}>
        <CloudOff className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p><b>Draf gagal disimpan di perangkat ini.</b> Penyimpanan browser penuh atau diblokir. Selesaikan dan simpan dulu sebelum menutup halaman.</p>
      </div>
    );
  }
  if (restoredAt) {
    return (
      <div className={`rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 ${className}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2"><FileClock className="size-4 shrink-0" aria-hidden /><span><b>Draf dilanjutkan.</b> Isian terakhir Anda dipulihkan ({umurDraf(restoredAt)}, pukul {jamDraf(restoredAt)}).</span></p>
          {onDiscard ? (
            <button type="button" onClick={onDiscard} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-2.5 text-xs font-bold text-amber-900 hover:bg-amber-100"><Trash2 className="size-3.5" aria-hidden />Buang draf</button>
          ) : null}
        </div>
        {warning ? <p className="mt-1.5 font-semibold text-red-700">{warning}</p> : null}
      </div>
    );
  }
  if (savedAt) {
    return <p className={`flex items-center gap-1.5 text-xs text-slate-500 ${className}`}><Save className="size-3.5" aria-hidden />Isian diamankan otomatis · {jamDraf(savedAt)}</p>;
  }
  return null;
}

/** Daftar draf (per kunci berawalan prefix) yang disegarkan otomatis. */
export function useDraftList<T = unknown>(prefix: string) {
  const [list, setList] = useState<Array<{ id: string; value: T; at: number }>>([]);
  useEffect(() => {
    const tick = () => setList((prev) => {
      const next = listDrafts<T>(prefix);
      return JSON.stringify(next.map((d) => [d.id, d.at])) === JSON.stringify(prev.map((d) => [d.id, d.at])) ? prev : next;
    });
    tick();
    const timer = setInterval(tick, 1500);
    window.addEventListener("storage", tick);
    return () => { clearInterval(timer); window.removeEventListener("storage", tick); };
  }, [prefix]);
  return list;
}

/** Spanduk di atas daftar: "Ada N draf belum disimpan" dengan tombol Lanjutkan / Buang per draf. */
export function DraftList({ drafts, label, onOpen, onDiscard }: {
  drafts: Array<{ id: string; at: number }>;
  label: (id: string) => string;
  onOpen: (id: string) => void;
  onDiscard: (id: string) => void;
}) {
  if (drafts.length === 0) return null;
  return (
    <div className="mb-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="flex items-center gap-2 font-bold"><FileClock className="size-4" aria-hidden />Ada {drafts.length} draf belum disimpan</p>
      <ul className="mt-2 grid gap-1.5">
        {drafts.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/70 px-3 py-1.5">
            <span className="min-w-0 truncate font-semibold">{label(d.id)} <span className="text-xs font-normal text-amber-800">· disimpan {umurDraf(d.at)}</span></span>
            <span className="flex shrink-0 gap-1.5">
              <button type="button" onClick={() => onOpen(d.id)} className="h-8 rounded-lg bg-amber-500 px-3 text-xs font-bold text-amber-950 hover:bg-amber-400">Lanjutkan</button>
              <button type="button" onClick={() => onDiscard(d.id)} className="h-8 rounded-lg border border-amber-400 bg-white px-3 text-xs font-bold text-amber-900 hover:bg-amber-100">Buang</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Draf untuk form edit nota (Riwayat, Bon): satu draf per nomor nota, jadi beberapa nota bisa punya draf sekaligus.
 * Saat ditutup dengan perubahan, halaman pemakai bertanya dulu (askDraft): simpan draf atau buang.
 * sig = sidik jari isi nota di server saat draf dibuat; kalau beda saat dibuka lagi, form memberi peringatan "nota sudah berubah".
 */
export function useEditorDraft<T>(prefix: string) {
  const [form, setForm] = useState<T | null>(null);
  const [meta, setMeta] = useState<{ at: number; stale: boolean } | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const baseline = useRef("");
  const sigRef = useRef("");
  const keyRef = useRef("");

  useEffect(() => {
    if (!form || !keyRef.current) return;
    if (JSON.stringify(form) === baseline.current) { removePersisted(keyRef.current); setSavedAt(null); return; }
    writePersisted(keyRef.current, { form, sig: sigRef.current });
    setSavedAt(Date.now());
  }, [form]);

  /** Buka editor. base = isi dari server. Kalau ada draf untuk nomor ini, draf yang dipakai (kecuali fresh). Hasil true = draf dilanjutkan. */
  const open = useCallback((id: string, base: T, sig: string, opts?: { fresh?: boolean; map?: (f: T) => T }) => {
    const key = prefix + id;
    keyRef.current = key;
    sigRef.current = sig;
    baseline.current = JSON.stringify(base);
    if (opts?.fresh) removePersisted(key);
    const saved = opts?.fresh ? null : readPersistedAt<{ form: T; sig: string }>(key);
    let next = saved ? saved.value.form : base;
    if (opts?.map) next = opts.map(next);
    setMeta(saved ? { at: saved.at, stale: saved.value.sig !== sig } : null);
    setSavedAt(null);
    setForm(next);
    return !!saved;
  }, [prefix]);

  /** True kalau isi form berbeda dari isi nota di server. */
  const dirty = useCallback(() => form != null && JSON.stringify(form) !== baseline.current, [form]);

  /** Tutup tanpa membuang draf. */
  const close = useCallback(() => {
    setForm(null);
    setMeta(null);
    setSavedAt(null);
  }, []);

  /** Berhasil disimpan ke server: draf dihapus dan form ditutup. */
  const done = useCallback(() => {
    if (keyRef.current) removePersisted(keyRef.current);
    setForm(null);
    setMeta(null);
    setSavedAt(null);
  }, []);

  const discard = useCallback((id: string) => { removePersisted(prefix + id); }, [prefix]);

  return { form, setForm, meta, savedAt, open, dirty, close, done, discard };
}
