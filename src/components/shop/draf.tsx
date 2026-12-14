import { useEffect, useState } from "react";
import { toast } from "sonner";
import { deleteDraf, listDraf, saveDraf } from "@/lib/shop/draf-api";
import { CAP_DRAF, openModernPrint } from "@/lib/shop/print";
import { usePersistedState } from "@/lib/persist";

/** Draf transaksi di server: `tombol` untuk menyimpan, `daftar` untuk melihat / membuka. */
export function useDraf<T extends object>(o: { jenis: string; isi: T; ada: boolean; pasang: (isi: T) => void; kosong: () => void; judul: (isi: T) => string; baris: (isi: T) => string[] }) {
  const [id, setId, ready] = usePersistedState<number | null>(`draf:${o.jenis}:id`, null);
  const [list, setList] = useState<Array<{ id: number; isi: T; oleh: string; tgl: string }>>([]);
  const [busy, setBusy] = useState(false);
  const gagal = (e: unknown) => toast.error(e instanceof Error ? e.message : "Draf gagal diproses");
  const ambil = () => listDraf({ data: { jenis: o.jenis } }) as Promise<typeof list>;
  const muat = () => void ambil().then(setList).catch(() => undefined);
  useEffect(muat, []);
  useEffect(() => { if (ready && !o.ada && id) setId(null); }, [ready, o.ada]);

  async function simpan() {
    setBusy(true);
    try {
      await saveDraf({ data: { jenis: o.jenis, id, isi: JSON.stringify(o.isi) } });
      o.kosong(); setId(null); muat();
      toast.success("Disimpan sebagai draf", { description: "Stok belum berubah." });
    } catch (e) { gagal(e); } finally { setBusy(false); }
  }
  async function hapus(n: number) {
    if (!window.confirm("Hapus draf ini?")) return;
    try {
      await deleteDraf({ data: { jenis: o.jenis, id: n } });
      if (n === id) { o.kosong(); setId(null); }
      muat();
    } catch (e) { gagal(e); }
  }
  /** Panggil sebelum memproses: mencegah draf yang sama diproses dua kali. */
  async function cek() {
    if (!id) return true;
    try {
      if ((await ambil()).some((d) => d.id === id)) return true;
      toast.error("Draf ini sudah diproses atau dihapus di perangkat lain. Kosongkan form."); muat();
    } catch (e) { gagal(e); }
    return false;
  }
  /** Panggil setelah transaksi berhasil. */
  function selesai() {
    if (!id) return;
    setId(null);
    void deleteDraf({ data: { jenis: o.jenis, id } }).then(muat).catch(() => toast.warning("Transaksi tersimpan, tetapi drafnya belum terhapus. Hapus manual."));
  }

  function buka(d: { id: number; isi: T }) {
    if (o.ada && id !== d.id && !window.confirm("Isian sekarang akan ditimpa. Lanjutkan?")) return;
    setId(d.id); o.pasang(d.isi);
  }
  // Dibuka dari Riwayat: alamat berisi ?draf=nomor.
  useEffect(() => {
    if (!ready) return;
    const n = Number(new URLSearchParams(window.location.search).get("draf"));
    const d = list.find((x) => x.id === n);
    if (!d) return;
    window.history.replaceState(null, "", window.location.pathname);
    buka(d);
  }, [ready, list]);

  const tombol = (
    <button type="button" disabled={!o.ada || busy} onClick={() => void simpan()} className="my-2 h-12 w-full rounded-lg border border-slate-400 bg-white px-5 text-sm font-bold disabled:opacity-50 sm:w-auto">Simpan sebagai Draf</button>
  );
  const daftar = (
    <div className="my-3 rounded-xl border border-dashed border-slate-400 p-3 text-sm">
      <p className="font-bold">Draf ({list.length}), stok belum berubah</p>
      {list.map((d) => (
        <div key={d.id} className="mt-2 border-t border-line pt-2">
          <p><b>{o.judul(d.isi)}</b>{d.oleh ? ` · oleh ${d.oleh}` : ""}</p>
          <details><summary className="cursor-pointer font-semibold text-blue-700">Lihat isi</summary>{o.baris(d.isi).map((b, i) => <p key={i}>{b}</p>)}</details>
          <div className="mt-1 flex gap-2">
            <button type="button" className="h-9 rounded-lg bg-accent px-4 font-bold text-white" onClick={() => buka(d)}>Buka</button>
            <button type="button" className="h-9 rounded-lg border border-line px-4 font-bold" onClick={() => cetakDraf(o.judul(d.isi), o.baris(d.isi))}>Cetak PDF</button>
            <button type="button" className="h-9 rounded-lg border border-red-200 px-4 font-bold text-red-700" onClick={() => void hapus(d.id)}>Hapus</button>
          </div>
        </div>
      ))}
    </div>
  );
  return { tombol, daftar, simpan, cek, selesai, list, buka, hapus, cetak: (isi: T) => cetakDraf(o.judul(isi), o.baris(isi)) };
}

export const labelDraf = <span className="inline-block rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-700">Draf</span>;

export function FilterStatus({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select className="h-11 rounded-lg border border-line bg-white px-3 text-sm" aria-label="Status" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="semua">Status: Semua</option>
      <option value="draf">Status: Draf</option>
      <option value="tersimpan">Status: Tersimpan</option>
    </select>
  );
}

export function AksiDraf({ buka, hapus, cetak }: { buka: () => void; hapus: () => void; cetak: () => void }) {
  return (
    <div className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
      <button type="button" className="h-9 rounded-lg bg-accent px-3 text-sm font-bold text-white" onClick={buka}>Buka</button>
      <button type="button" className="h-9 rounded-lg border border-line px-3 text-sm font-bold" onClick={cetak}>Cetak PDF</button>
      <button type="button" className="h-9 rounded-lg border border-red-200 px-3 text-sm font-bold text-red-700" onClick={hapus}>Hapus</button>
    </div>
  );
}

export function cetakDraf(judul: string, baris: string[]) {
  const aman = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  try {
    openModernPrint(`Draf ${judul}`, `${CAP_DRAF}<div class="doc-title"><div><h2>Draf</h2><p>${aman(judul)}</p></div></div><table><tbody>${baris.map((b) => `<tr><td>${aman(b)}</td></tr>`).join("")}</tbody></table>`);
  } catch (e) { toast.error(e instanceof Error ? e.message : "Gagal mencetak"); }
}
