// Music and sound effects: the player, the effects, the 音乐 panel, and keeping the choice.
// A browser plays sound only after a first tap, so a kept "on" starts with that tap.
// Nothing plays while the page is in the background.
import { TRACKS, GROUPS, scheduleBar, barSeconds, noise } from 'app/music';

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
  group: GROUPS.includes(saved.group) ? saved.group : ALL,    // which songs are played
  track: TRACKS.some((t) => t.id === saved.track) ? saved.track : TRACKS[0].id,    // the last one played
  bar: Number.isInteger(saved.bar) && saved.bar >= 0 ? saved.bar : 0,              // and where it was
};
if (!pool().some((t) => t.id === state.track)) [state.track, state.bar] = [pool()[0].id, 0];

// the songs of the chosen group
function pool() {
  return state.group === ALL ? TRACKS : TRACKS.filter((t) => t.group === state.group);
}
function keep() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private window: not kept */ }
}

let context = null;
let musicOut = null;    // volume of all music
let sfxOut = null;      // volume of all effects
let songOut = null;     // the song playing now, so it can be faded out alone
let nextBar = 0;        // number of the next bar to put in
let nextTime = 0;       // and when it starts
const history = [];     // songs heard, for "previous"
const counts = {};      // how often each effect played (for checking)

const current = () => TRACKS.find((t) => t.id === state.track);

function start() {
  if (!context) {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return false;
    context = new Audio();
    const limiter = context.createDynamicsCompressor();    // never too loud, also with many sounds at once
    limiter.threshold.value = -10;
    limiter.connect(context.destination);
    musicOut = context.createGain();
    sfxOut = context.createGain();
    musicOut.connect(limiter);
    sfxOut.connect(limiter);
  }
  setVolumes();
  if (context.state === 'suspended' && document.visibilityState === 'visible') context.resume();
  return true;
}

function setVolumes() {
  if (!context) return;
  musicOut.gain.value = state.musicOn ? state.musicVolume : 0;
  sfxOut.gain.value = state.sfxOn ? state.sfxVolume : 0;
}

// ----- the player -----

function newSongOut() {
  if (songOut) {
    const old = songOut;
    old.gain.setValueAtTime(old.gain.value, context.currentTime);
    old.gain.linearRampToValueAtTime(0, context.currentTime + 0.25);
    setTimeout(() => old.disconnect(), 400);
  }
  songOut = context.createGain();
  songOut.connect(musicOut);
}

function play(id, bar = 0) {
  state.track = id;
  state.bar = bar;
  nextBar = bar;
  if (context) {
    newSongOut();
    nextTime = context.currentTime + 0.15;
  }
  keep();
  drawPanel();
}

// the song one step on or back in the chosen group
function beside(step) {
  const songs = pool();
  return songs[(songs.findIndex((t) => t.id === state.track) + step + songs.length) % songs.length].id;
}

function following() {
  if (state.mode === 'one') return state.track;
  if (state.mode === 'order') return beside(1);
  // shuffle: any song of the group but one of the last few
  const songs = pool();
  const recent = new Set([state.track, ...history.slice(-Math.min(6, songs.length - 2))]);
  const others = songs.filter((t) => !recent.has(t.id));
  return others[Math.floor(Math.random() * others.length)].id;
}

function next() {
  history.push(state.track);
  if (history.length > 40) history.shift();
  play(following());
}

function previous() {
  play(history.pop() ?? beside(-1));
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

// puts the coming bars in a little ahead of time
function feed() {
  if (!context || !state.musicOn || context.state !== 'running') return;
  if (!songOut) { newSongOut(); nextBar = state.bar; nextTime = context.currentTime + 0.1; }
  if (nextTime < context.currentTime) nextTime = context.currentTime + 0.1;    // after a pause
  while (nextTime < context.currentTime + 0.7) {
    if (nextBar >= current().bars) {
      history.push(state.track);
      state.track = following();
      nextBar = 0;
      newSongOut();
      drawPanel();
    }
    const track = current();
    scheduleBar(context, songOut, track, nextBar, nextTime);
    state.bar = nextBar;
    nextTime += barSeconds(track);
    nextBar++;
    keep();
  }
}
setInterval(feed, 150);

function stopMusic() {
  if (!songOut) return;
  const old = songOut;
  songOut = null;
  old.gain.setValueAtTime(old.gain.value, context.currentTime);
  old.gain.linearRampToValueAtTime(0, context.currentTime + 0.25);
  setTimeout(() => old.disconnect(), 400);
}

// ----- effects -----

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

// a kept "on" waits for the first tap or key
function firstTap() {
  if (state.musicOn || state.sfxOn) start();
  if (context) {
    removeEventListener('pointerdown', firstTap, true);
    removeEventListener('keydown', firstTap, true);
  }
}
addEventListener('pointerdown', firstTap, true);
addEventListener('keydown', firstTap, true);

document.addEventListener('visibilitychange', () => {
  if (!context) return;
  if (document.visibilityState !== 'visible') context.suspend();
  else if (state.musicOn || state.sfxOn) context.resume();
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
  if (state.musicOn || state.sfxOn) start();
  setVolumes();
  if (which === 'musicOn' && !state.musicOn) stopMusic();
  if (which === 'sfxOn' && state.sfxOn) effect('open');
  drawPanel();
}

function drawPanel() {
  openButton.classList.toggle('playing', state.musicOn || state.sfxOn);
  if (panel.hidden) return;
  const scroll = panel.scrollTop;
  panel.textContent = '';
  const switches = element('div', undefined, 'switches');
  switches.append(
    button(state.musicOn ? '音乐：开' : '音乐：关', () => toggle('musicOn'), state.musicOn),
    button(state.sfxOn ? '音效：开' : '音效：关', () => toggle('sfxOn'), state.sfxOn),
  );
  panel.append(switches,
    slider('音乐音量', state.musicVolume, (v) => { state.musicVolume = v; }),
    slider('音效音量', state.sfxVolume, (v) => { state.sfxVolume = v; }));

  const groups = element('div', undefined, 'switches');
  for (const group of [ALL, ...GROUPS]) groups.append(button(group, () => choose(group), group === state.group));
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
  mode.addEventListener('change', () => { state.mode = mode.value; keep(); });
  move.append(button('上一首', previous), button('下一首', next), mode);
  panel.append(move);

  for (const group of GROUPS) {
    const mine = songs.filter((t) => t.group === group);
    if (!mine.length) continue;
    if (state.group === ALL) panel.append(element('h2', group));
    const list = element('div', undefined, 'songs');
    for (const track of mine) {
      const one = button(track.name, () => {
        if (!state.musicOn) { state.musicOn = true; start(); setVolumes(); }
        history.push(state.track);
        play(track.id);
      }, track.id === state.track);
      one.append(element('small', track.style));
      list.append(one);
    }
    panel.append(list);
  }
  panel.scrollTop = scroll;
}

openButton.addEventListener('click', () => drawPanel());    // main.js shows and hides the panel
drawPanel();

// lets a test look at what is going on, and render one effect into a silent offline context
window.simSound = {
  state,
  counts,
  context: () => context?.state ?? 'none',
  songPlaying: () => Boolean(songOut) && state.musicOn,
  effects: Object.keys(EFFECTS),
  renderEffect(name, offline) {
    const before = [context, sfxOut];
    [context, sfxOut] = [offline, offline.destination];
    EFFECTS[name](0.01);
    [context, sfxOut] = before;
  },
};
