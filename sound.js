// Music and sound effects: the player for the music files, the effects made in the browser, the
// 音乐 panel, and keeping the choice. A browser plays sound only after a first tap, so a kept "on"
// starts with that tap. Nothing plays while the page is in the background.
import { TRACKS, GROUPS } from 'app/music';

const KEY = 'sim3d-sound';
const MODES = [['shuffle', '随机播放'], ['one', '单曲循环'], ['order', '按顺序循环']];
const ALL = '全部';
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } })();
const state = {
  musicOn: saved.musicOn === true,
  sfxOn: saved.sfxOn === true,
  musicVolume: Number.isFinite(saved.musicVolume) ? saved.musicVolume : 0.6,
  sfxVolume: Number.isFinite(saved.sfxVolume) ? saved.sfxVolume : 0.7,
  mode: MODES.some(([m]) => m === saved.mode) ? saved.mode : 'shuffle',
  group: TRACKS.some((t) => t.group === saved.group) ? saved.group : ALL,    // which songs are played
  track: TRACKS.some((t) => t.id === saved.track) ? saved.track : TRACKS[0]?.id ?? null,    // the last one played
  at: Number.isFinite(saved.at) && saved.at >= 0 ? saved.at : 0,                         // and where it was, seconds
};
if (TRACKS.length && !pool().some((t) => t.id === state.track)) [state.track, state.at] = [pool()[0].id, 0];

// the songs of the chosen group
function pool() {
  return state.group === ALL ? TRACKS : TRACKS.filter((t) => t.group === state.group);
}

function keep() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private window: not kept */ }
}

const current = () => TRACKS.find((t) => t.id === state.track);

// ----- the music player -----

const history = [];    // songs heard, for "previous"
let player = null;     // the one audio element
let loaded = null;     // the id of the song it holds
let failed = 0;        // songs in a row that could not be played
let seekTo = 0;        // where to go on in the song just put in, seconds

// on iPhone a page cannot set the volume of a recording (only the phone's volume keys can)
const volumeWorks = (() => {
  try {
    const probe = new Audio();
    probe.volume = 0.5;
    return Math.abs(probe.volume - 0.5) < 0.01;
  } catch { return false; }
})();

function thePlayer() {
  if (player) return player;
  player = new Audio();
  player.preload = 'auto';
  player.addEventListener('loadedmetadata', () => {
    if (seekTo > 1 && seekTo < player.duration - 2) player.currentTime = seekTo;
    seekTo = 0;
  });
  player.addEventListener('ended', () => { if (state.mode !== 'one') next(); });
  player.addEventListener('playing', () => { failed = 0; });
  player.addEventListener('timeupdate', () => {
    if (Math.abs(player.currentTime - state.at) < 3) return;
    state.at = player.currentTime;
    keep();
  });
  player.addEventListener('error', () => {    // a song that cannot be played: the next one, but not for ever
    if (!state.musicOn || ++failed > 2 || pool().length < 2) return;
    next();
  });
  return player;
}

// puts the chosen song into the player and, if music is on and the page in front, plays it
function sing() {
  const song = current();
  if (!song || !state.musicOn || document.visibilityState !== 'visible') return;
  const out = thePlayer();
  if (loaded !== song.id || out.error) {    // (after an error: try to load it again)
    loaded = song.id;
    seekTo = state.at;
    out.src = song.file;
  }
  out.loop = state.mode === 'one';
  out.volume = state.musicVolume;
  out.play().catch(() => { /* not allowed before a tap: wake() tries again */ });
}

function stopMusic() {
  player?.pause();
}

function play(id) {
  state.track = id;
  state.at = 0;
  loaded = null;
  keep();
  sing();
  drawPanel();
}

// the song one step on or back in the chosen group
function beside(step) {
  const songs = pool();
  return songs[(songs.findIndex((t) => t.id === state.track) + step + songs.length) % songs.length].id;
}

function following() {
  if (state.mode === 'order' || state.mode === 'one') return beside(1);
  // shuffle: any song of the group but one of the last few
  const songs = pool();
  if (songs.length < 2) return songs[0].id;
  const keepOut = Math.min(6, songs.length - 2);    // none in a group of two (and slice(-0) would be all)
  const recent = new Set([state.track, ...(keepOut > 0 ? history.slice(-keepOut) : [])]);
  const others = songs.filter((t) => !recent.has(t.id));
  return others[Math.floor(Math.random() * others.length)].id;
}

