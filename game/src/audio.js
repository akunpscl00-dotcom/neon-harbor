// All sound is synthesised live with Web Audio: engine, sirens, guns, crashes, UI, and two radio stations.
import { RADIO } from './config.js';

let ctx = null;
let master = null;
let sfxBus = null;
let musicBus = null;
let noise = null;
let engine = null;
let siren = null;
let radio = { station: 0, nextNote: 0, step: 0, timer: null, enabled: false };
export const volume = { master: 0.8, music: 0.5, sfx: 0.9 };

/** Create the audio graph; must run from a user gesture. Safe to call again. */
export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = volume.master;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  sfxBus = ctx.createGain();
  sfxBus.gain.value = volume.sfx;
  sfxBus.connect(master);
  musicBus = ctx.createGain();
  musicBus.gain.value = volume.music;
  musicBus.connect(master);
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  buildEngine();
  buildSiren();
  radio.timer = setInterval(scheduleRadio, 60);
}

export function setVolumes() {
  if (!ctx) return;
  master.gain.value = volume.master;
  sfxBus.gain.value = volume.sfx;
  musicBus.gain.value = volume.music;
}

function buildEngine() {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  const sub = ctx.createOscillator();
  sub.type = 'square';
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 400;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const subGain = ctx.createGain();
  subGain.gain.value = 0.5;
  osc.connect(filter);
  sub.connect(subGain).connect(filter);
  filter.connect(gain).connect(sfxBus);
  osc.start();
  sub.start();
  engine = { osc, sub, filter, gain };
}

function buildSiren() {
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.value = 700;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.9;
  const depth = ctx.createGain();
  depth.gain.value = 260;
  lfo.connect(depth).connect(osc.frequency);
  const gain = ctx.createGain();
  gain.gain.value = 0;
  osc.connect(gain).connect(sfxBus);
  osc.start();
  lfo.start();
  siren = { gain };
}

/** Engine note: rpm 0..1, on = player is driving. */
export function setEngine(on, rpm, throttle) {
  if (!engine) return;
  const t = ctx.currentTime;
  engine.gain.gain.setTargetAtTime(on ? 0.09 + throttle * 0.06 : 0, t, 0.08);
  const f = 38 + rpm * 120;
  engine.osc.frequency.setTargetAtTime(f, t, 0.05);
  engine.sub.frequency.setTargetAtTime(f / 2, t, 0.05);
  engine.filter.frequency.setTargetAtTime(300 + rpm * 1400 + throttle * 600, t, 0.05);
}

/** Siren loudness 0..1 from the nearest pursuing cruiser. */
export function setSiren(level) {
  if (!siren) return;
  siren.gain.gain.setTargetAtTime(level * 0.08, ctx.currentTime, 0.2);
}

function noiseBurst(duration, freq, q, gainValue, type = 'bandpass', when = 0) {
  const t = ctx.currentTime + when;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainValue, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  src.connect(filter).connect(gain).connect(sfxBus);
  src.start(t, Math.random() * 0.5);
  src.stop(t + duration + 0.05);
}

function tone(freq, duration, type, gainValue, when = 0, slideTo = null, bus = sfxBus) {
  const t = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + duration);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainValue, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  osc.connect(gain).connect(bus);
  osc.start(t);
  osc.stop(t + duration + 0.05);
}

/** One-shot sound effect; distance (metres) softens it. */
/**
 * One-shot sound effect; distance (metres) softens it. fx = the skin's effect level: Galaksi (2) adds a
 * glassy shimmer, Naga (3) a deep roaring layer under every shot. Cosmetic only.
 */
