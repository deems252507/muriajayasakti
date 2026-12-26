import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";

const SHAPES = [
  { key: "asli", label: "Asli", ratio: 0 },
  { key: "laptop", label: "Laptop", ratio: 16 / 9 },
  { key: "hp", label: "HP", ratio: 9 / 16 },
  { key: "kotak", label: "Kotak", ratio: 1 },
];

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Atur posisi foto: geser dan perbesar di dalam bingkai. Yang terlihat di bingkai persis yang disimpan. */
export function PhotoAdjust({ src, onDone, onCancel }: { src: string; onDone: (photo: string) => void; onCancel: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [shape, setShape] = useState("asli");
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0.5, y: 0.5 });

  useEffect(() => {
    const next = new Image();
    next.onload = () => setImage(next);
    next.src = src;
  }, [src]);

  // Ukuran hasil: sisi terpanjang 720px supaya ringan disimpan.
  const ratio = SHAPES.find((s) => s.key === shape)?.ratio || (image ? image.width / image.height : 1);
  const longest = image ? Math.min(720, Math.max(image.width, image.height)) : 720;
  const width = Math.round(ratio >= 1 ? longest : longest * ratio);
  const height = Math.round(ratio >= 1 ? longest / ratio : longest);
  const scale = image ? Math.max(width / image.width, height / image.height) * zoom : 1;
  const drawW = image ? image.width * scale : width;
  const drawH = image ? image.height * scale : height;

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !image) return;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, (width - drawW) * pos.x, (height - drawH) * pos.y, drawW, drawH);
  }, [image, width, height, drawW, drawH, pos]);

  function drag(e: PointerEvent<HTMLCanvasElement>) {
    if (!last.current) return;
    const unit = width / e.currentTarget.getBoundingClientRect().width;
    const dx = (e.clientX - last.current.x) * unit;
    const dy = (e.clientY - last.current.y) * unit;
    last.current = { x: e.clientX, y: e.clientY };
    setPos((p) => ({
      x: drawW - width > 0.5 ? clamp(p.x + dx / (width - drawW)) : p.x,
      y: drawH - height > 0.5 ? clamp(p.y + dy / (height - drawH)) : p.y,
    }));
  }

  return createPortal(
    <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/60 p-4" role="dialog" aria-modal="true" aria-label="Atur posisi foto">
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-panel p-4 text-xs">
        <h3 className="text-base font-extrabold">Atur posisi foto</h3>
        <p className="mt-1 text-muted">Geser foto dengan mouse atau jari, lalu perbesar kalau perlu.</p>
        <div className="mt-3 grid place-items-center rounded-lg bg-slate-900 p-2">
          <canvas
            ref={canvas}
            width={width}
            height={height}
            className="h-auto max-h-[46dvh] w-auto max-w-full cursor-grab touch-none ring-1 ring-white/40 active:cursor-grabbing"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = { x: e.clientX, y: e.clientY }; }}
            onPointerMove={drag}
            onPointerUp={() => { last.current = null; }}
            onPointerCancel={() => { last.current = null; }}
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {SHAPES.map((s) => (
            <button key={s.key} type="button" aria-pressed={shape === s.key} className={`rounded-full border px-3 py-1 font-semibold ${shape === s.key ? "!border-accent !bg-accent !text-white" : "border-line"}`} onClick={() => { setShape(s.key); setPos({ x: 0.5, y: 0.5 }); }}>{s.label}</button>
          ))}
        </div>
        <label className="mt-3 flex items-center gap-2 font-semibold">
          Zoom
          <input type="range" min={1} max={4} step={0.05} value={zoom} className="flex-1" onChange={(e) => setZoom(Number(e.target.value))} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
        </label>
        <div className="mt-4 flex justify-end gap-3">
          <button type="button" className="font-semibold" onClick={onCancel}>Batal</button>
          <button type="button" disabled={!image} className="rounded-lg bg-accent px-4 py-2 font-bold text-white" onClick={() => { if (canvas.current) onDone(canvas.current.toDataURL("image/jpeg", 0.75)); }}>Pakai foto</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