function next() {
  if (!TRACKS.length) return;
  history.push(state.track);
  if (history.length > 40) history.shift();
  play(following());
}

function previous() {
  if (TRACKS.length) play(history.pop() ?? beside(-1));
}

// another group: the song playing stays if it belongs to it, else one of the group starts
function choose(group) {
  state.group = group;
  history.length = 0;
  if (pool().some((t) => t.id === state.track)) {
    keep();
    drawPanel();
  } else {
    play(pool()[0].id);
  }
}

// ----- effects -----

let context = null;
let sfxOut = null;    // volume of all effects
const counts = {};    // how often each effect played (for checking)

function startEffects() {
  if (!context) {
    const Sound = window.AudioContext ?? window.webkitAudioContext;
    if (!Sound) return false;
    context = new Sound();
    const limiter = context.createDynamicsCompressor();    // never too loud, also with many sounds at once
    limiter.threshold.value = -10;
    limiter.connect(context.destination);
    sfxOut = context.createGain();
    sfxOut.connect(limiter);
  }
  sfxOut.gain.value = state.sfxOn ? state.sfxVolume : 0;
  if (context.state !== 'running' && document.visibilityState === 'visible') context.resume();
  return true;
}

function setVolumes() {
  if (sfxOut) sfxOut.gain.value = state.sfxOn ? state.sfxVolume : 0;
  if (player) player.volume = state.musicVolume;
}

const noises = new WeakMap();    // one second of noise for each sound system
function noise(c) {
  if (!noises.has(c)) {
    const buffer = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 7;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 48271) % 2147483647;
      data[i] = seed / 1073741823 - 1;
    }
    noises.set(c, buffer);
  }
  return noises.get(c);
}

function blip(time, type, from, to, length, loud) {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(loud, time + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
  gain.connect(sfxOut);
  const osc = context.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, time);
  osc.frequency.exponentialRampToValueAtTime(to, time + length);
  osc.connect(gain);
  osc.start(time);
  osc.stop(time + length + 0.02);
}