export function play(name, distance = 0, fx = 0) {
  if (!ctx) return;
  const v = Math.max(0.05, 1 - distance / 120);
  const far = distance > 60; // far shots lose their crack and keep the boom
  if (fx && GUNS.has(name)) skinLayer(fx, v);
  switch (name) {
    // gunshots: a sharp crack (high noise), a body (filtered noise) and a low thump, different per weapon
    case 'pistol': if (!far) noiseBurst(0.05, 3800, 1.2, 0.7 * v, 'highpass'); noiseBurst(0.16, 1300, 0.9, 0.85 * v); tone(170, 0.1, 'square', 0.22 * v, 0, 55); noiseBurst(0.3, 600, 0.5, 0.18 * v, 'lowpass', 0.05); break;
    case 'smg': case 'uzi': if (!far) noiseBurst(0.03, 4500, 1.5, 0.45 * v, 'highpass'); noiseBurst(0.07, 2300, 1.3, 0.5 * v); tone(260, 0.045, 'square', 0.12 * v, 0, 120); break;
    case 'rifle': if (!far) noiseBurst(0.05, 3200, 1, 0.8 * v, 'highpass'); noiseBurst(0.2, 1000, 0.7, 1.0 * v); tone(110, 0.16, 'sawtooth', 0.3 * v, 0, 45); noiseBurst(0.45, 420, 0.5, 0.25 * v, 'lowpass', 0.04); break;
    case 'shotgun': noiseBurst(0.4, 650, 0.5, 1.25 * v); tone(75, 0.32, 'sawtooth', 0.4 * v, 0, 35); noiseBurst(0.7, 260, 0.5, 0.35 * v, 'lowpass', 0.05);
      // pump: back and forward
      noiseBurst(0.05, 1800, 3, 0.25 * v, 'bandpass', 0.22); tone(420, 0.04, 'square', 0.08 * v, 0.22); noiseBurst(0.05, 1500, 3, 0.25 * v, 'bandpass', 0.36); tone(360, 0.04, 'square', 0.08 * v, 0.36); break;
    case 'sniper': if (!far) noiseBurst(0.06, 4200, 1, 1.0 * v, 'highpass'); noiseBurst(0.28, 900, 0.6, 1.2 * v); tone(80, 0.3, 'sawtooth', 0.4 * v, 0, 35);
      // echo off the buildings, then the bolt
      noiseBurst(0.5, 500, 0.6, 0.35 * v, 'lowpass', 0.18); noiseBurst(0.6, 380, 0.6, 0.2 * v, 'lowpass', 0.42);
      noiseBurst(0.04, 2200, 4, 0.22 * v, 'bandpass', 0.35); tone(520, 0.03, 'square', 0.07 * v, 0.35); noiseBurst(0.05, 1800, 4, 0.22 * v, 'bandpass', 0.6); tone(440, 0.03, 'square', 0.07 * v, 0.6); break;
    case 'rocket': noiseBurst(0.25, 900, 0.5, 1.1 * v); tone(60, 0.4, 'sawtooth', 0.35 * v, 0, 30); noiseBurst(1.1, 2500, 0.4, 0.45 * v, 'bandpass', 0.05); break;
    case 'throw': noiseBurst(0.04, 3000, 4, 0.2 * v); tone(1800, 0.05, 'triangle', 0.08 * v); noiseBurst(0.25, 900, 0.8, 0.25 * v, 'bandpass', 0.1); break;
    case 'bounce': noiseBurst(0.04, 1200, 3, 0.25 * v); tone(700, 0.04, 'triangle', 0.08 * v); break;
    case 'ricochet': tone(2400 + Math.random() * 1500, 0.18, 'sine', 0.05 * v, 0, 900); break;
    case 'headshot': tone(1600, 0.06, 'triangle', 0.12); tone(2200, 0.08, 'triangle', 0.1, 0.04); break;
    // reloads: magazine out, magazine in, charging handle / slide / pump / bolt (timed to the animation)
    case 'reload_pistol': clack(0.12, 1.2, v); clack(0.75, 0.9, v); clack(1.05, 1.4, v); break;
    case 'reload_uzi': clack(0.15, 1.1, v); clack(0.95, 0.9, v); clack(1.45, 1.3, v); break;
    case 'reload_ak47': clack(0.25, 1, v); clack(1.35, 0.8, v); clack(1.75, 1.2, v); clack(1.85, 1.4, v); break;
    case 'reload_sniper': clack(0.3, 1, v); clack(1.7, 0.8, v); clack(2.25, 1.3, v); clack(2.4, 1.5, v); break;
    case 'reload_shotgun': for (let i = 0; i < 4; i += 1) clack(0.35 + i * 0.52, 1.1, v); clack(2.35, 1.3, v); clack(2.48, 1.5, v); break;
    case 'reload_bazooka': clack(0.4, 0.7, v); noiseBurst(0.4, 700, 0.6, 0.2 * v, 'bandpass', 1.2); clack(2.3, 0.6, v); clack(2.6, 1.2, v); break;
    case 'reload_grenade': tone(1500, 0.04, 'triangle', 0.08 * v, 0.3); break;
    case 'punch': noiseBurst(0.08, 400, 2, 0.6 * v); break;
    case 'hit': noiseBurst(0.06, 2500, 3, 0.3 * v); break;
    case 'crash': noiseBurst(0.4, 500, 0.7, 0.9 * v, 'lowpass'); noiseBurst(0.25, 3000, 2, 0.3 * v); break;
    case 'explosion': noiseBurst(1.6, 180, 0.5, 1.6 * v, 'lowpass'); tone(70, 1.2, 'sine', 0.8 * v, 0, 30); break;
    case 'horn': tone(392, 0.35, 'square', 0.12 * v); tone(494, 0.35, 'square', 0.1 * v); break;
    case 'door': noiseBurst(0.1, 900, 3, 0.4 * v); tone(120, 0.08, 'sine', 0.3 * v); break;
    case 'pickup': tone(880, 0.12, 'triangle', 0.25); tone(1320, 0.18, 'triangle', 0.22, 0.08); break;
    case 'cash': tone(1046, 0.1, 'square', 0.12); tone(1568, 0.25, 'square', 0.12, 0.07); break;
    case 'hurt': tone(220, 0.2, 'sawtooth', 0.18, 0, 110); break;
    case 'click': tone(660, 0.05, 'triangle', 0.15); break;
    case 'heat': tone(523, 0.18, 'square', 0.12); tone(392, 0.25, 'square', 0.12, 0.16); break;
    case 'pass': [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.5, 'triangle', 0.2, i * 0.12)); break;
    case 'fail': [392, 330, 262].forEach((f, i) => tone(f, 0.5, 'sawtooth', 0.12, i * 0.18)); break;
    case 'empty': tone(1200, 0.03, 'square', 0.08); break;
    default: break;
  }
}

