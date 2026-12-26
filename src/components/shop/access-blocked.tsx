import { useEffect, useRef, useState } from "react";
import { ClockIcon } from "lucide-react";
import { CodeRain } from "@/components/shop/code-rain";
import { ErrorSign } from "@/components/ui/error-sign";
import { getBlockPhoto, logout } from "@/lib/shop/api";

/** Kode di awal pesan error dari server saat akun sedang dihentikan Admin 1. Format: AKSES_DIHENTIKAN::{"note":"...","estimate":"..."} */
export const BLOCK_PREFIX = "AKSES_DIHENTIKAN::";

export type BlockInfo = { note: string; estimate: string; photo?: string };

/** Ambil catatan dan perkiraan dari pesan error server; null bila pesannya bukan penghentian akses. */
export function parseBlocked(message: string | undefined | null): BlockInfo | null {
  const text = String(message ?? "");
  const at = text.indexOf(BLOCK_PREFIX);
  if (at < 0) return null;
  const rest = text.slice(at + BLOCK_PREFIX.length).trim();
  try {
    const parsed = JSON.parse(rest) as { note?: unknown; estimate?: unknown; photo?: unknown } | null;
    if (parsed && typeof parsed === "object") return { note: String(parsed.note ?? ""), estimate: String(parsed.estimate ?? ""), photo: String(parsed.photo ?? "") };
  } catch { /* bukan JSON: anggap seluruhnya catatan */ }
  return { note: rest, estimate: "" };
}

export const BLOCK_EVENT = "mjs-access";

/** Dipakai pemanggil server berkala (presence) untuk mengabarkan status akses ke Shell. */
export function announceAccess(blocked: boolean, note = "", estimate = "", photo = "") {
  window.dispatchEvent(new CustomEvent(BLOCK_EVENT, { detail: { blocked, note, estimate, photo } }));
}

/** Status penghentian akses: true + catatan saat Admin 1 menghentikan akun ini, kembali normal otomatis saat dipulihkan. */
export function useAccessBlocked() {
  const [state, setState] = useState({ blocked: false, note: "", estimate: "", photo: "" });
  useEffect(() => {
    const onAccess = (event: Event) => {
      const next = (event as CustomEvent<{ blocked: boolean; note: string; estimate: string; photo: string }>).detail;
      setState((prev) => (prev.blocked === next.blocked && prev.note === next.note && prev.estimate === next.estimate && prev.photo === next.photo ? prev : next));
    };
    window.addEventListener(BLOCK_EVENT, onAccess);
    return () => window.removeEventListener(BLOCK_EVENT, onAccess);
  }, []);
  return state;
}

const GLYPHS = "01#$%&@?<>/\\[]{}=+*";

/** Teks yang "dipecahkan" dari karakter acak, lalu sesekali rusak lagi. Pembaca layar tetap mendapat teks asli. */
function Scramble({ text }: { text: string }) {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    setShown(text);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const chars = Array.from(text);
    const step = Math.max(1, chars.length / 40);
    let tick = 0;
    const timer = window.setInterval(() => {
      tick += 1;
      const done = Math.floor((tick % 130) * step);
      setShown(chars.map((c, i) => (i < done || /\s/.test(c) ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join(""));
    }, 45);
    return () => window.clearInterval(timer);
  }, [text]);
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{shown}</span>
    </>
  );
}

