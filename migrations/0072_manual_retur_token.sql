-- Anti nota ganda untuk Barang Masuk/Nota Manual dan Retur/Tukar saat jaringan lelet atau putus.
-- Pola sama dengan 0071 (shop_checkout): fungsi lama diganti nama menjadi *_core, lalu pembungkus baru
-- memeriksa token di tabel request_tokens. Tanpa token, perilaku sama persis seperti sebelumnya.

do $$
begin
  if to_regprocedure('shop_manual_core(jsonb)') is null then
    alter function shop_manual(jsonb) rename to shop_manual_core;
  end if;
  if to_regprocedure('shop_retur_core(jsonb)') is null then
    alter function shop_retur(jsonb) rename to shop_retur_core;
  end if;
end;
$$;

create or replace function shop_manual(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_token text := nullif(btrim(coalesce(p->>'token', '')), '');
  v_prev jsonb;
  v_result jsonb;
begin
  if v_token is null then
    return shop_manual_core(p);
  end if;
  if length(v_token) > 100 then
    raise exception 'Kode permintaan tidak valid';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('shop_manual:' || v_token, 0));
  select result into v_prev from request_tokens where fn = 'shop_manual' and token = v_token;
  if found then
    return v_prev || jsonb_build_object('duplikat', true);
  end if;
  v_result := shop_manual_core(p);
  insert into request_tokens (fn, token, result) values ('shop_manual', v_token, v_result)
    on conflict (fn, token) do nothing;
  return v_result;
end;
$$;

create or replace function shop_retur(p jsonb) returns jsonb
language plpgsql
as $$
declare
  v_token text := nullif(btrim(coalesce(p->>'token', '')), '');
  v_prev jsonb;
  v_result jsonb;
begin
  if v_token is null then
    return shop_retur_core(p);
  end if;
  if length(v_token) > 100 then
    raise exception 'Kode permintaan tidak valid';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('shop_retur:' || v_token, 0));
  select result into v_prev from request_tokens where fn = 'shop_retur' and token = v_token;
  if found then
    return v_prev || jsonb_build_object('duplikat', true);
  end if;
  v_result := shop_retur_core(p);
  insert into request_tokens (fn, token, result) values ('shop_retur', v_token, v_result)
    on conflict (fn, token) do nothing;
  return v_result;
end;
$$;
