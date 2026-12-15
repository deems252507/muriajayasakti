import { SearchInput } from "@/components/shop/search-input";
import { AlertTriangle, ArrowRightLeft, Search, Store, Warehouse, X } from "lucide-react";
import { useNavigate, useRouteContext } from "@tanstack/react-router";
import { Fragment, useEffect, useState } from "react";
import { toast } from "sonner";
import { closeWithDraft, DraftBar, useDialogDraft } from "@/components/shop/draft-ui";
import { KategoriPicker } from "@/components/shop/opname-kategori";
import { Field, MarkWords, PrimaryButton, inputClass } from "@/components/shop/shell";
import { gudangEdit, gudangFilterBarang, gudangPindah, gudangSearchMaster, gudangSetor, gudangSesuaikan, gudangTambah, listKategoriBarang } from "@/lib/shop/api";
import { formatQtyPack, hasAltUnit, toBaseQty } from "@/lib/shop/format";
import type { GudangItem, GudangLog, GudangPickItem, Product } from "@/lib/shop/types";

type Units = { satuan: string; satuanAlt: string; isiSatuanAlt: number };
type Unit = "base" | "alt";

/** Identitas barang dari Master Data: nama, kode pajak, part number, part number alt, kategori. */
export function ItemIdentity({ item }: { item: { nama: string; kode: string; partNumber: string; partNumbersAlt: string; kategori: string; merek?: string; kodePajak: string } }) {
  return (
    <div className="min-w-0">
      <p className="break-words text-[15px] font-extrabold leading-snug text-slate-900">{item.nama}</p>
      <div className="mt-1 space-y-0.5 text-xs text-slate-600">
        {item.kodePajak ? (
          <p>
            Kode Pajak <span className="ml-1 rounded bg-violet-100 px-1.5 py-0.5 font-mono font-bold text-violet-800">{item.kodePajak}</span>
          </p>
        ) : null}
        <p>
          Part Number <span className="font-mono font-semibold text-slate-800">{item.partNumber || item.kode}</span>
        </p>
        {item.partNumbersAlt ? (
          <p>
            Part Number Alt <span className="font-mono font-semibold text-slate-800">{item.partNumbersAlt}</span>
          </p>
        ) : null}
        <p>
          {[item.kategori, item.merek].filter(Boolean).join(" · ")}
          {item.kode ? <span className="ml-2 font-mono text-slate-500">{item.kode}</span> : null}
        </p>
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children, sheet = false, hero, wide = false, xl = false }: { title: string; onClose: () => void; children: React.ReactNode; sheet?: boolean; /** Header biru berikon dengan subjudul (dipakai dialog Pindahkan Stok ke Toko). */ hero?: { icon: React.ReactNode; subtitle: string }; wide?: boolean; /** Dialog paling lebar (pilih barang dengan filter). */ xl?: boolean }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className={`fixed inset-0 z-50 grid overflow-y-auto bg-ink/40 ${sheet ? "place-items-end p-0 sm:place-items-center sm:p-4" : "place-items-center p-4"}`} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`w-full ${xl ? "max-w-4xl" : wide ? "max-w-2xl" : "max-w-lg"} bg-panel shadow-xl ${hero ? "overflow-hidden" : "p-4"} ${sheet ? "max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:my-6 sm:rounded-2xl" : "my-6 rounded-2xl"}`}>
        {hero ? (
          <div className="flex items-start justify-between gap-3 bg-accent px-4 py-4 text-white sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15" aria-hidden>{hero.icon}</span>
              <div className="min-w-0">
                <h3 className="text-lg leading-tight font-extrabold">{title}</h3>
                <p className="mt-0.5 text-xs text-blue-100 sm:text-sm">{hero.subtitle}</p>
              </div>
            </div>
            <button type="button" aria-label="Tutup" onClick={onClose} className="grid size-9 shrink-0 place-items-center rounded-lg text-white hover:bg-white/15">
              <X className="size-5" />
            </button>
          </div>
        ) : (
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="font-extrabold text-slate-900">{title}</h3>
            <button type="button" aria-label="Tutup" onClick={onClose} className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100">
              <X className="size-5" />
            </button>
          </div>
        )}
        {hero ? <div className="p-4 sm:p-5">{children}</div> : children}
      </div>
    </div>
  );
}

/**
 * Jumlah barang. Kalau barang punya satuan kedua (Dus), tampil dua kolom: Dus + Pcs, boleh diisi bersamaan
 * (mis. 10 Dus + 2 Pcs). Hasilnya selalu dikirim ke pemanggil sebagai total satuan dasar (unit "base"),
 * jadi semua dialog yang memakai komponen ini otomatis ikut.
 */
