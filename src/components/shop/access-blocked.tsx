import { useEffect, useRef, useState } from "react";
import { ClockIcon } from "lucide-react";
import { ErrorSign } from "@/components/ui/error-sign";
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
    <div role="alertdialog" aria-modal="true" aria-labelledby="akses-judul" aria-describedby="akses-isi" className="fixed inset-0 z-[9999] flex overflow-y-auto bg-[#060a12]/90 p-4 backdrop-blur-md">
      <div aria-hidden="true" className="ab-aura pointer-events-none fixed inset-0" />
      <div className="ab-card relative m-auto w-full max-w-sm overflow-hidden rounded-3xl bg-white/[0.04] p-6 text-center text-white shadow-[0_30px_90px_-25px_rgba(255,40,40,0.45)] ring-1 ring-white/10 backdrop-blur-xl md:max-w-xl md:p-8 lg:grid lg:max-w-4xl lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-center lg:gap-10 lg:p-12 lg:text-left">
        <div className="grid place-items-center">
          <ErrorSign className="err-sign-card" label="Akses dihentikan" />
        </div>
        <div className="mt-2 lg:mt-0">
          <span className="inline-flex items-center gap-2 rounded-full bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-300 ring-1 ring-red-400/25 md:text-sm">
            <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-red-400" />
            Akses dijeda
          </span>
          <h2 id="akses-judul" className="mt-3 text-2xl font-extrabold tracking-tight text-white lg:text-4xl lg:leading-tight">Sistem sedang dijeda sementara</h2>
          {name ? <p className="mt-1 text-xs text-white/50 md:text-sm">{name}</p> : null}
          <div id="akses-isi" className="mt-5 rounded-2xl bg-white/[0.05] p-4 text-left ring-1 ring-white/10 md:p-5">
            {note ? <p className="whitespace-pre-wrap text-base font-semibold leading-snug text-white md:text-lg">{note}</p> : <p className="text-sm font-medium leading-relaxed text-white/85 md:text-base">Akses akun Anda sedang dijeda sementara. Mohon tunggu sebentar, atau hubungi Admin bila perlu segera.</p>}
            {estimate ? (
              <div className="mt-4 flex items-center gap-3 border-t border-white/10 pt-4">
                <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-amber-400/15 text-amber-300"><ClockIcon className="size-[18px]" /></span>
                <p className="min-w-0 text-sm">
                  <span className="block text-xs text-white/55">Perkiraan kembali normal</span>
                  <span className="mt-0.5 block font-semibold whitespace-pre-wrap text-white">{estimate}</span>
                </p>
              </div>
            ) : null}
          </div>
          <div className="ab-bar mt-5" aria-hidden="true" />
          <p className="mt-3 text-xs text-white/60 md:text-sm">Layar ini akan tertutup otomatis begitu akses dipulihkan.</p>
          <button ref={button} type="button" disabled={busy} onClick={() => void keluar()} className="mt-4 !rounded-full !border !border-white/15 !bg-white/5 !px-4 !py-2 !text-xs !font-medium !text-white/80 !shadow-none hover:!bg-white/10 hover:!text-white disabled:opacity-60 md:!text-sm">{busy ? "Keluar..." : "Keluar dari akun"}</button>
        </div>
      </div>
    </div>
  );
}
