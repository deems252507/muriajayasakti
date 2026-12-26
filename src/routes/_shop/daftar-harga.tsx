import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowLeft, ArrowUp, ChevronRight, Pencil, Plus, Printer, Trash2 } from "lucide-react";
import { confirmDialog } from "@/lib/confirm";
import { MultiFilter } from "@/components/shop/multi-filter";
import { inputClass, Panel, Field, PrimaryButton } from "@/components/shop/shell";
import { loadPriceList, savePriceList, searchSparepart, type PriceAction } from "@/lib/shop/pricelist";
import { hitungHarga, pakaiPersen, type PriceCategory, type PriceItem, rincian } from "@/lib/shop/pricelist-calc";
import { PricePrintDialog } from "@/components/shop/price-print-dialog";
import { lihatDulu, openPrint } from "@/lib/shop/print";
import { digits, grouped, rupiah } from "@/lib/shop/format";

export const Route = createFileRoute("/_shop/daftar-harga")({ component: DaftarHargaPage });

type Data = Awaited<ReturnType<typeof loadPriceList>>;
const btn = "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-line px-3 text-sm font-bold disabled:opacity-30";
const harga = (v: number | null) => (v === null ? "-" : rupiah(v));
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** true = isian kotak persen bukan angka 0 sampai 100 (misalnya harga atau "1%"). */
const persenSalah = (s: string) => s.trim() !== "" && !(/^\s*\d{1,3}([.,]\d{1,2})?\s*$/.test(s) && Number(s.replace(",", ".")) <= 100);
const angkaPersen = (s: string) => (s.trim() === "" || persenSalah(s) ? null : Number(s.replace(",", ".")));
const PESAN_PERSEN = "Kotak persen diisi angka 0 sampai 100 saja, tanpa tanda %. Harga diisi di kotak harga.";
const teksPersen = (v: number | null) => (v === null ? "" : String(v).replace(".", ","));
const teksUang = (v: number | null) => (v === null ? "" : grouped(v));
const uang = (s: string) => (s.trim() === "" ? null : digits(s));

/** Kolom harga yang tampil mengikuti isi kategori: barang pcs saja tidak memunculkan kolom dus. */
function kolom(items: PriceItem[]) {
  const adaDus = items.some((i) => i.perPack > 0);
  return { adaDus, adaSatuan: !adaDus || items.some((i) => i.perPack !== 1) };
}

/** Gaya cetak daftar harga resmi: huruf besar dan padat, warna navy toko, garis tipis. */
const GAYA_CETAK = `
  body { color: #0b1533; }
  table { margin: 0; border-collapse: collapse; }
  table th, table th:first-child, table th:last-child { border: 1px solid #0b2a66; border-radius: 0; background: #0b2a66; text-align: center; vertical-align: middle; font-size: calc(11px * var(--s, 1)); padding: 6px; }
  table td { border: 1px solid #a9c4e8; padding: calc(2px * var(--s, 1)) 8px; font-size: calc(12.5px * var(--s, 1)); font-weight: 700; line-height: 1.25; vertical-align: middle; font-variant-numeric: tabular-nums; }
  table tbody tr:nth-child(even) td { background: #eaf2fc; }
  th.c, td.c { width: 1%; white-space: nowrap; }
  th.h, td.h { width: 17%; white-space: nowrap; }
  td.h { text-align: center; }
  .rinci { font-size: calc(10.5px * var(--s, 1)); font-weight: 600; color: #6b7280; }
`;

