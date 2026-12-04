// Bahasa (display language) for story, NPC dialogue and the leftover English UI. A per-device display
// preference saved in localStorage, NOT game state. Default: Indonesia. English keeps the original lines.
// Lines are keyed by their English source text (the line id), so the story data stays untouched.

const KEY = 'nh_lang';
export const LANGS = { id: 'Indonesia', en: 'English' };

let lang = 'id';
try { const s = localStorage.getItem(KEY); if (s === 'en' || s === 'id') lang = s; } catch { /* private mode */ }

export const getLang = () => lang;
export function setLang(l) {
  lang = l === 'en' ? 'en' : 'id';
  try { localStorage.setItem(KEY, lang); } catch { /* */ }
  document.documentElement.lang = lang;
  applyStatic();
}
export const toggleLang = () => setLang(lang === 'id' ? 'en' : 'id');
/** Inline pick for template strings: tr('English', 'Indonesia'). */
export const tr = (en, id) => (lang === 'en' ? en : id);

// Apostrophes and quotes are normalised before lookup, so keys use plain ' and ".
const norm = (s) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');

const ID = {
  // ---- story: Homecoming ----
  'Homecoming': 'Pulang Kampung',
  'Nico came home to Port Halcyon. Aunt Ines told him Odile Ferro has bought the harbour board and wants the diner\'s block.': 'Nico pulang ke Port Halcyon. Tante Ines cerita kalau Odile Ferro udah beli dewan pelabuhan dan sekarang ngincer blok warungnya.',
  'Three years away and Port Halcyon still smells like sunscreen and diesel.': 'Tiga tahun pergi, Port Halcyon masih aja bau sunscreen sama solar.',
  'Aunt Ines said to come straight to the diner. I need wheels.': 'Tante Ines nyuruh langsung ke warung. Aku butuh kendaraan nih.',
  'Get a car: walk up to one and press F.': 'Cari mobil: samperin satu terus tekan F.',
  'Drive to the Seagrass Diner in Coral Flats.': 'Nyetir ke Seagrass Diner di Coral Flats.',
  'Nico! Look at you, skinny as a pier post.': 'Nico! Ya ampun, kurus banget kayak tiang dermaga.',
  'Odile Ferro bought the harbour board. Now she wants my block.': 'Odile Ferro udah beli dewan pelabuhan. Sekarang dia ngincer blok punyaku.',
  'Dex Okafor still runs the Old Port. He has work, and you need money.': 'Dex Okafor masih megang Old Port. Dia punya kerjaan, kamu butuh duit.',
  // ---- Paper Route ----
  'Paper Route': 'Antar Paket',
  'A rush delivery for Dex: Ferro\'s own paperwork, dropped at Sundial Tower. Dex paid in cash and a P9 Pocket.': 'Kiriman kilat buat Dex: berkasnya Ferro sendiri, diantar ke Sundial Tower. Dex bayar tunai plus pistol P9 Pocket.',
  'Nico Vale, back from the dead. Still drive like rent\'s due?': 'Nico Vale, bangkit dari kubur. Masih nyetir kayak dikejar tagihan kos?',
  'Parcel on the quay for a client in Sundial Tower. Late and they don\'t pay.': 'Ada paket di dermaga buat klien di Sundial Tower. Telat dikit, nggak dibayar.',
  'Pick up the parcel on the quay.': 'Ambil paket di dermaga.',
  'Deliver the parcel to the Sundial Tower lobby.': 'Antar paketnya ke lobi Sundial Tower.',
  'Clean. Client says it was Ferro\'s paperwork. That woman has enemies everywhere.': 'Mulus. Kata klien, itu berkasnya Ferro. Musuh tuh cewek ada di mana-mana.',
  // ---- Tide Breakers ----
  'Tide Breakers': 'Pemecah Ombak',
  'Nico broke up the Tidecutters\' yard. Their manifest lists the Seagrass Diner as "cleared for demolition".': 'Nico ngobrak-abrik markas Tidecutters. Di manifest mereka, Seagrass Diner ditulis "siap digusur".',
  'The Tidecutters move Ferro\'s crates through a yard by the docks.': 'Tidecutters mindahin peti-peti Ferro lewat gudang deket dermaga.',
  'Take the P9. Clear them out and bring me their manifest.': 'Bawa P9-nya. Sikat mereka semua, terus bawain manifestnya ke aku.',
  'Head to the Tidecutter yard in the Old Port.': 'Meluncur ke markas Tidecutter di Old Port.',
  'Take out the Tidecutters.': 'Habisin anak-anak Tidecutters.',
  'Grab the manifest.': 'Ambil manifestnya.',
  'Ferro Maritime, shipment seven... it lists the diner as cleared for demolition.': 'Ferro Maritime, kiriman ketujuh... warungnya ditulis siap digusur.',
  // ---- Heatwave ----
  'Heatwave': 'Gelombang Panas',
  'Nico stole Commissioner Ferro\'s Sabre GT from her own garage, shook off half the police force and gave it to Dex.': 'Nico nyolong Sabre GT punya Komisaris Ferro dari garasinya sendiri, lolos dari separuh polisi kota, terus ngasih mobilnya ke Dex.',
  'A man came by with a contract today. I told him where to put it.': 'Tadi ada orang dateng nyodorin kontrak. Langsung aku suruh gulung terus bawa pulang.',
  'Ferro keeps a Sabre GT at her garage. Let\'s see how she likes losing something.': 'Ferro nyimpen Sabre GT di garasinya. Coba kita lihat gimana rasanya dia kehilangan sesuatu.',
  'Steal Ferro\'s Sabre GT from the Ferro Maritime garage.': 'Curi Sabre GT punya Ferro dari garasi Ferro Maritime.',
  'Lose the police. Stay out of their sight.': 'Kabur dari polisi. Jangan sampai kelihatan.',
  'Deliver the Sabre to Dex in the Old Port.': 'Antar Sabre-nya ke Dex di Old Port.',
  'You stole the commissioner\'s car? Beautiful. Insane, but beautiful.': 'Kamu nyolong mobil komisaris? Mantap. Gila sih, tapi mantap.',
  // ---- The Ferro Ledger ----
  'The Ferro Ledger': 'Buku Besar Ferro',
  'Nico wrecked Ferro\'s courier and brought her ledger to Ines: every bribe, every name. Port Halcyon is still theirs.': 'Nico ngancurin mobil kurir Ferro dan bawa buku besarnya ke Ines: semua suap, semua nama. Port Halcyon tetap milik mereka.',
  'Ferro\'s courier is taking her ledger to a boat tonight. Every bribe, every name.': 'Malam ini kurir Ferro bawa buku besarnya ke kapal. Semua suap, semua nama ada di situ.',
  'Stop that car and the harbour board goes down with her.': 'Hentiin mobil itu, dewan pelabuhan ikut tumbang bareng dia.',
  'Wreck Ferro\'s courier before it reaches the water.': 'Hancurin mobil kurir Ferro sebelum nyampe laut.',
  'Grab the ledger from the wreck.': 'Ambil buku besarnya dari bangkai mobil.',
  'Get the ledger to Ines at the Seagrass Diner.': 'Bawa buku besarnya ke Ines di Seagrass Diner.',
  'This is enough to bury her. The papers, the TV, all of it.': 'Ini cukup buat ngubur dia. Koran, TV, semuanya.',
  'Port Halcyon is still ours, tía.': 'Port Halcyon masih punya kita, Tante.',
  'Then go enjoy it. The sun\'s going down and you earned the view.': 'Ya udah, nikmatin sana. Mataharinya udah mau tenggelam, kamu pantas dapet pemandangannya.',
  // ---- mission flow ----
  'MISSION PASSED': 'MISI BERHASIL',
  'MISSION FAILED': 'MISI GAGAL',
  'PORT HALCYON IS YOURS': 'PORT HALCYON PUNYAMU',
  'Story complete. Keep exploring.': 'Cerita tamat. Lanjut jalan-jalan keliling kota.',
  'Lose the heat before starting a mission': 'Hilangin bintang polisi dulu sebelum mulai misi',
  'Out of time': 'Waktu habis',
  'Get back in a car.': 'Naik mobil lagi.',
  'Get back in the Sabre.': 'Naik Sabre-nya lagi.',
  'The Sabre was wrecked': 'Sabre-nya hancur',
  'The courier got away': 'Kurirnya kabur',
  'Nico went down': 'Nico tumbang',
  // ---- world / HUD ----
  'WELCOME BACK': 'SELAMAT DATANG LAGI',
  'Autosaved': 'Tersimpan otomatis',
  'Game saved': 'Game tersimpan',
  'Could not save in this browser': 'Gagal nyimpen di browser ini',
  'FLATLINED': 'TEWAS',
  'Saint Mira Medical will patch you up': 'Saint Mira Medical bakal nambal lukamu',
  'CUFFED': 'DIBORGOL',
  'Harborside Precinct keeps your hardware': 'Senjatamu disita Harborside Precinct',
  'GAME SAVED': 'GAME TERSIMPAN',
  'Not enough cash': 'Koin nggak cukup',
  'FRESH PAINT': 'CAT BARU',
  'The heat is off': 'Polisi udah nggak nyariin',
  'Rustline won\'t touch that one': 'Rustline nggak mau nerima yang itu',
  'SOLD': 'TERJUAL',
  'ALL SUN TOKENS': 'SEMUA SUN TOKEN',
  'Save game at Bayview Apartments': 'Simpan game di Bayview Apartments',
  'Browse Lockbox Arms': 'Lihat-lihat Lockbox Arms',
  'Radio Off': 'Radio Mati',
  'Fists': 'Pukulan',
  // ---- menus ----
  'Continue': 'Lanjutkan',
  'New Game': 'Permainan Baru',
  'Controls': 'Kontrol',
  'Credits': 'Kredit',
  'Back': 'Kembali',
  'Map': 'Peta',
  'Story': 'Cerita',
  'Stats': 'Statistik',
  'Settings': 'Pengaturan',
  'Game': 'Game',
  'Missions passed': 'Misi selesai',
  'Cash': 'Koin',
  'Sun Tokens': 'Sun Token',
  'Cars stolen': 'Mobil dicolong',
  'Cars sold to Rustline': 'Mobil dijual ke Rustline',
  'Distance driven': 'Jarak nyetir',
  'Takedowns': 'Musuh dikalahkan',
  'Highest heat': 'Bintang polisi tertinggi',
  'Times flatlined': 'Berapa kali tewas',
  'Times arrested': 'Berapa kali ditangkap',
  'Time on the streets': 'Lama main',
  'Master volume': 'Volume utama',
  'Radio volume': 'Volume radio',
  'Effects volume': 'Volume efek',
  'Mouse sensitivity': 'Sensitivitas mouse',
  'Time of day': 'Jam di game',
  'Resume': 'Lanjut main',
  'Save game': 'Simpan game',
  'Load last save': 'Muat simpanan terakhir',
  'Quit to title': 'Keluar ke menu awal',
  'An original open-world crime story · keyboard & mouse or touch': 'Cerita kriminal open-world original · keyboard & mouse atau layar sentuh',
  // ---- controls ----
  'Walk / drive': 'Jalan / nyetir',
  'Look and aim (click the game to capture the mouse)': 'Lihat dan bidik (klik layar game biar mouse kekunci)',
  'Fire / punch': 'Tembak / pukul',
  'Aim over the shoulder': 'Bidik dari balik bahu',
  'Sprint': 'Lari',
  'Jump / handbrake': 'Lompat / rem tangan',
  'Get in, jack or leave a car': 'Naik, rebut atau turun dari mobil',
  'Use (shop, safehouse, respray, salvage)': 'Pakai (toko, rumah aman, cat ulang, jual mobil)',
  'Reload / change radio station': 'Isi peluru / ganti stasiun radio',
  'Horn': 'Klakson',
  'Pause menu, map and save': 'Menu jeda, peta dan simpan',
  'Mouse': 'Mouse',
  'Left click': 'Klik kiri',
  'Right click': 'Klik kanan',
  'Space': 'Spasi',
  'Touch': 'Layar sentuh',
  'Left thumb: stick to walk / drive. Right thumb: drag to look. Buttons: Pukul/Tembak, Bidik, Lompat (Rem Tangan), Masuk Mobil / Keluar, Lari, Pakai, Senjata, Isi Peluru / Radio, Klakson. II = pause': 'Jempol kiri: stik buat jalan / nyetir. Jempol kanan: geser buat lihat sekitar. Tombol: Pukul/Tembak, Bidik, Lompat (Rem Tangan), Masuk Mobil / Keluar, Lari, Pakai, Senjata, Isi Peluru / Radio, Klakson. II = jeda',
};

