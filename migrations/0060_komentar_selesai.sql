-- Komentar bisa ditandai "Selesai" (seperti Resolve di Google Sheets): utas komentar tidak dihapus,
-- hanya tidak lagi dihitung/diberi warna sebagai komentar yang masih perlu ditindak. Riwayat isi komentar tetap ada.
-- Hanya MENAMBAH kolom dan tabel. Tidak mengubah komentar yang sudah ada (semuanya tetap "belum selesai").
alter table item_comments add column if not exists resolved_at timestamptz;
alter table item_comments add column if not exists resolved_by text not null default '';
alter table item_comments add column if not exists resolved_name text not null default '';

-- Catatan kapan utas ditandai selesai / dibuka lagi, oleh siapa (supaya riwayatnya lengkap walau berkali-kali).
create table if not exists item_comment_log (
  id bigserial primary key,
  root_id bigint not null references item_comments (id) on delete cascade,
  kind text not null,
  ref text not null,
  action text not null check (action in ('selesai', 'dibuka')),
  by_user text not null default '',
  by_name text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists item_comment_log_ref_idx on item_comment_log (kind, ref, id);
create index if not exists item_comment_log_root_idx on item_comment_log (root_id, id);
