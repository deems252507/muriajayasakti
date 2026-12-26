import { SearchInput } from "@/components/shop/search-input";
import { askDraft, confirmDialog } from "@/lib/confirm";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { usePersistedState } from "@/lib/persist";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { BingkaiKaki, BingkaiKepala } from "@/components/shop/bingkai";
import { inputClass, Panel, PrimaryButton } from "@/components/shop/shell";
import { CommentButton, useCommentFinder, useComments } from "@/components/shop/comment-ui";
import { deletePartner, listPartners, savePartner } from "@/lib/shop/api";
import { PageBar, usePaged } from "@/components/shop/page-bar";
import type { Partner } from "@/lib/shop/types";

export const Route = createFileRoute("/_shop/mitra")({
  // ?tab=Supplier&q=NAMA: dibuka dari Riwayat Harga, langsung menyaring ke pemasok itu.
  validateSearch: (search: Record<string, unknown>): { q?: string; tab?: "Pelanggan" | "Supplier" } => ({
    q: typeof search.q === "string" && search.q.trim() ? search.q.trim() : undefined,
    tab: search.tab === "Supplier" || search.tab === "Pelanggan" ? search.tab : undefined,
  }),
  component: MitraPage,
});

type Tipe = "Pelanggan" | "Supplier";
const emptyForm = (tipe: Tipe) => ({ id: null as number | null, nama: "", tipe: tipe as string, telp: "", alamat: "", npwp: "", namaNpwp: "", alamatNpwp: "" });

