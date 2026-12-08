import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Panel, PrimaryButton, inputClass } from "@/components/shop/shell";
import { getPpnSetting, savePpnSetting } from "@/lib/shop/api";
import { defaultPpnSetting, ketikDesimal, parseDesimal, tampilDesimal, type PpnMode } from "@/lib/shop/nota";

/** Pengaturan PPN pembelian. Hanya Admin 1 yang boleh mengubah (server juga menolak akun lain). */
export function PpnPanel({ canEdit }: { canEdit: boolean }) {
  const [persen, setPersen] = useState(tampilDesimal(defaultPpnSetting.persen));
  const [mode, setMode] = useState<PpnMode>(defaultPpnSetting.mode);
  const [dpp11, setDpp11] = useState(defaultPpnSetting.dpp11);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getPpnSetting().then((s) => { setPersen(tampilDesimal(s.persen)); setMode(s.mode); setDpp11(s.dpp11); }).catch(() => undefined);
  }, []);

  const angka = parseDesimal(persen);
  const efektif = angka * (dpp11 ? 11 / 12 : 1);

  function simpan() {
    if (angka > 100) { toast.error("Persen PPN tidak boleh lebih dari 100."); return; }
    setBusy(true);
    void savePpnSetting({ data: { persen: angka, mode, dpp11 } })
      .then((s) => toast.success("Pengaturan PPN pembelian disimpan", { description: `${tampilDesimal(s.persen) || "0"}% · nota baru memakai pengaturan ini. Nota lama tidak berubah.` }))
      .catch((err: Error) => toast.error(err.message))
      .finally(() => setBusy(false));
  }

  return (
    <Panel>
      <h2 className="font-extrabold">PPN Pembelian</h2>
      <p className="text-xs text-muted">Dipakai di form Barang Masuk Pemasok. Tiap nota tetap bisa memilih tanpa PPN, sudah termasuk, atau ditambahkan. Mengubah persen hanya berlaku untuk nota baru.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-semibold">Persen PPN
          <span className="flex items-center gap-1">
            <input className={`${inputClass} num !w-28 text-center`} inputMode="decimal" disabled={!canEdit} value={persen} onFocus={(e) => e.target.select()} onChange={(e) => setPersen(ketikDesimal(e.target.value, 2))} />
            <span className="font-semibold">%</span>
          </span>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Pilihan awal nota baru
          <select className={inputClass} disabled={!canEdit} value={mode} onChange={(e) => setMode(e.target.value as PpnMode)}>
            <option value="include">Sudah termasuk di harga (seperti Accurate)</option>
            <option value="exclude">Ditambahkan di atas harga</option>
            <option value="none">Tanpa PPN</option>
          </select>
        </label>
      </div>
      <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4" disabled={!canEdit} checked={dpp11} onChange={(e) => setDpp11(e.target.checked)} />
        <span>
          <b>Pakai DPP nilai lain 11/12</b> (seperti Accurate: &quot;PPN 12% [DPP 11/12]&quot;)
          <span className="block text-xs text-muted">Tarif efektif {tampilDesimal(Math.round(efektif * 100) / 100) || "0"}%. Matikan kalau pemasok menagih PPN penuh dari harga.</span>
        </span>
      </label>
      {canEdit ? <div className="mt-3 flex justify-end"><PrimaryButton type="button" disabled={busy} onClick={simpan}>{busy ? "Menyimpan..." : "Simpan PPN"}</PrimaryButton></div> : <p className="mt-3 text-xs text-muted">Hanya Admin 1 yang dapat mengubah pengaturan ini.</p>}
    </Panel>
  );
}
