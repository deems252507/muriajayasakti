import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Panel, PrimaryButton } from "@/components/shop/shell";
import { getLabelBarcode, saveLabelBarcode } from "@/lib/shop/api";
import {
  FIELDS_DEFAULTS, FIELDS_NAMA_HARGA, FONT_OPTIONS, GAYA_DEFAULTS, GAYA_TEBAL, LABEL_DEFAULTS, LABEL_FIELDS, SIZE_DEFAULTS, TEBAL_OPTIONS, TEXT_ROWS, WARNA_OPTIONS,
  cleanLabelGaya, cleanLabelOptions, fontCss, labelAdaIsi, previewTextStyle,
  type LabelFields, type LabelOptions, type LabelSize, type LabelStyle, type LabelUnit, type TextKey, type TextStyle,
} from "@/lib/shop/label-settings";

/** Contoh label sesuai isi dan gaya huruf yang sedang diatur (data contoh, bukan barang asli). */
function LabelPreview({ f, g, kotak }: { f: LabelFields; g: LabelStyle; kotak: boolean }) {
  const subParts = [f.merek && "G/B MITSUBISHI", f.partNumber && "PN MK387785"].filter(Boolean) as string[];
  const subs = g.subPisah ? subParts : subParts.length ? [subParts.join("  ·  ")] : [];
  const stripe = g.barTebal;
  const ada = f.aktif && labelAdaIsi(f);
  return (
    <div className={`mx-auto w-full max-w-[264px] rounded-lg bg-white px-3 py-2.5 ${kotak ? "border-2 border-slate-900" : "border border-dashed border-slate-300"}`} style={{ fontFamily: fontCss(g.font), textAlign: g.rata === "kiri" ? "left" : "center", color: "#111" }}>
      {!f.aktif ? <p className="py-6 text-center text-xs text-slate-400">Label ini tidak dicetak</p> : null}
      {f.aktif && !ada ? <p className="py-6 text-center text-xs text-slate-400">Kosong</p> : null}
      {ada && (f.nama || subs.length || f.kodePajak) ? (
        <div className="pb-1.5">
          {f.nama ? <div style={{ ...previewTextStyle(g.nama), lineHeight: 1.22, display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: g.barisNama, overflow: "hidden" }}>RELAY OMRON 24V 5 KAKI CANTER</div> : null}
          {subs.map((t) => <div key={t} style={{ ...previewTextStyle(g.sub), marginTop: 4, lineHeight: 1.3 }}>{t}</div>)}
          {f.kodePajak ? <div className="mt-1"><span style={{ ...previewTextStyle(g.pajak), display: "inline-block", border: "1px solid #111", borderRadius: 3, padding: "1px 6px", fontFamily: "Consolas, 'Courier New', monospace" }}>101731</span></div> : null}
        </div>
      ) : null}
      {ada && f.barcode ? (
        <div>
          <div className="w-full" style={{ height: Math.round(g.barTinggi * 2.2), backgroundImage: `repeating-linear-gradient(90deg,#111 0 ${stripe}px,#fff ${stripe}px ${stripe * 2}px,#111 ${stripe * 2}px ${stripe * 3}px,#fff ${stripe * 3}px ${stripe * 5}px)` }} aria-hidden="true" />
          {f.kodeBarcode ? <p style={{ fontFamily: "Consolas, 'Courier New', monospace", fontSize: `${g.kodeBarcode.ukuran}px`, fontWeight: g.kodeBarcode.tebal >= 600 ? 700 : 400, textAlign: "center", lineHeight: 1.2 }}>SP-1944-PCS</p> : null}
        </div>
      ) : null}
      {ada && f.harga ? (
        <div style={{ lineHeight: 1.1, marginTop: 4, paddingTop: g.garisHarga && (f.nama || subs.length || f.barcode) ? 6 : 0, borderTop: g.garisHarga && (f.nama || subs.length || f.barcode) ? "1px solid #111" : "none" }}>
          <span style={{ ...previewTextStyle(g.rp), marginRight: 4 }}>Rp</span>
          <span style={previewTextStyle(g.harga)}>55.000</span>
          <span style={{ ...previewTextStyle(g.satuan), marginLeft: 6 }}>/ Pcs</span>
        </div>
      ) : null}
    </div>
  );
}

