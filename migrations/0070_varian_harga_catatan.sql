-- Varian harga per barang (contoh aki: Kosongan / + Air Zuur) dan catatan per baris nota.
-- Varian hanya mengganti harga dan label di baris nota. Stok tetap dipotong dari barang yang sama (1 aki = 1 aki).
-- Harga varian boleh kosong (belum diisi). Satuan Pcs/Dus yang sudah ada tidak berubah.

create table if not exists product_varian (
  id bigserial primary key,
  product_id bigint not null references products(id) on delete cascade,
  nama text not null,
  harga_jual bigint,
  aktif boolean not null default true,
  urut int not null default 0,
  dibuat timestamptz not null default now(),
  unique (product_id, nama)
);
create index if not exists product_varian_product_idx on product_varian (product_id);

alter table invoice_lines add column if not exists varian text not null default '';
alter table invoice_lines add column if not exists catatan text not null default '';

create or replace function shop_checkout(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_shift shifts%rowtype;
  v_item jsonb;
  v_prod products%rowtype;
  v_qty int;
  v_konv int;
  v_dasar int;
  v_harga bigint;
  v_is_alt boolean;
  v_custom text;
  v_subtotal bigint := 0;
  v_diskon bigint;
  v_total bigint;
  v_metode text;
  v_bayar bigint;
  v_kembali bigint := 0;
  v_transfer bigint := 0;
  v_status text;
  v_bank text;
  v_customer text;
  v_inv_id bigint;
  v_nomor text;
  v_drawer bigint;
  v_line_id bigint;
  v_persen numeric;
  v_bruto bigint;
  v_dpp bigint;
  v_pajak bigint;
  v_satuan text;
  v_lines jsonb := '[]'::jsonb;
  v_built jsonb;
  v_kategori text;
  v_varian text;
  v_catatan text;
begin
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'Keranjang kosong';
  end if;

  select * into v_shift from shifts where id = p->>'shiftId' and status = 'AKTIF' for update;
  if not found then
    raise exception 'Shift belum aktif';
  end if;
  if coalesce(p->>'role', '') = 'Kasir' and v_shift.username <> coalesce(p->>'actor', '') then
    raise exception 'Shift ini bukan milik Anda';
  end if;

  v_customer := coalesce(nullif(trim(p->>'customer'), ''), 'Umum');
  v_metode := coalesce(p->>'metode', '');
  v_bank := coalesce(p->>'bank', '');
  v_diskon := greatest(coalesce((p->>'diskon')::bigint, 0), 0);
  v_bayar := greatest(coalesce((p->>'bayarTunai')::bigint, 0), 0);

  if v_metode = 'Bon' and v_customer = 'Umum' then
    raise exception 'Untuk transaksi Bon, wajib pilih nama pelanggan';
  end if;
  if v_metode in ('Transfer', 'Split') and btrim(v_bank) = '' then
    raise exception 'Pilih bank / rekening tujuan';
  end if;

  for v_item in select value from jsonb_array_elements(p->'items')
  loop
    v_qty := coalesce((v_item->>'qty')::int, 0);
    if v_qty <= 0 or v_qty > 100000 then
      raise exception 'Jumlah barang tidak valid';
    end if;
    v_custom := nullif(btrim(coalesce(v_item->>'custom', '')), '');
    if v_custom is not null then
      v_harga := greatest(coalesce((v_item->>'harga')::bigint, 0), 0);
      if v_harga < 0 then
        raise exception 'Harga item tidak boleh negatif';
      end if;
      v_built := jsonb_build_object(
        'productId', null,
        'custom', v_custom,
        'nama', v_custom,
        'qty', v_qty,
        'satuan', 'Item',
        'konv', 1,
        'dasar', v_qty,
        'harga', v_harga,
        'partNumber', 'CUSTOM',
        'merek', 'Jasa',
        'kodePajak', '',
        'kategori', 'Lainnya',
        'alt', '',
        'varian', '',
        'catatan', left(btrim(coalesce(v_item->>'catatan', '')), 200)
      );
      v_subtotal := v_subtotal + v_harga * v_qty;
    else
      select * into v_prod from products where id = (v_item->>'productId')::bigint for update;
      if not found then
        raise exception 'Barang tidak ditemukan';
      end if;
      v_is_alt := coalesce((v_item->>'isAlt')::boolean, false);
      if v_is_alt then
        if v_prod.satuan_alt = '' or v_prod.isi_satuan_alt <= 0 then
          raise exception 'Barang % tidak punya satuan dus', v_prod.nama;
        end if;
        v_konv := v_prod.isi_satuan_alt;
        v_harga := v_prod.harga_jual_alt;
        v_satuan := v_prod.satuan_alt;
      else
        v_konv := 1;
        v_harga := v_prod.harga_jual;
        v_satuan := v_prod.satuan;
      end if;
      if v_item ? 'harga' then
        v_harga := greatest(coalesce((v_item->>'harga')::bigint, 0), 0);
      end if;
      v_dasar := v_qty * v_konv;
      if v_prod.stok < v_dasar then
        raise exception 'Stok % tidak cukup. Diminta % Pcs, tersedia %', v_prod.nama, v_dasar, v_prod.stok;
      end if;
      v_built := jsonb_build_object(
        'productId', v_prod.id,
        'custom', null,
        'nama', v_prod.nama,
        'qty', v_qty,
        'satuan', v_satuan,
        'konv', v_konv,
        'dasar', v_dasar,
        'harga', v_harga,
        'partNumber', v_prod.part_number,
        'merek', v_prod.merek,
        'kodePajak', v_prod.kode_pajak,
        'kategori', v_prod.kategori,
        'alt', v_prod.part_numbers_alt,
        'varian', left(btrim(coalesce(v_item->>'varian', '')), 60),
        'catatan', left(btrim(coalesce(v_item->>'catatan', '')), 200)
      );
      v_subtotal := v_subtotal + v_harga * v_qty;
    end if;
    v_lines := v_lines || jsonb_build_array(v_built);
  end loop;

  v_total := greatest(v_subtotal - v_diskon, 0);

  if v_metode = 'Tunai' then
    if v_bayar < v_total then
      raise exception 'Uang tunai kurang';
    end if;
    v_kembali := v_bayar - v_total;
    v_transfer := 0;
    v_drawer := shift_drawer(v_shift.id);
    if v_kembali > v_drawer then
      raise exception 'Uang kas di laci tidak cukup untuk kembalian';
    end if;
    v_status := 'Lunas';
  elsif v_metode = 'Transfer' then
    v_bayar := 0;
    v_kembali := 0;
    v_transfer := v_total;
    v_status := 'Lunas';
  elsif v_metode = 'Split' then
    if v_bayar <= 0 or v_bayar >= v_total then
      raise exception 'Nominal split tidak valid';
    end if;
    v_kembali := 0;
    v_transfer := v_total - v_bayar;
    v_status := 'Lunas';
  elsif v_metode = 'Bon' then
    v_bayar := 0;
    v_kembali := 0;
    v_transfer := 0;
    v_status := 'Bon';
    v_bank := '';
  else
    raise exception 'Metode bayar tidak dikenal';
  end if;

  loop
    v_nomor := 'INV.' || lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from invoices where nomor = v_nomor);
  end loop;

  insert into invoices (
    nomor, tujuan, keterangan, source, kasir, shift_id, status_bayar, metode_bayar,
    bank_transfer, bayar_tunai, transfer_amount, kembalian, diskon, total
  ) values (
    v_nomor, v_customer,
    case when v_status = 'Bon' then 'Bon (Hutang)' else 'Penjualan Kasir' end,
    'Kasir', v_shift.cashier_name, v_shift.id, v_status, v_metode,
    case when v_metode in ('Transfer', 'Split') then v_bank else '' end,
    v_bayar, v_transfer, v_kembali, v_diskon, v_total
  ) returning id into v_inv_id;

  for v_item in select value from jsonb_array_elements(v_lines)
  loop
    insert into invoice_lines (
      invoice_id, product_id, custom_item, jenis, jumlah, satuan, jumlah_dasar,
      harga_satuan, part_numbers_alt, merek, varian, catatan
    ) values (
      v_inv_id,
      nullif(v_item->>'productId', '')::bigint,
      nullif(v_item->>'custom', ''),
      'KELUAR',
      (v_item->>'qty')::int,
      v_item->>'satuan',
      (v_item->>'dasar')::int,
      (v_item->>'harga')::bigint,
      coalesce(v_item->>'alt', ''),
      coalesce(v_item->>'merek', ''),
      coalesce(v_item->>'varian', ''),
      coalesce(v_item->>'catatan', '')
    ) returning id into v_line_id;

    if nullif(v_item->>'productId', '') is not null then
      update products
      set stok = stok - (v_item->>'dasar')::int
      where id = (v_item->>'productId')::bigint;
    end if;

    v_kategori := coalesce(nullif(v_item->>'kategori', ''), 'Lainnya');
    v_persen := pajak_persen(v_kategori);
    v_bruto := (v_item->>'harga')::bigint * (v_item->>'qty')::int;
    select dpp, nilai into v_dpp, v_pajak from tax_dpp(v_bruto, v_persen);
    insert into tax_lines (
      line_id, nomor, tanggal, part_number, nama, kategori, merek, kode_pajak,
      status_bayar, pelanggan, jumlah, satuan, harga_satuan, dpp, persentase, nilai_pajak
    ) values (
      v_line_id, v_nomor, now(), coalesce(v_item->>'partNumber', ''),
      coalesce(v_item->>'nama', ''), v_kategori, coalesce(v_item->>'merek', ''),
      coalesce(v_item->>'kodePajak', ''), v_status, v_customer,
      (v_item->>'qty')::int, v_item->>'satuan', (v_item->>'harga')::bigint,
      v_dpp, v_persen, v_pajak
    );
  end loop;

  return jsonb_build_object(
    'nomor', v_nomor,
    'total', v_total,
    'subtotal', v_subtotal,
    'diskon', v_diskon,
    'bayarTunai', v_bayar,
    'kembalian', v_kembali,
    'transfer', v_transfer,
    'status', v_status,
    'metode', v_metode,
    'bank', v_bank,
    'customer', v_customer,
    'kasir', v_shift.cashier_name,
    'lines', v_lines
  );