const GUNS = new Set(['pistol', 'uzi', 'smg', 'rifle', 'shotgun', 'sniper', 'rocket']);
/** A mechanical click: noise tick + short tone, `pitch` 0.5..1.5, at `when` seconds from now. */
function clack(when, pitch, v) {
  noiseBurst(0.04, 1600 * pitch, 3, 0.28 * v, 'bandpass', when);
  tone(380 * pitch, 0.035, 'square', 0.07 * v, when, 200 * pitch);
}
/** Skin layer under a gunshot: Naga = deep roar + crackle, Galaksi = glassy shimmer. */
function skinLayer(fx, v) {
  if (fx >= 3) {
    tone(52, 0.45, 'sine', 0.45 * v, 0, 28);
    tone(104, 0.25, 'sawtooth', 0.12 * v, 0, 40);
    noiseBurst(0.5, 320, 0.6, 0.4 * v, 'lowpass', 0.02);
    noiseBurst(0.08, 5200, 2, 0.12 * v, 'bandpass', 0.06);
  } else if (fx >= 2) {
    tone(1900, 0.22, 'sine', 0.05 * v, 0.01, 3200);
    tone(2850, 0.18, 'sine', 0.035 * v, 0.03, 4200);
  }
}

// ---- radio: a small step sequencer per station ----
const SCALES = { minor: [0, 2, 3, 5, 7, 8, 10], major: [0, 2, 4, 5, 7, 9, 11] };
const PROGRESSIONS = { minor: [0, 5, 2, 6], major: [0, 4, 5, 3] };
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export function setRadioEnabled(on) {
  radio.enabled = on;
  if (ctx && on) radio.nextNote = Math.max(radio.nextNote, ctx.currentTime + 0.05);
}

