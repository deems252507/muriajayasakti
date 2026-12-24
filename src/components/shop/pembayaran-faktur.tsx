/** Pilihan pembayaran faktur: Cash (lunas) atau Tempo (masuk Bon / Piutang). */
export function PembayaranFaktur({ tempo, onTempo, jatuhTempo, onJatuhTempo, tanggal }: {
  tempo: boolean;
  onTempo: (tempo: boolean) => void;
  jatuhTempo: string;
  onJatuhTempo: (value: string) => void;
  tanggal: string;
}) {
  const tambah = (hari: number) => new Date(Date.parse(`${tanggal}T00:00:00Z`) + hari * 86400000).toISOString().slice(0, 10);
  const tombol = (aktif: boolean) => `h-11 rounded-lg border px-4 text-sm font-bold ${aktif ? "border-blue-700 bg-blue-700 text-white" : "border-line bg-white text-slate-700"}`;
  return (
    <fieldset className="mt-3 rounded-xl border border-line bg-slate-50 p-3 text-sm">
      <legend className="px-1 font-bold">Pembayaran</legend>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" aria-pressed={!tempo} className={tombol(!tempo)} onClick={() => onTempo(false)}>Cash (Lunas)</button>
        <button type="button" aria-pressed={tempo} className={tombol(tempo)} onClick={() => onTempo(true)}>Tempo (Bon)</button>
      </div>
      {tempo ? (
        <div className="mt-3">
          <label className="block">Jatuh tempo
            <input type="date" className="mt-1 h-11 w-full rounded-lg border border-line bg-white px-2" value={jatuhTempo} min={tanggal} onChange={(e) => onJatuhTempo(e.target.value)} />
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            {[7, 14, 30].map((hari) => <button key={hari} type="button" className={tombol(jatuhTempo === tambah(hari))} onClick={() => onJatuhTempo(tambah(hari))}>{hari} hari</button>)}
          </div>
          <p className="mt-2 text-xs text-slate-600">Masuk ke menu Bon / Piutang atas nama pelanggan, dan dilunasi dari sana.</p>
        </div>
      ) : null}
    </fieldset>
  );
}