function MitraPage() {
  const me = Route.useRouteContext().me;
  const isAdmin = me.role === "Admin";
  const [rows, setRows] = useState<Partner[]>([]);
  const [tab, setTab] = usePersistedState<Tipe>("mitra:tab", "Pelanggan");
  const [q, setQ] = usePersistedState("mitra:q", "");
  const [form, setForm] = usePersistedState("mitra:form:data", emptyForm("Pelanggan"));
  const [open, setOpen] = usePersistedState("mitra:form:open", false);
  // Draf: form yang ditutup tanpa Simpan tetap diingat; tombol Tambah/Edit tidak menimpanya diam-diam.
  const [baseJson, setBaseJson] = usePersistedState("mitra:form:base", JSON.stringify(emptyForm("Pelanggan")));
  const hasDraft = JSON.stringify(form) !== baseJson && !!(form.nama.trim() || form.telp.trim() || form.alamat.trim() || (form.npwp ?? "").trim() || (form.namaNpwp ?? "").trim() || (form.alamatNpwp ?? "").trim());
  const perubahan = (() => {
    let base: typeof form | null = null;
    try { base = JSON.parse(baseJson) as typeof form; } catch { /* abaikan */ }
    if (!base) return [] as Array<{ label: string; from: string; to: string }>;
    const b = base;
    return ([["nama", "Nama"], ["tipe", "Tipe"], ["telp", "No. HP"], ["alamat", "Alamat"]] as const)
      .filter(([k]) => String(b[k] ?? "").trim() !== String(form[k] ?? "").trim())
      .map(([k, label]) => ({ label, from: String(b[k] ?? "").trim() || "(kosong)", to: String(form[k] ?? "").trim() || "(kosong)" }));
  })();
  function buangDraf() { setOpen(false); setForm(emptyForm(tab)); setBaseJson(JSON.stringify(emptyForm(tab))); toast.success("Draf dibuang"); }
  async function closeForm() {
    if (hasDraft) {
      const aksi = await askDraft("Data mitra ini belum disimpan.");
      if (!aksi) return;
      if (aksi === "buang") return buangDraf();
    }
    setOpen(false);
  }
  async function openForm(next: typeof form) {
    if (hasDraft) {
      if ((form.id ?? null) === (next.id ?? null)) { setOpen(true); toast.info("Melanjutkan draf yang belum disimpan"); return; }
      if (!(await confirmDialog("Ada draf data mitra yang belum disimpan. Lanjutkan akan menimpa draf tersebut.", { title: "Timpa draf?", confirmText: "Ya, timpa draf", danger: true }))) return;
    }
    setBaseJson(JSON.stringify(next)); setForm(next); setOpen(true);
  }
  const { q: qParam, tab: tabParam } = Route.useSearch();
  useEffect(() => { if (qParam) { if (tabParam) setTab(tabParam); setQ(qParam); } }, [qParam, tabParam, setTab, setQ]);

  function load() { void listPartners().then(setRows).catch((err: Error) => toast.error(err.message)); }
  useEffect(() => { load(); }, []);

  const count = useMemo(() => ({
    Pelanggan: rows.filter((row) => row.tipe === "Pelanggan").length,
    Supplier: rows.filter((row) => row.tipe === "Supplier").length,
  }), [rows]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows
      .filter((row) => row.tipe === tab)
      .filter((row) => !needle || `${row.nama} ${row.telp} ${row.alamat}`.toLowerCase().includes(needle))
      .sort((a, b) => a.nama.localeCompare(b.nama, "id"));
  }, [rows, tab, q]);
  const paged = usePaged(shown, 15, [tab, q]);

  async function remove(row: Partner) {
    if (!(await confirmDialog(`Hapus ${row.tipe.toLowerCase()} "${row.nama}"?`, { title: "Hapus data mitra?", danger: true }))) return;
    void deletePartner({ data: { id: row.id } })
      .then(() => { toast.success(`${row.tipe} berhasil dihapus`, { description: row.nama }); load(); })
      .catch((err: Error) => toast.error(err.message));
  }

  const tabs: Tipe[] = ["Pelanggan", "Supplier"];

  const comments = useComments("mitra", shown.map((r) => r.id));
  useCommentFinder("mitra", (t) => {
    const row = rows.find((r) => String(r.id) === t.ref);
    if (row) setTab(row.tipe);
    setQ("");
  });

  return (
    <div className="space-y-4">
      {isAdmin && hasDraft && !open ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-bold">Draf belum disimpan: {form.id ? "Ubah" : "Tambah"} {form.tipe.toLowerCase()} {form.nama ? `"${form.nama}"` : "(tanpa nama)"}</p>
          <ul className="mt-1.5 grid gap-0.5 text-xs">{perubahan.map((c) => (<li key={c.label}><b>{c.label}:</b> {c.from} → <b>{c.to}</b></li>))}</ul>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setOpen(true)} className="h-8 rounded-lg bg-amber-500 px-3 text-xs font-bold text-amber-950 hover:bg-amber-400">Lanjutkan</button>
            <button type="button" onClick={async () => { if (await confirmDialog("Perubahan yang belum disimpan akan dibuang.", { title: "Buang draf?", confirmText: "Ya, buang", danger: true })) buangDraf(); }} className="h-8 rounded-lg border border-amber-400 bg-white px-3 text-xs font-bold text-amber-900 hover:bg-amber-100">Buang draf</button>
          </div>
        </div>
      ) : null}
      <Panel>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="sr-only font-extrabold">Pelanggan & Supplier</h2>
            <p className="mt-0.5 text-xs text-muted">Pelanggan dipakai di Kasir dan Bon. Supplier dipakai di Barang Masuk Pemasok.</p>
          </div>
          {isAdmin ? (
            <ExpandGroup align="end" className="self-start"><ExpandButton size="md" variant="primary" label={`Tambah ${tab}`} icon={<Plus />} onClick={() => void openForm(emptyForm(tab))} /></ExpandGroup>
          ) : null}
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {tabs.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => { setTab(item); setQ(""); }}
                className={`h-10 rounded-lg px-4 text-sm font-semibold transition ${tab === item ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
              >
                {item}
                <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] ${tab === item ? "bg-blue-100 text-blue-700" : "bg-slate-200 text-slate-600"}`}>{count[item]}</span>
              </button>
            ))}
          </div>
          <SearchInput onClear={() => { setQ(""); }} wrapClassName="sm:max-w-xs"
            className={`${inputClass}`}
            placeholder={`Cari ${tab.toLowerCase()} (nama, HP, alamat)`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-[11px] tracking-wide text-muted uppercase">
              <tr>
                <th className="w-12 px-3 py-2">No</th>
                <th className="px-2 py-2">Nama {tab}</th>
                <th className="px-2 py-2">No. HP</th>
                <th className="px-2 py-2">Alamat</th>
                {isAdmin ? <th className="px-2 py-2 text-right">Aksi</th> : null}
              </tr>
            </thead>
            <tbody>
              {paged.slice.map((row, index) => (
                <tr key={row.id} {...comments.row(row.id, `${row.tipe}: ${row.nama}`)} className="border-t border-line hover:bg-slate-50">
                  <td className="px-3 py-2 text-muted">{paged.offset + index + 1}</td>
                  <td className="px-2 py-2 font-medium">{row.nama}</td>
                  <td className="px-2 py-2">{row.telp || <span className="text-xs font-semibold text-amber-700">belum diisi</span>}</td>
                  <td className="px-2 py-2">{row.alamat || <span className="text-xs font-semibold text-amber-700">belum diisi</span>}</td>
                  {isAdmin ? (
                    <td className="px-2 py-2 text-right whitespace-nowrap">
                      <span className="mr-2 inline-block align-middle"><CommentButton kind="mitra" refId={row.id} label={`${row.tipe}: ${row.nama}`} mark={comments.marks[String(row.id)]} size="h-9 w-9" /></span>
                      <ExpandGroup align="end"><ExpandButton label="Edit" icon={<Pencil />} onClick={() => void openForm({ ...row, npwp: row.npwp ?? "", namaNpwp: row.namaNpwp ?? "", alamatNpwp: row.alamatNpwp ?? "" })} /><ExpandButton variant="danger" label="Hapus" icon={<Trash2 />} onClick={() => remove(row)} /></ExpandGroup>
                    </td>
                  ) : null}
                </tr>
              ))}
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 5 : 4} className="px-3 py-8 text-center text-sm text-muted">
                    {q.trim() ? `Tidak ada ${tab.toLowerCase()} yang cocok dengan "${q}".` : `Belum ada data ${tab.toLowerCase()}.`}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {shown.length > 0 ? <PageBar page={paged.page} total={paged.total} perPage={paged.perPage} unit={tab === "Supplier" ? "supplier" : "pelanggan"} onPage={paged.setPage} /> : null}
      </Panel>

      {open && isAdmin ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-3">
          <form className="flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl" onSubmit={(e) => {
            e.preventDefault();
            if (!form.nama.trim()) return toast.error("Nama wajib diisi.");
            void savePartner({ data: form }).then(() => { toast.success(form.id ? `${form.tipe} berhasil diubah` : `${form.tipe} berhasil ditambahkan`, { description: form.nama }); setOpen(false); setForm(emptyForm(form.tipe as Tipe)); setTab(form.tipe as Tipe); load(); }).catch((err: Error) => toast.error(err.message));
          }}>
            <BingkaiKepala judul={form.id ? `Ubah ${form.tipe}` : `Tambah ${form.tipe}`} onClose={() => void closeForm()} />
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Tipe">
                {(["Pelanggan", "Supplier"] as const).map((t) => (
                  <button key={t} type="button" aria-pressed={form.tipe === t} onClick={() => setForm({ ...form, tipe: t })} className={`h-11 rounded-lg border-2 text-sm font-bold ${form.tipe === t ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white text-slate-700"}`}>{t}</button>
                ))}
              </div>
              <fieldset className="rounded-xl border border-slate-300 p-3">
                <legend className="px-1 text-sm font-extrabold text-[#0b2a66]">Data utama</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-bold text-slate-800">Nama <span className="text-red-600">*</span>
                    <input className={`${inputClass} mt-1 h-12 text-base font-normal`} placeholder="Contoh: HJ. Hendro" autoFocus value={form.nama ?? ""} onChange={(e) => setForm({ ...form, nama: e.target.value })} />
                  </label>
                  <label className="block text-sm font-bold text-slate-800">No. HP
                    <input className={`${inputClass} mt-1 h-12 text-base font-normal`} placeholder="Contoh: 0812 3456 7890" inputMode="tel" value={form.telp ?? ""} onChange={(e) => setForm({ ...form, telp: e.target.value })} />
                  </label>
                  <label className="block text-sm font-bold text-slate-800 sm:col-span-2">Alamat
                    <input className={`${inputClass} mt-1 h-12 text-base font-normal`} placeholder="Jalan, kelurahan, kota" value={form.alamat ?? ""} onChange={(e) => setForm({ ...form, alamat: e.target.value })} />
                  </label>
                </div>
              </fieldset>
              <fieldset className="rounded-xl border border-slate-300 p-3">
                <legend className="px-1 text-sm font-extrabold text-[#0b2a66]">Data pajak <span className="font-normal text-slate-600">(boleh dikosongkan)</span></legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-bold text-slate-800">NPWP / NIK
                    <input className={`${inputClass} mt-1 h-12 text-base font-normal`} placeholder="16 digit" inputMode="numeric" value={form.npwp ?? ""} onChange={(e) => setForm({ ...form, npwp: e.target.value })} />
                  </label>
                  <label className="block text-sm font-bold text-slate-800">Nama sesuai NPWP
                    <input className={`${inputClass} mt-1 h-12 text-base font-normal`} placeholder="Nama di kartu NPWP" value={form.namaNpwp ?? ""} onChange={(e) => setForm({ ...form, namaNpwp: e.target.value })} />
                  </label>
                  <label className="block text-sm font-bold text-slate-800 sm:col-span-2">Alamat sesuai NPWP
                    <input className={`${inputClass} mt-1 h-12 text-base font-normal`} placeholder="Alamat di kartu NPWP" value={form.alamatNpwp ?? ""} onChange={(e) => setForm({ ...form, alamatNpwp: e.target.value })} />
                  </label>
                </div>
              </fieldset>
            </div>
            <BingkaiKaki ramping>
              <span className="flex-1" />
              <button type="button" className="inline-flex h-11 items-center rounded-lg border border-blue-200 bg-blue-100 px-5 text-sm font-bold text-[#0b2a66]" onClick={() => void closeForm()}>Batal</button>
              <PrimaryButton type="submit">Simpan</PrimaryButton>
            </BingkaiKaki>
          </form>
        </div>
      ) : null}
    </div>
  );
}
