import { useEffect, useSyncExternalStore } from "react";

/** online = lancar, slow = tersambung tapi lambat/tidak stabil, offline = tidak ada jaringan. */
export type NetStatus = "online" | "slow" | "offline";

const PING_URL = "/favicon.svg";
const SLOW_MS = 2500; // balasan ping lebih lama dari ini = lambat
const TIMEOUT_MS = 8000; // tidak ada balasan sama sekali = dianggap putus/tidak stabil
const EVERY_MS = 15000;

let state: NetStatus = "online";
let rtt = 0;
const listeners = new Set<() => void>();
let started = 0;
let timer: number | undefined;

function set(next: NetStatus, ms = 0) {
  rtt = ms;
  if (next === state) return;
  state = next;
  listeners.forEach((l) => l());
}

type Conn = { effectiveType?: string; saveData?: boolean; addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void };
function conn(): Conn | undefined {
  return (navigator as unknown as { connection?: Conn }).connection;
}

/** Mengukur koneksi yang sebenarnya (bukan hanya ada/tidaknya sinyal): ping kecil ke server sendiri. */
async function probe() {
  if (typeof navigator === "undefined") return;
  if (!navigator.onLine) return set("offline");
  const type = conn()?.effectiveType;
  const t0 = performance.now();
  const ctl = new AbortController();
  const to = window.setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    await fetch(`${PING_URL}?ping=${Date.now()}`, { cache: "no-store", signal: ctl.signal });
    const ms = Math.round(performance.now() - t0);
    set(ms > SLOW_MS || type === "slow-2g" || type === "2g" ? "slow" : "online", ms);
  } catch {
    // Timeout = tersambung tapi hampir tidak ada data yang lewat (lambat parah). Gagal cepat = putus.
    set(navigator.onLine && performance.now() - t0 >= TIMEOUT_MS - 50 ? "slow" : "offline", TIMEOUT_MS);
  } finally {
    window.clearTimeout(to);
  }
}

function start() {
  if (started++ > 0) return;
  const onVis = () => { if (document.visibilityState === "visible") void probe(); };
  const onUp = () => { void probe(); };
  const onDown = () => set("offline");
  window.addEventListener("online", onUp);
  window.addEventListener("offline", onDown);
  document.addEventListener("visibilitychange", onVis);
  conn()?.addEventListener?.("change", onUp);
  timer = window.setInterval(() => { if (document.visibilityState === "visible") void probe(); }, EVERY_MS);
  void probe();
  (start as unknown as { off: () => void }).off = () => {
    window.removeEventListener("online", onUp);
    window.removeEventListener("offline", onDown);
    document.removeEventListener("visibilitychange", onVis);
    conn()?.removeEventListener?.("change", onUp);
    window.clearInterval(timer);
  };
}

function stop() {
  if (--started > 0) return;
  (start as unknown as { off?: () => void }).off?.();
}

/** Status koneksi nyata. Di server (SSR) dianggap online supaya tampilan awal tidak berkedip. */
export function useNetStatus(): { status: NetStatus; rtt: number } {
  useEffect(() => {
    start();
    return stop;
  }, []);
  const status = useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    () => state,
    () => "online" as NetStatus,
  );
  return { status, rtt };
}

/** Dipanggil saat sebuah simpan gagal karena jaringan: tandai lambat sampai ping berikutnya menyatakan lancar. */
export function reportSlow() {
  if (state === "online") set("slow", rtt);
  void probe();
}