export function cycleRadio() {
  radio.station = (radio.station + 1) % RADIO.length;
  if (ctx) radio.nextNote = ctx.currentTime + 0.1;
  play('click');
  return RADIO[radio.station].name;
}

export function radioName() {
  return RADIO[radio.station].name;
}

function scheduleRadio() {
  if (!ctx || !radio.enabled) return;
  const st = RADIO[radio.station];
  if (!st.bpm) return;
  const stepTime = 60 / st.bpm / 4;
  const scale = SCALES[st.mode];
  const prog = PROGRESSIONS[st.mode];
  while (radio.nextNote < ctx.currentTime + 0.2) {
    const when = radio.nextNote - ctx.currentTime;
    const s = radio.step % 16;
    const bar = Math.floor(radio.step / 16) % 4;
    const degree = prog[bar];
    const rootNote = st.root + scale[degree % 7];
    // drums
    if (s % 4 === 0) tone(st.mode === 'minor' ? 110 : 90, 0.25, 'sine', 0.5, when, 40, musicBus);
    if (s === 4 || s === 12) noiseBurstMusic(0.18, 1800, when, 0.25);
    if (s % 2 === 1) noiseBurstMusic(0.04, 8000, when, 0.07);
    // bass
    if (s % 2 === 0) tone(midi(rootNote - 12 + (s % 8 === 6 ? 7 : 0)), stepTime * 1.8, 'sawtooth', 0.09, when, null, musicBus);
    // pads on the bar
    if (s === 0) {
      for (const k of [0, 2, 4]) tone(midi(st.root + 12 + scale[(degree + k) % 7]), stepTime * 15, 'triangle', 0.035, when, null, musicBus);
    }
    // lead arpeggio, seeded by the step so it repeats like a hook
    if ((st.mode === 'minor' && s % 2 === 0) || (st.mode === 'major' && [0, 3, 6, 10, 12].includes(s))) {
      const k = [0, 2, 4, 2, 5, 4, 2, 1][(s / 2 + bar) % 8 | 0];
      tone(midi(st.root + 24 + scale[(degree + k) % 7]), stepTime * 1.4, 'square', 0.025, when, null, musicBus);
    }
    radio.nextNote += stepTime;
    radio.step += 1;
  }
}

function noiseBurstMusic(duration, freq, when, gainValue) {
  const t = ctx.currentTime + when;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = freq;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainValue, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  src.connect(filter).connect(gain).connect(musicBus);
  src.start(t);
  src.stop(t + duration + 0.05);
}

/** Entrance fanfares ("masuk kota"), WebAudio only. Bos 01:53-01:54 WIB 5 Dec: LEGEND soft ping, MYTHIC soft 2-note chime (Bos 01:55),
 *  Co-GM chime, GM fanfare; plain entrances are silent. */
export function entranceSound(tier) {
  if (!ctx) return;
  const notes = (list, type, g, step) => list.forEach((f, i) => tone(f, step * 2.2, type, g, i * step));
  if (tier === 'legend') tone(880, 0.3, 'sine', 0.04, 0);
  else if (tier === 'mythic') { tone(784, 0.25, 'sine', 0.05, 0); tone(1175, 0.3, 'sine', 0.045, 0.2); }
  else if (tier === 'cogm') { notes([784, 988, 1175, 1568], 'sine', 0.12, 0.11); tone(2349, 0.8, 'sine', 0.05, 0.45); tone(3136, 0.7, 'sine', 0.03, 0.55); }
  else if (tier === 'gm') {
    tone(65, 1.4, 'sawtooth', 0.22, 0, 55); noiseBurst(0.9, 300, 0.5, 0.25, 'lowpass');
    [[196, 0], [262, 0.18], [330, 0.36], [392, 0.54]].forEach(([f, w]) => { tone(f, 0.5, 'sawtooth', 0.09, w); tone(f * 2, 0.5, 'triangle', 0.06, w); });
    [262, 330, 392, 523].forEach((f) => tone(f, 1.6, 'triangle', 0.08, 0.78));
    tone(1046, 1.2, 'sine', 0.05, 0.9);
  }
}
