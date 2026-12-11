import { useEffect, useState } from "react";
import { toast } from "sonner";
import { cetakDraf, labelDraf } from "@/components/shop/draf";
import { deleteDraf, listDraf } from "@/lib/shop/draf-api";

type Baris = { jenis: string; id: number; oleh: string; tgl: string; isi: { tanggal?: string; customer?: string; ket?: string; tujuan?: string; cart?: Array<{ nama: string; qty: number; catatan?: string }>; items?: Array<{ jenis: string; qty: number; catatan?: string; product: { nama: string } }> } };

/** Draf Kasir dan Transaksi Manual di halaman Riwayat. */
export function DrafRiwayat({ q, start, end, bolehManual }: { q: string; start: string; end: string; bolehManual: boolean }) {
  const [list, setList] = useState<Baris[]>([]);
  const muat = () => {
    void Promise.all((bolehManual ? ["kasir", "manual"] : ["kasir"]).map(async (jenis) =>
      ((await listDraf({ data: { jenis } })) as Array<Omit<Baris, "jenis">>).map((d) => ({ ...d, jenis })),
    )).then((r) => setList(r.flat())).catch(() => undefined);
  };
  useEffect(muat, [bolehManual]);
  const cat = (c?: string) => (c?.trim() ? ` (${c.trim()})` : "");
  const barang = (d: Baris) => d.isi.cart?.map((x) => `${x.qty} × ${x.nama}${cat(x.catatan)}`) ?? d.isi.items?.map((x) => `${x.jenis} ${x.qty} × ${x.product.nama}${cat(x.catatan)}`) ?? [];
  const cari = q.trim().toLowerCase();
  const tglDraf = (d: Baris) => (d.jenis === "manual" && d.isi.tanggal) || d.tgl;
  const rows = list.filter((d) => (!start || tglDraf(d) >= start) && (!end || tglDraf(d) <= end)).filter((d) => !cari || [d.isi.customer, d.isi.tujuan, d.isi.ket, d.oleh, ...barang(d)].join(" ").toLowerCase().includes(cari));

  async function hapus(d: Baris) {
    if (!window.confirm("Hapus draf ini?")) return;
    try { await deleteDraf({ data: { jenis: d.jenis, id: d.id } }); muat(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Gagal menghapus draf"); }
  }

  if (!rows.length) return <p className="mt-4 text-sm text-muted">Tidak ada draf Kasir / Manual.</p>;
  return (
    <div className="table-scroll mt-4 rounded-xl border border-line">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
          <tr><th className="px-3 py-2">Status</th><th className="px-3 py-2">Sumber</th><th className="px-3 py-2">Barang</th><th className="px-3 py-2">Dicatat Oleh</th><th className="px-3 py-2">Aksi</th></tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id} className="border-t border-line align-top">
              <td className="px-3 py-2">{labelDraf}</td>
              <td className="px-3 py-2">{d.jenis === "kasir" ? `Kasir · ${d.isi.customer}`   : "Manual"}<span className="block text-xs text-muted">{tglDraf(d).split("-").reverse().join("/")}</span>{d.isi.ket?.trim() ? <span className="block text-xs font-semibold text-slate-800">Ket: {d.isi.ket.trim()}</span> : null}</td>
              <td className="px-3 py-2">{barang(d).map((b, i) => <p key={i}>{b}</p>)}</td>
              <td className="px-3 py-2">{d.oleh || "-"}</td>
              <td className="px-3 py-2">
                <a className="mr-3 font-bold text-blue-700 underline" href={`/${d.jenis}?draf=${d.id}`}>Buka</a>
                <button type="button" className="mr-3 font-bold text-slate-700" onClick={() => cetakDraf(d.jenis === "kasir" ? `Kasir · ${d.isi.customer}` : `Manual · ${tglDraf(d)}`, barang(d))}>Cetak PDF</button>
                <button type="button" className="font-bold text-red-700" onClick={() => void hapus(d)}>Hapus</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