export function QtyField({ label, qty, unit, units, onQty, onUnit, invalid = false }: { label: string; qty: string; unit: Unit; units: Units; onQty: (v: string) => void; onUnit: (u: Unit) => void; /** Tandai kolom merah (mis. jumlah melebihi stok). */ invalid?: boolean }) {
  const bad = invalid ? "border-red-500! ring-2 ring-red-200" : "";
  const alt = hasAltUnit(units.satuanAlt, units.isiSatuanAlt);
  const isi = units.isiSatuanAlt;
  const [dus, setDus] = useState("");
  const [pcs, setPcs] = useState("");
  const localBase = dus === "" && pcs === "" ? null : Number(dus || 0) * isi + Number(pcs || 0);
  const propN = Number(qty);
  const propBase = qty.trim() === "" || !Number.isInteger(propN) || propN < 0 ? null : toBaseQty(propN, unit, isi);

  // Pemanggil mengubah jumlah dari luar (reset, edit hitungan lama, dll): ikuti, pecah jadi Dus + Pcs.
  useEffect(() => {
    if (!alt || propBase === localBase) return;
    if (propBase == null) { setDus(""); setPcs(""); return; }
    setDus(String(Math.floor(propBase / isi)));
    setPcs(propBase % isi ? String(propBase % isi) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propBase, alt, isi]);

  function change(nextDus: string, nextPcs: string) {
    setDus(nextDus);
    setPcs(nextPcs);
    if (nextDus === "" && nextPcs === "") { onQty(""); return; }
    onUnit("base");
    onQty(String(Number(nextDus || 0) * isi + Number(nextPcs || 0)));
  }

  if (!alt) {
    return (
      <Field label={label}>
        <div className="flex gap-2">
          <input
            className={`${inputClass} ${bad}`}
            aria-invalid={invalid || undefined}
            inputMode="numeric"
            placeholder="0"
            aria-label={label}
            value={qty}
            onChange={(event) => onQty(event.target.value.replace(/\D/g, "").slice(0, 9))}
          />
          <span className="grid h-11 shrink-0 place-items-center rounded-xl bg-slate-100 px-3 text-sm font-bold text-slate-700">{units.satuan}</span>
        </div>
      </Field>
    );
  }
  const clean = (v: string) => v.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 7);
  return (
    <Field label={label}>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-[11px] font-bold text-slate-600">
          {units.satuanAlt} <span className="font-medium text-slate-500">(isi {isi} {units.satuan})</span>
          <input className={`${inputClass} ${bad} mt-0.5`} aria-invalid={invalid || undefined} inputMode="numeric" placeholder="0" aria-label={`${label} (${units.satuanAlt})`} value={dus} onFocus={(e) => e.target.select()} onChange={(event) => change(clean(event.target.value), pcs)} />
        </label>
        <label className="block text-[11px] font-bold text-slate-600">
          {units.satuan} <span className="font-medium text-slate-500">(sisa / satuan)</span>
          <input className={`${inputClass} ${bad} mt-0.5`} aria-invalid={invalid || undefined} inputMode="numeric" placeholder="0" aria-label={`${label} (${units.satuan})`} value={pcs} onFocus={(e) => e.target.select()} onChange={(event) => change(dus, clean(event.target.value))} />
        </label>
      </div>
      {localBase != null ? (
        <p className="mt-1 text-xs text-slate-600">
          Total {formatQtyPack(localBase, units.satuan, units.satuanAlt, isi)}{localBase >= isi ? ` = ${localBase.toLocaleString("id-ID")} ${units.satuan}` : ""}.
        </p>
      ) : null}
    </Field>
  );
}

export function defaultUnit(units: Units): Unit {
  return hasAltUnit(units.satuanAlt, units.isiSatuanAlt) ? "alt" : "base";
}

export function baseOf(qty: string, unit: Unit, units: Units) {
  const n = Number(qty);
  if (qty.trim() === "" || !Number.isInteger(n) || n < 0) return null;
  return toBaseQty(n, unit, units.isiSatuanAlt);
}

export function fmt(base: number, units: Units) {
  return formatQtyPack(base, units.satuan, units.satuanAlt, units.isiSatuanAlt);
}

/** Peringatan merah langsung saat jumlah yang diketik melebihi stok yang tersedia, dengan tombol Isi maksimal. */
function BatasStokAlert({ text, onMax }: { text: string; onMax: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
      <span className="flex items-center gap-1.5"><AlertTriangle className="size-4 shrink-0" aria-hidden />{text}</span>
      <button type="button" className="rounded-md border border-red-300 bg-white px-2 py-1 text-xs font-bold text-red-700 hover:bg-red-100" onClick={onMax}>Isi maksimal</button>
    </div>
  );
}

function Actions({ onClose, busy, label }: { onClose: () => void; busy: boolean; label: string }) {
  return (
    <div className="mt-4 flex justify-end gap-2">
      <button type="button" onClick={onClose} className="h-11 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700">
        Batal
      </button>
      <PrimaryButton type="submit" disabled={busy}>
        {busy ? "Menyimpan..." : label}
      </PrimaryButton>
    </div>
  );
}

export function ErrorLine({ text }: { text: string }) {
  return text ? (
    <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
      {text}
    </p>
  ) : null;
}

