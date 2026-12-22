-- ID barang pada riwayat, supaya "Lihat barang" di Riwayat Aktivitas tepat sasaran.
-- Tanpa foreign key: riwayat tetap ada walau barangnya dihapus.
alter table audit_log add column if not exists product_id bigint;