/** Satu set pilihan untuk satu jenis label (Pcs atau Dus), lengkap dengan contoh tampilannya. */
function UnitBox({ title, sub, value, gaya, kotak, onChange }: { title: string; sub: string; value: LabelFields; gaya: LabelStyle; kotak: boolean; onChange: (next: LabelFields) => void }) {
  const toggle = (key: keyof LabelFields) => onChange({ ...value, [key]: !value[key] });
  const kosong = value.aktif && !labelAdaIsi(value);
  return (
    <div className="rounded-xl border border-line p-3">
      <label className="flex cursor-pointer items-start gap-2">
        <input type="checkbox" className="mt-1 size-4" checked={value.aktif} onChange={() => toggle("aktif")} />
        <span>
          <span className="block text-sm font-extrabold">{title}</span>
          <span className="block text-[11px] text-muted">{sub}</span>
        </span>
      </label>
      <div className={`mt-2 ${value.aktif ? "" : "pointer-events-none opacity-40"}`}>
        <div className="grid gap-1.5">
          {LABEL_FIELDS.map((f) => {
            const off = f.key === "kodeBarcode" && !value.barcode;
            return (
              <label key={f.key} className={`flex items-start gap-2 rounded-lg border border-line px-2.5 py-1.5 text-sm font-semibold ${off ? "opacity-50" : "cursor-pointer"}`}>
                <input type="checkbox" className="mt-0.5 size-4" checked={value[f.key] && !off} disabled={off} onChange={() => toggle(f.key)} />
                <span>
                  {f.label}
                  {f.hint ? <span className="block text-[11px] font-normal text-muted">{f.hint}</span> : null}
                </span>
              </label>
            );
          })}
        </div>
        <div className="mt-2 flex gap-3 text-xs">
          <button type="button" className="btn-inline text-accent" onClick={() => onChange({ ...FIELDS_DEFAULTS })}>Tampilkan semua</button>
          <button type="button" className="btn-inline text-slate-600" onClick={() => onChange({ ...FIELDS_NAMA_HARGA })}>Hanya nama + harga</button>
        </div>
        {kosong ? <p role="alert" className="mt-1 text-xs font-semibold text-red-700">Belum ada yang dicentang.</p> : null}
      </div>
      <p className="mb-1 mt-3 text-[11px] font-bold uppercase tracking-wide text-slate-500">Contoh (ikut Gaya Huruf di bawah)</p>
      <div className="rounded-lg bg-slate-100 p-3"><LabelPreview f={value} g={gaya} kotak={kotak} /></div>
    </div>
  );
}

function NumField({ label, hint, value, step, onChange }: { label: string; hint?: string; value: number; step?: number; onChange: (n: number) => void }) {
  return (
    <label className="block text-sm font-semibold">
      {label}
      <input type="number" inputMode={step && step < 1 ? "decimal" : "numeric"} step={step} className="mt-1 h-10 w-full rounded-lg border border-line px-2.5 font-normal" value={value} onChange={(e) => onChange(Number(e.target.value))} />
      {hint ? <span className="block text-[11px] font-normal text-muted">{hint}</span> : null}
    </label>
  );
}

/** Ukuran kertas label, ukuran teks, kotak, dan jumlah salinan bawaan. Saat mencetak masih bisa diubah lagi di jendela pratinjau. */
function SizeBox({ value, onChange }: { value: LabelSize; onChange: (next: LabelSize) => void }) {
  const set = (patch: Partial<LabelSize>) => onChange({ ...value, ...patch });
  return (
    <div className="mt-3 rounded-xl border border-line p-3">
      <p className="text-sm font-extrabold">Ukuran &amp; Jumlah</p>
      <p className="text-[11px] text-muted">Nilai bawaan. Di jendela cetak, ukuran dan jumlah masih bisa diubah per barang (kecil/besar) sebelum dicetak.</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <NumField label="Lebar (mm)" value={value.lebar} onChange={(n) => set({ lebar: n })} />
        <NumField label="Tinggi (mm)" hint="0 = otomatis mengikuti isi" value={value.tinggi} onChange={(n) => set({ tinggi: n })} />
        <NumField label="Ukuran teks (%)" hint="0 = otomatis: teks &amp; barcode ikut mengecil/membesar sesuai lebar kotak" value={value.skala} onChange={(n) => set({ skala: n })} />
        <NumField label="Jumlah salinan" hint="Label sama yang dicetak" value={value.jumlah} onChange={(n) => set({ jumlah: n })} />
      </div>
      <label className="mt-2 block text-sm font-semibold">
        Susunan di kertas
        <select className="mt-1 h-10 w-full rounded-lg border border-line px-2.5 font-normal sm:w-auto" value={value.susunan} onChange={(e) => set({ susunan: e.target.value === "halaman" ? "halaman" : "kertas" })}>
          <option value="kertas">Banyak label dalam satu kertas (printer biasa / A4)</option>
          <option value="halaman">Satu label per halaman (printer label / thermal)</option>
        </select>
      </label>
      <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="size-4" checked={value.kotak} onChange={() => set({ kotak: !value.kotak })} />
        Cetak dengan garis kotak
      </label>
      <div className="mt-2 flex gap-3 text-xs">
        <button type="button" className="btn-inline text-accent" onClick={() => onChange({ ...SIZE_DEFAULTS })}>Kembalikan bawaan</button>
        <button type="button" className="btn-inline text-slate-600" onClick={() => onChange({ ...SIZE_DEFAULTS, lebar: 40, tinggi: 25, skala: 0 })}>Contoh label kecil (40×25)</button>
      </div>
    </div>
  );
}