/** Tambah barang ke daftar gudang (pilih dari Master Data) dan/atau tambah stok gudang. */
/** Dua kotak stok berdampingan: Gudang dulu, baru Toko (sesuai alur barang). */
function StokPair({ item }: { item: GudangPickItem }) {
  const terdaftar = item.sudahDiGudang;
  return (
    <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
      <div className={`rounded-lg px-2.5 py-1.5 ${terdaftar ? "bg-amber-50" : "border border-dashed border-slate-300 bg-white"}`}>
        <span className="block text-[10px] font-bold uppercase tracking-wide text-amber-800">Gudang</span>
        <b className={`num text-sm ${terdaftar ? "text-amber-900" : "text-slate-400"}`}>{terdaftar ? fmt(item.stokGudang ?? 0, item) : "Belum di gudang"}</b>
      </div>
      <div className="rounded-lg bg-slate-100 px-2.5 py-1.5">
        <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-600">Toko</span>
        <b className="num text-sm text-slate-900">{fmt(item.stokToko, item)}</b>
      </div>
    </div>
  );
}

/** Satu hasil pencarian: kata yang cocok disorot kuning seperti di Daftar Sparepart. */
function PickRow({ row, q, onPick }: { row: GudangPickItem; q: string; onPick: () => void }) {
  return (
    // Bukan <button>: styles.css memberi semua <button> tata letak flex rata tengah yang merusak susunan kartu.
    <div
      role="button"
      tabIndex={0}
      onClick={onPick}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onPick();
        }
      }}
      className={`block w-full cursor-pointer rounded-xl border border-l-4 border-slate-200 bg-white p-3.5 text-left transition hover:border-accent active:bg-slate-50 ${row.sudahDiGudang ? "border-l-emerald-500" : "border-l-slate-300"}`}
    >
      <p className="break-words text-base font-extrabold leading-snug text-slate-900">
        <MarkWords text={row.nama} q={q} />
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {row.merek ? <span className="rounded bg-blue-100 px-1.5 py-px text-xs font-bold text-blue-800"><MarkWords text={row.merek} q={q} /></span> : null}
        {row.kodePajak ? <span className="rounded bg-slate-200 px-1.5 py-px font-mono text-xs font-bold text-slate-800">[<MarkWords text={row.kodePajak} q={q} />]</span> : null}
        {row.kategori ? <span className="text-xs font-semibold text-slate-500"><MarkWords text={row.kategori} q={q} /></span> : null}
        {row.sudahDiGudang ? <span className="rounded-full bg-emerald-100 px-2 py-px text-xs font-bold text-emerald-800">Sudah di gudang</span> : null}
      </div>
      <p className="mt-1 break-words font-mono text-sm text-slate-700">
        <span className="font-sans text-slate-500">PN </span>
        <MarkWords text={row.partNumber || row.kode} q={q} />
        {row.partNumbersAlt ? <span className="text-slate-500"> · Alt: <MarkWords text={row.partNumbersAlt} q={q} /></span> : null}
      </p>
      <StokPair item={row} />
    </div>
  );
}

