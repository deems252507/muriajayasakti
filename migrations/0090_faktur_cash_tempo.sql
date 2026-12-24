-- Faktur penjualan bisa dipindah Cash <-> Tempo (Bon) dari form Ubah / Jadikan Faktur.
-- Tempo yang sudah dilunasi tetap dikunci (kas pelunasan sudah tercatat).
do $$
begin
  if to_regprocedure('shop_simpan_faktur_tanpa_tempo(jsonb)') is null then
    alter function shop_simpan_faktur(jsonb) rename to shop_simpan_faktur_tanpa_tempo;
  end if;
end;
$$;

create or replace function shop_simpan_faktur(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_inv invoices%rowtype;
  v_bon boolean := (p->>'bon')::boolean;
  v_ket text := btrim(regexp_replace(coalesce(p->>'keterangan', ''), '^Bon \((Hutang|Lunas)\):?', ''));
begin
  select * into v_inv from invoices where nomor = p->>'nomor' and source = 'Manual' for update;
  if found and v_bon is not null then
    if v_inv.metode_bayar = 'Bon' and v_inv.status_bayar <> 'Bon' then
      raise exception 'Tempo ini sudah dilunasi, faktur tidak bisa diubah';
    end if;
    if v_bon and v_inv.status_bayar <> 'Bon' then
      update invoices set status_bayar = 'Bon', metode_bayar = 'Bon' where id = v_inv.id;
      p := p || jsonb_build_object('keterangan', 'Bon (Hutang)' || case when v_ket <> '' then ': ' || v_ket else '' end);
    elsif not v_bon and v_inv.status_bayar = 'Bon' then
      update invoices set status_bayar = 'Lunas', metode_bayar = '-' where id = v_inv.id;
      p := p || jsonb_build_object('keterangan', v_ket, 'jatuhTempo', '');
    end if;
    update tax_lines x set status_bayar = case when v_bon then 'Bon' else 'Lunas' end
    from invoice_lines l where x.line_id = l.id and l.invoice_id = v_inv.id;
  end if;
  return shop_simpan_faktur_tanpa_tempo(p);
end;
$$;
