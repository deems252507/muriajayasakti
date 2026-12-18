import { useEffect, useRef, useState } from "react";
import { logout } from "@/lib/shop/api";

/** Kode di awal pesan error dari server saat akun sedang dihentikan Admin 1. Format: AKSES_DIHENTIKAN::{"note":"...","estimate":"..."} */
export const BLOCK_PREFIX = "AKSES_DIHENTIKAN::";

export type BlockInfo = { note: string; estimate: string };

/** Ambil catatan dan perkiraan dari pesan error server; null bila pesannya bukan penghentian akses. */
export function parseBlocked(message: string | undefined | null): BlockInfo | null {
  const text = String(message ?? "");
  const at = text.indexOf(BLOCK_PREFIX);
  if (at < 0) return null;
  const rest = text.slice(at + BLOCK_PREFIX.length).trim();
  try {
    const parsed = JSON.parse(rest) as { note?: unknown; estimate?: unknown } | null;
    if (parsed && typeof parsed === "object") return { note: String(parsed.note ?? ""), estimate: String(parsed.estimate ?? "") };
  } catch { /* bukan JSON: anggap seluruhnya catatan */ }
  return { note: rest, estimate: "" };
}

export const BLOCK_EVENT = "mjs-access";

/** Dipakai pemanggil server berkala (presence) untuk mengabarkan status akses ke Shell. */
export function announceAccess(blocked: boolean, note = "", estimate = "") {
  window.dispatchEvent(new CustomEvent(BLOCK_EVENT, { detail: { blocked, note, estimate } }));
}

/** Status penghentian akses: true + catatan saat Admin 1 menghentikan akun ini, kembali normal otomatis saat dipulihkan. */
export function useAccessBlocked() {
  const [state, setState] = useState<{ blocked: boolean; note: string; estimate: string }>({ blocked: false, note: "", estimate: "" });
  useEffect(() => {
    const onAccess = (event: Event) => {
      const detail = (event as CustomEvent<{ blocked: boolean; note: string; estimate: string }>).detail;
      setState((prev) => (prev.blocked === detail.blocked && prev.note === detail.note && prev.estimate === detail.estimate ? prev : { blocked: detail.blocked, note: detail.note, estimate: detail.estimate }));
    };
    window.addEventListener(BLOCK_EVENT, onAccess);
    return () => window.removeEventListener(BLOCK_EVENT, onAccess);
  }, []);
  return state;
}

/** Kotak layar penuh: menutup semua yang ada di belakangnya sampai Admin 1 memulihkan akses. Satu-satunya tombol: Keluar. */
export function AccessBlockedOverlay({ note, estimate, name }: { note: string; estimate: string; name: string }) {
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
    <div role="alertdialog" aria-modal="true" aria-labelledby="akses-judul" aria-describedby="akses-isi" className="fixed inset-0 z-[9999] grid place-items-center overflow-y-auto bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
        <img src="/brand/akses-dihentikan.png" alt="" width={96} height={96} className="mx-auto size-24 rounded-2xl object-cover" />
        <h2 id="akses-judul" className="mt-4 text-lg font-extrabold text-slate-900">Sistem sedang dijeda sementara</h2>
        {name ? <p className="mt-0.5 text-xs text-slate-500">{name}</p> : null}
        <div id="akses-isi" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-4">
          {note ? <p className="whitespace-pre-wrap text-lg font-bold leading-snug text-slate-900">{note}</p> : <p className="text-sm font-semibold text-slate-800">Akses dijeda oleh Admin.</p>}
          {estimate ? (
            <p className="mt-3 border-t border-amber-200 pt-3 text-sm text-slate-700">
              <span className="block text-[11px] font-semibold tracking-wide text-amber-800 uppercase">Perkiraan normal kembali</span>
              <span className="mt-0.5 block font-semibold whitespace-pre-wrap">{estimate}</span>
            </p>
          ) : null}
        </div>
        <p className="mt-4 flex items-center justify-center gap-2 text-xs text-slate-600">
          <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-amber-500" />
          Menunggu akses dipulihkan. Layar ini terbuka sendiri.
        </p>
        <button ref={button} type="button" disabled={busy} onClick={() => void keluar()} className="mt-4 text-xs text-slate-500 underline disabled:opacity-60">{busy ? "Keluar..." : "Keluar dari akun"}</button>
      </div>
    </div>
  );
}
