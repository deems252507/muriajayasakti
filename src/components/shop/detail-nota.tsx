import { Calculator, CircleCheck, CreditCard, FileDown, FileText, Package, Pencil, Printer, Trash2, User, CalendarDays, X } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { BingkaiKaki, BingkaiKepala } from "@/components/shop/bingkai";
import { MarkWords } from "@/components/shop/shell";
import { CatatanTeks } from "@/components/shop/line-note";
import { cetakTampilan } from "@/lib/shop/cetak-tampilan";
import { ketPengguna, rupiah, when } from "@/lib/shop/format";

type Baris = Record<string, unknown>;

/** Kotak Detail Transaksi di Riwayat. Merek, kode, PN, dan PN Alt ada di dalam kolom Nama Barang. */
export function DetailNota({ inv, lines, q, onClose, onCetak, onUbah, onHapus }: {
  inv: Baris;
  /** null = rincian masih dimuat. */
  lines: Baris[] | null;
  q: string;
  onClose: () => void;
  onCetak: () => void;
  onUbah?: () => void;
  onHapus?: () => void;
}) {
  const kotak = useRef<HTMLDivElement>(null);
  const source = String(inv.source);
  const nilai = (lines ?? []).filter((l) => String(l.jenis) !== "MASUK").reduce((s, l) => s + Number(l.harga_satuan || 0) * Number(l.jumlah || 0), 0);
  const diskon = Number(inv.diskon || 0);
  // Sub Total/Diskon hanya ditampilkan kalau hitungannya cocok dengan total nota.
  const cocok = !!lines && nilai - diskon === Number(inv.total);
  const tombol = "inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border px-2 text-[13px] font-bold sm:px-4 sm:text-sm";
  const baris = (label: ReactNode, isi: string) => <div className="flex justify-between gap-4 px-4 py-1 font-bold"><span className="flex items-center gap-2">{label}</span><span className="num">{isi}</span></div>;

  return (
    <div className="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-ink/40 p-3 sm:p-4" onClick={onClose}>
      <div ref={kotak} role="dialog" aria-modal="true" aria-label={`Detail transaksi ${String(inv.nomor)}`} className="flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white text-[#0b1533] shadow-xl" onClick={(e) => e.stopPropagation()}>
        <BingkaiKepala judul="Detail Transaksi" ikon={<FileText className="size-8 shrink-0" />} onClose={onClose} />

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 text-sm">
          <div className="relative overflow-hidden rounded-xl border border-blue-200 bg-blue-50 px-4 py-2">
            <img src="/brand/detail-gelombang.webp" alt="" className="pointer-events-none absolute bottom-0 right-0 hidden w-2/5 sm:block" />
            <div className="relative space-y-0.5">
              <p className="text-xl font-black">
                <span className={`mr-2 rounded-lg px-3 py-1 align-middle text-xs font-extrabold uppercase ${source === "Manual" ? "bg-amber-300" : source === "Retur" ? "bg-red-200" : "bg-emerald-200"}`}>{source}</span>
                {String(inv.nomor)}
              </p>
              <p className="flex flex-wrap items-center gap-2 text-base font-extrabold"><CalendarDays className="size-4" />{when(String(inv.tanggal))}
                <span className={`rounded-lg px-3 py-0.5 text-sm text-white ${String(inv.status_bayar) === "Lunas" ? "bg-emerald-700" : "bg-amber-700"}`}>{String(inv.status_bayar)}</span></p>
              <p className="flex items-start gap-2"><User className="size-4 shrink-0" /><span>{source === "Manual" ? "Admin" : "Kasir"}: {String(inv.kasir || "-")} · Pelanggan/Supplier: <b className="uppercase">{String(inv.tujuan || "-")}</b></span></p>
              {ketPengguna(inv.keterangan) ? <p className="font-semibold">Keterangan: <MarkWords text={ketPengguna(inv.keterangan)} q={q} /></p> : null}
            </div>
          </div>

          {lines ? (
            <>
              <p className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0b2a66] from-55% to-blue-50 px-4 py-1.5 text-base font-extrabold text-white"><Package className="size-5" />{lines.length} Barang ({lines.reduce((s, l) => s + Number(l.jumlah || 0), 0)} qty)</p>
              <div className="overflow-x-auto rounded-lg">
                <table className="w-full border-collapse">
                  <thead className="bg-[#0b2a66] text-white">
                    <tr>{["No", "Nama Barang", "Qty", "Harga", "Nilai"].map((h, n) => <th key={h} className={`border border-blue-900 p-2.5 text-center ${n > 1 ? "hidden sm:table-cell" : ""} ${n === 0 ? "w-10" : ""}`}>{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {lines.map((line, n) => {
                      const merek = String(line.merek || line.product_merek || "");
                      const alt = String(line.part_numbers_alt || line.product_alt || "");
                      const sel = "border border-blue-200 px-2.5 py-1";
                      return (
                        <tr key={String(line.id)}>
                          <td className={`${sel} text-center font-bold`}>{n + 1}</td>
                          <td className={`${sel} break-words [overflow-wrap:anywhere]`}>
                            <p className="font-bold">{String(line.jenis)} · <MarkWords text={String(line.custom_item || line.product_nama || "Barang")} q={q} /></p>
                            {merek || line.kode_pajak ? (
                              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-bold">
                                {merek ? <span className="rounded-md bg-blue-100 px-2 py-0.5 text-blue-800"><MarkWords text={merek} q={q} /></span> : null}
                                {line.kode_pajak ? <span className="font-mono">[<MarkWords text={String(line.kode_pajak)} q={q} />]</span> : null}
                              </p>
                            ) : null}
                            <p className="font-mono text-xs text-slate-600">PN: <MarkWords text={String(line.part_number || line.product_part || "-")} q={q} /></p>
                            {alt ? <p className="font-mono text-xs text-slate-600">Alt: <MarkWords text={alt} q={q} /></p> : null}
                            {/* Di HP kolom Qty, Harga, dan Nilai pindah ke sini supaya tidak terpotong. */}
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-blue-100 pt-1.5 sm:hidden">
                              <span className={`rounded-lg px-2 py-0.5 font-extrabold ${String(line.jenis) === "MASUK" ? "bg-emerald-100" : "bg-amber-100"}`}>{String(line.jumlah)} {String(line.satuan)}</span>
                              <span className="num">× {rupiah(Number(line.harga_satuan))}</span>
                              <b className="num ml-auto">{rupiah(Number(line.harga_satuan) * Number(line.jumlah))}</b>
                            </div>
                            <CatatanTeks text={line.catatan}><MarkWords text={String(line.catatan ?? "")} q={q} /></CatatanTeks>
                          </td>
                          <td className={`${sel} hidden text-center sm:table-cell`}><span className={`whitespace-nowrap rounded-lg px-2.5 py-1 font-extrabold ${String(line.jenis) === "MASUK" ? "bg-emerald-100" : "bg-amber-100"}`}>{String(line.jumlah)} {String(line.satuan)}</span></td>
                          <td className={`${sel} num hidden whitespace-nowrap text-right sm:table-cell`}>{rupiah(Number(line.harga_satuan))}</td>
                          <td className={`${sel} num hidden whitespace-nowrap text-right sm:table-cell font-bold`}>{rupiah(Number(line.harga_satuan) * Number(line.jumlah))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-col overflow-hidden rounded-xl border border-blue-200 bg-blue-50 sm:flex-row sm:items-stretch">
                <p className="flex flex-1 items-center gap-2 px-4 py-2"><CreditCard className="size-6 shrink-0 text-[#0b2a66]" />Pembayaran: {String(inv.metode_bayar || "-")} {inv.bank_transfer ? `· ${String(inv.bank_transfer)}` : ""} | Tujuan: {String(inv.tujuan || "-")}</p>
                <div className="sm:w-96">
                  {cocok ? baris(<><Calculator className="size-5" />Sub Total</>, rupiah(nilai)) : null}
                  {cocok && diskon > 0 ? baris("Diskon", `− ${rupiah(diskon)}`) : null}
                  <div className="rounded-tl-2xl bg-[#0b2a66] text-lg text-white">{baris(<><CircleCheck className="size-5" />Total</>, rupiah(Number(inv.total)))}</div>
                </div>
              </div>
              {source === "Retur" ? <p className="text-xs text-slate-600">Kalau retur salah, hapus dulu. Stok dan uang kembali, lalu proses ulang dari nota asal.</p> : null}
            </>
          ) : <p className="py-10 text-center text-slate-600">Memuat rincian...</p>}
        </div>

        <BingkaiKaki>
          {onUbah ? <button type="button" onClick={onUbah} className={`${tombol} order-1 sm:order-none border-blue-300 bg-white text-[#0b2a66]`}><Pencil className="size-4" />Ubah Nota<span className="hidden sm:inline">(per barang)</span></button> : null}
          {onHapus ? <button type="button" onClick={onHapus} className={`${tombol} order-3 sm:order-none border-red-300 bg-red-50 text-red-700`}><Trash2 className="size-4" />Hapus Transaksi</button> : null}
          <span className="flex-1" />
          <button type="button" disabled={!lines} onClick={() => { if (kotak.current) void cetakTampilan(kotak.current, `Detail Transaksi ${String(inv.nomor)}`); }} className={`${tombol} order-2 sm:order-none border-[#0b2a66] bg-white text-[#0b2a66]`}><FileDown className="size-4" />Cetak PDF</button>
          <button type="button" onClick={onCetak} className={`${tombol} order-2 sm:order-none border-[#0b2a66] bg-[#0b2a66] text-white`}><Printer className="size-4" />Cetak Nota</button>
          <button type="button" onClick={onClose} className={`${tombol} order-4 sm:order-none ${onHapus ? "" : "col-span-2"} border-blue-200 bg-blue-100 text-[#0b2a66]`}><X className="size-4" />Tutup</button>
        </BingkaiKaki>
      </div>
    </div>
  );
}
