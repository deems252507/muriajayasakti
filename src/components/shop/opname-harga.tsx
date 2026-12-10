import { Pencil } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { HargaJual } from "@/components/shop/opname-ui";
import { inputClass } from "@/components/shop/shell";
import { opnameUbahHarga } from "@/lib/shop/api";
import { digits, grouped, hasAltUnit } from "@/lib/shop/format";

type Harga = { hargaJual: number; hargaJualAlt: number };
type Item = Harga & { satuan: string; satuanAlt: string; isiSatuanAlt: number };

/** Harga jual di halaman pengecekan. Admin bisa mengubahnya; perubahan masuk Riwayat Harga sebagai "Stok Opname". */
export function HargaJualEditor({
  productId,
  item,
  canEdit,
  onSaved,
  className = "",
}: {
  productId: number;
  item: Item;
  canEdit: boolean;
  onSaved: (harga: Harga) => void;
  className?: string;
}) {
  const [edit, setEdit] = useState<{ jual: string; alt: string; lama: Harga } | null>(null);
  const [busy, setBusy] = useState(false);
  const adaDus = hasAltUnit(item.satuanAlt, item.isiSatuanAlt);

  const open = () =>
    setEdit({
      jual: item.hargaJual > 0 ? String(item.hargaJual) : "",
      alt: item.hargaJualAlt > 0 ? String(item.hargaJualAlt) : "",
      lama: { hargaJual: item.hargaJual, hargaJualAlt: item.hargaJualAlt },
    });

  async function save() {
    if (!edit || busy) return;
    const next = { hargaJual: digits(edit.jual), hargaJualAlt: adaDus ? digits(edit.alt) : edit.lama.hargaJualAlt };
    if (next.hargaJual <= 0) return void toast.error(`Isi harga jual per ${item.satuan || "Pcs"}.`);
    if (next.hargaJual === edit.lama.hargaJual && next.hargaJualAlt === edit.lama.hargaJualAlt) return setEdit(null);
    setBusy(true);
    try {
      await opnameUbahHarga({ data: { productId, ...next, lamaJual: edit.lama.hargaJual, lamaJualAlt: edit.lama.hargaJualAlt } });
      onSaved(next);
      setEdit(null);
      toast.success("Harga jual diperbarui", { description: "Tercatat di Riwayat Harga dari Stok Opname." });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const field = (key: "jual" | "alt", satuan: string) => (
    <label className="block text-[11px] font-bold text-emerald-800">
      Harga jual per {satuan}
      <input
        className={`${inputClass} num mt-1`}
        inputMode="numeric"
        autoFocus={key === "jual"}
        value={edit && edit[key] ? grouped(digits(edit[key])) : ""}
        onChange={(e) => setEdit((cur) => (cur ? { ...cur, [key]: e.target.value.replace(/\D/g, "").slice(0, 12) } : cur))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void save();
          }
        }}
      />
    </label>
  );

  if (!edit) {
    return (
      <div className={`flex items-stretch gap-2 ${className}`}>
        <HargaJual item={item} className="min-w-0 flex-1" />
        {canEdit ? (
          <button type="button" onClick={open} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800">
            <Pencil className="size-4" /> Ubah Harga
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className={`space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 ${className}`}>
      {field("jual", item.satuan || "Pcs")}
      {adaDus ? field("alt", item.satuanAlt) : null}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy} onClick={() => setEdit(null)} className="h-11 rounded-lg border border-slate-300 bg-white text-sm font-bold text-slate-800 disabled:opacity-40">
          Batal
        </button>
        <button type="button" disabled={busy} onClick={() => void save()} className="h-11 rounded-lg bg-emerald-700 text-sm font-extrabold text-white disabled:opacity-40">
          {busy ? "Menyimpan..." : "Simpan Harga"}
        </button>
      </div>
    </div>
  );
}
