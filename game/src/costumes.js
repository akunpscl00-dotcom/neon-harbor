// Kostum: permanent outfits for the low-poly body, shared by the game and the online server.
// berlian = price in the Kostum shop (DRAFT, owner decides). berlian: null = not for sale, only from
// events / promo / GM gifts (`from` says where). Colours keep the city's neon style.
//
// look fields (all optional): shirt, pants, skin, hair, cap, helmet (full head shell), visor (glowing
// band on the face), mask (lower face), jacket (open coat over the torso), glow (neon stripes on
// arms + legs), belt, cape, horns, crown, beard, scarf, backpack, halo.

export const COSTUMES = [
  // ---- shop
  { id: 'neon_ronin', name: 'Neon Ronin', desc: 'Jaket samurai hitam, garis neon pink, topeng', berlian: 250,
    look: { shirt: '#14101f', pants: '#1c1530', hair: '#0b0b0b', jacket: '#2a1440', glow: '#ff2fd0', mask: '#120c1c', belt: '#ff2fd0', scarf: '#ff2fd0' } },
  { id: 'cyber_polisi', name: 'Cyber Polisi', desc: 'Seragam biru, helm visor neon', berlian: 200,
    look: { shirt: '#123a7a', pants: '#0d1d3d', helmet: '#0e1b38', visor: '#38e1ff', glow: '#38e1ff', belt: '#f0f4ff' } },
  { id: 'bajak_laut', name: 'Bajak Laut Pelabuhan', desc: 'Mantel merah, topi kapten, jenggot', berlian: 180,
    look: { shirt: '#f1e3c6', pants: '#2b1d14', jacket: '#8c1c1c', cap: '#1a1410', beard: '#3a2412', belt: '#d4a62a' } },
  { id: 'jaket_kulit', name: 'Jaket Kulit Malam', desc: 'Jaket kulit, kacamata neon kuning', berlian: 120,
    look: { shirt: '#e8e8e8', pants: '#1f2a44', hair: '#151515', jacket: '#1a1a1a', visor: '#ffd23f' } },
  { id: 'astronot', name: 'Astronot Neon', desc: 'Baju angkasa putih, helm kaca, ransel', berlian: 320,
    look: { shirt: '#f2f5fa', pants: '#dfe5ee', helmet: '#f7f9fc', visor: '#4af2ff', glow: '#ff8a1f', backpack: '#c9d2df' } },
  { id: 'ninja_bayangan', name: 'Ninja Bayangan', desc: 'Serba hitam, topeng, mata merah menyala', berlian: 220,
    look: { shirt: '#0c0c10', pants: '#0c0c10', helmet: '#0f0f14', visor: '#ff2b2b', scarf: '#2b0000', belt: '#3a0d0d' } },
  { id: 'raja_jalanan', name: 'Raja Jalanan', desc: 'Setelan emas, mahkota, jubah merah', berlian: 400,
    look: { shirt: '#d9a520', pants: '#3a2a08', hair: '#111111', jacket: '#f2c641', cape: '#9a0f1f', crown: '#ffd23f', glow: '#fff1a8' } },
  { id: 'iblis_neon', name: 'Iblis Neon', desc: 'Merah gelap, tanduk menyala', berlian: 280,
    look: { shirt: '#3a0610', pants: '#1a0206', hair: '#120005', horns: '#ff3355', glow: '#ff3355', visor: '#ff8800' } },
  // ---- promo top up pertama
  { id: 'starter_neon', name: 'Starter Neon', desc: 'Hadiah top up pertama Rp50.000', berlian: null, from: 'Promo top up pertama Rp50.000',
    look: { shirt: '#1b2b4a', pants: '#121a2c', hair: '#141414', glow: '#3fe0d0', belt: '#3fe0d0' } },
  { id: 'starter_elite', name: 'Starter Neon Elite', desc: 'Hadiah top up pertama Rp100.000', berlian: null, from: 'Promo top up pertama Rp100.000',
    look: { shirt: '#18142e', pants: '#100c20', hair: '#141414', jacket: '#2b2250', glow: '#ffd23f', belt: '#ffd23f', visor: '#3fe0d0', scarf: '#ffd23f' } },
  // ---- event
  { id: 'juara_mingguan', name: 'Juara Mingguan', desc: 'Juara 1 peringkat mingguan', berlian: null, from: 'Juara 1 Peringkat Mingguan',
    look: { shirt: '#f7f3e3', pants: '#1a1a2e', hair: '#111111', jacket: '#c9a227', cape: '#1d3fa8', crown: '#ffe066', glow: '#ffe066', belt: '#ffe066' } },
  { id: 'login_setia', name: 'Login Setia', desc: 'Hadiah Kumpul Login hari ke-7', berlian: null, from: 'Event Kumpul Login hari ke-7',
    look: { shirt: '#0f3b2e', pants: '#0a2018', hair: '#101010', jacket: '#145c45', glow: '#5dffb0', halo: '#5dffb0' } },
  { id: 'pemburu_harta', name: 'Pemburu Harta', desc: 'Hadiah pemenang Event Berburu', berlian: null, from: 'Kalahkan Bos Pelabuhan di Event Berburu',
    look: { shirt: '#6b5530', pants: '#3a2d18', cap: '#4a3a1e', jacket: '#4d3b1f', scarf: '#d4a62a', backpack: '#5a4526', belt: '#d4a62a' } },
  { id: 'santa_neon', name: 'Santa Neon', desc: 'Event Natal 2026', berlian: null, from: 'Event Natal (20-31 Des)',
    look: { shirt: '#c8102e', pants: '#8e0a1f', cap: '#c8102e', beard: '#f4f4f4', belt: '#111111', glow: '#ffffff' } },
  { id: 'kembang_api', name: 'Kembang Api Tahun Baru', desc: 'Event Tahun Baru 2027', berlian: null, from: 'Event Tahun Baru (31 Des-1 Jan)',
    look: { shirt: '#1a0f3a', pants: '#120a26', hair: '#111111', jacket: '#2c1a63', glow: '#ff9f1c', crown: '#ff4fd8', scarf: '#2ff3ff' } },
];

export const findCostume = (id) => COSTUMES.find((c) => c.id === id) || null;
export const SHOP_COSTUMES = COSTUMES.filter((c) => c.berlian !== null);
