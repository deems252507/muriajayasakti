-- Nama "Diterima oleh" dan "Hormat Kami" disimpan bersama faktur, jadi cetak ulang tetap ada namanya.
alter table invoices add column if not exists ttd_penerima text;
alter table invoices add column if not exists ttd_hormat text;

create or replace function shop_manual(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_mode text := p->>'ppnMode';
  v_result jsonb;
begin
  if v_mode is not null and v_mode not in ('none', 'include', 'exclude') then
    raise exception 'Pilihan PPN tidak valid';
  end if;
  v_result := shop_manual_tanpa_ppn(p);
  if v_mode is not null and not coalesce((v_result->>'duplikat')::boolean, false) then
    update invoices
    set ppn_mode = v_mode, ppn_persen = 12,
        diskon = greatest(coalesce((p->>'diskon')::bigint, 0), 0),
        jatuh_tempo = nullif(p->>'jatuhTempo', '')::date,
        ttd_penerima = left(btrim(coalesce(p->>'penerima', '')), 100),
        ttd_hormat = left(btrim(coalesce(p->>'hormat', '')), 100)
    where nomor = v_result->>'nomor' and source = 'Manual';
    v_result := v_result || jsonb_build_object('total', shop_ppn_nota(v_result->>'nomor'));
  end if;
  return v_result;
end;
$$;