end;
$$;

create or replace function shop_manual(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_item jsonb;
  v_prod products%rowtype;
  v_qty int;
  v_is_alt boolean;
  v_konv int;
  v_dasar int;
  v_satuan text;
  v_jenis text;
  v_inv_id bigint;
  v_nomor text;
  v_line_id bigint;
  v_persen numeric;
  v_dpp bigint;
  v_pajak bigint;
  v_first_tujuan text := '';
  v_harga bigint;
  v_bruto bigint;
  v_total bigint := 0;
  v_custom text;
  v_bon boolean := coalesce(nullif(p->>'bon', '')::boolean, false);
  v_tax_status text;
  v_ket text := '';
begin
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'Nota kosong';
  end if;

  v_tax_status := case when v_bon then 'Bon' else 'Lunas' end;

  loop
    v_nomor := 'MNL.' || lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from invoices where nomor = v_nomor);
  end loop;

  insert into invoices (nomor, tujuan, keterangan, source, kasir, status_bayar, metode_bayar, total)
  values (v_nomor, '', '', 'Manual', coalesce(p->>'kasir', ''), 'Lunas', '-', 0)
  returning id into v_inv_id;

  for v_item in select value from jsonb_array_elements(p->'items')
  loop
    v_qty := coalesce((v_item->>'qty')::int, 0);
    v_jenis := coalesce(v_item->>'jenis', '');
    if v_qty <= 0 or v_jenis not in ('MASUK', 'KELUAR') then
      raise exception 'Baris nota tidak valid';
    end if;
    if v_bon and v_jenis <> 'KELUAR' then
      raise exception 'Bon hanya untuk barang keluar. Pisahkan barang masuk ke nota lain.';
    end if;
    if v_first_tujuan = '' then
      v_first_tujuan := btrim(coalesce(v_item->>'tujuan', ''));
    end if;
    if v_ket = '' then
      v_ket := btrim(coalesce(v_item->>'keterangan', ''));
    end if;

    v_custom := nullif(btrim(coalesce(v_item->>'custom', '')), '');
    if v_custom is not null then
      -- Barang custom: tidak ada di katalog, stok tidak berubah.
      v_satuan := left(coalesce(nullif(btrim(v_item->>'satuan'), ''), 'Item'), 20);
      v_harga := greatest(coalesce(nullif(v_item->>'harga', '')::bigint, 0), 0);
      v_bruto := v_harga * v_qty;
      if v_jenis = 'KELUAR' then v_total := v_total + v_bruto; end if;
      insert into invoice_lines (
        invoice_id, product_id, custom_item, jenis, jumlah, satuan, jumlah_dasar, harga_satuan,
        part_numbers_alt, merek, varian, catatan
      ) values (
        v_inv_id, null, left(v_custom, 200), v_jenis, v_qty, v_satuan, v_qty, v_harga, '', '',
        '', left(btrim(coalesce(v_item->>'catatan', '')), 200)
      ) returning id into v_line_id;
      -- Barang custom tidak punya kode pajak, jadi tidak dicatat ke laporan pajak.
      continue;
    end if;

    select * into v_prod from products where id = (v_item->>'productId')::bigint for update;
    if not found then
      raise exception 'Barang tidak ditemukan';
    end if;
    v_is_alt := coalesce((v_item->>'isAlt')::boolean, false);
    if v_is_alt then
      if v_prod.isi_satuan_alt <= 0 then
        raise exception 'Barang % tidak punya satuan dus', v_prod.nama;
      end if;
      v_konv := v_prod.isi_satuan_alt;
      v_satuan := v_prod.satuan_alt;
    else
      v_konv := 1;
      v_satuan := v_prod.satuan;
    end if;
    v_dasar := v_qty * v_konv;
    v_harga := greatest(coalesce(nullif(v_item->>'harga', '')::bigint, 0), 0);
    v_bruto := v_harga * v_qty;
    if v_jenis = 'KELUAR' then v_total := v_total + v_bruto; end if;
    if v_jenis = 'KELUAR' and v_prod.stok < v_dasar then
      raise exception 'Stok % tidak cukup. Tersedia % %', v_prod.nama, v_prod.stok, v_prod.satuan;
    end if;
    insert into invoice_lines (
      invoice_id, product_id, jenis, jumlah, satuan, jumlah_dasar, harga_satuan,
      part_numbers_alt, merek, varian, catatan
    ) values (
      v_inv_id, v_prod.id, v_jenis, v_qty, v_satuan, v_dasar, v_harga,
      v_prod.part_numbers_alt, v_prod.merek,
      left(btrim(coalesce(v_item->>'varian', '')), 60),
      left(btrim(coalesce(v_item->>'catatan', '')), 200)
    ) returning id into v_line_id;

    update products
    set stok = stok + case when v_jenis = 'MASUK' then v_dasar else -v_dasar end
    where id = v_prod.id;

    if v_jenis = 'KELUAR' then
      v_persen := pajak_persen(v_prod.kategori);
      select dpp, nilai into v_dpp, v_pajak from tax_dpp(v_bruto, v_persen);
      insert into tax_lines (
        line_id, nomor, tanggal, part_number, nama, kategori, merek, kode_pajak,
        status_bayar, pelanggan, jumlah, satuan, harga_satuan, dpp, persentase, nilai_pajak
      ) values (
        v_line_id, v_nomor, coalesce(nullif(p->>'tanggal', '')::timestamptz, now()),
        v_prod.part_number, v_prod.nama, v_prod.kategori, v_prod.merek, v_prod.kode_pajak,
        v_tax_status, coalesce(nullif(btrim(v_item->>'tujuan'), ''), 'Umum'), v_qty, v_satuan, v_harga,
        v_dpp, v_persen, v_pajak
      );
    end if;
  end loop;

  if v_bon then
    if v_first_tujuan = '' or lower(v_first_tujuan) = 'umum' then
      raise exception 'Untuk Bon, wajib isi nama pelanggan';
    end if;
  end if;

  update invoices
  set tujuan = coalesce(nullif(v_first_tujuan, ''), 'Umum'),
      keterangan = case
        when v_bon then 'Bon (Hutang)' || case when v_ket <> '' then ': ' || v_ket else '' end
        else coalesce(nullif(v_ket, ''), 'Transaksi manual')
      end,
      status_bayar = case when v_bon then 'Bon' else 'Lunas' end,
      metode_bayar = case when v_bon then 'Bon' else '-' end,
      total = v_total,
      tanggal = coalesce(nullif(p->>'tanggal', '')::timestamptz, now())
  where id = v_inv_id;

  return jsonb_build_object('nomor', v_nomor, 'bon', v_bon, 'total', v_total);
end;
$$;
