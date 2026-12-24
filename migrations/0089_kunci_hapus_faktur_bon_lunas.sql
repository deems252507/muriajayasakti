-- Faktur Bon yang sudah dilunasi tidak boleh dilepas kalau total notanya akan berubah,
-- karena kas "Pelunasan Bon" sudah tercatat dengan angka faktur. Error membatalkan seluruh proses.
do $$
begin
  if to_regprocedure('shop_lepas_faktur_inti(text)') is null then
    alter function shop_lepas_faktur(text) rename to shop_lepas_faktur_inti;
  end if;
end;
$$;

create or replace function shop_lepas_faktur(p_nomor text) returns void
language plpgsql
as $$
declare
  v_lama bigint;
  v_baru bigint;
begin
  select total into v_lama from invoices where nomor = p_nomor and source = 'Manual' for update;
  perform shop_lepas_faktur_inti(p_nomor);
  select total into v_baru from invoices where nomor = p_nomor and source = 'Manual';
  if v_baru is distinct from v_lama
     and exists (select 1 from cash_moves where keterangan = 'Pelunasan Bon: ' || p_nomor) then
    raise exception 'Faktur % tidak bisa dihapus: Bon sudah dilunasi Rp %, sedangkan total nota akan menjadi Rp %', p_nomor, v_lama, v_baru;
  end if;
end;
$$;
