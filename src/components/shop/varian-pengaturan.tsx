import { Layers, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { confirmDialog } from "@/lib/confirm";
import { deleteVarianMaster, listVarianMaster, saveVarianMaster } from "@/lib/shop/api";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { inputClass, Panel, PrimaryButton } from "@/components/shop/shell";

type Data = Awaited<ReturnType<typeof listVarianMaster>>;
type Master = Data["items"][number];
type Edit = { id: number | null; nama: string; urut: number; kategori: string[] };

const key = (v: string) => v.trim().toLowerCase();

/**
 * Pengaturan > Varian Harga (hanya Admin 1).
 * Varian dibuat sekali lalu dicentang kategorinya. Semua barang di kategori itu otomatis punya varian tersebut;
 * harga tiap varian diisi Admin 2 di form Ubah barang (Daftar Sparepart). Hapus centang = kembali seperti biasa.
 */
export function VarianPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const load = () => void listVarianMaster().then(setData).catch((e: Error) => toast.error(e.message));
  useEffect(load, []);

  // Nama kategori untuk tampilan: pakai tulisan yang ada di Daftar Sparepart, kalau sudah tidak ada pakai huruf besar.
  const label = useMemo(() => {
    const map = new Map((data?.categories ?? []).map((c) => [key(c), c]));
    return (k: string) => map.get(k) ?? k.toUpperCase();
  }, [data]);

  async function hapus(m: Master) {
    const ok = await confirmDialog(
      `Varian "${m.nama}" dan semua harga variannya (${m.jumlahHarga} barang) akan dihapus. Nota lama tetap utuh. Kalau hanya ingin berhenti dipakai sementara, cukup hapus centang kategorinya.`,
      { title: "Hapus varian?", confirmText: "Ya, hapus", danger: true },
    );
    if (!ok) return;
    try {
      await deleteVarianMaster({ data: { id: m.id } });
      toast.success(`Varian "${m.nama}" dihapus`);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-extrabold">Varian Harga Barang</h2>
          <p className="text-xs text-muted">
            Untuk barang yang stoknya sama tapi dijual dengan harga berbeda, misalnya aki Kosongan dan aki + Air Zuur. Buat varian, lalu centang kategorinya (mis. AKI). Semua barang di kategori itu otomatis punya kolom harga varian di form Ubah barang, dan Kasir tinggal memilih di dropdown satuan. Hapus centang kategori untuk kembali seperti biasa; harga yang sudah diisi tetap tersimpan.
          </p>
        </div>
        <ExpandGroup align="end" className="self-start">
          <ExpandButton size="md" variant="primary" label="Tambah Varian" icon={<Plus />} onClick={() => setEdit({ id: null, nama: "", urut: (data?.items.length ?? 0) + 1, kategori: [] })} />
        </ExpandGroup>
      </div>
      <div className="mt-3">
        {data === null ? <p className="py-4 text-center text-sm text-muted">Memuat varian...</p> : null}
        {data && data.items.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-600">Belum ada varian. Klik Tambah Varian, misalnya "Kosongan" lalu "+ Air Zuur".</p> : null}
        {data && data.items.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-muted">
                <tr><th className="px-3 py-2 text-left">Varian</th><th className="px-3 py-2 text-left">Kategori dicentang</th><th className="px-3 py-2 text-right">Harga terisi</th><th className="px-3 py-2" /></tr>
              </thead>
              <tbody>
                {data.items.map((m) => (
                  <tr key={m.id} className="border-t border-line align-top">
                    <td className="px-3 py-2 font-bold">{m.nama}</td>
                    <td className="px-3 py-2">
                      {m.kategori.length ? (
                        <div className="flex flex-wrap gap-1">{m.kategori.map((k) => <span key={k} className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-bold text-emerald-800">{label(k)}</span>)}</div>
                      ) : <span className="text-xs font-semibold text-amber-700">Tidak dipakai (belum ada kategori)</span>}
                    </td>
                    <td className="num px-3 py-2 text-right">{m.jumlahHarga} barang</td>
                    <td className="px-3 py-2">
                      <ExpandGroup align="end">
                        <ExpandButton icon={<Pencil />} label="Ubah" onClick={() => setEdit({ id: m.id, nama: m.nama, urut: m.urut, kategori: m.kategori })} />
                        <ExpandButton variant="danger" icon={<Trash2 />} label="Hapus" onClick={() => void hapus(m)} />
                      </ExpandGroup>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
      {edit && data ? <VarianDialog edit={edit} categories={data.categories} label={label} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} /> : null}
    </Panel>
  );
}

function VarianDialog({ edit, categories, label, onClose, onSaved }: { edit: Edit; categories: string[]; label: (k: string) => string; onClose: () => void; onSaved: () => void }) {
  const [nama, setNama] = useState(edit.nama);
  const [urut, setUrut] = useState(edit.urut);
  const [pilih, setPilih] = useState<Set<string>>(() => new Set(edit.kategori));
  const [cari, setCari] = useState("");
  const [busy, setBusy] = useState(false);

  // Kategori yang pernah dicentang tapi sudah tidak ada barangnya tetap ditampilkan supaya bisa dilepas.
  const semua = useMemo(() => {
    const keys = new Map(categories.map((c) => [key(c), c]));
    for (const k of edit.kategori) if (!keys.has(k)) keys.set(k, label(k));
    return [...keys.entries()].sort((a, b) => a[1].localeCompare(b[1], "id"));
  }, [categories, edit.kategori, label]);
  const q = cari.trim().toLowerCase();
  const tampil = q ? semua.filter(([, nm]) => nm.toLowerCase().includes(q)) : semua;

  function toggle(k: string) {
    setPilih((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k); else next.add(k);
      return next;
    });
  }

  async function simpan() {
    if (!nama.trim()) return toast.error("Isi nama varian dulu, misalnya + Air Zuur.");
    const lepas = edit.kategori.filter((k) => !pilih.has(k));
    if (lepas.length && !(await confirmDialog(
      `Centang ${lepas.map(label).join(", ")} dihapus. Varian "${nama.trim()}" tidak muncul lagi di barang kategori itu (Kasir, Transaksi Manual, form barang). Harga yang sudah diisi tetap tersimpan dan muncul lagi kalau dicentang kembali.`,
      { title: "Lepas kategori?", confirmText: "Ya, simpan" },
    ))) return;
    setBusy(true);
    try {
      await saveVarianMaster({ data: { id: edit.id, nama: nama.trim(), urut, kategori: [...pilih] } });
      toast.success(`Varian "${nama.trim()}" tersimpan`);
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/45 p-2 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="varian-title" className="flex max-h-[94vh] w-full max-w-xl flex-col rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-line p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <div className="grid size-11 shrink-0 place-items-center rounded-full bg-blue-50 text-accent"><Layers className="size-5" /></div>
            <div>
              <h2 id="varian-title" className="text-lg font-bold text-ink">{edit.id ? "Ubah varian" : "Varian baru"}</h2>
              <p className="mt-0.5 text-sm leading-6 text-muted">Centang kategori yang memakai varian ini. Harganya diisi per barang di Daftar Sparepart.</p>
            </div>
          </div>
          <button type="button" aria-label="Tutup" className="grid size-10 shrink-0 place-items-center rounded-lg border border-line hover:bg-slate-100" onClick={onClose}><X className="size-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
            <label className="block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">Nama varian</span>
              <input className={inputClass} placeholder="Misalnya: + Air Zuur" maxLength={60} value={nama} onChange={(e) => setNama(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">Urutan</span>
              <input className={`${inputClass} num`} inputMode="numeric" value={urut || ""} onChange={(e) => setUrut(Number(e.target.value.replace(/\D/g, "")) || 0)} />
            </label>
          </div>
          {edit.id && nama.trim() !== edit.nama ? <p className="mt-1 text-xs text-amber-700">Nama baru dipakai di Kasir dan form barang. Nota lama tetap memakai nama lama.</p> : null}
          <div className="mt-4">
            <div className="mb-1 flex items-end justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-600">Kategori ({pilih.size} dicentang)</span>
            </div>
            <input className={inputClass} placeholder="Cari kategori..." value={cari} onChange={(e) => setCari(e.target.value)} />
            <div className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-line">
              {tampil.length === 0 ? <p className="p-4 text-center text-sm text-slate-600">Tidak ada kategori cocok</p> : null}
              {tampil.map(([k, nm]) => (
                <label key={k} className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-line px-3 last:border-b-0 hover:bg-slate-50">
                  <input type="checkbox" className="size-5" checked={pilih.has(k)} onChange={() => toggle(k)} />
                  <span className={pilih.has(k) ? "font-bold" : ""}>{nm}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-line p-4 sm:p-5">
          <button type="button" className="h-12 rounded-xl border border-line px-4 text-sm font-bold hover:bg-slate-100" onClick={onClose}>Batal</button>
          <PrimaryButton className="h-12 px-5" disabled={busy} onClick={() => void simpan()}>{busy ? "Menyimpan..." : "Simpan"}</PrimaryButton>
        </div>
      </div>
    </div>
  );
}