function cetak(cats: PriceCategory[], items: PriceItem[], pilih: string[]) {
  const ada = (k: string) => pilih.includes(k);
  const tanggal = new Date().toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "numeric", month: "long", year: "numeric" });
  const inner = cats.map((cat) => {
    const isiKategori = items.filter((i) => i.categoryId === cat.id);
    const isi = kolom(isiKategori);
    const adaSatuan = isi.adaSatuan && ada("satuan");
    const adaDus = isi.adaDus && ada("dus");
    const rows = isiKategori.map((i, n) => {
      const h = hitungHarga(i, cat);
      const ket = rincian(i, true, pilih);
      return `<tr>${ada("no") ? `<td class="c">${n + 1}</td>` : ""}<td class="b">${esc(i.name)}${ket ? `<div class="rinci">${esc(ket)}</div>` : ""}</td>${ada("kemasan") ? `<td class="c">${esc(i.packaging)}</td>` : ""}${adaSatuan ? `<td class="h">${harga(h.unit)}</td>` : ""}${adaDus ? `<td class="h">${harga(h.pack)}</td>` : ""}</tr>`;
    });
    if (!rows.length) return "";
    return `<div class="judul"><h2>DAFTAR HARGA ${esc(cat.name.toUpperCase())}</h2><span>Berlaku per ${tanggal}</span></div><table><thead><tr>${ada("no") ? `<th class="c">No</th>` : ""}<th>Nama item</th>${ada("kemasan") ? `<th class="c">Kemasan</th>` : ""}${adaSatuan ? `<th class="h">${isi.adaDus ? "Harga satuan" : "Harga"}</th>` : ""}${adaDus ? `<th class="h">Harga per dus</th>` : ""}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
  }).join("");
  if (!inner) return void toast.error("Belum ada barang untuk dicetak.");
  openPrint(cats.length === 1 ? `Daftar Harga ${cats[0].name}` : "Daftar Harga", `<style>${GAYA_CETAK}${items.filter((i) => cats.some((c) => c.id === i.categoryId)).length >= 22 ? ".lembar > table { flex-grow: 1; margin-bottom: 8px; }" : ""}</style>${inner}`, false, true);
}

function DaftarHargaPage() {
  const [data, setData] = useState<Data | null>(null);
  const [gagal, setGagal] = useState("");
  const [buka, setBuka] = useState(0);
  const [cari, setCari] = useState("");
  const [busy, setBusy] = useState(false);
  const [item, setItem] = useState<PriceItem | null>(null);
  const [cat, setCat] = useState<PriceCategory | null>(null);
  const [drag, setDrag] = useState(0);
  const [centang, setCentang] = useState<number[]>([]);
  const [ambil, setAmbil] = useState(false);
  const [pilihCetak, setPilihCetak] = useState<PriceCategory[] | null>(null);

  const muat = () => loadPriceList().then((d) => { setData(d); setGagal(""); }).catch((e: Error) => setGagal(e.message));
  useEffect(() => { void muat(); }, []);

  async function kirim(a: PriceAction) {
    setBusy(true);
    try { await savePriceList({ data: a }); await muat(); return true; }
    catch (e) { toast.error(e instanceof Error ? e.message : "Gagal menyimpan."); return false; }
    finally { setBusy(false); }
  }

  if (!data) return <Panel>{gagal || "Memuat daftar harga..."}</Panel>;
  const c = data.categories.find((k) => k.id === buka);
  const list = c ? data.items.filter((i) => i.categoryId === c.id) : [];
  const { adaSatuan, adaDus } = kolom(list);
  const itemIds = list.map((i) => i.id);
  const catIds = data.categories.map((k) => k.id);
  const terpilih = list.filter((i) => centang.includes(i.id));
  const semua = list.length > 0 && terpilih.length === list.length;
  const tersaring = data.categories.filter((k) => k.name.toLowerCase().includes(cari.trim().toLowerCase()));

  function pindah(table: "item" | "category", ids: number[], id: number, ke: number) {
    const from = ids.indexOf(id);
    const to = Math.max(0, Math.min(ids.length - 1, ke));
    if (from < 0 || from === to) return;
    const next = [...ids];
    next.splice(to, 0, ...next.splice(from, 1));
    void kirim({ type: "order", table, ids: next });
  }
  function pindahHalaman(id: number) {
    setBuka(id); setItem(null); setCat(null); setAmbil(false); setCentang([]); window.scrollTo({ top: 0 });
  }

  const teksHarga = (i: PriceItem, k: PriceCategory) => {
    const h = hitungHarga(i, k);
    return [h.unit !== null ? `pcs ${rupiah(h.unit)}` : "", h.pack !== null ? `dus ${rupiah(h.pack)}` : ""].filter(Boolean).join(", ") || "-";
  };

  async function pakai(k: PriceCategory) {
    const siap = terpilih.flatMap((lama) => { const baru = pakaiPersen(lama); return baru ? [{ lama, baru }] : []; });
    const lewat = terpilih.length - siap.length;
    if (!siap.length) return void toast.error("Barang yang dicentang belum punya harga beli atau harga modal.");
    const contoh = siap.slice(0, 8).map(({ lama, baru }) => `${lama.name}: ${teksHarga(lama, k)} → ${teksHarga(baru, k)}`);
    const pesan = [...contoh, siap.length > 8 ? `...dan ${siap.length - 8} barang lain.` : "", lewat ? `${lewat} barang dilewati karena tidak ada harga modal.` : "", "Harga awal bisa dikembalikan."].filter(Boolean).join("\n");
    if (!(await confirmDialog(pesan, { title: `Pakai persen pada ${siap.length} barang?`, confirmText: "Ya, pakai" }))) return;
    if (await kirim({ type: "applyPct", ids: siap.map((x) => x.lama.id) })) { setCentang([]); toast.success(`${siap.length} harga mengikuti persen kategori`); }
  }

  async function kembalikan() {
    const ids = terpilih.filter((i) => i.bisaKembali).map((i) => i.id);
    if (!(await confirmDialog(`${ids.length} barang dikembalikan ke harga sebelum pakai persen.`, { title: "Kembalikan harga awal?", confirmText: "Ya, kembalikan" }))) return;
    if (await kirim({ type: "restorePct", ids })) { setCentang([]); toast.success(`${ids.length} harga dikembalikan`); }
  }

  async function hapusTerpilih(nama: string) {
    const ids = terpilih.map((i) => i.id);
    if (!(await confirmDialog(`${ids.length} barang di kategori "${nama}" akan dihapus dari Daftar Harga. Daftar Sparepart tidak ikut terhapus.`, { title: `Hapus ${ids.length} barang?`, danger: true }))) return;
    if (await kirim({ type: "deleteItems", ids })) { setCentang([]); toast.success(`${ids.length} barang berhasil dihapus`); }
  }

  return (
    <div className="space-y-4">
      <Panel>
        {c ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={btn} onClick={() => pindahHalaman(0)}><ArrowLeft className="size-4" /> Kembali</button>
              <h2 className="text-lg font-bold">{c.name}</h2>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <p className="mr-auto text-sm text-muted">Persen dus (atau pcs): {teksPersen(c.markupPct)}%. Persen satuan: {teksPersen(c.unitPct)}%.</p>
              <button type="button" className={btn} onClick={() => { setItem(null); setCat(c); }}><Pencil className="size-4" /> Ubah persen</button>
              <button type="button" className={btn} onClick={() => setPilihCetak([c])}><Printer className="size-4" /> Cetak {c.name}</button>
              <button type="button" className={`${btn} bg-slate-900 text-white`} onClick={() => { setAmbil(false); setCat(null); setItem({ id: 0, categoryId: c.id, name: "", packaging: "", perPack: 0, basePrice: 0, markupPct: null, unitPct: null, manualUnit: null, manualPack: null }); }}><Plus className="size-4" /> Tambah barang</button>
              <button type="button" className={btn} onClick={() => { setItem(null); setCat(null); setAmbil((v) => !v); }}>Ambil dari Daftar Sparepart</button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input className={`${inputClass} sm:max-w-xs`} aria-label="Cari kategori" placeholder="Cari kategori..." value={cari} onChange={(e) => setCari(e.target.value)} />
            <button type="button" className={btn} onClick={() => setCat({ id: 0, name: "", markupPct: 1, unitPct: 3 })}><Plus className="size-4" /> Kategori</button>
            <button type="button" className={btn} onClick={() => setPilihCetak(data.categories)}><Printer className="size-4" /> Cetak semua</button>
          </div>
        )}
      </Panel>

      {pilihCetak ? <PricePrintDialog kategori={pilihCetak.map((k) => k.name)} dicentang={c ? terpilih.length : 0} onCancel={() => setPilihCetak(null)}
        onConfirm={(pilih, namaKat, hanyaDicentang) => {
          const cats = namaKat.length ? pilihCetak.filter((k) => namaKat.includes(k.name)) : pilihCetak;
          const items = hanyaDicentang ? terpilih : data.items;
          setPilihCetak(null);
          lihatDulu(() => cetak(cats, items, pilih), { kunci: "ukuran-cetak-daftar-harga" });
        }} /> : null}

      {data.menunggu.length ? (
        <Panel className="border-amber-300">
          <h2 className="font-bold">{data.menunggu.length} harga berubah, menunggu persetujuan</h2>
          {data.menunggu.map((m) => (
            <div key={m.id} className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2 text-sm">
              <p className="mr-auto"><b>{m.name}</b>{m.linkMode === "modal" ? " (harga beli)" : ""}: {rupiah(m.oldUnit)} jadi {rupiah(m.unit)}{m.pack !== m.oldPack ? `. Dus: ${rupiah(m.oldPack)} jadi ${rupiah(m.pack)}` : ""}</p>
              {data.isAdmin1 ? (
                <>
                  <button type="button" className={`${btn} bg-slate-900 text-white`} disabled={busy} onClick={() => void kirim({ type: "decide", approve: true, rows: [m] })}>Setujui</button>
                  <button type="button" className={btn} disabled={busy} onClick={() => void kirim({ type: "decide", approve: false, rows: [m] })}>Tolak</button>
                </>
              ) : null}
            </div>
          ))}
          {data.isAdmin1
            ? <button type="button" className={`${btn} mt-3`} disabled={busy} onClick={async () => { if (await confirmDialog(`Setujui ${data.menunggu.length} perubahan harga?`, { title: "Setujui semua?", confirmText: "Ya, setujui" })) void kirim({ type: "decide", approve: true, rows: data.menunggu }); }}>Setujui semua</button>
            : <p className="mt-2 text-sm text-muted">Menunggu Admin 1.</p>}
        </Panel>
      ) : null}
      {ambil && c ? <AmbilSparepart key={c.id} kategori={c.name} busy={busy} onClose={() => setAmbil(false)}
        onAmbil={async (productIds, mode) => { if (await kirim({ type: "import", productIds, mode, categoryId: c.id })) setAmbil(false); }} /> : null}

      {cat ? <CategoryForm key={cat.id} awal={cat} terpakai={data.categories.map((k) => k.name)} busy={busy} onClose={() => setCat(null)}
        onSave={async (k) => { if (await kirim({ type: "category", category: k })) setCat(null); }}
        onDelete={async () => { if ((await confirmDialog(`Kategori "${cat.name}" akan dihapus.`, { title: "Hapus kategori?", danger: true })) && (await kirim({ type: "deleteCategory", id: cat.id }))) setCat(null); }} /> : null}
      {item ? <ItemForm key={item.id} awal={item} categories={data.categories} busy={busy} onClose={() => setItem(null)}
        onSave={async (i) => { if (await kirim({ type: "item", item: i })) setItem(null); }} /> : null}

      {!c ? (
        <Panel>
          {tersaring.map((k) => {
            const n = catIds.indexOf(k.id);
            return (
              <div key={k.id} className="flex items-center gap-2 border-b border-line py-2">
                <button type="button" className="flex min-h-12 flex-1 items-center gap-2 text-left" onClick={() => pindahHalaman(k.id)}>
                  <span className="mr-auto"><b className="block">{k.name}</b><span className="text-sm text-muted">{data.items.filter((i) => i.categoryId === k.id).length} barang, persen {teksPersen(k.markupPct)}% / {teksPersen(k.unitPct)}%</span></span>
                  <ChevronRight className="size-5" />
                </button>
                <button type="button" className={btn} aria-label={`Naikkan ${k.name}`} disabled={busy || n === 0} onClick={() => pindah("category", catIds, k.id, n - 1)}><ArrowUp className="size-4" /></button>
                <button type="button" className={btn} aria-label={`Turunkan ${k.name}`} disabled={busy || n === catIds.length - 1} onClick={() => pindah("category", catIds, k.id, n + 1)}><ArrowDown className="size-4" /></button>
              </div>
            );
          })}
          {!tersaring.length ? <p className="p-2 text-center text-sm text-muted">{data.categories.length ? "Tidak ada kategori yang cocok." : "Belum ada kategori. Tekan Kategori untuk memilih."}</p> : null}
        </Panel>
      ) : (
        <Panel>
          {terpilih.length ? (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <p className="mr-auto text-sm font-bold">{terpilih.length} barang dicentang</p>
              <button type="button" className={btn} onClick={() => setCentang([])}>Batal centang</button>
              <button type="button" className={`${btn} bg-slate-900 text-white`} disabled={busy} onClick={() => void pakai(c)}>Pakai persen kategori</button>
              {terpilih.some((i) => i.bisaKembali) ? <button type="button" className={btn} disabled={busy} onClick={() => void kembalikan()}>Kembalikan harga awal</button> : null}
              <button type="button" className={`${btn} text-danger`} disabled={busy} onClick={() => void hapusTerpilih(c.name)}><Trash2 className="size-4" /> Hapus yang dicentang</button>
            </div>
          ) : null}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="border-b border-line text-left"><th className="p-2"><input type="checkbox" className="size-5" aria-label={`Centang semua barang ${c.name}`} checked={semua} disabled={busy || !list.length} onChange={(e) => setCentang(e.target.checked ? itemIds : [])} /></th><th className="p-2">No</th><th className="p-2">Nama item</th><th className="p-2">Kemasan</th>{adaSatuan ? <th className="p-2 text-right">{adaDus ? "Harga satuan" : "Harga"}</th> : null}{adaDus ? <th className="p-2 text-right">Harga per dus</th> : null}<th className="p-2 text-right">Harga modal</th><th className="p-2">Urutan dan ubah</th></tr></thead>
              <tbody>
                {list.map((i, n) => {
                  const h = hitungHarga(i, c);
                  return (
              <tr key={i.id} draggable={!busy} onDragStart={() => setDrag(i.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => pindah("item", itemIds, drag, n)} className="border-b border-line">
                    <td className="p-2"><input type="checkbox" className="size-5" aria-label={`Centang ${i.name}`} checked={centang.includes(i.id)} disabled={busy} onChange={(e) => setCentang((p) => (e.target.checked ? [...p, i.id] : p.filter((x) => x !== i.id)))} /></td>
                    <td className="p-2"><input key={`${i.id}-${n}`} className="h-9 w-14 rounded-lg border border-line text-center" inputMode="numeric" aria-label={`Nomor urut ${i.name}`} defaultValue={n + 1} disabled={busy}
                      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                      onBlur={(e) => { const ke = digits(e.target.value); if (ke) pindah("item", itemIds, i.id, ke - 1); e.target.value = String(n + 1); }} /></td>
                    <td className="p-2 font-bold">{i.name}{rincian(i) ? <div className="text-xs font-semibold text-muted">{rincian(i)}</div> : null}</td>
                    <td className="p-2">{i.packaging}</td>
                    {adaSatuan ? <td className="p-2 text-right">{harga(h.unit)}{i.manualUnit !== null && h.unit !== null ? <span className="block text-[11px] text-amber-700">manual</span> : null}</td> : null}
                    {adaDus ? <td className="p-2 text-right">{harga(h.pack)}{i.manualPack !== null && h.pack !== null ? <span className="block text-[11px] text-amber-700">manual</span> : null}</td> : null}
                    <td className="p-2 text-right text-muted">{i.basePrice ? rupiah(i.basePrice) : "-"}{i.baseUnit ? <span className="block text-[11px]">{rupiah(i.baseUnit)} / pcs</span> : null}</td>
                    <td className="p-2"><div className="flex gap-1">
                      <button type="button" className={btn} aria-label={`Naikkan ${i.name}`} disabled={busy || n === 0} onClick={() => pindah("item", itemIds, i.id, n - 1)}><ArrowUp className="size-4" /></button>
                      <button type="button" className={btn} aria-label={`Turunkan ${i.name}`} disabled={busy || n === list.length - 1} onClick={() => pindah("item", itemIds, i.id, n + 1)}><ArrowDown className="size-4" /></button>
                      <button type="button" className={btn} aria-label={`Ubah ${i.name}`} onClick={() => { setCat(null); setItem(i); window.scrollTo({ top: 0 }); }}><Pencil className="size-4" /></button>
                      <button type="button" className={btn} aria-label={`Hapus ${i.name}`} disabled={busy} onClick={async () => { if (await confirmDialog(`Barang "${i.name}" akan dihapus dari Daftar Harga.`, { title: "Hapus barang?", danger: true }) && await kirim({ type: "deleteItem", id: i.id })) { setCentang((p) => p.filter((x) => x !== i.id)); toast.success("Barang berhasil dihapus", { description: i.name }); } }}><Trash2 className="size-4" /></button>
                    </div></td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!list.length ? <p className="p-4 text-center text-sm text-muted">Belum ada barang. Tekan Ambil dari Daftar Sparepart.</p> : null}
        </Panel>
      )}

      {data.isAdmin1 && !c ? (
        <Panel>
          <h2 className="font-bold">Izin untuk admin lain</h2>
          <p className="text-sm text-muted">Admin yang dicentang bisa membuka, mengubah, dan mencetak Daftar Harga.</p>
          {data.admins.map((a) => (
            <label key={a.username} className="mt-2 flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-5" checked={a.allowed} disabled={busy} onChange={(e) => void kirim({ type: "access", username: a.username, allowed: e.target.checked })} />
              {a.name} ({a.username})
            </label>
          ))}
          {!data.admins.length ? <p className="mt-2 text-sm">Belum ada akun Admin lain.</p> : null}
        </Panel>
      ) : null}
    </div>
  );
}

function CategoryForm({ awal, terpakai, busy, onSave, onDelete, onClose }: { awal: PriceCategory; terpakai: string[]; busy: boolean; onSave: (c: PriceCategory) => void; onDelete: () => void; onClose: () => void }) {
  const [name, setName] = useState(awal.name);
  const [m, setM] = useState(teksPersen(awal.markupPct));
  const [u, setU] = useState(teksPersen(awal.unitPct));
  const [sumber, setSumber] = useState<string[]>([]);
  useEffect(() => {
    if (awal.id) return;
    searchSparepart({ data: { q: "", kategori: [] } }).then((r) => setSumber(r.kategori)).catch((e: Error) => toast.error(e.message));
  }, [awal.id]);
  const opsi = sumber.filter((k) => !terpakai.some((t) => t.toLowerCase() === k.toLowerCase()));
  return (
    <Panel>
      <div className="grid gap-3 sm:grid-cols-3">
        {awal.id ? <Field label="Nama kategori"><input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Aki" /></Field> : (
          <div className="text-sm">
            <span className="mb-1.5 block text-[13px] font-semibold tracking-wide text-slate-600 uppercase">Kategori dari Daftar Sparepart</span>
            <MultiFilter allLabel="Pilih kategori" noun="kategori" options={opsi} value={name ? [name] : []} onChange={(v) => setName(v[v.length - 1] ?? "")} />
          </div>
        )}
        <Field label="Persen dus (atau pcs)"><input className={inputClass} inputMode="decimal" value={m} onChange={(e) => setM(e.target.value)} /></Field>
        <Field label="Persen satuan"><input className={inputClass} inputMode="decimal" value={u} onChange={(e) => setU(e.target.value)} /></Field>
      </div>
      {persenSalah(m) || persenSalah(u) ? <p className="mt-3 text-sm font-bold text-rose-700">{PESAN_PERSEN}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <PrimaryButton disabled={busy || !name.trim() || persenSalah(m) || persenSalah(u)} onClick={() => onSave({ id: awal.id, name, markupPct: angkaPersen(m) ?? 0, unitPct: angkaPersen(u) ?? 0 })}>Simpan kategori</PrimaryButton>
        <button type="button" className={btn} onClick={onClose}>Batal</button>
        {awal.id ? <button type="button" className={btn} disabled={busy} onClick={onDelete}><Trash2 className="size-4" /> Hapus kategori</button> : null}
      </div>
    </Panel>
  );
}

function ItemForm({ awal, categories, busy, onSave, onClose }: { awal: PriceItem; categories: PriceCategory[]; busy: boolean; onSave: (i: PriceItem) => void; onClose: () => void }) {
  const awalManual = awal.manualUnit !== null || awal.manualPack !== null;
  const hAwal = hitungHarga(awal, categories.find((c) => c.id === awal.categoryId) ?? categories[0]);
  const [f, setF] = useState({
    categoryId: awal.categoryId, name: awal.name, packaging: awal.packaging,
    jenis: awal.perPack === 1 ? "dus" : awal.perPack > 1 ? "keduanya" : "satuan",
    isi: awal.perPack > 1 ? String(awal.perPack) : "", base: awal.basePrice ? grouped(awal.basePrice) : "",
    m: teksPersen(awal.markupPct), u: teksPersen(awal.unitPct),
    mu: awalManual ? teksUang(hAwal.unit) : "", mp: awalManual ? teksUang(hAwal.pack) : "",
    // Barang baru langsung ke "ketik sendiri"; barang lama mengikuti cara yang tersimpan.
    cara: awalManual || !awal.id ? "manual" : "otomatis",
  });
  const set = (k: keyof typeof f, v: string | number) => setF((p) => ({ ...p, [k]: v }));
  const manual = f.cara === "manual";
  const [modalPcs, setModalPcs] = useState(awal.baseUnit ? grouped(awal.baseUnit) : "");
  const adaSatuan = f.jenis !== "dus";
  const adaDus = f.jenis !== "satuan";
  const hasil: PriceItem = {
    id: awal.id, categoryId: f.categoryId, name: f.name, packaging: f.packaging,
    perPack: f.jenis === "satuan" ? 0 : f.jenis === "dus" ? 1 : digits(f.isi),
    basePrice: manual ? 0 : digits(f.base),
    baseUnit: !manual && f.jenis === "keduanya" ? uang(modalPcs) : null,
    markupPct: manual ? null : angkaPersen(f.m), unitPct: manual ? null : angkaPersen(f.u),
    manualUnit: manual && adaSatuan ? uang(f.mu) : null, manualPack: manual && adaDus ? uang(f.mp) : null,
  };
  const h = hitungHarga(hasil, categories.find((c) => c.id === f.categoryId) ?? categories[0]);
  const salah = !f.name.trim() ? "Nama item belum diisi."
    : f.jenis === "keduanya" && digits(f.isi) < 2 ? "Isi per dus belum diisi."
    : !manual && (persenSalah(f.m) || persenSalah(f.u)) ? PESAN_PERSEN
    : manual && ((adaSatuan && h.unit === null && f.jenis !== "keduanya") || (adaDus && h.pack === null && f.jenis !== "keduanya") || (h.unit === null && h.pack === null)) ? "Harga belum diisi."
    : !manual && !hasil.basePrice && !hasil.baseUnit ? "Harga modal belum diisi."
    : "";

  function pilihCara(cara: string) {
    // Pindah ke "ketik sendiri": bawa angka hasil hitungan supaya tinggal diubah.
    setF((p) => ({ ...p, cara, ...(cara === "manual" && !manual ? { mu: teksUang(h.unit), mp: teksUang(h.pack) } : {}) }));
  }
  const money = (k: "base" | "mu" | "mp", label: string) => (
    <Field label={label}><input className={inputClass} inputMode="numeric" value={f[k]} onChange={(e) => set(k, e.target.value ? grouped(digits(e.target.value)) : "")} /></Field>
  );
  return (
    <Panel>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Nama item"><input className={inputClass} value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Kemasan"><input className={inputClass} value={f.packaging} placeholder="6X1L atau PCS" onChange={(e) => {
          const v = e.target.value;
          const isi = /^\s*(\d+)\s*x/i.exec(v)?.[1];
          setF((p) => ({ ...p, packaging: v, ...(isi && Number(isi) > 1 ? { isi, jenis: "keduanya" } : {}) }));
        }} /></Field>
        <Field label="Kategori"><select className={inputClass} value={f.categoryId} onChange={(e) => set("categoryId", Number(e.target.value))}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Dijual"><select className={inputClass} value={f.jenis} onChange={(e) => set("jenis", e.target.value)}><option value="satuan">Per pcs saja</option><option value="keduanya">Per pcs dan per dus</option><option value="dus">Per dus saja</option></select></Field>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Cara isi harga">
        {[["manual", "Ketik harga sendiri"], ["otomatis", "Hitung otomatis pakai persen"]].map(([v, label]) => (
          <button key={v} type="button" aria-pressed={f.cara === v} className={`${btn} ${f.cara === v ? "bg-slate-900 text-white" : ""}`} onClick={() => pilihCara(v)}>{label}</button>
        ))}
      </div>
      <p className="mt-2 text-sm text-muted">{manual ? "Harga yang kamu ketik dipakai apa adanya, tanpa persen dan tanpa pembulatan." : "Isi harga modal, harga jual dihitung sendiri. Untuk pcs dan dus, isi salah satu modal atau dua-duanya. Kotak persen boleh kosong."}</p>

      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {f.jenis === "keduanya" ? <Field label="Isi per dus"><input className={inputClass} inputMode="numeric" value={f.isi} onChange={(e) => set("isi", e.target.value)} /></Field> : null}
        {manual ? (
          <>
            {adaSatuan ? money("mu", "Harga jual per pcs") : null}
            {adaDus ? money("mp", "Harga jual per dus") : null}
          </>
        ) : (
          <>
            {f.jenis === "keduanya" ? <Field label="Harga modal per pcs"><input className={inputClass} inputMode="numeric" value={modalPcs} placeholder="Boleh kosong" onChange={(e) => setModalPcs(e.target.value ? grouped(digits(e.target.value)) : "")} /></Field> : null}
            {money("base", adaDus ? "Harga modal per dus" : "Harga modal per pcs")}
            <Field label={adaDus ? "Persen dus" : "Persen"}><input className={inputClass} inputMode="decimal" placeholder="Ikut kategori" value={f.m} onChange={(e) => set("m", e.target.value)} /></Field>
            {f.jenis === "keduanya" ? <Field label="Persen satuan"><input className={inputClass} inputMode="decimal" placeholder="Ikut kategori" value={f.u} onChange={(e) => set("u", e.target.value)} /></Field> : null}
          </>
        )}
      </div>

      <p className="mt-3 font-bold">{[adaSatuan ? `Per pcs: ${harga(h.unit)}.` : "", adaDus ? `Per dus: ${harga(h.pack)}.` : ""].join(" ")}</p>
      {salah ? <p className="mt-1 text-sm font-bold text-rose-700">{salah}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <PrimaryButton disabled={busy || Boolean(salah)} onClick={() => onSave(hasil)}>Simpan barang</PrimaryButton>
        <button type="button" className={btn} onClick={onClose}>Batal</button>
      </div>
    </Panel>
  );
}

function AmbilSparepart({ kategori, busy, onAmbil, onClose }: { kategori: string; busy: boolean; onAmbil: (ids: number[], mode: "jual" | "modal") => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [hasil, setHasil] = useState<Awaited<ReturnType<typeof searchSparepart>>>({ rows: [], kategori: [] });
  // null = belum dipilih: ikut kategori sparepart yang namanya sama dengan kategori daftar harga.
  const [jenis, setJenis] = useState<string[] | null>(null);
  const cocok = hasil.kategori.find((k) => k.toLowerCase() === kategori.trim().toLowerCase()) ?? "";
  const dipakai = jenis ?? (cocok ? [cocok] : []);
  const kunci = JSON.stringify(dipakai);
  const rows = hasil.rows;
  const [pilih, setPilih] = useState<number[]>([]);
  const [mode, setMode] = useState<"jual" | "modal">("jual");
  useEffect(() => {
    let batal = false;
    const t = setTimeout(() => {
      searchSparepart({ data: { q, kategori: JSON.parse(kunci) as string[] } }).then((r) => { if (!batal) setHasil(r); }).catch((e: Error) => toast.error(e.message));
    }, 300);
    return () => { batal = true; clearTimeout(t); };
  }, [q, kunci]);
  return (
    <Panel>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="text-sm">
          <span className="mb-1.5 block text-[13px] font-semibold tracking-wide text-slate-600 uppercase">Kategori sparepart</span>
          {cocok ? <p className="flex h-12 items-center font-bold">{cocok}</p> : <MultiFilter allLabel="Semua Kategori" noun="kategori" options={hasil.kategori} value={dipakai} onChange={setJenis} />}
        </div>
        <Field label="Cari sparepart"><input className={inputClass} value={q} placeholder="Nama, part number, atau merek" onChange={(e) => setQ(e.target.value)} /></Field>
        <Field label="Harga yang diambil"><select className={inputClass} value={mode} onChange={(e) => setMode(e.target.value === "modal" ? "modal" : "jual")}><option value="jual">Harga jual, apa adanya</option><option value="modal">Harga beli, ditambah persen kategori</option></select></Field>
      </div>
      <button type="button" className={`${btn} mt-3`} disabled={!rows.some((r) => !r.sudah)} onClick={() => setPilih((p) => [...new Set([...p, ...rows.filter((r) => !r.sudah).map((r) => r.id)])])}>Centang semua yang tampil</button>
      <div className="mt-3 max-h-72 overflow-y-auto">
        {rows.map((r) => (
          <label key={r.id} className="flex items-center gap-3 border-b border-line py-2 text-sm">
            <input type="checkbox" className="size-5" disabled={r.sudah} checked={pilih.includes(r.id)} onChange={(e) => setPilih((p) => (e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id)))} />
            <span className="mr-auto"><b>{r.nama}</b> {r.partNumber} {r.merek}{r.sudah ? " (sudah diambil)" : ""}</span>
            <span>{rupiah(mode === "modal" ? r.hargaBeli : r.hargaJual)} / {r.satuan}</span>
          </label>
        ))}
        {!rows.length ? <p className="py-3 text-sm text-muted">Tidak ada barang yang cocok.</p> : null}
      </div>
      <p className="mt-2 text-xs text-muted">Tampil paling banyak 200 barang. Ketik di kotak cari untuk menemukan yang lain.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <PrimaryButton disabled={busy || !pilih.length} onClick={() => onAmbil(pilih, mode)}>Masukkan {pilih.length} barang ke {kategori}</PrimaryButton>
        <button type="button" className={btn} onClick={onClose}>Batal</button>
      </div>
    </Panel>
  );
}
