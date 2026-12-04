// Phase 2 shop tabs (Kerja, Peringkat, Garasi, Teman & Geng) and the GM moderation panel, mixed into Menu.
// Every number comes from the server (online) or jobs.js / catalog.js; the server checks every action.
import { JOBS, HEIST, LEADERBOARD_REWARDS, GANG_WAR, GANG } from './jobs.js';
import { GARAGE_MODS, PREMIUM_ITEMS, modCurrency } from './catalog.js';
import { findCostume } from './costumes.js';
import { play } from './audio.js';

const esc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
const koin = (n) => `&#9679; ${Number(n).toLocaleString('id-ID')} Koin`;
const mins = (ms) => { const m = Math.max(0, Math.ceil(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} jam ${m % 60} menit` : `${m} menit`; };
const CAT = { paint: 'Cat', rims: 'Velg', neon: 'Neon Kolong', engine: 'Mesin' };
export const REPORT_REASONS = [['kasar', 'Chat kasar / menghina'], ['spam', 'Spam chat'], ['curang', 'Curang / cheat'], ['nama', 'Nama tidak pantas'], ['lain', 'Lainnya']];

export const PHASE2_TABS = [['kerja', 'Kerja & Misi'], ['peringkat', 'Peringkat'], ['garasi', 'Garasi'], ['teman', 'Teman & Geng']];
export const PHASE2_TITLES = { kerja: 'Kerja, Rampok & Misi Harian', peringkat: 'Peringkat Mingguan', garasi: 'Garasi & Modif Mobil', teman: 'Teman & Geng' };

export const menuPhase2 = {
  /** Load whatever the open tab needs, then redraw. */
  loadPhase2(tab) {
    const on = this.game.online;
    if (!on.loggedIn) return;
    const job = tab === 'kerja' ? on.daily() : tab === 'peringkat' ? on.boards() : tab === 'teman' ? on.loadSocial() : null;
    if (job) job.then(() => this.refreshOpenPanels()).catch(() => {});
  },

  // ------------------------------------------------------------ Kerja
  shopKerja(body) {
    const g = this.game;
    const on = g.online;
    const busy = g.jobs.active;
    this.head(body, 'Kerjaan halal (Koin)');
    if (busy) this.row(body, `Sedang kerja: ${busy.def.name}`, 'Selesaikan dulu, atau batalkan', [['Batalkan', false, () => { g.jobs.fail('Dibatalkan'); this.renderShop(); }]]);
    for (const [id, j] of Object.entries(JOBS)) {
      const pay = j.perMeter ? `${j.base} + ${j.perMeter}/meter (maks ${j.max})` : `${j.base} + ${j.perStep}/langkah (maks ${j.max})`;
      this.row(body, j.name, `${j.desc} · ${pay} Koin · batas ${Math.round(j.limitSec / 60)} menit`, [['Pergi ke sana', !!busy, () => { this.closeShop(); g.jobs.goTo(id); }]]);
    }
    this.head(body, 'Kriminal');
    const left = on.profile ? on.profile.heistReadyIn || 0 : 0;
    this.row(body, HEIST.name, `${HEIST.desc} · ${koin(HEIST.payout[0])}–${HEIST.payout[1].toLocaleString('id-ID')} · langsung bintang ${HEIST.heat} · jeda ${HEIST.cooldownMin} menit${left > 0 ? ` · dijaga ${mins(left)} lagi` : ''}`, [['Pergi ke bank', !!busy, () => { this.closeShop(); g.jobs.goTo('heist'); }]]);
    const war = on.war;
    this.row(body, 'Perang Geng', war && war.active ? `SEDANG PERANG · sisa ${mins(war.endsIn)} · rebut zona merah/putih di taman` : `Tiap hari ${GANG_WAR.windows.map((w) => `${w.days ? 'Sab/Min ' : ''}${String(w.hour).padStart(2, '0')}.${String(w.min).padStart(2, '0')}`).join(', ')} WIB · ${GANG_WAR.windows[0].durMin} menit · hadiah ${GANG_WAR.reward.cash.toLocaleString('id-ID')} Koin per anggota geng pemenang`, []);
    this.head(body, 'Misi Harian (reset 00.00 WIB)');
    if (!on.loggedIn) { this.needOnline(body); return; }
    const d = on.dailyState;
    if (!d) { this.row(body, 'Memuat misi...', '', []); return; }
    for (const m of d.missions) {
      this.row(body, `${m.done ? '&#10003; ' : ''}${esc(m.text)}`, `${m.have}/${m.n} · hadiah ${koin(m.cash)}`, [[m.claimed ? 'Sudah diambil' : m.done ? 'Ambil' : 'Belum', m.claimed || !m.done, async (b) => {
        b.disabled = true;
        try { await on.claimDaily(m.id); play('cash'); this.say(`${m.text}: +${m.cash.toLocaleString('id-ID')} Koin`); } catch (e) { this.say(e.message); }
      }]]);
    }
  },

  // ------------------------------------------------------------ Peringkat
  shopBoards(body) {
    const on = this.game.online;
    if (this.needOnline(body)) return;
    const st = on.boardState;
    if (!st) { this.row(body, 'Memuat peringkat...', '', []); return; }
    const p = document.createElement('p');
    p.className = 'note';
    p.innerHTML = `Minggu ${esc(st.week)} (Senin–Minggu WIB) · reset ${mins(st.endsIn)} lagi. Hadiah juara: ${LEADERBOARD_REWARDS.map((r, i) => `#${i + 1} ${r.cash.toLocaleString('id-ID')} Koin${r.costume ? ` + kostum ${esc(findCostume(r.costume)?.name || r.costume)}` : ''}`).join(' · ')}. Peringkat tidak pernah dihitung dari top up.`;
    body.appendChild(p);
    const grid = document.createElement('div');
    grid.className = 'boards';
    for (const b of st.boards) {
      const col = document.createElement('div');
      col.className = 'board';
      const rows = (b.top || []).slice(0, 10).map((x, i) => `<li class="${on.profile && x.id === on.profile.id ? 'me' : ''}"><b>${i + 1}</b> ${esc(x.tag ? `[${x.tag}] ` : '')}${esc(x.name || x.tag)} <span>${Number(x.v).toLocaleString('id-ID')}</span></li>`).join('') || '<li class="empty">Belum ada</li>';
      col.innerHTML = `<h4>${esc(b.name)}</h4><small>${esc(b.desc || '')}</small><ol>${rows}</ol>${b.me ? `<p class="me">Kamu #${b.me}</p>` : ''}`;
      grid.appendChild(col);
    }
    body.appendChild(grid);
    if (st.last && st.last.winners) {
      this.head(body, `Juara minggu lalu (${esc(st.last.week)})`);
      for (const [bid, list] of Object.entries(st.last.winners)) this.row(body, esc((st.boards.find((x) => x.id === bid) || {}).name || bid), list.map((w, i) => `#${i + 1} ${esc(w.name)}`).join(' · '), []);
    }
  },

  // ------------------------------------------------------------ Garasi
  shopGarage(body) {
    const g = this.game;
    const on = g.online;
    if (this.needOnline(body)) return;
    const prof = on.profile;
    const cars = PREMIUM_ITEMS.filter((i) => i.cat === 'mobil' && (g.cars.has(i.car) || prof.permanent.includes(i.id) || on.gm));
    if (!cars.length) { this.row(body, 'Belum punya mobil', 'Beli mobil di tab Rumah & Mobil dulu, lalu modif di sini.', [['Ke Rumah & Mobil', false, () => this.openShop('rumah')]]); return; }
    if (!this.garageCar || !cars.some((c) => c.car === this.garageCar)) this.garageCar = cars[0].car;
    const pick = document.createElement('div');
    pick.className = 'shop-tabs sub';
    for (const c of cars) {
      const b = document.createElement('button');
      b.textContent = c.name;
      b.classList.toggle('sel', c.car === this.garageCar);
      b.onclick = () => { this.garageCar = c.car; this.renderShop(); };
      pick.appendChild(b);
    }
    body.appendChild(pick);
    const car = this.garageCar;
    const on2 = (prof.carMods || {})[car] || {};
    const owns = (id) => on.gm || (prof.mods || []).includes(id);
    for (const cat of ['paint', 'rims', 'neon', 'engine']) {
      this.head(body, `${CAT[cat]}${cat === 'neon' ? ' (Berlian)' : cat === 'paint' ? ' (Koin; neon & krom Berlian)' : ' (Koin)'}`);
      for (const m of GARAGE_MODS.filter((x) => x.cat === cat)) {
        const used = on2[cat] === m.id;
        const price = modCurrency(m) === 'berlian' ? `&#9670; ${m.berlian}` : koin(m.koin);
        const btns = owns(m.id)
          ? [[used ? 'Dipakai' : 'Pasang', used, async (b) => { b.disabled = true; try { await on.setMods(car, { [cat]: m.id }); this.applyGarageLook(car); play('click'); this.say(`${m.name} dipasang`); } catch (e) { this.say(e.message); } }]]
          : [[price, m.needs && !owns(m.needs), async (b) => { b.disabled = true; try { await on.buyMod(m.id); play('cash'); this.say(`${m.name} dibeli. Tekan Pasang.`); } catch (e) { this.say(e.message); } }]];
        if (used) btns.push(['Lepas', false, async () => { try { await on.setMods(car, { [cat]: null }); this.applyGarageLook(car); this.say(`${m.name} dilepas`); } catch (e) { this.say(e.message); } }]);
        this.row(body, m.name, m.boost ? `+${Math.round(m.boost * 100)}% tenaga${m.needs ? ' · butuh level sebelumnya' : ''}` : m.special ? 'cat spesial' : '', btns, m.color || null);
      }
    }
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = 'Modif dibeli sekali, bisa dipasang di semua mobilmu. Pemain lain lihat cat & neon mobilmu.';
    body.appendChild(p);
  },

  /** Repaint the called car right away when it is the one being modded. */
  applyGarageLook(model) {
    const g = this.game;
    if (g.ownCar && g.ownCar.modelId === model && !g.ownCar.wrecked) g.ownCar.applyLook(g.online.carLookFor(model) || { p: g.ownCar.color });
  },

  // ------------------------------------------------------------ Teman & Geng
  shopSocial(body) {
    const g = this.game;
    const on = g.online;
    if (this.needOnline(body)) return;
    const s = on.socialState;
    if (!s) { this.row(body, 'Memuat teman...', '', []); return; }
    const op = async (path, data, msg) => { try { await on.socialOp(path, data); play('click'); this.say(msg); } catch (e) { play('fail'); this.say(e.message); } };
    this.head(body, 'Pemain di room ini');
    const here = [...on.remotes.values()];
    if (!here.length) this.row(body, 'Belum ada pemain lain di room', '', []);
    for (const r of here) {
      const friend = s.friends.some((f) => f.id === r.id);
      this.row(body, esc(r.name), esc(r.title ? `gelar ${r.title}` : ''), [
        [friend ? 'Teman' : 'Tambah teman', friend, () => op('friend/request', { id: r.id }, `Permintaan teman dikirim ke ${r.realName || r.name}`)],
        ['Lapor', false, () => this.reportBox(body, r)],
      ]);
    }
    this.head(body, 'Tambah teman');
    const add = document.createElement('div');
    add.className = 'gm-panel';
    add.innerHTML = '<label>Nama pemain <input id="fr-name" maxlength="24" placeholder="nama persis"></label> <button id="fr-add">Kirim permintaan</button>';
    body.appendChild(add);
    add.querySelector('#fr-add').onclick = () => op('friend/request', { name: add.querySelector('#fr-name').value }, 'Permintaan teman dikirim');
    if (s.requests.length) {
      this.head(body, 'Permintaan masuk');
      for (const r of s.requests) this.row(body, esc(r.name), r.online ? 'online' : 'offline', [['Terima', false, () => op('friend/accept', { id: r.id }, `${r.name} sekarang temanmu`)], ['Tolak', false, () => op('friend/remove', { id: r.id }, 'Ditolak')]]);
    }
    this.head(body, `Teman (${s.friends.length})`);
    for (const f of s.friends) {
      this.row(body, `<i class="dot ${f.online ? 'on' : ''}"></i>${esc(f.gang ? `[${f.gang}] ` : '')}${esc(f.name)}`, f.online ? `online · room ${f.room}` : 'offline', [
        ['Gabung room', !f.online || f.room === on.room, () => { on.joinRoomOf(f.id); this.closeShop(); }],
        ['Hapus', false, () => op('friend/remove', { id: f.id }, 'Teman dihapus')],
      ]);
    }
    // geng
    const gang = s.gang;
    if (gang) {
      const lead = on.profile && gang.leader === on.profile.id;
      this.head(body, `Geng [${gang.tag}] ${gang.name} · ${gang.members.length}/${GANG.maxMembers}`);
      for (const m of gang.members) {
        this.row(body, `<i class="dot ${m.online ? 'on' : ''}"></i>${esc(m.name)}${m.leader ? ' (ketua)' : ''}`, m.online ? `online · room ${m.room}` : 'offline', [
          ...(m.online && m.room !== on.room && m.id !== on.profile.id ? [['Gabung room', false, () => { on.joinRoomOf(m.id); this.closeShop(); }]] : []),
          ...(lead && !m.leader ? [['Keluarkan', false, () => op('gang/kick', { id: m.id }, `${m.name} dikeluarkan`)]] : []),
        ]);
      }
      this.row(body, 'Chat geng', 'Ketik /g di depan pesan, misalnya: /g ayo rebut taman', [['Keluar geng', false, () => op('gang/leave', {}, 'Kamu keluar dari geng')]]);
    } else {
      this.head(body, `Bikin geng (${koin(s.gangCost)})`);
      const mk = document.createElement('div');
      mk.className = 'gm-panel';
      mk.innerHTML = '<label>Nama geng <input id="gg-name" maxlength="20" placeholder="Naga Pelabuhan"></label> <label>Tag (2-4 huruf) <input id="gg-tag" maxlength="4" placeholder="NAGA"></label> <button id="gg-make">Bikin geng</button>';
      body.appendChild(mk);
      mk.querySelector('#gg-make').onclick = () => op('gang/create', { name: mk.querySelector('#gg-name').value, tag: mk.querySelector('#gg-tag').value }, 'Geng dibuat! Kamu ketuanya.');
      this.head(body, 'Gabung geng');
      for (const x of s.gangs) this.row(body, `[${esc(x.tag)}] ${esc(x.name)}`, `${x.members}/${GANG.maxMembers} anggota · ketua ${esc(x.leader)}`, [['Gabung', x.members >= GANG.maxMembers, () => op('gang/join', { id: x.id }, `Kamu gabung [${x.tag}]`)]]);
      if (!s.gangs.length) this.row(body, 'Belum ada geng', 'Jadi yang pertama!', []);
    }
    const w = s.war;
    this.head(body, 'Perang Geng');
    if (w && w.active) {
      this.row(body, `SEDANG PERANG · sisa ${mins(w.endsIn)}`, w.zones.map((z) => `${esc(z.name || z.id)}: ${z.owner ? `[${esc(z.owner)}]` : 'kosong'}`).join(' · '), []);
      for (const pt of w.points || []) this.row(body, `[${esc(pt.tag)}]`, `${pt.v} poin`, []);
    } else this.row(body, 'Perang berikutnya', w && w.startsIn != null ? `mulai ${mins(w.startsIn)} lagi · berdiri di zona taman untuk merebutnya` : '-', []);
    if (on.gm) this.gmModeration(body);
  },

  /** Lapor a player: pick a reason, optional note. */
  reportBox(body, r) {
    const on = this.game.online;
    const old = document.getElementById('report-box');
    if (old) old.remove();
    const box = document.createElement('div');
    box.id = 'report-box';
    box.className = 'gm-panel report';
    box.innerHTML = `<b>Lapor ${esc(r.realName || r.name)}</b>
      <label>Alasan <select id="rp-why">${REPORT_REASONS.map(([id, t]) => `<option value="${id}">${t}</option>`).join('')}</select></label>
      <label>Catatan <input id="rp-note" maxlength="120" placeholder="opsional"></label>
      <button id="rp-send">Kirim laporan ke GM</button> <button id="rp-cancel">Batal</button>`;
    body.prepend(box);
    box.querySelector('#rp-send').onclick = () => { on.report(r.id, box.querySelector('#rp-why').value, box.querySelector('#rp-note').value); box.remove(); this.shopMsg = `Laporan untuk ${r.realName || r.name} dikirim`; };
    box.querySelector('#rp-cancel').onclick = () => box.remove();
  },

  // ------------------------------------------------------------ GM moderation (server checks GM)
  gmModeration(body) {
    const on = this.game.online;
    this.head(body, 'Moderasi GM: laporan, curang, bisu, kick, blokir');
    const d = on.modData;
    if (!d) { on.modCmd('reports'); this.row(body, 'Memuat laporan...', '', []); return; }
    const box = document.createElement('div');
    box.className = 'gm-panel mod';
    const opts = [...on.remotes.values()].map((r) => `<option value="${r.id}">${esc(r.realName || r.name)} (online)</option>`).join('')
      + (d.reports || []).map((r) => `<option value="${r.target}">${esc(r.targetName || r.target)}</option>`).join('');
    box.innerHTML = `<label>Pemain <select id="md-who">${opts}</select></label>
      <label>Bisu (menit) <input id="md-min" value="30" maxlength="5"></label>
      <label>Alasan <input id="md-why" maxlength="80" value="melanggar aturan"></label>
      <button id="md-mute">Bisukan</button> <button id="md-unmute">Buka bisu</button> <button id="md-kick">Kick</button> <button id="md-ban">Blokir akun</button> <button id="md-unban">Buka blokir</button> <button id="md-reload">Muat ulang</button>`;
    body.appendChild(box);
    const v = (id) => box.querySelector(id).value;
    const cmd = (op, extra = {}) => { on.modCmd(op, { id: v('#md-who'), reason: v('#md-why'), ...extra }); setTimeout(() => on.modCmd('reports'), 300); };
    box.querySelector('#md-mute').onclick = () => cmd('mute', { minutes: Number(v('#md-min')) });
    box.querySelector('#md-unmute').onclick = () => cmd('unmute');
    box.querySelector('#md-kick').onclick = () => cmd('kick');
    box.querySelector('#md-ban').onclick = () => cmd('ban');
    box.querySelector('#md-unban').onclick = () => cmd('unban');
    box.querySelector('#md-reload').onclick = () => on.modCmd('reports');
    this.head(body, `Laporan (${(d.reports || []).filter((r) => r.status !== 'selesai').length} baru)`);
    for (const r of (d.reports || []).slice(0, 12)) {
      this.row(body, `${esc(r.fromName || r.from)} &rarr; ${esc(r.targetName || r.target)} · ${esc(r.reason)}`, `${esc(r.note || '')} ${r.chat && r.chat.length ? `· chat: "${esc(r.chat.slice(-2).map((x) => x.text || x).join(' / '))}"` : ''} · ${esc((r.at || '').slice(0, 16).replace('T', ' '))} · ${r.status || 'baru'}`, r.status === 'selesai' ? [] : [['Selesai', false, () => cmd('resolve', { report: r.id })]]);
    }
    if (!(d.reports || []).length) this.row(body, 'Belum ada laporan', '', []);
    this.head(body, 'Catatan curang (anti-cheat)');
    for (const c of (d.cheats || []).slice(0, 10)) this.row(body, `${esc(c.name || c.id)} · ${esc(c.kind)}`, `${esc(c.detail)} · ${esc((c.at || '').slice(0, 16).replace('T', ' '))}`, []);
    if (!(d.cheats || []).length) this.row(body, 'Bersih, belum ada yang curang', '', []);
    this.head(body, 'Diblokir / dibisukan');
    for (const b of d.bans || []) this.row(body, `${esc(b.name)} (blokir)`, esc(b.reason), [['Buka blokir', false, () => { on.modCmd('unban', { id: b.id }); setTimeout(() => on.modCmd('reports'), 300); }]]);
    for (const m of d.mutes || []) this.row(body, `${esc(m.name)} (bisu)`, `sampai ${new Date(m.until + 7 * 3600_000).toISOString().slice(11, 16)} WIB`, [['Buka bisu', false, () => { on.modCmd('unmute', { id: m.id }); setTimeout(() => on.modCmd('reports'), 300); }]]);
  },
};
