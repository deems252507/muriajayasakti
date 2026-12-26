import { useRef, useState } from "react";
import { toast } from "sonner";
import { PhotoAdjust } from "@/components/shop/photo-adjust";

/** Kecilkan foto asli (sisi terpanjang 1600px) sebelum diatur, supaya masih tajam saat diperbesar. */
function shrink(file: File) {
  return new Promise<string>((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      const ctx = canvas.getContext("2d");
      URL.revokeObjectURL(url);
      if (!ctx) return reject(new Error("Foto tidak bisa diproses"));
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.9));
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Foto tidak bisa dibaca")); };
    image.src = url;
  });
}

export function BlockPhotoField({ value, onChange, style, onStyle }: { value: string; onChange: (photo: string) => void; style: string; onStyle: (style: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  // Foto asli disimpan selama dialog terbuka supaya posisinya bisa diatur ulang tanpa memilih lagi.
  const [original, setOriginal] = useState("");
  const [adjusting, setAdjusting] = useState("");
  const [picked, setPicked] = useState("");
  return (
    <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg border border-line px-3 py-2 text-xs">
      {value ? <img src={value} alt="Pratinjau" className="size-14 rounded-lg bg-slate-900 object-contain" /> : null}
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Foto dan gaya layar (opsional)</p>
        <p className="text-muted">{value ? "Pakai fotomu." : "Tanpa foto, tema hack pakai latar server."}</p>
      </div>
      <button type="button" className="font-semibold text-accent" onClick={() => input.current?.click()}>{value ? "Ganti" : "Pilih foto"}</button>
      {value ? <button type="button" className="font-semibold text-accent" onClick={() => setAdjusting(original || value)}>Atur posisi</button> : null}
      {value ? <button type="button" className="font-semibold text-danger" onClick={() => { setOriginal(""); onChange(""); }}>Hapus</button> : null}
      <select aria-label="Gaya layar" className="w-full rounded-lg border border-line bg-white px-2 py-1.5" value={value ? style || "terminal" : style} onChange={(e) => onStyle(e.target.value)}>
        {value ? null : <option value="">ERROR merah (bawaan)</option>}
        <option value="terminal">Terminal hijau (kartu)</option>
        <option value="kode">Kodingan berjalan (layar penuh)</option>
        <option value="glitch">Glitch anonim (layar penuh)</option>
      </select>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void shrink(file).then((photo) => { setPicked(photo); setAdjusting(photo); }).catch((err: Error) => toast.error(err.message));
      }} />
      {adjusting ? <PhotoAdjust src={adjusting} onCancel={() => { setAdjusting(""); setPicked(""); }} onDone={(photo) => { if (picked) setOriginal(picked); setPicked(""); setAdjusting(""); onChange(photo); }} /> : null}
    </div>
  );
}
