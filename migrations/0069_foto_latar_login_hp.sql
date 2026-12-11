-- Foto latar login untuk HP (tegak). login_bg yang sudah ada dipakai untuk laptop (mendatar).
-- Kosong = HP memakai foto laptop (atau foto bawaan bila foto laptop juga kosong).
alter table shop_profile add column if not exists login_bg_hp text not null default '';
