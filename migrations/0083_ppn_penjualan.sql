-- PPN pada Faktur Penjualan (Transaksi Manual). Kolom boleh NULL supaya nota lama dan pemulihan nota terhapus tetap jalan.
alter table invoices add column if not exists ppn_mode text;
alter table invoices add column if not exists ppn_persen numeric(6, 2);
alter table invoices add column if not exists ppn_rp bigint;

-- Hitung ulang PPN dan total dari baris nota. Aman dipanggil berkali-kali.
-- PPN 12% dengan DPP Nilai Lain 11/12 (efektif 11%).
create or replace function shop_ppn_nota(p_nomor text) returns bigint
language plpgsql
as $$
declare
  v_inv invoices%rowtype;
  v_base bigint;
  v_tarif numeric;
  v_ppn bigint := 0;
  v_total bigint;
begin
  select * into v_inv from invoices where nomor = p_nomor and source = 'Manual' for update;
  if not found then
    return null;
  end if;
  if coalesce(v_inv.ppn_mode, 'none') not in ('include', 'exclude') then
    return v_inv.total;
  end if;
  select coalesce(sum(harga_satuan * jumlah), 0) into v_base from invoice_lines where invoice_id = v_inv.id and jenis = 'KELUAR';
  v_base := greatest(v_base - coalesce(v_inv.diskon, 0), 0);
  v_tarif := coalesce(v_inv.ppn_persen, 12) * 11 / 12 / 100;
  if v_inv.ppn_mode = 'exclude' then
    v_ppn := round(v_base * v_tarif);
    v_total := v_base + v_ppn;
    -- Laporan Pajak: harga sudah ditambah PPN, DPP = nilai barang, supaya DPP + PPN = total.
    update tax_lines t
    set harga_satuan = round(l.harga_satuan * (1 + v_tarif)),
        dpp = l.harga_satuan * l.jumlah,
        persentase = round(v_tarif * 100, 2),
        nilai_pajak = round(l.harga_satuan * (1 + v_tarif)) * l.jumlah - l.harga_satuan * l.jumlah
    from invoice_lines l
    where t.line_id = l.id and l.invoice_id = v_inv.id;
  else
    v_ppn := round(v_base * v_tarif / (1 + v_tarif));
    v_total := v_base;
  end if;
  update invoices set total = v_total, ppn_rp = v_ppn where id = v_inv.id;
  return v_total;
end;
$$;

do $$
begin
  if to_regprocedure('shop_manual_tanpa_ppn(jsonb)') is null then
    alter function shop_manual(jsonb) rename to shop_manual_tanpa_ppn;
  end if;
  if to_regprocedure('shop_edit_manual_tanpa_ppn(jsonb)') is null then
    alter function shop_edit_manual(jsonb) rename to shop_edit_manual_tanpa_ppn;
  end if;
  if to_regprocedure('shop_edit_manual_bon_tanpa_ppn(jsonb)') is null then
    alter function shop_edit_manual_bon(jsonb) rename to shop_edit_manual_bon_tanpa_ppn;
  end if;
end;
$$;

create or replace function shop_manual(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_mode text := coalesce(p->>'ppnMode', 'none');
  v_result jsonb;
begin
  if v_mode not in ('none', 'include', 'exclude') then
    raise exception 'Pilihan PPN tidak valid';
  end if;
  v_result := shop_manual_tanpa_ppn(p);
  -- Permintaan ulang dengan token yang sama: nota sudah dihitung sebelumnya.
  if v_mode <> 'none' and not coalesce((v_result->>'duplikat')::boolean, false) then
    update invoices set ppn_mode = v_mode, ppn_persen = 12 where nomor = v_result->>'nomor' and source = 'Manual';
    v_result := v_result || jsonb_build_object('total', shop_ppn_nota(v_result->>'nomor'));
  end if;
  return v_result;
end;
$$;

create or replace function shop_edit_manual(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  v_result := shop_edit_manual_tanpa_ppn(p);
  return v_result || jsonb_build_object('total', shop_ppn_nota(p->>'nomor'));
end;
$$;

create or replace function shop_edit_manual_bon(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  v_result := shop_edit_manual_bon_tanpa_ppn(p);
  return v_result || jsonb_build_object('total', shop_ppn_nota(p->>'nomor'));
end;
$$;
