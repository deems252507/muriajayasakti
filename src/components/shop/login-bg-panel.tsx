import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getLoginBg, saveLoginBg } from "@/lib/shop/api";

type Jenis = "laptop" | "hp";

/** Perkecil foto di perangkat (sisi terpanjang maksimal 1600px, JPEG) supaya halaman login tetap ringan.
 *  Foto laptop harus mendatar, foto HP harus tegak. */
async function shrink(file: File, jenis: Jenis) {
  const img = await createImageBitmap(file).catch(() => {
    throw new Error("File ini tidak bisa dibaca sebagai foto.");
  });
  if (jenis === "laptop" && img.width <= img.height) throw new Error("Foto laptop harus mendatar (landscape). Foto tegak tidak bisa dipakai di sini.");
  if (jenis === "hp" && img.height <= img.width) throw new Error("Foto HP harus tegak (portrait). Foto mendatar tidak bisa dipakai di sini.");
  const canvas = document.createElement("canvas");
  for (const [side, quality] of [[1600, 0.8], [1600, 0.65], [1280, 0.65], [960, 0.6]]) {
    const scale = Math.min(1, side / Math.max(img.width, img.height));
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= 700000) return url;
  }
  throw new Error("Foto terlalu besar. Pilih foto lain.");
}

function Slot({ title, hint, image, preview, className, onPick, onReset }: {
  title: string;
  hint: string;
  image: string;
  preview: string;
  className: string;
  onPick: (file: File) => void;
  onReset: () => void;
}) {
  return (
    <div className="space-y-2">
      <div>
        <h3 className="text-sm font-extrabold">{title}</h3>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      {image || preview ? (
        <img src={image || preview} alt={`Pratinjau ${title}`} className={`${className} rounded-xl object-cover`} />
      ) : (
        <div className={`${className} lg-default-bg relative overflow-hidden rounded-xl`} role="img" aria-label={`Pratinjau ${title}: latar bawaan`} />
      )}
      <div className="flex flex-wrap items-center gap-4">
        <label className="cursor-pointer text-sm font-bold text-accent">
          Pilih foto
          <input className="hidden" type="file" accept="image/*" onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) onPick(file);
          }} />
        </label>
        {image ? <button type="button" className="text-xs text-danger" onClick={onReset}>Hapus foto</button> : null}
      </div>
    </div>
  );
}

export function LoginBgPanel() {
  // Isi tiap kotak: alamat foto yang tersimpan, foto baru yang baru dipilih (data URL), atau kosong.
  const [saved, setSaved] = useState({ laptop: "", hp: "" });
  const [laptop, setLaptop] = useState("");
  const [hp, setHp] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void getLoginBg().then((v) => { setSaved(v); setLaptop(v.laptop); setHp(v.hp); }).catch(() => undefined);
  }, []);

  const pick = (file: File, jenis: Jenis) => {
    void shrink(file, jenis)
      .then((url) => (jenis === "laptop" ? setLaptop(url) : setHp(url)))
      .catch((err: Error) => toast.error(err.message));
  };

  const save = () => {
    setBusy(true);
    // null = foto itu tidak diubah (tidak perlu dikirim ulang).
    void saveLoginBg({ data: { laptop: laptop === saved.laptop ? null : laptop, hp: hp === saved.hp ? null : hp } })
      .then(() => getLoginBg())
      .then((v) => { setSaved(v); setLaptop(v.laptop); setHp(v.hp); toast.success("Foto latar login disimpan"); })
      .catch((err: Error) => toast.error(err.message))
      .finally(() => setBusy(false));
  };

  return (
    <div className="space-y-4">
      <h2 className="font-extrabold">Foto Latar Login</h2>
      <p className="text-xs text-muted">Foto laptop harus mendatar, foto HP harus tegak. Kalau foto HP kosong, HP memakai foto laptop. Kosong semua = latar bawaan (gradasi biru polos, tanpa foto).</p>
      <div className="grid gap-5 sm:grid-cols-[1.6fr_1fr]">
        <Slot
          title="Foto Laptop (mendatar)"
          hint="Landscape, dipakai di laptop dan layar lebar."
          image={laptop}
          preview=""
          className="aspect-video w-full"
          onPick={(f) => pick(f, "laptop")}
          onReset={() => setLaptop("")}
        />
        <Slot
          title="Foto HP (tegak)"
          hint="Portrait, dipakai di HP saat layar tegak."
          image={hp}
          preview={laptop}
          className="mx-auto aspect-[9/16] w-full max-w-[200px]"
          onPick={(f) => pick(f, "hp")}
          onReset={() => setHp("")}
        />
      </div>
      <div className="flex justify-end">
        <button type="button" className="rounded-xl bg-accent px-4 py-2 text-sm font-bold text-white disabled:opacity-50" disabled={busy || (laptop === saved.laptop && hp === saved.hp)} onClick={save}>{busy ? "Menyimpan..." : "Simpan Foto"}</button>
      </div>
    </div>
  );
}