const LOWER = new Map(Object.entries(ID).map(([k, v]) => [norm(k).toLowerCase(), v]));

// Lines with numbers or names inside.
const PATTERNS = [
  [/^Mission (\d+) of (\d+)$/, (m) => `Misi ${m[1]} dari ${m[2]}`],
  [/^(.*) \((\d+) left\)$/, (m) => `${t(m[1])} (sisa ${m[2]})`],
  [/^Jacked a (.+)$/, (m) => `Nyolong ${m[1]}`],
  [/^Bail: (.+)$/, (m) => `Uang jaminan: ${m[1]}`],
  [/^Hospital bill: (.+)$/, (m) => `Biaya rumah sakit: ${m[1]}`],
  [/^Respray and lose the heat \(\$(\d+)\)$/, (m) => `Cat ulang & hilangin bintang polisi (${m[1]} Koin)`],
  [/^Sell the (.+) for \$(\d+)$/, (m) => `Jual ${m[1]} seharga ${m[2]} Koin`],
  [/^\+\$([\d,.]+)$/, (m) => `+${m[1].replace(/,/g, '.')} Koin`],
];

/** Translate one display line (plain text). Unknown lines pass through unchanged. */
export function t(s) {
  if (lang === 'en' || typeof s !== 'string' || !s) return s;
  const n = norm(s);
  if (ID[n] !== undefined) return ID[n];
  const low = LOWER.get(n.toLowerCase());
  if (low !== undefined) return n === n.toUpperCase() ? low.toUpperCase() : low;
  for (const [re, fn] of PATTERNS) { const m = n.match(re); if (m) return fn(m); }
  return s;
}

/** Prompts look like "<kbd>E</kbd> text": translate the text after the key. */
export function tPrompt(html) {
  if (lang === 'en' || typeof html !== 'string' || !html) return html;
  const m = html.match(/^(<kbd>[^<]*<\/kbd>\s*)(.*)$/);
  return m ? m[1] + t(m[2]) : t(html);
}

/** NPC subtitles look like "<b>Name:</b> line". */
export function tSubtitle(html) {
  if (lang === 'en' || typeof html !== 'string' || !html) return html;
  const m = html.match(/^(<b>[^<]*<\/b>\s*)(.*)$/);
  return m ? m[1] + t(m[2]) : t(html);
}

const statics = new Map();
/** Static text in index.html. */
export function applyStatic() {
  if (typeof document === 'undefined') return;
  for (const sel of ['.title-foot', '#hud-weapon-name']) {
    const el = document.querySelector(sel);
    if (!el) continue;
    if (!statics.has(sel)) statics.set(sel, el.textContent);
    if (sel === '#hud-weapon-name' && el.textContent !== statics.get(sel)) continue; // already set by the game
    el.textContent = t(statics.get(sel));
  }
}
if (typeof document !== 'undefined') {
  document.documentElement.lang = lang;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyStatic); else applyStatic();
}
