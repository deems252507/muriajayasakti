import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { confirmDialog } from "@/lib/confirm";
import { Panel, PrimaryButton, inputClass } from "@/components/shop/shell";
import { getBackupStatus } from "@/lib/shop/api";
import {
  NeedPassphraseError,
  downloadBlob,
  isEncrypted,
  readBackupFile,
  runExport,
  runRestore,
  summarizeBackup,
  type BackupFile,
  type BackupSummary,
  type RestoreReport,
} from "@/lib/shop/backup-client";

type Status = Awaited<ReturnType<typeof getBackupStatus>>;

const fmtBytes = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const fmtTime = (iso: string) => new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
function daysAgo(iso: string | null) {
  if (!iso) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

export function BackupPanel({ createdBy }: { createdBy: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [includeChat, setIncludeChat] = useState(false);
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState<"" | "export" | "read" | "restore">("");
  const [progress, setProgress] = useState({ text: "", pct: 0 });

  const fileBytes = useRef<File | null>(null);
  const [fileName, setFileName] = useState("");
  const [needPass, setNeedPass] = useState(false);
  const [filePass, setFilePass] = useState("");
  const [parsed, setParsed] = useState<BackupFile | null>(null);
  const [summary, setSummary] = useState<BackupSummary | null>(null);
  const [mode, setMode] = useState<"gabung" | "timpa">("gabung");
  const [typed, setTyped] = useState("");
  const [report, setReport] = useState<RestoreReport | null>(null);

  const loadStatus = () => { void getBackupStatus().then(setStatus).catch(() => {}); };
  useEffect(loadStatus, []);

  const age = daysAgo(status?.lastExportAt ?? null);
  const stale = status ? age === null || age >= 7 : false;

  async function doExport() {
    if (pass && pass !== pass2) { toast.error("Kata sandi dan konfirmasinya tidak sama."); return; }
    if (!pass) {
      const ok = await confirmDialog("File backup tanpa kata sandi berisi semua data toko, termasuk password akun (sudah di-hash) dan harga beli. Siapa pun yang memegang file ini bisa membacanya. Lanjutkan tanpa kata sandi?", { title: "Backup tanpa kata sandi?" });
      if (!ok) return;
    }
    setBusy("export");
    setProgress({ text: "Memulai...", pct: 0 });
    try {
      const res = await runExport({ includeChat, passphrase: pass, createdBy, onProgress: (text, pct) => setProgress({ text, pct }) });
      downloadBlob(res.blob, res.filename);
      toast.success("Backup selesai diunduh", { description: `${res.rows.toLocaleString("id-ID")} baris dari ${res.tables} tabel (${fmtBytes(res.bytes)}). Simpan file ini di tempat lain, bukan hanya di HP ini.` });
      loadStatus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Backup gagal");
    } finally {
      setBusy("");
    }
  }

  async function openFile(file: File, passphrase: string) {
    setBusy("read");
    setReport(null);
    try {
      const data = await readBackupFile(file, passphrase);
      setParsed(data);
      setSummary(await summarizeBackup(data));
      setNeedPass(false);
    } catch (err) {
      setParsed(null);
      setSummary(null);
      if (err instanceof NeedPassphraseError) setNeedPass(true);
      else toast.error(err instanceof Error ? err.message : "File tidak bisa dibaca");
    } finally {
      setBusy("");
    }
  }

  async function onPick(file: File | undefined) {
    if (!file) return;
    fileBytes.current = file;
    setFileName(file.name);
    setParsed(null);
    setSummary(null);
    setReport(null);
    setTyped("");
    const head = new Uint8Array(await file.slice(0, 6).arrayBuffer());
    if (isEncrypted(head) && !filePass) { setNeedPass(true); return; }
    await openFile(file, filePass);
  }

  async function doRestore() {
    if (!parsed || !summary) return;
    if (mode === "timpa") {
      if (typed.trim().toUpperCase() !== "PULIHKAN") { toast.error("Ketik PULIHKAN untuk melanjutkan."); return; }
      const ok = await confirmDialog("Data yang sekarang akan ditimpa dengan isi backup untuk baris yang sama (stok, harga, status nota, akun). Sebelum mulai, aplikasi mengunduh backup kondisi saat ini sebagai cadangan. Lanjutkan?", { title: "Timpa data dengan backup?", danger: true });
      if (!ok) return;
      setBusy("restore");
      try {
        setProgress({ text: "Mengunduh cadangan kondisi saat ini...", pct: 0 });
        const cur = await runExport({ includeChat: Boolean(parsed.includeChat), passphrase: "", createdBy, log: false, onProgress: (text, pct) => setProgress({ text: `Cadangan: ${text}`, pct: Math.round(pct / 4) }) });
        downloadBlob(cur.blob, cur.filename.replace("backup-mjs-", "SEBELUM-PULIHKAN-"));
      } catch (err) {
        setBusy("");
        toast.error(`Cadangan sebelum pulihkan gagal, pemulihan dibatalkan: ${err instanceof Error ? err.message : ""}`);
        return;
      }
    } else {
      const ok = await confirmDialog("Hanya data yang belum ada yang akan ditambahkan. Data yang sudah ada tidak diubah dan tidak ada yang dihapus. Lanjutkan?", { title: "Gabungkan backup?" });
      if (!ok) return;
      setBusy("restore");
    }
    try {
      const res = await runRestore(parsed, mode, (text, pct) => setProgress({ text, pct }));
      setReport(res);
      toast.success("Pemulihan selesai", { description: `${res.applied.toLocaleString("id-ID")} baris diproses, ${res.skipped.toLocaleString("id-ID")} dilewati.` });
      loadStatus();
    } catch (err) {
      toast.error(`${err instanceof Error ? err.message : "Pemulihan gagal"}. Aman diulang: jalankan lagi dengan file yang sama.`);
    } finally {
      setBusy("");
    }
  }

  return (
    <Panel id="backup">
      <h2 className="font-extrabold">Backup &amp; Pemulihan Data</h2>
      <p className="text-xs text-muted">Salinan semua data (barang, stok, transaksi, riwayat, bon, retur, kas, pemasok, akun, dan lainnya) dalam satu file. Simpan di Google Drive atau komputer, bukan hanya di HP.</p>

      <div className={`mt-3 rounded-xl border px-3 py-2 text-sm ${!status ? "border-line text-muted" : stale ? "border-amber-300 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>
        {!status ? "Memuat status backup..." : status.lastExportAt ? (
          <>Backup terakhir: <b>{fmtTime(status.lastExportAt)}</b> ({age === 0 ? "hari ini" : `${age} hari lalu`}).{stale ? " Sudah lama, sebaiknya backup sekarang." : ""}</>
        ) : "Belum pernah backup dari aplikasi. Lakukan backup pertama sekarang."}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-line p-3">
          <h3 className="text-sm font-extrabold">1. Unduh backup</h3>
          <div className="mt-2 space-y-2">
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={includeChat} onChange={(e) => setIncludeChat(e.target.checked)} />Sertakan chat dan lampirannya (file jadi lebih besar)</label>
            <input className={inputClass} type={showPass ? "text" : "password"} autoComplete="new-password" placeholder="Kata sandi backup (disarankan)" value={pass} onChange={(e) => setPass(e.target.value)} />
            <input className={inputClass} type={showPass ? "text" : "password"} autoComplete="new-password" placeholder="Ulangi kata sandi" value={pass2} onChange={(e) => setPass2(e.target.value)} disabled={!pass} />
            <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={showPass} onChange={(e) => setShowPass(e.target.checked)} />Tampilkan kata sandi</label>
            <p className="text-[11px] text-amber-800">Catat kata sandinya di tempat aman. Kalau lupa, file backup tidak bisa dibuka oleh siapa pun, termasuk saya.</p>
            <PrimaryButton type="button" disabled={busy !== ""} onClick={() => void doExport()}>{busy === "export" ? "Mengunduh..." : "Unduh Backup Sekarang"}</PrimaryButton>
          </div>
        </div>

        <div className="rounded-xl border border-line p-3">
          <h3 className="text-sm font-extrabold">2. Pulihkan dari file backup</h3>
          <div className="mt-2 space-y-2">
            <input className="block w-full text-xs" type="file" accept=".mjsbackup,.json,application/json,application/octet-stream" disabled={busy !== ""} onChange={(e) => { void onPick(e.target.files?.[0]); e.target.value = ""; }} />
            {fileName ? <p className="truncate text-xs text-muted">{fileName}</p> : null}
            {needPass ? (
              <div className="flex gap-2">
                <input className={inputClass} type="password" placeholder="Kata sandi file ini" value={filePass} onChange={(e) => setFilePass(e.target.value)} />
                <PrimaryButton type="button" disabled={!filePass || busy !== ""} onClick={() => fileBytes.current && void openFile(fileBytes.current, filePass)}>Buka</PrimaryButton>
              </div>
            ) : null}
            {summary ? (
              <div className="space-y-2 text-xs">
                <p>Backup dibuat <b>{fmtTime(summary.createdAt)}</b> oleh {summary.createdBy || "-"}: <b>{summary.rows.toLocaleString("id-ID")}</b> baris dari {summary.tables.filter((t) => t.count).length} tabel.</p>
                {summary.newerThanApp.length ? <p className="rounded-lg bg-amber-50 p-2 text-amber-900">Backup ini dibuat oleh versi aplikasi yang lebih baru ({summary.newerThanApp.length} pembaruan database belum ada di sini). Perbarui aplikasi dulu agar semua kolom ikut terpulihkan.</p> : null}
                {summary.unknownTables.length ? <p className="rounded-lg bg-amber-50 p-2 text-amber-900">Tabel berikut tidak ada di aplikasi ini dan dilewati: {summary.unknownTables.join(", ")}.</p> : null}
                <label className="flex items-start gap-2"><input type="radio" name="mode" checked={mode === "gabung"} onChange={() => setMode("gabung")} /><span><b>Gabung (aman)</b>: hanya menambah data yang belum ada. Tidak mengubah atau menghapus apa pun.</span></label>
                <label className="flex items-start gap-2"><input type="radio" name="mode" checked={mode === "timpa"} onChange={() => setMode("timpa")} /><span><b>Timpa</b>: data yang sama dikembalikan ke isi backup. Pakai ini untuk database baru/kosong (akun admin ikut dipulihkan) atau mengembalikan stok dan harga. Data yang dibuat setelah backup tidak dihapus.</span></label>
                {mode === "timpa" ? <input className={inputClass} placeholder="Ketik PULIHKAN untuk melanjutkan" value={typed} onChange={(e) => setTyped(e.target.value)} /> : null}
                <PrimaryButton type="button" disabled={busy !== ""} onClick={() => void doRestore()}>{busy === "restore" ? "Memulihkan..." : mode === "timpa" ? "Timpa dengan Backup" : "Gabungkan Backup"}</PrimaryButton>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {busy ? (
        <div className="mt-3">
          <div className="h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${progress.pct}%` }} /></div>
          <p className="mt-1 text-xs text-muted">{progress.text} ({progress.pct}%). Jangan tutup halaman ini.</p>
        </div>
      ) : null}

      {report ? (
        <div className="mt-3 rounded-xl border border-line p-3 text-xs">
          <p className="font-bold">Hasil pemulihan: {report.applied.toLocaleString("id-ID")} baris diproses, {report.skipped.toLocaleString("id-ID")} dilewati, {report.tables} tabel.</p>
          {report.notes.map((n) => <p key={n} className="text-muted">{n}</p>)}
          {report.errors.length ? <><p className="mt-1 font-bold text-red-700">Sebagian baris gagal:</p>{report.errors.map((e) => <p key={e} className="text-red-700">{e}</p>)}</> : <p className="text-emerald-700">Tidak ada error.</p>}
          <p className="mt-1 text-muted">Muat ulang halaman agar tampilan memakai data terbaru.</p>
        </div>
      ) : null}

      {status?.recent.length ? (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer font-bold">Riwayat backup &amp; pemulihan</summary>
          <ul className="mt-2 space-y-1">
            {status.recent.map((r) => (
              <li key={r.id} className="text-muted">{fmtTime(r.ts)} · {r.kind === "export" ? "Backup" : "Pemulihan"} · {r.name} · {r.rows.toLocaleString("id-ID")} baris{r.kind === "export" ? ` · ${fmtBytes(r.bytes)}${r.encrypted ? " · terenkripsi" : ""}` : ""}{r.note ? ` · ${r.note}` : ""}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </Panel>
  );
}