export function TambahDialog({ item, onClose, onDone, onExisting }: { item?: GudangItem; onClose: () => void; onDone: () => void; onExisting?: (row: GudangPickItem) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<GudangPickItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [limit, setLimit] = useState(40);
  const [kategori, setKategori] = useState<string[]>([]);
  const [kategoriList, setKategoriList] = useState<string[]>([]);
  const [merek, setMerek] = useState<string[]>([]);
  const [merekOpsi, setMerekOpsi] = useState<{ mereks: string[]; adaTanpaMerek: boolean } | null>(null);
  const awal: GudangPickItem | null =
    item
      ? {
          productId: item.productId,
          kode: item.kode,
          partNumber: item.partNumber,
          partNumbersAlt: item.partNumbersAlt,
          nama: item.nama,
          kategori: item.kategori,
          merek: item.merek,
          kodePajak: item.kodePajak,
          satuan: item.satuan,
          satuanAlt: item.satuanAlt,
          isiSatuanAlt: item.isiSatuanAlt,
          stokToko: item.stokToko,
          stokGudang: item.stokGudang,
          sudahDiGudang: true,
        }
      : null;
  // Draf: barang terpilih + jumlah + catatan disimpan otomatis per barang (atau satu draf untuk "barang baru").
  const draft = useDialogDraft(`gudang:draft:tambah:${item ? item.productId : "baru"}`, { picked: awal as GudangPickItem | null, qty: "", unit: (awal ? defaultUnit(awal) : "base") as Unit, catatan: "" }, { isEmpty: (f) => f.qty === "" && f.catatan === "" });
  const [picked, setPicked] = draft.field("picked");
  const [qty, setQty] = draft.field("qty");
  const [unit, setUnit] = draft.field("unit");
  const [catatan, setCatatan] = draft.field("catatan");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (item) return;
    void listKategoriBarang().then(setKategoriList).catch(() => undefined);
  }, [item]);

  // Pilihan merek mengikuti kategori dan kata cari; merek terpilih yang tidak ada lagi di hasil dibuang.
  useEffect(() => {
    if (item || picked) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      void gudangFilterBarang({ data: { kategori, q: q.trim() } })
        .then((res) => {
          if (!alive) return;
          setMerekOpsi({ mereks: res.mereks, adaTanpaMerek: res.adaTanpaMerek });
          const ada = new Set(res.mereks.map((m) => m.toLowerCase()));
          if (res.adaTanpaMerek) ada.add("tanpa merek");
          setMerek((prev) => { const next = prev.filter((m) => ada.has(m.toLowerCase())); return next.length === prev.length ? prev : next; });
        })
        .catch(() => undefined);
    }, 400);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [item, picked, kategori, q]);

  useEffect(() => {
    if (picked) return;
    const term = q.trim();
    let alive = true;
    setSearching(true);
    // Tanpa kata kunci langsung memuat semua barang; saat mengetik, tunggu sebentar supaya tidak menembak server tiap huruf.
    const timer = window.setTimeout(() => {
      void gudangSearchMaster({ data: { q: term, limit, kategori, merek } })
        .then((rows) => alive && (setResults(rows), setError("")))
        .catch((err: Error) => alive && setError(err.message))
        .finally(() => alive && setSearching(false));
    }, term ? 250 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [q, picked, limit, kategori, merek]);

  function pick(row: GudangPickItem) {
    // Barang yang sudah ada di gudang tidak didaftarkan lagi: arahkan ke kartunya di daftar Stok Gudang.
    if (row.sudahDiGudang && !item && onExisting) {
      onExisting(row);
      return;
    }
    setPicked(row);
    setUnit(defaultUnit(row));
    setError("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!picked) return;
    const n = Number(qty === "" ? "0" : qty);
    if (!Number.isInteger(n) || n < 0) return setError("Jumlah harus bilangan bulat 0 atau lebih.");
    if (picked.sudahDiGudang && n <= 0) return setError("Isi jumlah lebih dari 0 untuk menambah stok.");
    setBusy(true);
    setError("");
    try {
      const res = await gudangTambah({ data: { productId: picked.productId, qty: n, unit, catatan } });
      toast.success(res.baru ? "Barang ditambahkan ke gudang" : "Stok gudang bertambah", { description: `${picked.nama}: stok gudang ${fmt(res.stokGudang, picked)}` });
      draft.clear();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan.");
    } finally {
      setBusy(false);
    }
  }

  const title = item ? "Tambah stok gudang" : "Tambah barang ke gudang";
  const tutup = () => void closeWithDraft([draft], onClose);

  return (
    <Modal title={title} onClose={tutup} sheet xl={!picked}>
      {!picked ? (
        <div>
          <p className="mb-3 text-sm text-slate-600">Pilih barang dari Daftar Sparepart. Barang yang belum ada di sana ditambahkan dulu di Daftar Sparepart.</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
              <SearchInput onClear={() => { setLimit(40); setQ(""); }}
                autoFocus
                type="search"
                enterKeyHint="search"
                className="h-12 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3 text-base outline-none transition focus:border-accent focus:ring-2 focus:ring-blue-100"
                placeholder="Ketik: nama, part number, kode pajak"
                aria-label="Cari barang"
                value={q}
                onChange={(event) => { setLimit(40); setQ(event.target.value); }}
              />
            </div>
            <div className="sm:w-64">
              <KategoriPicker value={kategori} options={kategoriList} onChange={(next) => { setLimit(40); setKategori(next); }} />
            </div>
            <div className="sm:w-64">
              <KategoriPicker alignRight noun="merek" value={merek} options={merekOpsi?.mereks ?? []} extraOption={merekOpsi?.adaTanpaMerek ? "Tanpa Merek" : undefined} onChange={(next) => { setLimit(40); setMerek(next); }} />
            </div>
          </div>
          <ErrorLine text={error} />
          <p className="mt-3 text-sm font-medium text-slate-600" aria-live="polite">
            {searching && results.length === 0
              ? "Memuat..."
              : q.trim()
                ? `${results.length}${results.length >= limit ? "+" : ""} barang cocok. Ketuk untuk memilih.`
                : kategori.length || merek.length
                  ? `${results.length}${results.length >= limit ? "+" : ""} barang ${[kategori.length ? `kategori ${kategori.join(", ")}` : "", merek.length ? `merek ${merek.join(", ")}` : ""].filter(Boolean).join(", ")}. Ketuk untuk memilih.`
                  : `${results.length}${results.length >= limit ? "+" : ""} barang, urut kategori. Pilih kategori atau ketik untuk menyaring.`}
          </p>
          <div className="mt-2 max-h-[55dvh] space-y-2 overflow-y-auto overscroll-contain sm:max-h-[56vh]">
            {!searching && results.length === 0 ? <p className="p-3 text-center text-sm text-slate-500">{q.trim() ? "Barang tidak ditemukan di Daftar Sparepart." : "Daftar Sparepart masih kosong."}</p> : null}
            {results.map((row, index) => {
              const showKategori = !q.trim() && kategori.length === 0 && merek.length === 0 && (index === 0 || (results[index - 1].kategori || "").toLowerCase() !== (row.kategori || "").toLowerCase());
              return (
                <Fragment key={row.productId}>
                  {showKategori ? (
                    <div
                      role="button"
                      tabIndex={0}
                      title="Tampilkan hanya kategori ini"
                      onClick={() => row.kategori && (setLimit(40), setKategori([row.kategori]))}
                      onKeyDown={(event) => {
                        if ((event.key === "Enter" || event.key === " ") && row.kategori) {
                          event.preventDefault();
                          setLimit(40);
                          setKategori([row.kategori]);
                        }
                      }}
                      className="sticky top-0 z-10 flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-extrabold tracking-wide text-blue-900"
                    >
                      <span>{(row.kategori || "TANPA KATEGORI").toUpperCase()}</span>
                      {row.kategori ? <span className="shrink-0 text-xs font-bold text-blue-700">Hanya kategori ini</span> : null}
                    </div>
                  ) : null}
                  <PickRow row={row} q={q} onPick={() => pick(row)} />
                </Fragment>
              );
            })}
            {results.length >= limit ? (
              <button type="button" onClick={() => setLimit((current) => current + 40)} className="h-11 w-full rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-700">
                Tampilkan lebih banyak
              </button>
            ) : null}
          </div>
          <div className="mt-4 flex justify-end">
            <button type="button" onClick={tutup} className="h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 sm:h-11 sm:w-auto">
              Batal
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={(event) => void submit(event)}>
          <DraftBar className="mb-3" restoredAt={draft.restoredAt} savedAt={draft.savedAt} onDiscard={draft.discard} />
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <ItemIdentity item={picked} />
            <StokPair item={picked} />
            {!item ? (
              <button type="button" className="mt-2 text-xs font-bold text-accent" onClick={() => { setPicked(null); setQty(""); setError(""); }}>
                Ganti barang
              </button>
            ) : null}
          </div>
          <div className="mt-3 space-y-2">
            <QtyField label={picked.sudahDiGudang ? "Jumlah ditambah" : "Stok awal di gudang"} qty={qty} unit={unit} units={picked} onQty={setQty} onUnit={setUnit} />
            {!picked.sudahDiGudang ? <p className="text-xs text-slate-600">Boleh dikosongkan atau 0 untuk hanya mendaftarkan barang ke daftar gudang.</p> : null}
            <Field label="Catatan (opsional)">
              <input className={inputClass} maxLength={300} placeholder="Contoh: kiriman dari pemasok" value={catatan} onChange={(event) => setCatatan(event.target.value)} />
            </Field>
          </div>
          <ErrorLine text={error} />
          <Actions onClose={tutup} busy={busy} label="Simpan" />
        </form>
      )}
    </Modal>
  );
}

/** Ambil dari gudang: stok gudang berkurang, stok toko bertambah. */
export function AmbilDialog({ item, onClose, onDone, initialQty }: { item: GudangItem; onClose: () => void; onDone: () => void; /** Saran jumlah dalam satuan dasar (mis. dari daftar Perlu Diambil). */ initialQty?: number }) {
  // Staf yang diberi izin hanya mengajukan; stok baru berpindah setelah Admin menyetujui.
  const navigate = useNavigate();
  const ajukan = useRouteContext({ from: "/_shop", select: (c) => (c as unknown as { me: { role: string } }).me.role !== "Admin" });
  // Saran jumlah tidak boleh melebihi stok gudang.
  const saranAwal = initialQty && initialQty > 0 ? Math.min(initialQty, item.stokGudang) : 0;
  const draft = useDialogDraft(`gudang:draft:ambil:${item.productId}`, { qty: saranAwal > 0 ? String(saranAwal) : "", unit: (saranAwal > 0 ? "base" : defaultUnit(item)) as Unit, catatan: "" }, { isEmpty: (f) => f.qty === "" && f.catatan === "" });
  const [qty, setQty] = draft.field("qty");
  const [unit, setUnit] = draft.field("unit");
  const [catatan, setCatatan] = draft.field("catatan");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const base = baseOf(qty, unit, item);
  const valid = base != null && base > 0 && base <= item.stokGudang;
  const melebihi = base != null && base > item.stokGudang;
  const sesudahGudang = valid ? item.stokGudang - base : item.stokGudang;
  const sesudahToko = valid ? item.stokToko + base : item.stokToko;
  const habis = item.stokToko <= 0;
  const menipis = !habis && (item.stokMin ?? 0) > 0 && item.stokToko <= (item.stokMin ?? 0);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (base == null || base <= 0) return setError("Isi jumlah yang dipindahkan (lebih dari 0).");
    if (base > item.stokGudang) return setError(`Stok gudang tidak cukup. Sisa ${fmt(item.stokGudang, item)}.`);
    setBusy(true);
    setError("");
    try {
      const res = await gudangPindah({ data: { productId: item.productId, qty: Number(qty), unit, catatan } });
      if (res.menunggu) {
        toast.success("Permintaan dikirim ke Admin", { description: `${item.nama}: ${fmt(base, item)} menunggu persetujuan. Stok belum berubah.` });
      } else {
        toast.success("Barang dipindahkan ke toko", { description: `${item.nama}: gudang ${fmt(res.stokGudang, item)}, toko ${fmt(res.stokToko, item)}` });
      }
      draft.clear();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memindahkan barang.");
    } finally {
      setBusy(false);
    }
  }

  const peringatan = habis
    ? { judul: "Stok Toko Habis", box: "border-red-200 bg-red-50", teks: "text-red-700", ikon: "text-red-600", pesan: `Gudang masih memiliki ${fmt(item.stokGudang, item)}. Segera pindahkan.` }
    : menipis
      ? { judul: "Stok Toko Hampir Habis", box: "border-amber-200 bg-amber-50", teks: "text-amber-900", ikon: "text-amber-600", pesan: `Gudang masih memiliki ${fmt(item.stokGudang, item)}. Segera pindahkan.` }
      : { judul: "Siap Dipindahkan", box: "border-slate-200 bg-slate-50", teks: "text-slate-800", ikon: "text-slate-500", pesan: `Gudang memiliki ${fmt(item.stokGudang, item)}.` };

  const tutup = () => void closeWithDraft([draft], onClose);

  return (
    <Modal title={ajukan ? "Ajukan Pindah Stok ke Toko" : "Pindahkan Stok ke Toko"} wide onClose={tutup} hero={{ icon: <ArrowRightLeft className="size-6" />, subtitle: ajukan ? "Permintaan dikirim ke Admin. Stok berpindah setelah disetujui." : "Atur jumlah barang yang akan dipindahkan dari Gudang ke Toko" }}>
      <form onSubmit={(event) => void submit(event)}>
        <DraftBar className="mb-3" restoredAt={draft.restoredAt} savedAt={draft.savedAt} onDiscard={draft.discard} />
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <ItemIdentity item={item} />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <div className="flex items-center gap-3 rounded-xl border border-blue-100 bg-blue-50 p-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-blue-100 text-blue-700" aria-hidden><Warehouse className="size-5" /></span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-800">Stok Gudang</p>
              <p className="num text-lg leading-tight font-extrabold text-blue-700">{fmt(item.stokGudang, item)}</p>
              <p className="text-[11px] text-slate-600">Tersedia di Gudang</p>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-xl border border-emerald-100 bg-emerald-50 p-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700" aria-hidden><Store className="size-5" /></span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-800">Stok Toko</p>
              <p className="num text-lg leading-tight font-extrabold text-emerald-700">{fmt(item.stokToko, item)}</p>
              <p className="text-[11px] text-slate-600">Saat ini di Toko</p>
            </div>
          </div>
          <div className={`col-span-2 flex items-center gap-3 rounded-xl border p-3 sm:col-span-1 ${peringatan.box}`}>
            <AlertTriangle className={`size-7 shrink-0 ${peringatan.ikon}`} aria-hidden />
            <div className="min-w-0">
              <p className={`text-xs font-extrabold ${peringatan.teks}`}>{peringatan.judul}</p>
              <p className="text-[11px] leading-snug text-slate-700">{peringatan.pesan}</p>
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          <QtyField label="Jumlah yang Dipindahkan" qty={qty} unit={unit} units={item} onQty={setQty} onUnit={setUnit} invalid={melebihi} />
          {melebihi && base != null ? (
            <BatasStokAlert text={`Jumlah ${fmt(base, item)} melebihi stok gudang. Stok gudang hanya ${fmt(item.stokGudang, item)}.`} onMax={() => { setUnit("base"); setQty(String(item.stokGudang)); }} />
          ) : null}
          {valid ? (
            <p className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-900">
              {ajukan ? "Jika disetujui Admin" : "Setelah dipindahkan"}: Gudang <b>{fmt(sesudahGudang, item)}</b> | Toko <b>{fmt(sesudahToko, item)}</b>
            </p>
          ) : null}
          <Field label="Catatan (opsional)">
            <input className={inputClass} maxLength={300} value={catatan} onChange={(event) => setCatatan(event.target.value)} />
          </Field>
        </div>

        <div className={`mt-3 rounded-xl border p-3 ${melebihi ? "border-red-200 bg-red-50/60" : "border-blue-100 bg-blue-50/60"}`}>
          <p className="text-sm font-extrabold text-slate-900">Ringkasan Perubahan{melebihi ? <span className="ml-2 text-xs font-bold text-red-700">Belum bisa diproses</span> : null}</p>
          <div className="mt-2 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2 sm:divide-x sm:divide-blue-100">
            <div className="flex items-center gap-2.5 sm:pr-3">
              <Warehouse className="size-6 shrink-0 text-blue-600" aria-hidden />
              <div className="min-w-0">
                <p className="text-xs text-slate-600">Stok Gudang</p>
                <p className="num font-semibold text-slate-800">{fmt(item.stokGudang, item)} <span aria-hidden>→</span> <span className="font-extrabold text-blue-700">{fmt(sesudahGudang, item)}</span></p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 sm:pl-3">
              <Store className="size-6 shrink-0 text-emerald-600" aria-hidden />
              <div className="min-w-0">
                <p className="text-xs text-slate-600">Stok Toko</p>
                <p className="num font-semibold text-slate-800">{fmt(item.stokToko, item)} <span aria-hidden>→</span> <span className="font-extrabold text-emerald-700">{fmt(sesudahToko, item)}</span></p>
              </div>
            </div>
          </div>
        </div>

        {ajukan ? <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">Stok belum berubah sampai Admin menyetujui. Admin akan mendapat notifikasi dan Anda diberi tahu hasilnya.</p> : null}
        <ErrorLine text={error} />
        <button type="button" onClick={() => { void closeWithDraft([draft], () => { onClose(); void navigate({ to: "/gudang", search: { tab: "perlu" } }); }); }} className="mt-3 text-xs font-bold text-blue-700 underline-offset-2 hover:underline">
          Lihat semua yang perlu diambil
        </button>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={tutup} className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50">
            <X className="size-4" aria-hidden />Batal
          </button>
          <PrimaryButton type="submit" disabled={busy || melebihi || (qty !== "" && !valid)}>
            <ArrowRightLeft className="size-4" aria-hidden />{busy ? (ajukan ? "Mengirim..." : "Memindahkan...") : ajukan ? "Ajukan ke Admin" : "Pindahkan Sekarang"}
          </PrimaryButton>
        </div>
      </form>
    </Modal>
  );
}

/** Ambil dari gudang untuk baris Product (Daftar Sparepart, Laporan Stok): memetakan Product ke GudangItem. */
export function AmbilProdukDialog({ product, onClose, onDone }: { product: Product; onClose: () => void; onDone: () => void }) {
  return (
    <AmbilDialog
      item={{
        productId: product.id, kode: product.kode, partNumber: product.partNumber, partNumbersAlt: product.partNumbersAlt, nama: product.nama,
        kategori: product.kategori, merek: product.merek, kodePajak: product.kodePajak, satuan: product.satuan, satuanAlt: product.satuanAlt,
        isiSatuanAlt: product.isiSatuanAlt, stokGudang: product.stokGudang ?? 0, stokToko: product.stok, hargaJual: product.hargaJual, hargaJualAlt: product.hargaJualAlt, stokMin: product.stokMin, opnamePada: null, opnameSelisih: null,
      }}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

/** Simpan ke gudang: stok toko berkurang, stok gudang bertambah (kebalikan Ambil). */
export function SetorDialog({ item, onClose, onDone }: { item: GudangItem; onClose: () => void; onDone: () => void }) {
  const draft = useDialogDraft(`gudang:draft:setor:${item.productId}`, { qty: "", unit: defaultUnit(item) as Unit, catatan: "" }, { isEmpty: (f) => f.qty === "" && f.catatan === "" });
  const [qty, setQty] = draft.field("qty");
  const [unit, setUnit] = draft.field("unit");
  const [catatan, setCatatan] = draft.field("catatan");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const base = baseOf(qty, unit, item);
  const melebihi = base != null && base > item.stokToko;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (base == null || base <= 0) return setError("Isi jumlah yang disimpan (lebih dari 0).");
    if (base > item.stokToko) return setError(`Stok toko tidak cukup. Sisa ${fmt(item.stokToko, item)}.`);
    setBusy(true);
    setError("");
    try {
      const res = await gudangSetor({ data: { productId: item.productId, qty: Number(qty), unit, catatan } });
      toast.success("Barang disimpan ke gudang", { description: `${item.nama}: gudang ${fmt(res.stokGudang, item)}, toko ${fmt(res.stokToko, item)}` });
      draft.clear();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memindahkan barang.");
    } finally {
      setBusy(false);
    }
  }

  const tutup = () => void closeWithDraft([draft], onClose);

  return (
    <Modal title="Simpan ke gudang" onClose={tutup}>
      <form onSubmit={(event) => void submit(event)}>
        <DraftBar className="mb-3" restoredAt={draft.restoredAt} savedAt={draft.savedAt} onDiscard={draft.discard} />
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <ItemIdentity item={item} />
          <div className="mt-2 grid grid-cols-2 gap-2 text-center text-xs">
            <div className="rounded-lg bg-slate-100 p-2">
              <p className="text-slate-600">Stok toko</p>
              <p className="text-sm font-extrabold text-slate-900">{fmt(item.stokToko, item)}</p>
            </div>
            <div className="rounded-lg bg-slate-100 p-2">
              <p className="text-slate-600">Stok gudang</p>
              <p className="text-sm font-extrabold text-slate-900">{fmt(item.stokGudang, item)}</p>
            </div>
          </div>
        </div>
        <div className="mt-3 space-y-2">
          <QtyField label="Jumlah disimpan" qty={qty} unit={unit} units={item} onQty={setQty} onUnit={setUnit} invalid={melebihi} />
          {melebihi && base != null ? (
            <BatasStokAlert text={`Jumlah ${fmt(base, item)} melebihi stok toko. Stok toko hanya ${fmt(item.stokToko, item)}.`} onMax={() => { setUnit("base"); setQty(String(item.stokToko)); }} />
          ) : null}
          {base != null && base > 0 && base <= item.stokToko ? (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              Setelah dipindahkan: toko <b>{fmt(item.stokToko - base, item)}</b>, gudang <b>{fmt(item.stokGudang + base, item)}</b>.
            </p>
          ) : null}
          <Field label="Catatan (opsional)">
            <input className={inputClass} maxLength={300} placeholder="Contoh: dari faktur INV-123" value={catatan} onChange={(event) => setCatatan(event.target.value)} />
          </Field>
        </div>
        <ErrorLine text={error} />
        <Actions onClose={tutup} busy={busy} label="Simpan ke gudang" />
      </form>
    </Modal>
  );
}

/** Admin: set stok gudang ke angka yang benar; alasan wajib dan tercatat di riwayat. */
export function SesuaikanDialog({ item, onClose, onDone }: { item: GudangItem; onClose: () => void; onDone: () => void }) {
  const draft = useDialogDraft(`gudang:draft:sesuaikan:${item.productId}`, { qty: "", unit: defaultUnit(item) as Unit, catatan: "" }, { isEmpty: (f) => f.qty === "" && f.catatan === "" });
  const [qty, setQty] = draft.field("qty");
  const [unit, setUnit] = draft.field("unit");
  const [catatan, setCatatan] = draft.field("catatan");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const base = baseOf(qty, unit, item);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (base == null) return setError("Isi stok gudang yang benar (0 atau lebih).");
    if (base === item.stokGudang) return setError("Stok gudang sudah sama dengan angka itu.");
    if (!catatan.trim()) return setError("Alasan penyesuaian wajib diisi.");
    setBusy(true);
    setError("");
    try {
      const res = await gudangSesuaikan({ data: { productId: item.productId, qty: Number(qty), unit, catatan } });
      toast.success("Stok gudang disesuaikan", { description: `${item.nama}: ${fmt(res.stokGudang, item)}` });
      draft.clear();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyesuaikan stok.");
    } finally {
      setBusy(false);
    }
  }

  const tutup = () => void closeWithDraft([draft], onClose);

  return (
    <Modal title="Sesuaikan stok gudang" onClose={tutup}>
      <form onSubmit={(event) => void submit(event)}>
        <DraftBar className="mb-3" restoredAt={draft.restoredAt} savedAt={draft.savedAt} onDiscard={draft.discard} />
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <ItemIdentity item={item} />
          <p className="mt-2 text-xs text-slate-600">
            Stok gudang sekarang <b className="text-slate-900">{fmt(item.stokGudang, item)}</b>
          </p>
        </div>
        <div className="mt-3 space-y-2">
          <QtyField label="Stok gudang yang benar" qty={qty} unit={unit} units={item} onQty={setQty} onUnit={setUnit} />
          <Field label="Alasan (wajib)">
            <input className={inputClass} maxLength={300} placeholder="Contoh: selisih saat hitung ulang" value={catatan} onChange={(event) => setCatatan(event.target.value)} />
          </Field>
        </div>
        <ErrorLine text={error} />
        <Actions onClose={tutup} busy={busy} label="Sesuaikan" />
      </form>
    </Modal>
  );
}

/** Admin: ubah jumlah/catatan entri riwayat. Selisihnya otomatis dikoreksi ke stok. */
export function EditLogDialog({ log, onClose, onDone }: { log: GudangLog; onClose: () => void; onDone: () => void }) {
  const koreksi = log.tipe !== "MASUK" && log.tipe !== "PINDAH" && log.tipe !== "SETOR";
  const alt = hasAltUnit(log.satuanAlt, log.isiSatuanAlt);
  const draft = useDialogDraft(`gudang:draft:editlog:${log.id}`, { qty: String(log.qtyInput), unit: (log.satuanInput === "alt" && alt ? "alt" : "base") as Unit, catatan: log.catatan });
  const [qty, setQty] = draft.field("qty");
  const [unit, setUnit] = draft.field("unit");
  const [catatan, setCatatan] = draft.field("catatan");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const base = baseOf(qty, unit, log);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!koreksi && (base == null || base <= 0)) return setError("Jumlah harus lebih dari 0.");
    setBusy(true);
    setError("");
    try {
      await gudangEdit({ data: { logId: log.id, qty: Number(qty), unit, catatan } });
      toast.success("Catatan diperbarui", { description: log.nama });
      draft.clear();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan perubahan.");
    } finally {
      setBusy(false);
    }
  }

  const tutup = () => void closeWithDraft([draft], onClose);

  return (
    <Modal title="Edit catatan gudang" onClose={tutup}>
      <form onSubmit={(event) => void submit(event)}>
        <DraftBar className="mb-3" restoredAt={draft.restoredAt} savedAt={draft.savedAt} onDiscard={draft.discard} />
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[15px] font-extrabold text-slate-900">{log.nama}</p>
          <p className="mt-0.5 text-xs text-slate-600">
            {log.tipe === "MASUK" ? "Tambah stok gudang" : log.tipe === "PINDAH" ? "Ambil dari gudang ke toko" : log.tipe === "SETOR" ? "Simpan dari toko ke gudang" : log.tipe === "OPNAME" ? "Stok opname, selisih" : "Koreksi stok"}: {fmt(log.jumlah, log)}
          </p>
        </div>
        <div className="mt-3 space-y-2">
          {koreksi ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Jumlah koreksi/opname tidak bisa diubah. Hapus catatan ini lalu buat yang baru (Sesuaikan stok atau Opname).</p>
          ) : (
            <>
              <QtyField label="Jumlah" qty={qty} unit={unit} units={log} onQty={setQty} onUnit={setUnit} />
              <p className="text-xs text-slate-600">Selisih jumlah otomatis dikoreksi ke stok gudang{log.tipe === "PINDAH" || log.tipe === "SETOR" ? " dan stok toko" : ""}.</p>
            </>
          )}
          <Field label="Catatan">
            <input className={inputClass} maxLength={300} value={catatan} onChange={(event) => setCatatan(event.target.value)} />
          </Field>
        </div>
        <ErrorLine text={error} />
        <Actions onClose={tutup} busy={busy} label="Simpan perubahan" />
      </form>
    </Modal>
  );
}
