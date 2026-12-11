-- Foto latar halaman login (data URL). Kosong = foto bawaan /brand/login.jpg.
alter table shop_profile add column if not exists login_bg text not null default '';