const selectClass = "mt-1 h-10 w-full rounded-lg border border-line px-2.5 font-normal";

/** Satu bagian label: ukuran, ketebalan, warna, jarak huruf, miring, kapital. */
function TextRow({ row, value, onChange }: { row: (typeof TEXT_ROWS)[number]; value: TextStyle; onChange: (next: TextStyle) => void }) {
  const set = (patch: Partial<TextStyle>) => onChange({ ...value, ...patch });
  return (
    <div className="rounded-lg border border-line p-2.5">
      <p className="text-sm font-extrabold">{row.label}</p>
      <p className="text-[11px] text-muted">{row.hint}</p>
      <div className={`mt-2 grid gap-2 ${row.basic ? "grid-cols-2" : "grid-cols-2 lg:grid-cols-4"}`}>
        <NumField label="Ukuran (px)" step={0.5} value={value.ukuran} onChange={(n) => set({ ukuran: n })} />
        <label className="block text-sm font-semibold">
          Ketebalan
          <select className={selectClass} value={value.tebal} onChange={(e) => set({ tebal: Number(e.target.value) })}>
            {TEBAL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        {row.basic ? null : (
          <>
            <label className="block text-sm font-semibold">
              Warna
              <select className={selectClass} value={value.warna} onChange={(e) => set({ warna: e.target.value as TextStyle["warna"] })}>
                {WARNA_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <NumField label="Jarak huruf (px)" step={0.1} value={value.spasi} onChange={(n) => set({ spasi: n })} />
          </>
        )}
      </div>
      {row.basic ? null : (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
          <label className="flex cursor-pointer items-center gap-1.5"><input type="checkbox" className="size-4" checked={value.miring} onChange={() => set({ miring: !value.miring })} />Miring</label>
          <label className="flex cursor-pointer items-center gap-1.5"><input type="checkbox" className="size-4" checked={value.kapital} onChange={() => set({ kapital: !value.kapital })} />HURUF KAPITAL semua</label>
        </div>
      )}
    </div>
  );
}

/** Gaya huruf seluruh label: tiap bagian bisa diatur ketebalan, ukuran, warna, dll. */
function GayaBox({ value, fields, kotak, onChange }: { value: LabelStyle; fields: LabelFields; kotak: boolean; onChange: (next: LabelStyle) => void }) {
  const set = (patch: Partial<LabelStyle>) => onChange({ ...value, ...patch });
  const setText = (key: TextKey, next: TextStyle) => onChange({ ...value, [key]: next });
  const bersih = useMemo(() => cleanLabelGaya(value), [value]);
  return (
    <div className="mt-3 rounded-xl border border-line p-3">
      <p className="text-sm font-extrabold">Gaya Huruf &amp; Tampilan</p>
      <p className="text-[11px] text-muted">Atur ketebalan, ukuran, dan warna tiap bagian label. Ukuran di sini untuk label lebar 70 mm; kalau ukuran kertas diubah atau Ukuran teks (%) diisi, semuanya ikut membesar/mengecil. Pratinjau di samping langsung berubah.</p>
      <div className="mt-2 flex flex-wrap gap-3 text-xs">
        <button type="button" className="btn-inline text-accent" onClick={() => onChange(cleanLabelGaya(GAYA_TEBAL))}>Teks tebal &amp; jelas</button>
        <button type="button" className="btn-inline text-slate-600" onClick={() => onChange(cleanLabelGaya(GAYA_DEFAULTS))}>Kembalikan gaya bawaan</button>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="grid gap-2">
          {TEXT_ROWS.map((r) => <TextRow key={r.key} row={r} value={value[r.key]} onChange={(next) => setText(r.key, next)} />)}
          <div className="rounded-lg border border-line p-2.5">
            <p className="text-sm font-extrabold">Pengaturan umum</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <label className="block text-sm font-semibold">
                Jenis huruf
                <select className={selectClass} value={value.font} onChange={(e) => set({ font: e.target.value as LabelStyle["font"] })}>
                  {FONT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label className="block text-sm font-semibold">
                Rata teks
                <select className={selectClass} value={value.rata} onChange={(e) => set({ rata: e.target.value === "kiri" ? "kiri" : "tengah" })}>
                  <option value="tengah">Di tengah</option>
                  <option value="kiri">Rata kiri</option>
                </select>
              </label>
              <NumField label="Maksimal baris nama" hint="Nama yang lebih panjang dipotong (1-4)" value={value.barisNama} onChange={(n) => set({ barisNama: n })} />
              <NumField label="Tinggi barcode (mm)" hint="Maksimal, pada skala 100% (6-40)" value={value.barTinggi} onChange={(n) => set({ barTinggi: n })} />
              <NumField label="Ketebalan garis barcode" hint="1 = tipis rapat, 4 = tebal (1-4). Bawaan 2" value={value.barTebal} onChange={(n) => set({ barTebal: n })} />
            </div>
            <div className="mt-2 grid gap-1 text-sm font-semibold">
              <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" className="size-4" checked={value.garisHarga} onChange={() => set({ garisHarga: !value.garisHarga })} />Garis pemisah di atas harga</label>
              <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" className="size-4" checked={value.subPisah} onChange={() => set({ subPisah: !value.subPisah })} />Merek dan Part number di baris sendiri-sendiri</label>
            </div>
          </div>
        </div>
        <div className="lg:sticky lg:top-3 lg:self-start">
          <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">Pratinjau (label Pcs)</p>
          <div className="rounded-lg bg-slate-100 p-3"><LabelPreview f={fields} g={bersih} kotak={kotak} /></div>
          <p className="mt-1 text-[11px] text-muted">Data contoh. Ukuran asli di kertas mengikuti Lebar label di atas.</p>
        </div>
      </div>
    </div>
  );
}

/** Pengaturan isi label barcode: label Pcs dan label Dus diatur sendiri-sendiri, lalu Simpan. Berlaku untuk semua akun. */
export function LabelBarcodePanel() {
  const [opt, setOpt] = useState<LabelOptions>(LABEL_DEFAULTS);
  const [saved, setSaved] = useState<LabelOptions>(LABEL_DEFAULTS);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void getLabelBarcode().then((res) => { const v = cleanLabelOptions(res); setOpt(v); setSaved(v); }).catch((err: Error) => toast.error(err.message));
  }, []);

  const set = (unit: LabelUnit, next: LabelFields) => setOpt((prev) => ({ ...prev, [unit]: next }));
  const berubah = JSON.stringify(opt) !== JSON.stringify(saved);
  const tidakAdaYangTercetak = !labelAdaIsi(opt.pcs) && !labelAdaIsi(opt.dus);
  const simpan = () => {
    setBusy(true);
    void saveLabelBarcode({ data: opt })
      .then((res) => { const v = cleanLabelOptions(res); setOpt(v); setSaved(v); toast.success("Isi label barcode disimpan", { description: "Berlaku untuk semua akun." }); })
      .catch((err: Error) => toast.error(err.message))
      .finally(() => setBusy(false));
  };

  return (
    <Panel id="label-barcode">
      <h2 className="font-extrabold">Label Barcode</h2>
      <p className="mt-1 text-xs text-muted">Atur isi, ukuran, dan gaya huruf (ketebalan, ukuran, warna) label untuk tombol Barcode di Daftar Sparepart. Label Pcs dan label Dus diatur sendiri-sendiri, misalnya label Pcs tanpa barcode dan label Dus tanpa harga. Berlaku untuk semua akun.</p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <UnitBox title="Label Pcs" sub="Satuan dasar / kecil" value={opt.pcs} gaya={cleanLabelGaya(opt.gaya)} kotak={opt.ukuran.kotak} onChange={(next) => set("pcs", next)} />
        <UnitBox title="Label Dus" sub="Satuan besar, hanya untuk barang yang punya Dus" value={opt.dus} gaya={cleanLabelGaya(opt.gaya)} kotak={opt.ukuran.kotak} onChange={(next) => set("dus", next)} />
      </div>
      <SizeBox value={opt.ukuran} onChange={(next) => setOpt((prev) => ({ ...prev, ukuran: next }))} />
      <GayaBox value={opt.gaya} fields={opt.pcs} kotak={opt.ukuran.kotak} onChange={(next) => setOpt((prev) => ({ ...prev, gaya: next }))} />
      {tidakAdaYangTercetak ? <p role="alert" className="mt-2 text-xs font-semibold text-red-700">Tidak ada label yang akan tercetak. Aktifkan dan centang minimal satu isi.</p> : null}
      <div className="mt-3">
        <PrimaryButton type="button" disabled={busy || !berubah || tidakAdaYangTercetak} onClick={simpan}>{busy ? "Menyimpan..." : "Simpan Isi Label"}</PrimaryButton>
      </div>
    </Panel>
  );
}