function swish(time, from, to, length, loud) {
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 1.4;
  filter.frequency.setValueAtTime(from, time);
  filter.frequency.exponentialRampToValueAtTime(to, time + length);
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(loud, time + length * 0.3);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
  filter.connect(gain);
  gain.connect(sfxOut);
  const source = context.createBufferSource();
  source.buffer = noise(context);
  source.connect(filter);
  source.start(time);
  source.stop(time + length + 0.02);
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export const EFFECTS = {
  click: (t) => blip(t, 'triangle', pick([620, 660, 700]), 420, 0.05, 0.25),
  start: (t) => { blip(t, 'square', 330, 340, 0.09, 0.12); blip(t + 0.09, 'square', 495, 500, 0.12, 0.12); blip(t + 0.2, 'square', 660, 665, 0.2, 0.12); },
  stop: (t) => { blip(t, 'square', 520, 510, 0.1, 0.12); blip(t + 0.11, 'square', 300, 190, 0.28, 0.12); },
  eye: (t) => blip(t, 'sine', pick([1500, 1650, 1800]), 1400, 0.045, 0.1),
  book0: (t) => { blip(t, 'sine', 740, 745, 0.07, 0.2); blip(t + 0.06, 'sine', 988, 990, 0.1, 0.2); },
  book1: (t) => { blip(t, 'sine', 880, 885, 0.07, 0.2); blip(t + 0.06, 'sine', 1175, 1178, 0.1, 0.2); },
  book2: (t) => { blip(t, 'sine', 988, 993, 0.07, 0.2); blip(t + 0.06, 'sine', 1319, 1322, 0.1, 0.2); },
  go: (t) => swish(t, 350, 2200, 0.28, 0.2),
  pick: (t) => { blip(t, 'sine', 300, 1200, 0.16, 0.3); swish(t + 0.05, 900, 3000, 0.18, 0.1); },
  out: (t) => blip(t, 'triangle', pick([392, 440, 523]), 660, 0.14, 0.18),
  hit: (t) => { swish(t, 1800, 120, 0.45, 0.7); blip(t, 'sine', 140, 38, 0.4, 0.8); blip(t + 0.03, 'sawtooth', 96, 60, 0.25, 0.2); },
  add: (t) => { blip(t, 'triangle', 262, 524, 0.08, 0.3); swish(t + 0.05, 2500, 5000, 0.06, 0.12); },
  remove: (t) => { blip(t, 'sine', 240, 70, 0.18, 0.4); },
  undo: (t) => swish(t, 2600, 500, 0.22, 0.18),
  warn: (t) => { blip(t, 'sawtooth', 160, 150, 0.12, 0.2); blip(t + 0.16, 'sawtooth', 160, 150, 0.16, 0.2); },
  open: (t) => [523, 659, 784, 1047].forEach((hz, i) => blip(t + i * 0.055, 'sine', hz, hz, 0.22, 0.14)),
  message: (t) => { blip(t, 'sine', 1047, 1047, 0.12, 0.16); blip(t + 0.1, 'sine', 1568, 1568, 0.22, 0.12); },
};

const lastPlayed = {};
export function effect(name) {
  if (!state.sfxOn || !context || context.state !== 'running' || !EFFECTS[name]) return;
  const now = context.currentTime;
  if (now - (lastPlayed[name] ?? -1) < 0.12) return;    // many boxes at once do not turn into noise
  lastPlayed[name] = now;
  counts[name] = (counts[name] ?? 0) + 1;
  EFFECTS[name](now + 0.01);
}

// what happens on the line, noticed from the machine's own numbers, once per screen frame
let seen = null;
addEventListener('sim3d-frame', (event) => {
  const { world, booked } = event.detail;
  const now = {
    world,
    lamp: world.io.outputs.Lamp_Run,
    eyes: world.sensors.map((sensor) => world.io.inputs[sensor.id]),
    picked: world.picker?.taken ?? 0,
    out: world.delivered ?? 0,
    hits: world.collisions ?? 0,
    places: booked ?? [],
  };
  if (seen && seen.world === world) {
    if (now.lamp !== seen.lamp) effect(now.lamp ? 'start' : 'stop');
    if (now.eyes.some((on, i) => on && !seen.eyes[i])) effect('eye');
    for (const place of now.places) {
      if (!seen.places.some((other) => other.front === place.front && other.belt === place.belt)) effect(`book${place.belt % 3}`);
    }
    // an infeed that starts its motor while its eye is covered sends a box on
    for (const sensor of world.sensors) {
      const motor = `M${sensor.id.slice(1)}_Run`;
      if (now.places.length && world.io.inputs[sensor.id] && world.io.outputs[motor] && seen.motors[motor] === false) effect('go');
    }
    if (now.picked > seen.picked) effect('pick');
    if (now.out > seen.out) effect('out');
    if (now.hits > seen.hits) effect('hit');
  }
  now.motors = Object.fromEntries(Object.entries(world.io.outputs).filter(([key]) => key.endsWith('_Run')));
  seen = now;
});

// buttons, and the messages the page shows
const BUTTON_EFFECTS = { addStraight: 'add', addCurve: 'add', addEye: 'add', undo: 'undo', openParts: 'open' };
document.addEventListener('click', (event) => {
  const pressed = event.target.closest?.('button, a');
  if (!pressed) return;
  const name = pressed.textContent.startsWith('删') ? 'remove' : BUTTON_EFFECTS[pressed.id] ?? 'click';
  setTimeout(() => effect(name), 0);    // after the button has done its work (it may switch sound on)
}, true);
addEventListener('sim3d-say', () => effect('message'));
addEventListener('sim3d-warn', () => effect('warn'));

// ----- starting, background, panel -----

// A browser lets sound start only from a tap or a key. On a phone a tap counts when the finger
// leaves the screen, so both ends of a tap are watched. They stay watched: sound that the phone
// stopped itself (a call, another app) comes back with the next tap.
function wake() {
  if (state.sfxOn && context?.state !== 'running') startEffects();
  if (state.musicOn && (!player || player.paused || player.error)) sing();    // (a failed song does not count as paused)
}
for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(type, wake, true);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') {
    stopMusic();
    context?.suspend();
  } else {
    if (state.sfxOn) context?.resume();
    if (state.musicOn && player) sing();
  }
});

const panel = document.getElementById('musicPanel');
const openButton = document.getElementById('openMusic');

function element(tag, text, className) {
  const out = document.createElement(tag);
  if (text !== undefined) out.textContent = text;
  if (className) out.className = className;
  return out;
}

