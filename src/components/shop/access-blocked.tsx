import { useEffect, useRef, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { logout } from "@/lib/shop/api";

/** Kode di awal pesan error dari server saat akun sedang dihentikan Admin 1. Format: AKSES_DIHENTIKAN::catatan */
export const BLOCK_PREFIX = "AKSES_DIHENTIKAN::";

/** Ambil catatan dari pesan error server; null bila pesannya bukan penghentian akses. */
export function parseBlocked(message: string | undefined | null): string | null {
  const text = String(message ?? "");
  const at = text.indexOf(BLOCK_PREFIX);
  return at < 0 ? null : text.slice(at + BLOCK_PREFIX.length).trim();
}

export const BLOCK_EVENT = "mjs-access";

/** Dipakai pemanggil server berkala (presence) untuk mengabarkan status akses ke Shell. */
export function announceAccess(blocked: boolean, note = "") {
  window.dispatchEvent(new CustomEvent(BLOCK_EVENT, { detail: { blocked, note } }));
}

/** Status penghentian akses: true + catatan saat Admin 1 menghentikan akun ini, kembali normal otomatis saat dipulihkan. */
export function useAccessBlocked() {
  const [state, setState] = useState<{ blocked: boolean; note: string }>({ blocked: false, note: "" });
  useEffect(() => {
    const onAccess = (event: Event) => {
      const detail = (event as CustomEvent<{ blocked: boolean; note: string }>).detail;
      setState((prev) => (prev.blocked === detail.blocked && prev.note === detail.note ? prev : { blocked: detail.blocked, note: detail.note }));
    };
    window.addEventListener(BLOCK_EVENT, onAccess);
    return () => window.removeEventListener(BLOCK_EVENT, onAccess);
  }, []);
  return state;
}

/** Kotak layar penuh: menutup semua yang ada di belakangnya sampai Admin 1 memulihkan akses. Satu-satunya tombol: Keluar. */
export function AccessBlockedOverlay({ note, name }: { note: string; name: string }) {
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Dialog lain yang kebetulan terbuka (di luar area aplikasi) tidak boleh menerima Tab; fokus dijaga tetap di kotak ini.
    const trap = (event: KeyboardEvent) => {
      if (event.key === "Tab") { event.preventDefault(); button.current?.focus(); }
    };
    window.addEventListener("keydown", trap, true);
    return () => { window.removeEventListener("keydown", trap, true); document.body.style.overflow = prevOverflow; };
  }, []);

  async function keluar() {
    setBusy(true);
    try { await logout(); } catch { /* tetap keluar dari layar ini */ }
    window.location.assign("/");
  }

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="akses-judul" aria-describedby="akses-isi" className="fixed inset-0 z-[9999] grid place-items-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-amber-100 text-amber-700"><ShieldAlert className="size-7" /></span>
        <h2 id="akses-judul" className="mt-4 text-lg font-extrabold text-slate-900">Akses akun dihentikan sementara</h2>
        {name ? <p className="mt-1 text-xs text-slate-500">{name}</p> : null}
        {note ? <p id="akses-isi" className="mt-4 whitespace-pre-wrap rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-slate-800">{note}</p> : <span id="akses-isi" className="sr-only">Akses dihentikan oleh Admin 1.</span>}
        <p className="mt-4 text-xs leading-5 text-slate-600">Hubungi <b>Admin 1</b> untuk membuka kembali akses. Layar ini hilang sendiri begitu akses dipulihkan, tanpa perlu login ulang.</p>
        <button ref={button} type="button" disabled={busy} onClick={() => void keluar()} className="mt-5 h-11 w-full rounded-xl bg-slate-900 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Keluar..." : "Keluar"}</button>
      </div>
    </div>
  );
}
