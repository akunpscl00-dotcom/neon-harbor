// Info Pembaruan (patch bulletin): newest first. The game shows it once per new version after login
// (and any time from the title screen). Add a new entry on top for every update.
export const BULLETIN = [
  {
    version: '1.3.0',
    date: '2026-12-04',
    title: 'Update Kerja, PvP, Geng, Garasi & Peringkat',
    changes: [
      'Kerjaan baru buat cari Koin: Pelayan Resto, Valet Parkir Hotel (jangan sampai mobil tamu lecet!), Sopir Taksi, Sopir Ambulans (sirine nyala, bawa pasien ke rumah sakit sebelum waktu habis) dan Ojek. Tekan K atau datangi tanda di peta.',
      'Rampok Bank: bobol brankas 40 detik, langsung bintang 3, kabur sejauh 260 m. Hadiah besar, jeda 30 menit per pemain.',
      'Perang Geng: tiap hari 20.00 WIB (Sabtu & Minggu juga 15.00), rebut zona di taman. Anggota geng pemenang dapat Koin.',
      'PvP sekarang aktif. Zona aman (tanpa damage): tempat muncul, rumah sakit, di rumahmu, dan saat hitung mundur maintenance. Pemain baru (< 30 menit main) dilindungi.',
      'Kalahkan pemain lain: dia menjatuhkan 10% Koin yang dibawa (Berlian & barang tidak pernah hilang). Tidak ada hadiah untuk korban yang sama dalam 10 menit, teman, atau anggota geng sendiri. GM tidak bisa dirampok.',
      'Preman NPC memberi sedikit Koin.',
      'Misi Harian: 3 misi tiap hari (reset 00.00 WIB), misalnya selesaikan kerjaan, antar pasien ambulans, kabur dari polisi.',
      'Peringkat Mingguan (Senin–Minggu WIB): Terkaya, Misi Terbanyak, Pemburu Bos dan Perang Geng. Top 10 ditampilkan, juara 1–3 dapat Koin (juara 1 juga kostum Juara Mingguan). Tidak pernah dihitung dari top up.',
      'Garasi & Modif: cat, velg, neon kolong dan mesin level 1–3. Cat biasa, velg dan mesin pakai Koin; cat spesial & neon pakai Berlian. Pemain lain lihat modifmu.',
      'Teman & Geng (tekan G): kirim permintaan teman, lihat siapa online, gabung room teman. Bikin geng (nama, tag, maks 20 anggota) atau gabung geng. Chat geng: ketik /g di depan pesan.',
      'Tombol Lapor untuk pemain yang kasar atau curang. Chat kasar otomatis disensor (***), spam dibatasi. GM bisa bisukan, kick dan blokir akun.',
      'Anti-curang: Koin, Berlian, barang dan peluru dicek server. Gerak terlalu cepat / teleport, damage dan tembakan tidak wajar dicatat untuk GM.',
      'Peta kecil sekarang berputar mengikuti arah kamu (panah putih selalu ke atas), ada tanda N (utara), dan pemain lain tampil sebagai panah kecil (teman hijau, geng biru). Peta besar tetap utara di atas.',
      'Obrolan NPC & cerita sekarang pakai Bahasa Indonesia (Nico, Tante Ines, Dex dan lainnya), termasuk tujuan misi, menu, kontrol dan pesan di layar. Mau balik ke bahasa asli? Pilih Bahasa: Indonesia / English di menu awal atau Pengaturan.',
      'Tidak ada gacha atau kotak acak berbayar.',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-04',
    title: 'Update Event, Kostum & Toko 2 Mata Uang',
    changes: [
      'Event baru: Kumpul Login 7 Hari (hari ke-7 dapat kostum Login Setia), Berburu Harta & Bos tiap beberapa jam, dan Natal & Tahun Baru (20 Des – 1 Jan, salju, hiasan kota, kembang api 31 Des).',
      'Event diumumkan H-5 di panel Event sebagai "Segera hadir" dengan hitung mundur.',
      'Kostum: 8 kostum keren di Toko Berlian + kostum event yang tidak dijual. Kelihatan pemain lain saat Main Online.',
      'Toko 2 mata uang: uang game sekarang bernama Koin. Koin buat Pisau, Pistol, peluru, makanan, rumah dan mobil. Berlian buat senjata lain, skin senjata, kostum dan roket Basoka.',
      'Senjata baru dari yang paling lemah: Pukulan, Pisau, Pistol, Uzi, AK47, Shotgun & Sniper (pakai teropong), Granat, Basoka.',
      'Skin senjata Neon, Kamo, Emas dan Naga, kelihatan pemain lain.',
      'Makanan penambah darah: Es Teh, Pentol, Bakso, Nasi Goreng.',
      'Mobil bisa dibeli pakai Koin dan dipanggil kapan saja dari tab Rumah & Mobil.',
      'Promo top up pertama: Rp16.000 dapat NEWBIE + UZI + 5%, Rp50.000 dapat NEWBIE + kostum Starter Neon + AK47 + 5%, Rp100.000 ke atas dapat ELITE + kostum Starter Neon Elite + AK47 + 15%.',
      'Bonus top up biasa: s/d Rp50.000 +2%, Rp50.001–99.999 +3%, Rp100.000–500.000 +5%, di atas Rp500.000 +10%. Paket baru Rp16.000, Rp75.000 dan Rp1.000.000.',
      'Polisi lebih santai: lebih sedikit polisi, baru menembak dari bintang 3, mobil polisi lebih pelan, tembakan lebih jarang dan meleset, dan bintang lebih cepat hilang kalau kamu kabur.',
      'Maintenance: sebelum update, server memberi peringatan hitung mundur. Main offline tetap bisa.',
    ],
  },
];
export const BULLETIN_VERSION = BULLETIN[0].version;
