-- Komentar: pengingat cek ulang, catatan hasil saat selesai, dan Sampah 7 hari (bisa dipulihkan).
-- Hanya MENAMBAH kolom dan tabel. Komentar yang sudah ada tidak berubah.

-- Pengingat "cek lagi" per utas (komentar utama). Kosong = tanpa pengingat.
alter table item_comments add column if not exists remind_at timestamptz;

-- Catatan hasil yang ditulis admin saat menandai selesai (contoh: "Sudah dicek, stok 5").
alter table item_comments add column if not exists resolved_note text not null default '';
alter table item_comment_log add column if not exists note text not null default '';

-- Sampah komentar: sebelum komentar dihapus, salinannya (utas + balasan + tag + catatan selesai) disimpan di sini.
-- Dipulihkan dari menu Kotak Komentar > Sampah. Otomatis dibuang permanen setelah 7 hari.
create table if not exists item_comment_trash (
  id bigserial primary key,
  kind text not null,
  ref text not null,
  label text not null default '',
  author_name text not null default '',
  preview text not null default '',
  n int not null default 1,
  resolved boolean not null default false,
  snapshot jsonb not null,
  deleted_by text not null default '',
  deleted_name text not null default '',
  deleted_at timestamptz not null default now()
);
create index if not exists item_comment_trash_at_idx on item_comment_trash (deleted_at desc);
