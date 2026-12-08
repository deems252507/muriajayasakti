import { Check, Clock, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useDialogDraft } from "@/components/shop/draft-ui";
import { ItemIdentity } from "@/components/shop/gudang-dialogs";
import { gudangReqBatal, gudangReqList, gudangReqSetujui, gudangReqTolak } from "@/lib/shop/api";
import { when } from "@/lib/shop/format";

type ReqData = Awaited<ReturnType<typeof gudangReqList>>;
type Req = ReqData["menunggu"][number];

const STATUS_LABEL: Record<Req["status"], { text: string; cls: string }> = {
  menunggu: { text: "Menunggu", cls: "bg-amber-100 text-amber-800" },
  disetujui: { text: "Disetujui", cls: "bg-emerald-100 text-emerald-800" },
  ditolak: { text: "Ditolak", cls: "bg-red-100 text-red-700" },
  dibatalkan: { text: "Dibatalkan", cls: "bg-slate-200 text-slate-700" },
};

function Kartu({ req, admin, onChanged }: { req: Req; admin: boolean; onChanged: () => void }) {
  const bisaBatal = !admin && req.milikSaya;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tolak, setTolak] = useState(false);
  // Alasan menolak ikut tersimpan sebagai draf, supaya tidak hilang kalau halaman tertutup di tengah mengetik.
  const draft = useDialogDraft(`gudang:draft:tolak:${req.id}`, { alasan: "" });
  const [alasan, setAlasan] = draft.field("alasan");
  const menunggu = req.status === "menunggu";
  const bisaSebagian = req.gudangKurang && req.stokGudang > 0;

  async function run(job: () => Promise<unknown>, pesan: string) {
    setBusy(true);
    setError("");
    try {
      await job();
      draft.clear();
      toast.success(pesan);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memproses permintaan.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex items-start justify-between gap-2">
        <ItemIdentity item={req} />
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${STATUS_LABEL[req.status].cls}`}>{STATUS_LABEL[req.status].text}</span>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-lg bg-slate-50 p-2"><p className="text-slate-600">Diminta</p><p className="num font-extrabold text-slate-900">{req.jumlahLabel}</p></div>
        <div className="rounded-lg bg-blue-50 p-2"><p className="text-slate-600">Stok gudang</p><p className="num font-extrabold text-blue-700">{req.stokGudangLabel}</p></div>
        <div className="rounded-lg bg-emerald-50 p-2"><p className="text-slate-600">Stok toko</p><p className="num font-extrabold text-emerald-700">{req.stokTokoLabel}</p></div>
      </div>
      <p className="mt-2 text-xs text-slate-600">
        Diajukan <b className="text-slate-800">{req.dimintaNama}</b> · {when(req.dimintaPada)}
        {req.diprosesNama ? <> · {req.status === "disetujui" ? "Disetujui" : req.status === "ditolak" ? "Ditolak" : "Dibatalkan"} {req.diprosesNama} · {when(req.diprosesPada)}</> : null}
      </p>
      {req.catatan ? <p className="mt-1 text-xs text-slate-700">Catatan: {req.catatan}</p> : null}
      {req.alasanTolak ? <p className="mt-1 text-xs font-semibold text-red-700">Alasan ditolak: {req.alasanTolak}</p> : null}
      {menunggu && req.gudangKurang ? (
        <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
          Stok gudang sekarang kurang dari jumlah yang diminta, jadi belum bisa disetujui penuh.{bisaSebagian ? " Anda bisa menyetujui sebagian sesuai sisa gudang." : ""}
        </p>
      ) : null}
      {error ? <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p> : null}

      {menunggu && (admin || bisaBatal) ? (
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {admin ? (
            <>
              {tolak ? (
                <div className="flex w-full flex-col gap-2 sm:flex-row">
                  <input className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-sm" maxLength={300} placeholder="Alasan menolak (opsional)" value={alasan} onChange={(e) => setAlasan(e.target.value)} />
                  <button type="button" disabled={busy} onClick={() => void run(() => gudangReqTolak({ data: { id: req.id, alasan } }), "Permintaan ditolak")} className="h-10 rounded-lg bg-red-600 px-4 text-sm font-bold text-white disabled:opacity-50">Tolak</button>
                  <button type="button" onClick={() => setTolak(false)} className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700">Kembali</button>
                </div>
              ) : (
                <>
                  <button type="button" disabled={busy} onClick={() => setTolak(true)} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-red-300 bg-white px-4 text-sm font-bold text-red-700 disabled:opacity-50"><X className="size-4" aria-hidden />Tolak</button>
                  {req.gudangKurang ? (
                    bisaSebagian ? (
                      <button type="button" disabled={busy} onClick={() => void run(() => gudangReqSetujui({ data: { id: req.id, jumlah: req.stokGudang } }), "Disetujui sebagian dan stok dipindahkan")} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-bold text-white disabled:opacity-50"><Check className="size-4" aria-hidden />Setujui {req.stokGudangLabel} (sisa gudang)</button>
                    ) : null
                  ) : (
                    <button type="button" disabled={busy} onClick={() => void run(() => gudangReqSetujui({ data: { id: req.id } }), "Disetujui dan stok dipindahkan")} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-bold text-white disabled:opacity-50"><Check className="size-4" aria-hidden />Setujui &amp; Pindahkan</button>
                  )}
                </>
              )}
            </>
          ) : (
            <button type="button" disabled={busy} onClick={() => void run(() => gudangReqBatal({ data: { id: req.id } }), "Permintaan dibatalkan")} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 disabled:opacity-50"><X className="size-4" aria-hidden />Batalkan</button>
          )}
        </div>
      ) : null}
    </article>
  );
}

/** Tab Persetujuan: Admin menyetujui/menolak permintaan pindah Gudang -> Toko; staf berizin melihat dan membatalkan permintaannya. */
export function PersetujuanTab({ onChanged }: { onChanged?: () => void }) {
  const [data, setData] = useState<ReqData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  const load = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    void gudangReqList()
      .then((res) => { if (alive) { setData(res); setError(""); } })
      .catch((err: Error) => alive && setError(err.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [tick]);

  const changed = () => { load(); onChanged?.(); window.dispatchEvent(new Event("mjs-gudang-changed")); };

  return (
    <div className="space-y-3">
      {error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p> : null}
      {loading && !data ? <p className="p-4 text-sm text-slate-600">Memuat...</p> : null}
      {data ? (
        <>
          <p className="text-xs text-slate-600">
            {data.admin ? "Permintaan pindah stok dari staf. Stok baru berpindah setelah Anda menyetujui." : "Permintaan pindah stok Gudang ke Toko. Stok baru berpindah setelah Admin menyetujui."}
          </p>
          <section className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900"><Clock className="size-4 text-amber-600" aria-hidden />Menunggu ({data.menunggu.length})</h3>
            {data.menunggu.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600">Tidak ada permintaan yang menunggu.</p> : null}
            {data.menunggu.map((r) => <Kartu key={r.id} req={r} admin={data.admin} onChanged={changed} />)}
          </section>
          {data.selesai.length > 0 ? (
            <section className="space-y-2">
              <h3 className="text-sm font-extrabold text-slate-900">Terakhir diproses</h3>
              {data.selesai.map((r) => <Kartu key={r.id} req={r} admin={data.admin} onChanged={changed} />)}
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
