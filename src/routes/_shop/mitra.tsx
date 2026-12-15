import { SearchInput } from "@/components/shop/search-input";
import { askDraft, confirmDialog } from "@/lib/confirm";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { usePersistedState } from "@/lib/persist";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ExpandButton, ExpandGroup } from "@/components/ui/button-7";
import { Field, inputClass, Panel, PrimaryButton } from "@/components/shop/shell";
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
const emptyForm = (tipe: Tipe) => ({ id: null as number | null, nama: "", tipe: tipe as string, telp: "", alamat: "" });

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
  const hasDraft = JSON.stringify(form) !== baseJson && !!(form.nama.trim() || form.telp.trim() || form.alamat.trim());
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
                  <td className="px-2 py-2">{row.telp || "-"}</td>
                  <td className="px-2 py-2">{row.alamat || "-"}</td>
                  {isAdmin ? (
                    <td className="px-2 py-2 text-right whitespace-nowrap">
                      <span className="mr-2 inline-block align-middle"><CommentButton kind="mitra" refId={row.id} label={`${row.tipe}: ${row.nama}`} mark={comments.marks[String(row.id)]} size="h-9 w-9" /></span>
                      <ExpandGroup align="end"><ExpandButton label="Edit" icon={<Pencil />} onClick={() => void openForm(row)} /><ExpandButton variant="danger" label="Hapus" icon={<Trash2 />} onClick={() => remove(row)} /></ExpandGroup>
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
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
          <form className="w-full max-w-md space-y-3 rounded-2xl bg-panel p-4" onSubmit={(e) => {
            e.preventDefault();
            if (!form.nama.trim()) return toast.error("Nama wajib diisi.");
            void savePartner({ data: form }).then(() => { toast.success(form.id ? `${form.tipe} berhasil diubah` : `${form.tipe} berhasil ditambahkan`, { description: form.nama }); setOpen(false); setForm(emptyForm(form.tipe as Tipe)); setTab(form.tipe as Tipe); load(); }).catch((err: Error) => toast.error(err.message));
          }}>
            <h3 className="font-semibold">{form.id ? `Ubah ${form.tipe}` : `Tambah ${form.tipe}`}</h3>
            <Field label="Nama"><input className={inputClass} autoFocus value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} /></Field>
            <Field label="Tipe">
              <select className={inputClass} value={form.tipe} onChange={(e) => setForm({ ...form, tipe: e.target.value })}>
                <option>Pelanggan</option>
                <option>Supplier</option>
              </select>
            </Field>
            <Field label="No. HP"><input className={inputClass} value={form.telp} onChange={(e) => setForm({ ...form, telp: e.target.value })} /></Field>
            <Field label="Alamat"><input className={inputClass} value={form.alamat} onChange={(e) => setForm({ ...form, alamat: e.target.value })} /></Field>
            <div className="flex justify-end gap-2">
              <button type="button" className="h-11 px-3" onClick={() => void closeForm()}>Batal</button>
              <PrimaryButton type="submit">Simpan</PrimaryButton>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
