import { toast } from "sonner";
import type { ReactNode } from "react";
import type { SheetChanges } from "@/lib/shop/sheet-export";

const rp = (n: number) => (n > 0 ? `Rp${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}` : "-");
// Tab antar kolom dan baris baru antar baris: langsung bisa ditempel ke sel Google Sheets.
const tsv = (rows: Array<Array<string | number>>) => rows.map((r) => r.map((c) => String(c).replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n");

async function salin(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} disalin. Tempel di sheet (Ctrl+V).`);
  } catch {
    toast.error("Gagal menyalin. Izinkan akses clipboard di browser.");
  }
}

function CopyButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 active:scale-95">
      {label}
    </button>
  );
}

function Section({ title, hint, actions, children }: { title: string; hint?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">{title}</h3>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
      <div className="mt-2 max-h-64 overflow-auto text-xs">{children}</div>
    </section>
  );
}

function Empty() {
  return <p className="py-2 text-slate-500">Tidak ada perubahan.</p>;
}

export function SheetSyncDialog({ data, onClose }: { data: SheetChanges; onClose: () => void }) {
  const total = data.baru.length + data.nama.length + data.harga.length + data.log.length;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/40 p-3 md:p-8" onClick={onClose}>
      <div className="w-full max-w-4xl rounded-2xl bg-slate-50 p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold">Perubahan aplikasi untuk Google Sheet</h2>
            <p className="text-xs text-slate-500">
              Sheet {data.jumlahSheet} barang, aplikasi {data.jumlahApp} barang. Tidak ada yang ditimpa: salin lalu tempel ke sel input, rumus sheet tetap aman.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-semibold">Tutup</button>
        </div>

        {total === 0 && data.hilang.length === 0 ? <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">Sheet dan aplikasi sudah sama.</p> : null}

        <div className="mt-3 flex flex-col gap-3">
          <Section
            title={`1. Barang baru (${data.baru.length})`}
            hint="Tempel kode, nama, jenis di baris kosong pertama Daftar Sparepart. Lalu isi kode dan harga di baris kosong pertama Data Stok Akhir dan salin turun rumus B:D. Stok awal ada di bagian 4."
            actions={data.baru.length ? (
              <>
                <CopyButton label="Salin kode+nama+jenis" onClick={() => void salin(tsv(data.baru.map((b) => [b.kode, b.nama, b.jenis])), "Barang baru")} />
                <CopyButton label="Salin kode" onClick={() => void salin(tsv(data.baru.map((b) => [b.kode])), "Kode")} />
                <CopyButton label="Salin harga" onClick={() => void salin(tsv(data.baru.map((b) => [b.harga || ""])), "Harga")} />
              </>
            ) : null}
          >
            {data.baru.length ? (
              <table className="w-full text-left"><tbody>
                {data.baru.map((b) => (
                  <tr key={b.kode} className="border-t border-line"><td className="py-1 pr-2 font-semibold">{b.kode}</td><td className="pr-2">{b.nama}</td><td className="pr-2 whitespace-nowrap">{b.jenis}</td><td className="pr-2 whitespace-nowrap">{rp(b.harga)}</td><td className="whitespace-nowrap">stok {b.stok}</td></tr>
                ))}
              </tbody></table>
            ) : <Empty />}
          </Section>

          <Section title={`2. Nama berubah (${data.nama.length})`} hint="Cari kodenya di Daftar Sparepart (Ctrl+F), ganti kolom Nama. Periksa dulu: ada nama dari aplikasi yang kehilangan sebagian tulisan.">
            {data.nama.length ? (
              <table className="w-full text-left"><tbody>
                {data.nama.map((n) => (
                  <tr key={n.kode} className="border-t border-line align-top">
                    <td className="py-1 pr-2 font-semibold">{n.kode}</td>
                    <td className="pr-2 text-slate-500">{n.namaSheet}</td>
                    <td className="pr-2">{n.namaApp}</td>
                    <td><CopyButton label="Salin" onClick={() => void salin(n.namaApp, "Nama")} /></td>
                  </tr>
                ))}
              </tbody></table>
            ) : <Empty />}
          </Section>

          <Section title={`3. Harga berubah (${data.harga.length})`} hint="Ketik harga baru di sel kolom E Data Stok Akhir sesuai alamat sel.">
            {data.harga.length ? (
              <table className="w-full text-left"><tbody>
                {data.harga.map((h) => (
                  <tr key={h.kode} className="border-t border-line">
                    <td className="py-1 pr-2 font-semibold">{h.kode}</td><td className="pr-2">{h.sel}</td><td className="pr-2 text-slate-500">{rp(h.lama)}</td><td className="pr-2 font-semibold">{rp(h.baru)}</td>
                    <td><CopyButton label="Salin angka" onClick={() => void salin(String(h.baru), "Harga")} /></td>
                  </tr>
                ))}
              </tbody></table>
            ) : <Empty />}
          </Section>

          <Section
            title={`4. Stok ke Log (${data.log.length} baris)`}
            hint="Stok sheet dihitung dari Log, jadi selisihnya dicatat sebagai baris baru. Tempel blok A:B di kolom A:B Log dan blok E:F di kolom E:F Log, mulai baris kosong pertama, lalu salin turun rumus kolom C, D, G sampai J dari baris di atasnya."
            actions={data.log.length ? (
              <>
                <CopyButton label="Salin blok A:B (tanggal, part number)" onClick={() => void salin(tsv(data.log.map((l) => [data.tanggal, l.kode])), "Blok A:B")} />
                <CopyButton label="Salin blok E:F (transaksi, jumlah)" onClick={() => void salin(tsv(data.log.map((l) => [l.transaksi, l.jumlah])), "Blok E:F")} />
              </>
            ) : null}
          >
            {data.log.length ? (
              <table className="w-full text-left"><tbody>
                {data.log.map((l) => (
                  <tr key={`${l.kode}-${l.transaksi}`} className="border-t border-line">
                    <td className="py-1 pr-2 font-semibold">{l.kode}</td><td className="pr-2">{l.transaksi}</td><td className="pr-2">{l.jumlah}</td><td className="pr-2 text-slate-500">sheet {l.stokSheet} → app {l.stokApp}</td><td className="text-slate-500">{l.catatan}</td>
                  </tr>
                ))}
              </tbody></table>
            ) : <Empty />}
          </Section>

          {data.hilang.length ? (
            <Section title={`Ada di sheet, tidak ada di aplikasi (${data.hilang.length})`} hint="Kemungkinan kodenya diganti di aplikasi (lihat Barang baru). Cek dulu sebelum dihapus dari sheet.">
              <p className="py-1">{data.hilang.join(", ")}</p>
            </Section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
