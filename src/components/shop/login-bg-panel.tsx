import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getLoginBg, saveLoginBg } from "@/lib/shop/api";

/** Perkecil foto di perangkat (lebar maksimal 1600px, JPEG) supaya halaman login tetap ringan. */
async function shrink(file: File) {
  const img = await createImageBitmap(file).catch(() => {
    throw new Error("File ini tidak bisa dibaca sebagai foto.");
  });
  const canvas = document.createElement("canvas");
  for (const [width, quality] of [[1600, 0.8], [1600, 0.65], [1280, 0.65], [960, 0.6]]) {
    const scale = Math.min(1, width / img.width);
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= 700000) return url;
  }
  throw new Error("Foto terlalu besar. Pilih foto lain.");
}

export function LoginBgPanel() {
  const [saved, setSaved] = useState("");
  const [image, setImage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void getLoginBg().then((v) => { setSaved(v); setImage(v); }).catch(() => undefined);
  }, []);

  const save = () => {
    setBusy(true);
    void saveLoginBg({ data: { image } })
      .then(() => { setSaved(image); toast.success("Foto latar login disimpan"); })
      .catch((err: Error) => toast.error(err.message))
      .finally(() => setBusy(false));
  };

  return (
    <div className="space-y-3">
      <h2 className="font-extrabold">Foto Latar Login</h2>
      <p className="text-xs text-muted">Foto mendatar paling pas. Berlaku di semua perangkat setelah disimpan.</p>
      <img src={image || "/brand/login.jpg"} alt="Pratinjau foto latar login" className="aspect-video w-full rounded-xl object-cover" />
      <div className="flex flex-wrap items-center gap-4">
        <label className="cursor-pointer text-sm font-bold text-accent">
          Pilih foto
          <input className="hidden" type="file" accept="image/*" onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void shrink(file).then(setImage).catch((err: Error) => toast.error(err.message));
          }} />
        </label>
        {image ? <button type="button" className="text-xs text-danger" onClick={() => setImage("")}>Pakai foto bawaan</button> : null}
        <button type="button" className="ml-auto rounded-xl bg-accent px-4 py-2 text-sm font-bold text-white disabled:opacity-50" disabled={busy || image === saved} onClick={save}>{busy ? "Menyimpan..." : "Simpan Foto"}</button>
      </div>
    </div>
  );
}