/** Kotak layar penuh: menutup semua yang ada di belakangnya sampai Admin 1 memulihkan akses. Satu-satunya tombol: Keluar. */
export function AccessBlockedOverlay({ note, estimate, name, photo = "" }: { note: string; estimate: string; name: string; photo?: string }) {
  const [image, setImage] = useState("");
  useEffect(() => {
    let alive = true;
    setImage("");
    if (!photo || photo.endsWith(":")) return;
    void getBlockPhoto().then((data) => { if (alive) setImage(data); }).catch(() => undefined);
    return () => { alive = false; };
  }, [photo]);
  // Gaya "diretas" dipakai bila ada foto atau tema dipilih; selain itu tampilan bawaan.
  const hacked = Boolean(photo);
  const background = image || "/akses-latar-hijau.jpg";
  const full = hacked && photo.startsWith("kode:");
  const text = (value: string) => (hacked ? <Scramble text={value} /> : value);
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

  if (photo.startsWith("glitch:")) {
    return (
      <div role="alertdialog" aria-modal="true" aria-labelledby="akses-judul" aria-describedby="akses-isi" className="ab-full ab-glitch fixed inset-0 z-[9999] overflow-y-auto">
        {/* Lapisan pertama foto utuh; dua lapisan berikutnya hanya potongan yang sesekali bergeser seperti sinyal TV rusak. */}
        <div aria-hidden="true" className="ab-tv fixed inset-0">
          <img src={background} alt="" />
          <img src={background} alt="" className="ab-slice" />
          <img src={background} alt="" className="ab-slice ab-slice-2" />
        </div>
        <div className="relative flex min-h-full flex-col items-center justify-end gap-3 p-6 pb-10 text-center">
          <h2 id="akses-judul" className="ab-noise"><Scramble text={note || "Sistem sedang dijeda"} /></h2>
          <div id="akses-isi" className="ab-sub">
            {estimate ? <p className="whitespace-pre-wrap">Perkiraan kembali normal: {estimate}</p> : null}
            <p>Layar ini akan tertutup otomatis begitu akses dipulihkan.</p>
          </div>
          <button ref={button} type="button" disabled={busy} onClick={() => void keluar()} className="ab-exit">{busy ? "Keluar..." : "Keluar dari akun"}</button>
        </div>
      </div>
    );
  }

  if (full) {
    return (
      <div role="alertdialog" aria-modal="true" aria-labelledby="akses-judul" aria-describedby="akses-isi" className="ab-full fixed inset-0 z-[9999] overflow-y-auto">
        {/* Foto sendiri ditampilkan utuh (sesuai yang diatur); sisa layar diisi versi buramnya. Latar bawaan tetap memenuhi layar. */}
        <img src={background} alt="" className={`fixed inset-0 size-full object-cover ${image ? "scale-110 opacity-50 blur-2xl" : ""}`} />
        {image ? <img src={image} alt="" className="fixed inset-0 size-full object-contain" /> : null}
        <CodeRain />
        <div className="relative flex min-h-full flex-col items-center justify-end gap-3 p-6 pb-10 text-center">
          <h2 id="akses-judul" className="ab-big"><Scramble text={note || "Sistem sedang dijeda"} /></h2>
          <div id="akses-isi" className="ab-sub">
            <p>Layar ini akan tertutup otomatis begitu akses dipulihkan.</p>
          </div>
          <button ref={button} type="button" disabled={busy} onClick={() => void keluar()} className="ab-exit">{busy ? "Keluar..." : "Keluar dari akun"}</button>
        </div>
      </div>
    );
  }

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="akses-judul" aria-describedby="akses-isi" className={`fixed inset-0 z-[9999] flex overflow-y-auto bg-[#060a12]/90 p-4 backdrop-blur-md ${hacked ? "ab-hack" : ""}`}>
      <div aria-hidden="true" className="ab-aura pointer-events-none fixed inset-0" />
      {hacked ? <CodeRain /> : null}
      <div className="ab-card relative m-auto w-full max-w-sm overflow-hidden rounded-3xl bg-white/[0.04] p-6 text-center text-white shadow-[0_30px_90px_-25px_rgba(255,40,40,0.45)] ring-1 ring-white/10 backdrop-blur-xl md:max-w-xl md:p-8 lg:grid lg:max-w-4xl lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-center lg:gap-10 lg:p-12 lg:text-left">
        <div className="grid place-items-center">
          {hacked
            ? <div className="ab-photo"><img src={background} alt="" /></div>
            : <ErrorSign className="err-sign-card" label="Akses dihentikan" />}
        </div>
        <div className="mt-2 lg:mt-0">
          <span className="inline-flex items-center gap-2 rounded-full bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-300 ring-1 ring-red-400/25 md:text-sm">
            <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-red-400" />
            {text("Akses dijeda")}
          </span>
          <h2 id="akses-judul" className="mt-3 text-2xl font-extrabold tracking-tight text-white lg:text-4xl lg:leading-tight">{text("Sistem sedang dijeda sementara")}</h2>
          {name ? <p className="mt-1 text-xs text-white/50 md:text-sm">{text(name)}</p> : null}
          <div id="akses-isi" className="mt-5 rounded-2xl bg-white/[0.05] p-4 text-left ring-1 ring-white/10 md:p-5">
            {note ? <p className="whitespace-pre-wrap text-base font-semibold leading-snug text-white md:text-lg">{text(note)}</p> : <p className="text-sm font-medium leading-relaxed text-white/85 md:text-base">{text("Akses akun Anda sedang dijeda sementara. Mohon tunggu sebentar, atau hubungi Admin bila perlu segera.")}</p>}
            {estimate && !hacked ? (
              <div className="mt-4 flex items-center gap-3 border-t border-white/10 pt-4">
                <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-amber-400/15 text-amber-300"><ClockIcon className="size-[18px]" /></span>
                <p className="min-w-0 text-sm">
                  <span className="block text-xs text-white/55">{text("Perkiraan kembali normal")}</span>
                  <span className="mt-0.5 block font-semibold whitespace-pre-wrap text-white">{text(estimate)}</span>
                </p>
              </div>
            ) : null}
          </div>
          <div className="ab-bar mt-5" aria-hidden="true" />
          <p className="mt-3 text-xs text-white/60 md:text-sm">{text("Layar ini akan tertutup otomatis begitu akses dipulihkan.")}</p>
          <button ref={button} type="button" disabled={busy} onClick={() => void keluar()} className="mt-4 !rounded-full !border !border-white/15 !bg-white/5 !px-4 !py-2 !text-xs !font-medium !text-white/80 !shadow-none hover:!bg-white/10 hover:!text-white disabled:opacity-60 md:!text-sm">{busy ? "Keluar..." : "Keluar dari akun"}</button>
        </div>
      </div>
    </div>
  );
}
