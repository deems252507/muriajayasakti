-- Data pajak pelanggan/supplier, dan salinan data pelanggan yang disimpan di faktur penjualan.
-- Kolom partners sengaja boleh null supaya pulihkan data terhapus yang lama tetap jalan.
alter table partners add column if not exists npwp text;
alter table partners add column if not exists nama_npwp text;
alter table partners add column if not exists alamat_npwp text;
alter table invoices add column if not exists pembeli jsonb;

create or replace function shop_isi_pembeli() returns trigger
language plpgsql
as $$
declare
  v_kunci text := lower(btrim(coalesce(new.tujuan, '')));
  v_data jsonb;
begin
  if new.ppn_mode is null then
    new.pembeli := null;
    return new;
  end if;
  select jsonb_strip_nulls(jsonb_build_object(
      'kunci', v_kunci, 'alamat', nullif(btrim(alamat), ''), 'telp', nullif(btrim(telp), ''),
      'npwp', nullif(btrim(npwp), ''), 'namaNpwp', nullif(btrim(nama_npwp), ''), 'alamatNpwp', nullif(btrim(alamat_npwp), '')))
    into v_data
  from partners where tipe = 'Pelanggan' and lower(btrim(nama)) = v_kunci order by id limit 1;
  v_data := coalesce(v_data, jsonb_build_object('kunci', v_kunci));
  -- Pelanggan sama: isian yang sudah tersimpan dipertahankan, hanya yang kosong yang dilengkapi.
  if new.pembeli->>'kunci' = v_kunci then
    new.pembeli := v_data || new.pembeli;
  else
    new.pembeli := v_data;
  end if;
  return new;
end;
$$;

drop trigger if exists invoices_isi_pembeli on invoices;
create trigger invoices_isi_pembeli before insert or update of tujuan, ppn_mode on invoices
for each row execute function shop_isi_pembeli();
