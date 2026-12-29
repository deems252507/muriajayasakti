import { useEffect, useId, useState } from "react";
import { rupiah } from "@/lib/shop/format";
import { afterCurtain } from "@/lib/welcome-curtain";

/* ==========================================================================
   Widget Dashboard: count-up, sparkline, mini bar, grafik tren (garis lengkung + area gradient,
   titik interaktif + tooltip), donut stok, dan ilustrasi toko.
   Semua grafik memakai SVG murni (tanpa library) dan hanya memakai data asli dari getDashboard.
   Animasi ditangani keyframes di styles.css (dash-*), otomatis dimatikan bila pengguna memilih "kurangi gerakan".
   ========================================================================== */

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Angka naik dari 0 ke target. Kalau gerakan dikurangi, langsung tampil angka akhir. */
export function useCountUp(target: number, ms = 1000) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (reducedMotion() || target === 0) {
      setValue(target);
      return;
    }
    let raf = 0;
    let start = 0;
    const tick = (now: number) => {
      const p = Math.max(0, Math.min(1, (now - start) / ms));
      setValue(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    const cancel = afterCurtain(() => {
      start = performance.now();
      raf = requestAnimationFrame(tick);
    });
    return () => {
      cancel();
      cancelAnimationFrame(raf);
    };
  }, [target, ms]);
  return value;
}

export function CountUp({ value, format }: { value: number; format?: (n: number) => string }) {
  const current = useCountUp(value);
  const n = Math.round(current);
  return <>{format ? format(n) : n.toLocaleString("id-ID")}</>;
}

/** Kurva halus melalui titik-titik (Catmull-Rom ke Bezier), tanpa meluncur di bawah/atas titik tetangga. */
function smoothPath(pts: Array<{ x: number; y: number }>) {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${pts[0].x},${pts[0].y}`;
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const t = 0.2;
    const lo = Math.min(p1.y, p2.y);
    const hi = Math.max(p1.y, p2.y);
    const c1y = Math.min(hi, Math.max(lo, p1.y + (p2.y - p0.y) * t));
    const c2y = Math.min(hi, Math.max(lo, p2.y - (p3.y - p1.y) * t));
    d += ` C${(p1.x + (p2.x - p0.x) * t).toFixed(1)},${c1y.toFixed(1)} ${(p2.x - (p3.x - p1.x) * t).toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

function compact(n: number) {
  const trim = (v: number) => v.toFixed(1).replace(/\.0$/, "").replace(".", ",");
  if (n >= 1_000_000_000) return `${trim(n / 1_000_000_000)}M`;
  if (n >= 1_000_000) return `${trim(n / 1_000_000)}jt`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}rb`;
  return String(Math.round(n));
}

function niceMax(max: number) {
  const raw = Math.max(max, 1) / 3;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
  return step * 3;
}

/** Grafik mini garis + area untuk kartu statistik. */
export function Sparkline({ values, color = "#16a34a", className = "" }: { values: number[]; color?: string; className?: string }) {
  const id = useId().replace(/:/g, "");
  const W = 120;
  const H = 44;
  const max = Math.max(...values, 0);
  const n = values.length;
  const pts = values.map((v, i) => ({ x: n === 1 ? W / 2 : (i * W) / (n - 1), y: max > 0 ? H - 4 - (v / max) * (H - 12) : H - 4 }));
  const line = smoothPath(pts);
  const area = pts.length > 1 ? `${line} L${pts[pts.length - 1].x},${H} L${pts[0].x},${H} Z` : "";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`h-11 w-28 ${className}`} aria-hidden>
      <defs>
        <linearGradient id={`sp-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {area ? <path d={area} fill={`url(#sp-${id})`} className="dash-fade" /> : null}
      <path d={line} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" pathLength={1} className="dash-line" />
    </svg>
  );
}