function button(text, onClick, on = false) {
  const out = element('button', text, on ? 'open' : undefined);
  out.type = 'button';
  out.addEventListener('click', onClick);
  return out;
}

function slider(label, value, onInput) {
  const line = element('label', undefined, 'volume');
  const input = element('input');
  input.type = 'range';
  input.min = 0;
  input.max = 100;
  input.value = Math.round(value * 100);
  input.addEventListener('input', () => { onInput(input.value / 100); setVolumes(); keep(); });
  line.append(element('span', label), input);
  return line;
}

function toggle(which) {
  state[which] = !state[which];
  keep();
  if (which === 'musicOn') {
    if (state.musicOn) sing();
    else stopMusic();
  } else {
    if (state.sfxOn) startEffects();
    setVolumes();
    if (state.sfxOn) effect('open');
  }
  drawPanel();
}

function drawPanel() {
  openButton.classList.toggle('playing', (state.musicOn && TRACKS.length > 0) || state.sfxOn);
  if (panel.hidden) return;
  const scroll = panel.scrollTop;
  panel.textContent = '';
  const switches = element('div', undefined, 'switches');
  if (TRACKS.length) switches.append(button(state.musicOn ? '音乐：开' : '音乐：关', () => toggle('musicOn'), state.musicOn));
  switches.append(button(state.sfxOn ? '音效：开' : '音效：关', () => toggle('sfxOn'), state.sfxOn));
  panel.append(switches);
  if (TRACKS.length && volumeWorks) panel.append(slider('音乐音量', state.musicVolume, (v) => { state.musicVolume = v; }));
  panel.append(slider('音效音量', state.sfxVolume, (v) => { state.sfxVolume = v; }));
  if (TRACKS.length && !volumeWorks) panel.append(element('div', '音乐的音量请用手机的音量键调', 'note'));
  if (!TRACKS.length) {
    panel.append(element('div', '背景音乐正在换成现成的曲子，加好后在这里选', 'note'));
    return;
  }

  const groups = element('div', undefined, 'switches');
  for (const group of [ALL, ...GROUPS]) {
    if (group === ALL || TRACKS.some((t) => t.group === group)) groups.append(button(group, () => choose(group), group === state.group));
  }
  panel.append(groups);

  const songs = pool();
  const index = songs.findIndex((t) => t.id === state.track);
  panel.append(element('h2', `${state.musicOn ? '正在播放' : '上次播放'}：${current().name}（${index + 1}/${songs.length}）`));
  const move = element('div', undefined, 'switches');
  const mode = element('select');
  mode.setAttribute('aria-label', '播放方式');
  for (const [value, text] of MODES) {
    const option = element('option', text);
    option.value = value;
    mode.append(option);
  }
  mode.value = state.mode;
  mode.addEventListener('change', () => { state.mode = mode.value; if (player) player.loop = state.mode === 'one'; keep(); });
  move.append(button('上一首', previous), button('下一首', next), mode);
  panel.append(move);

  for (const group of GROUPS) {
    const mine = songs.filter((t) => t.group === group);
    if (!mine.length) continue;
    if (state.group === ALL) panel.append(element('h2', group));
    const list = element('div', undefined, 'songs');
    for (const track of mine) {
      const one = button(track.name, () => {
        state.musicOn = true;
        history.push(state.track);
        play(track.id);
      }, track.id === state.track);
      one.append(element('small', track.by));
      list.append(one);
    }
    panel.append(list);
  }
  panel.append(element('div', '音乐来自 Pixabay', 'note'));
  panel.scrollTop = scroll;
}

openButton.addEventListener('click', () => drawPanel());    // main.js shows and hides the panel
drawPanel();

// lets a test look at what is going on, and render one effect into a silent offline context
window.simSound = {
  state,
  counts,
  context: () => context?.state ?? 'none',
  songPlaying: () => Boolean(player) && !player.paused && !player.error,
  position: () => player?.currentTime ?? 0,
  volume: () => player?.volume ?? null,
  pauseAll: () => player?.pause(),    // as a phone does by itself, for a call
  effects: Object.keys(EFFECTS),
  renderEffect(name, offline) {
    const before = [context, sfxOut];
    [context, sfxOut] = [offline, offline.destination];
    EFFECTS[name](0.01);
    [context, sfxOut] = before;
  },
};
