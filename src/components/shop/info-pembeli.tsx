import { gabungPembeli } from "@/lib/shop/pembeli";
import type { Partner } from "@/lib/shop/types";

/** Ringkasan data pelanggan di bawah isian Pelanggan pada faktur penjualan. */
export function InfoPembeli({ partners, nama, tersimpan }: { partners: Partner[]; nama: string; tersimpan?: unknown }) {
  const kunci = nama.trim().toLowerCase();
  if (!kunci) return null;
  const partner = partners.find((p) => p.tipe === "Pelanggan" && p.nama.trim().toLowerCase() === kunci);
  const sama = (tersimpan as { kunci?: string } | null | undefined)?.kunci === kunci;
  const d = gabungPembeli(sama ? tersimpan : null, partner);
  const isi: Array<[string, string | undefined]> = [["Alamat", d.alamat], ["No. HP", d.telp], ["NPWP/NIK", d.npwp]];
  return (
    <div className="mt-2 rounded-lg border border-line bg-slate-50 px-3 py-2 text-sm text-slate-800">
      {isi.map(([label, value]) => <p key={label}>{label}: {value ? <b>{value}</b> : <span className="text-amber-700">belum diisi</span>}</p>)}
      {!partner ? <p className="text-xs text-slate-600">Nama ini belum ada di Pelanggan &amp; Supplier.</p> : null}
    </div>
  );
}