/** Batang mini (naik dari bawah) untuk kartu statistik. */
export function MiniBars({ values, color = "#f59e0b", className = "" }: { values: number[]; color?: string; className?: string }) {
  const W = 120;
  const H = 44;
  const max = Math.max(...values, 0);
  const n = Math.max(values.length, 1);
  const gap = 5;
  const bw = (W - gap * (n - 1)) / n;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`h-11 w-28 ${className}`} aria-hidden>
      {values.map((v, i) => {
        const h = max > 0 ? Math.max(3, (v / max) * (H - 6)) : 3;
        return <rect key={i} x={i * (bw + gap)} y={H - h} width={bw} height={h} rx={Math.min(3, bw / 2)} fill={color} opacity={v > 0 ? 0.85 : 0.25} className="dash-bar" style={{ animationDelay: `${i * 70}ms` }} />;
      })}
    </svg>
  );
}

/** label = teks sumbu; tip = teks tooltip (kalau beda dari label, misalnya "Kam, 4 Des"). */
export type TrendPoint = { label: string; value: number; tip?: string };

/** Grafik tren: garis lengkung, area gradient, titik interaktif, tooltip nominal. */
export function TrendChart({ points }: { points: TrendPoint[] }) {
  const id = useId().replace(/:/g, "");
  const n = points.length;
  const [hover, setHover] = useState<number | null>(null);
  const active = hover ?? n - 1;
  const W = 640;
  const H = 270;
  const L = 46;
  const R = 22;
  const T = 44;
  const B = 36;
  const top = niceMax(Math.max(...points.map((p) => p.value), 0) || 1_000_000);
  const x = (i: number) => (n <= 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (n - 1));
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const pts = points.map((p, i) => ({ x: x(i), y: y(p.value) }));
  const line = smoothPath(pts);
  const base = H - B;
  const area = pts.length > 1 ? `${line} L${pts[pts.length - 1].x},${base} L${pts[0].x},${base} Z` : "";
  const ticks = [0, 1, 2, 3].map((i) => (top * i) / 3);
  const a = pts[active];
  const tipText = a ? `${points[active].tip ?? points[active].label}, ${rupiah(points[active].value)}` : "";
  const tipW = tipText.length * 7.2 + 24;
  const tipX = a ? Math.min(W - R + 6 - tipW, Math.max(L - 6, a.x - tipW / 2)) : 0;
  const tipY = a ? (a.y - 46 < 2 ? a.y + 16 : a.y - 46) : 0;
  const step = n > 1 ? (W - L - R) / (n - 1) : W;
  // Rentang panjang: label sumbu dijarangkan (titik terakhir selalu berlabel) dan titik kecil disembunyikan agar tidak penuh.
  const labelEvery = n <= 8 ? 1 : n <= 16 ? 2 : n <= 31 ? 5 : 12;
  const showDot = (i: number) => n <= 16 || i === active;
  const popGap = Math.min(90, Math.floor(700 / Math.max(n, 1)));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full select-none" role="img" aria-label={`Grafik penjualan ${n} hari terakhir`} onMouseLeave={() => setHover(null)}>
      <defs>
        <linearGradient id={`tr-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2563eb" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#2563eb" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth="1" strokeDasharray={t === 0 ? undefined : "3 4"} />
          <text x={L - 10} y={y(t) + 4} textAnchor="end" fontSize="12" fontWeight="600" fill="#475569">{t === 0 ? "0" : compact(t)}</text>
        </g>
      ))}
      {points.map((p, i) => ((n - 1 - i) % labelEvery === 0 ? (
        <text key={`${p.label}-${i}`} x={x(i)} y={H - 10} textAnchor="middle" fontSize="12" fontWeight={i === active ? 800 : 600} fill={i === active ? "#1d4ed8" : "#475569"}>{p.label}</text>
      ) : null))}
      {a ? <line x1={a.x} x2={a.x} y1={T - 6} y2={base} stroke="#93c5fd" strokeWidth="1.5" strokeDasharray="4 4" /> : null}
      {area ? <path d={area} fill={`url(#tr-${id})`} className="dash-fade" /> : null}
      <path d={line} fill="none" stroke="#1d4ed8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" pathLength={1} className="dash-line-slow" />
      {pts.map((p, i) => (showDot(i) ? (
        <g key={i} className="dash-pop" style={{ animationDelay: `${600 + i * popGap}ms`, transformOrigin: `${p.x}px ${p.y}px` }}>
          {i === active ? <circle cx={p.x} cy={p.y} r="11" fill="#2563eb" opacity="0.18" /> : null}
          <circle cx={p.x} cy={p.y} r={i === active ? 6.5 : 4.5} fill={i === active ? "#1d4ed8" : "#fff"} stroke="#1d4ed8" strokeWidth="2.5" />
        </g>
      ) : null))}
      {a ? (
        <g className="dash-fade" style={{ pointerEvents: "none" }}>
          <rect x={tipX} y={tipY} width={tipW} height="30" rx="10" fill="#0f2a6b" />
          <text x={tipX + tipW / 2} y={tipY + 20} textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff">{tipText}</text>
        </g>
      ) : null}
      {points.map((_, i) => (
        <rect key={i} x={x(i) - step / 2} y={0} width={step} height={H} fill="transparent" style={{ cursor: "pointer" }} onMouseEnter={() => setHover(i)} onMouseMove={() => setHover(i)} onClick={() => setHover(i)} />
      ))}
    </svg>
  );
}

export type DonutSlice = { label: string; value: number; color: string };

/** Persen dengan satu desimal, format Indonesia (33,2%). */
export function pctText(value: number, total: number) {
  return `${(total > 0 ? (value / total) * 100 : 0).toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

/** Diagram lingkaran (donut) stok; potongan tumbuh halus saat dashboard dibuka. Sentuh/arahkan ke warna untuk melihat jumlah dan persennya di tengah. */
export function Donut({ slices, total, centerLabel, active, onActive }: { slices: DonutSlice[]; total: number; centerLabel: string; active: number | null; onActive: (index: number | null) => void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let raf = 0;
    const cancel = afterCurtain(() => {
      raf = requestAnimationFrame(() => setReady(true));
    });
    return () => {
      cancel();
      cancelAnimationFrame(raf);
    };
  }, []);
  const r = 70;
  const c = 2 * Math.PI * r;
  const sum = slices.reduce((s, x) => s + x.value, 0);
  const visible = slices.filter((x) => x.value > 0).length;
  let offset = 0;
  const count = useCountUp(total);
  const on = active !== null ? slices[active] : null;
  return (
    <div className="relative size-44 shrink-0 sm:size-48" onMouseLeave={() => onActive(null)}>
      <svg viewBox="0 0 180 180" className="size-full -rotate-90" role="img" aria-label="Diagram kondisi stok">
        <circle cx="90" cy="90" r={r} fill="none" stroke="#e2e8f0" strokeWidth="22" />
        {sum > 0 ? slices.map((s, i) => {
          const len = (s.value / sum) * c;
          const gap = s.value > 0 && visible > 1 ? 3 : 0;
          const isOn = active === i;
          const el = s.value > 0 ? (
            <circle
              key={s.label}
              cx="90"
              cy="90"
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={isOn ? 28 : 22}
              opacity={active !== null && !isOn ? 0.45 : 1}
              strokeDasharray={`${ready ? Math.max(0, len - gap) : 0} ${c}`}
              strokeDashoffset={-offset}
              style={{ transition: "stroke-dasharray 1.1s cubic-bezier(0.2, 0.7, 0.2, 1), stroke-width 0.2s, opacity 0.2s", cursor: "pointer" }}
              onMouseEnter={() => onActive(i)}
              onClick={() => onActive(active === i ? null : i)}
            />
          ) : null;
          offset += len;
          return el;
        }) : null}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
        {on ? (
          <>
            <p className="text-xs font-bold" style={{ color: on.color }}>{on.label}</p>
            <p className="num text-3xl font-black text-slate-900">{pctText(on.value, total)}</p>
            <p className="num text-sm font-semibold text-slate-600">{on.value.toLocaleString("id-ID")} item</p>
          </>
        ) : (
          <>
            <p className="num text-3xl font-black text-slate-900">{Math.round(count).toLocaleString("id-ID")}</p>
            <p className="text-sm font-semibold text-slate-600">{centerLabel}</p>
          </>
        )}
      </div>
    </div>
  );
}
