-- Anti nota ganda di Kasir saat jaringan lelet atau putus.
--
-- Masalah: kasir menekan "Proses Bayar", server sudah menyimpan nota dan memotong stok, tetapi balasan
-- tidak sampai karena jaringan putus. Layar menampilkan gagal, keranjang masih ada, kasir menekan lagi,
-- lalu terbentuk dua nota dan stok terpotong dua kali.
--
-- Solusi (pola yang sama dengan request_token di Stok Opname): setiap percobaan simpan membawa token unik.
-- Kalau token itu sudah pernah berhasil, server mengembalikan hasil nota yang SAMA tanpa menyimpan ulang.
--
-- Fungsi shop_checkout versi 0070 tidak disalin ulang. Ia diganti nama menjadi shop_checkout_core (isi
-- tidak berubah), lalu shop_checkout yang baru membungkusnya dengan pengecekan token. Tanpa token
-- (pemanggil lama), perilakunya sama persis seperti sebelumnya.
--
-- Tabel request_tokens sengaja umum (kolom fn) supaya bisa dipakai modul lain (nota manual, retur, bon).

create table if not exists request_tokens (
  fn text not null,
  token text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (fn, token)
);

create index if not exists request_tokens_created_idx on request_tokens (created_at);

do $$
begin
  if to_regprocedure('shop_checkout_core(jsonb)') is null then
    alter function shop_checkout(jsonb) rename to shop_checkout_core;
  end if;
end;
$$;

create or replace function shop_checkout(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_token text := nullif(btrim(coalesce(p->>'token', '')), '');
  v_prev jsonb;
  v_result jsonb;
begin
  if v_token is null then
    return shop_checkout_core(p);
  end if;
  if length(v_token) > 100 then
    raise exception 'Kode permintaan tidak valid';
  end if;

  -- Dua permintaan dengan token sama yang tiba hampir bersamaan: yang kedua menunggu yang pertama selesai,
  -- lalu melihat hasilnya (bukan menyimpan dua kali).
  perform pg_advisory_xact_lock(hashtextextended('shop_checkout:' || v_token, 0));

  select result into v_prev from request_tokens where fn = 'shop_checkout' and token = v_token;
  if found then
    return v_prev || jsonb_build_object('duplikat', true);
  end if;

  v_result := shop_checkout_core(p);
  insert into request_tokens (fn, token, result) values ('shop_checkout', v_token, v_result)
    on conflict (fn, token) do nothing;

  -- Bersih-bersih sesekali: token lebih dari 30 hari tidak mungkin dikirim ulang oleh klik atau jaringan.
  if random() < 0.02 then
    delete from request_tokens where created_at < now() - interval '30 days';
  end if;

  return v_result;
end;
$$;
