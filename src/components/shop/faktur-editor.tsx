import { InfoPembeli } from "@/components/shop/info-pembeli";
import { BingkaiKaki, BingkaiKepala } from "@/components/shop/bingkai";
import { PembayaranFaktur } from "@/components/shop/pembayaran-faktur";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { editorPayload, editorSubtotal, ItemEditor, rowFromLine, type EditorAdd, type EditorRow } from "@/components/shop/item-editor";
import { PartnerPicker } from "@/components/shop/partner-picker";
import { SearchInput } from "@/components/shop/search-input";
import { inputClass, PrimaryButton } from "@/components/shop/shell";
import { diskonBaris } from "@/lib/shop/diskon-baris";
import { getInvoice, listInvoices, listPartners, simpanFaktur } from "@/lib/shop/api";
import { digits, grouped, rupiah, when } from "@/lib/shop/format";
import type { Partner } from "@/lib/shop/types";

type Nota = Record<string, unknown>;

/** Pilih nota Transaksi Manual (barang keluar, belum jadi faktur). */
export function AmbilTransaksi({ onClose, onPilih }: { onClose: () => void; onPilih: (nomor: string) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Nota[] | null>(null);
  useEffect(() => {
    let batal = false;
    const timer = setTimeout(() => {
      void listInvoices({ data: { q, source: "Manual", status: "", start: "", end: "", page: 1, jenis: "KELUAR", faktur: "bisa" } })
        .then((res) => { if (!batal) setItems((res as { items: Nota[] }).items); })
        .catch((error: Error) => toast.error(error.message));
    }, 300);
    return () => { batal = true; clearTimeout(timer); };
  }, [q]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-panel p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-extrabold">Ambil dari Transaksi Manual</h3>
          <button type="button" className="h-11 px-3" onClick={onClose}>Tutup</button>
        </div>
        <SearchInput className={inputClass} placeholder="Cari nomor, pelanggan, barang" value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ("")} />
        <p className="mt-1 text-xs text-muted">Menampilkan 12 nota terbaru. Pakai pencarian untuk nota yang lebih lama.</p>
        {items?.map((row) => (
          <div key={String(row.nomor)} className="flex items-center justify-between gap-3 border-t border-line py-2 text-sm">
            <span><b className="font-mono text-xs">{String(row.nomor)}</b> · {String(row.tujuan || "Umum")}<span className="block text-xs text-muted">{when(String(row.tanggal))}</span></span>
            <button type="button" className="h-10 shrink-0 rounded-lg bg-accent px-3 text-xs font-bold text-white" onClick={() => onPilih(String(row.nomor))}>Jadikan Faktur</button>
          </div>
        ))}
        {!items?.length ? <p className="py-6 text-center text-sm text-muted">{items ? "Tidak ada nota yang bisa dijadikan faktur." : "Memuat..."}</p> : null}
      </div>
    </div>
  );
}

type Form = { tujuan: string; keterangan: string; ppnMode: string; diskon: number; jatuhTempo: string; penerima: string; hormat: string; bon: boolean; dikunci: boolean; tanggal: string; rows: EditorRow[]; adds: EditorAdd[] };

