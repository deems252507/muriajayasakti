# Panduan Backup & Pemulihan Data

Data toko ada di database Neon. Ada tiga lapis pengaman; pakai semuanya.

## Lapis 1 - Restore bawaan Neon (kembali ke waktu tertentu)
Neon Console > project > Backup & Restore (atau Branches > Restore). Pilih waktu sebelum masalah terjadi.
Lama riwayat tergantung paket Neon. Sebelum restore, buat branch dari kondisi sekarang supaya bisa kembali.
Ini satu-satunya cara mengembalikan database persis seperti waktu tertentu (termasuk menghapus data setelahnya).

## Lapis 2 - Backup dari aplikasi (Pengaturan > Backup & Pemulihan Data)
- Unduh backup: isi kata sandi, klik "Unduh Backup Sekarang". Simpan file di Google Drive dan komputer.
- Kebiasaan: setiap akhir hari / minimal seminggu sekali, dan SEBELUM update aplikasi yang menambah migrasi database.
- Database baru / kosong: buka aplikasi, login akun bawaan (admin / admin123), Pengaturan > Pulihkan, pilih file, mode **Timpa**.
  Akun admin ikut dipulihkan dari backup (password kembali seperti saat backup).
- Database masih ada tapi ada data hilang: mode **Gabung** (hanya menambah yang belum ada).
- Pemulihan tidak pernah menghapus data. Aman diulang dengan file yang sama jika terputus di tengah jalan.
- Catatan: password terenkripsi akun (fitur "lihat password") hanya terbaca jika kunci enkripsi aplikasi di Vercel
  (environment variable) sama dengan saat backup. Catat/simpan nilai environment variable Vercel di tempat aman.

## Lapis 3 - Backup harian otomatis (GitHub Actions)
File `.github/workflows/backup-database.yml`. Isi dua secret di GitHub (DATABASE_URL, BACKUP_PASSPHRASE),
lalu jalankan sekali manual lewat tab Actions > "Backup database harian" > Run workflow untuk memastikan berhasil.
Hasil: file `.dump.enc` di Artifacts (90 hari). Unduh sesekali ke komputer/Drive.

Memulihkan dari file ini (komputer dengan postgresql-client dan openssl):

    openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass pass:KATA_SANDI -in mjs-XXXX.dump.enc -out mjs.dump
    pg_restore --no-owner --no-privileges --clean --if-exists -d "DATABASE_URL_BARU" mjs.dump

Gunakan database/branch Neon baru yang kosong, lalu arahkan DATABASE_URL di Vercel ke sana.

## Uji coba (penting, sekali saja)
Buat branch Neon dari database produksi, arahkan aplikasi lokal/preview ke branch itu, lakukan backup lalu pulihkan
ke branch kosong lain. Backup yang belum pernah dites belum bisa dianggap aman.