export function FakturEditor({ nomor, baru, onClose, onSaved }: { nomor: string; baru: boolean; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<Form | null>(null);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [busy, setBusy] = useState(false);
  const [tersimpan, setTersimpan] = useState<unknown>(null);

  useEffect(() => {
    void listPartners().then(setPartners).catch(() => setPartners([]));
    void getInvoice({ data: { nomor } }).then((res) => {
      if (!res) return toast.error("Nota tidak ditemukan");
      const inv = res.invoice as Nota;
      setTersimpan(inv.pembeli);
      const tujuan = String(inv.tujuan ?? "");
      setForm({
        tujuan: tujuan.toLowerCase() === "umum" ? "" : tujuan,
        keterangan: String(inv.keterangan ?? ""),
        ppnMode: String(inv.ppn_mode || "include"),
        diskon: Number(inv.diskon ?? 0),
        // Kolom date bisa datang sebagai Date atau teks.
        jatuhTempo: inv.jatuh_tempo ? new Date(String(inv.jatuh_tempo)).toLocaleDateString("en-CA", { timeZone: "Asia/Makassar" }) : "",
        penerima: String(inv.ttd_penerima ?? ""),
        hormat: String(inv.ttd_hormat ?? ""),
        bon: inv.status_bayar === "Bon",
        dikunci: inv.metode_bayar === "Bon" && inv.status_bayar !== "Bon",
        tanggal: new Date(String(inv.tanggal)).toLocaleDateString("en-CA", { timeZone: "Asia/Makassar" }),
        rows: (res.lines as Nota[]).map((line) => {
          const row = rowFromLine(line);
          const d = diskonBaris(line);
          return d ? { ...row, harga: grouped(d.awal), diskon: String(d.diskon).replace(".", ",") } : row;
        }),
        adds: [],
      });
    }).catch((error: Error) => toast.error(error.message));
  }, [nomor]);

  async function simpan() {
    if (!form || busy) return;
    if (!form.tujuan.trim()) return toast.error("Isi nama pelanggan dulu.");
    setBusy(true);
    try {
      const { rows, adds, dikunci: _dikunci, tanggal: _tanggal, ...rest } = form;
      const { lines, add } = editorPayload(rows, adds, true);
      await simpanFaktur({ data: { ...rest, nomor, lines, add } });
      toast.success(`Faktur ${nomor} tersimpan`);
      onSaved();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const subtotal = form ? editorSubtotal(form.rows, form.adds) : 0;
  const dasar = subtotal - Math.min(form?.diskon ?? 0, subtotal);
  const total = dasar + (form?.ppnMode === "exclude" ? Math.round(dasar * 0.11) : 0);
  const teks = (key: "keterangan" | "penerima" | "hormat", label: string) => (
    <label className="mt-3 block text-sm">{label}
      <input className={`${inputClass} mt-1`} value={form?.[key] ?? ""} onChange={(e) => form && setForm({ ...form, [key]: e.target.value })} />
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-panel">
      <BingkaiKepala judul={`${baru ? "Jadikan Faktur" : "Ubah Faktur"} ${nomor}`} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
        {!form ? <p className="py-6 text-center text-sm text-muted">Memuat...</p> : (
          <>
            <div className="mt-3 text-sm">
              <label htmlFor="faktur-tujuan">Pelanggan (wajib)</label>
              <div className="mt-1"><PartnerPicker id="faktur-tujuan" partners={partners} tipe="Pelanggan" value={form.tujuan} onChange={(tujuan) => setForm({ ...form, tujuan })} /></div>
              <InfoPembeli partners={partners} nama={form.tujuan} tersimpan={tersimpan} />
            </div>
            <ItemEditor lega rows={form.rows} adds={form.adds} onRows={(rows) => setForm({ ...form, rows })} onAdds={(adds) => setForm({ ...form, adds })} withSwap lockKeluar withDiskon />
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm">Diskon nota (Rp)
                <input className={`${inputClass} num mt-1`} inputMode="numeric" value={form.diskon ? grouped(form.diskon) : ""} placeholder="0" onChange={(e) => setForm({ ...form, diskon: digits(e.target.value) })} />
              </label>
              <label className="text-sm">PPN
                <select className={`${inputClass} mt-1`} value={form.ppnMode} onChange={(e) => setForm({ ...form, ppnMode: e.target.value })}>
                  <option value="none">Tanpa PPN</option>
                  <option value="include">Sudah termasuk di harga (12%)</option>
                  <option value="exclude">Ditambahkan di atas harga (12%)</option>
                </select>
              </label>
            </div>
            {form.dikunci ? (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">Pembayaran: Tempo, sudah dilunasi. Faktur ini dikunci karena kas pelunasan sudah tercatat.</p>
            ) : (
              <PembayaranFaktur tempo={form.bon} onTempo={(bon) => setForm({ ...form, bon })} jatuhTempo={form.jatuhTempo} onJatuhTempo={(jatuhTempo) => setForm({ ...form, jatuhTempo })} tanggal={form.tanggal} />
            )}
            {teks("keterangan", "Keterangan")}
            {teks("penerima", "Diterima oleh")}
            {teks("hormat", "Hormat Kami")}
            <p className="num mt-3 text-right text-sm font-bold">Total: {rupiah(total)}</p>
          </>
        )}
      </div>
      <BingkaiKaki ramping>
          <span className="flex-1" />
          <button type="button" className="h-11 px-3" onClick={onClose}>Batal</button>
          <PrimaryButton disabled={!form || form.dikunci || busy} onClick={() => void simpan()}>{busy ? "Menyimpan..." : "Simpan"}</PrimaryButton>
      </BingkaiKaki>
    </div>
  );
}
