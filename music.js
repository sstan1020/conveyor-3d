// Background music, made in the browser (no sound files). Every song is a few settings; its notes
// come from a seeded generator, so a song sounds the same every time. Works with any audio
// context, also an offline one for testing. No screen code here.

// drums: what plays on each 16th of a bar (k kick, s snare, h hat, . nothing)
const DRUMS = {
  none: [],
  soft: ['h...h...h...h...', 'k.......k.......'],
  beat: ['k...s...k...s...', 'h.h.h.h.h.h.h.h.'],
  lofi: ['k......k..k.....', '....s.......s...', 'h.h.h.hhh.h.h.h.'],
  march: ['k...k...k...k...', '..s...s...s.s.ss'],
  waltz: ['k...........', '....s...s...'],
  dance: ['k...k...k...k...', '....s.......s...', '..h...h...h...h.'],
};

const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11], penta: [0, 2, 4, 7, 9, 12, 14] };

// root: midi number of the key; chords: scale step of each bar's chord; bars: length of the song
const song = (id, name, bpm, root, scale, chords, drums, lead, bass, more = {}) => (
  { id, name, bpm, root, scale, chords, drums, lead, bass, pad: true, arp: false, beats: 4, bars: 32, ...more });

export const TRACKS = [
  song('morning', '晨光出线', 96, 60, 'major', [0, 4, 5, 3], 'soft', 'bell', 'half', { arp: true }),
  song('factory', '车间节拍', 112, 57, 'minor', [0, 5, 2, 6], 'beat', 'pluck', 'pulse'),
  song('light', '轻快输送', 124, 62, 'major', [0, 3, 4, 3], 'dance', 'square', 'octave'),
  song('night', '夜班灯光', 74, 55, 'minor', [0, 3, 5, 4], 'lofi', 'soft', 'half'),
  song('blue', '蓝色清晨', 84, 65, 'lydian', [0, 1, 0, 4], 'soft', 'flute', 'half', { arp: true }),
  song('waltz', '齿轮圆舞曲', 132, 60, 'major', [0, 3, 4, 0], 'waltz', 'bell', 'walk', { beats: 3, pad: false }),
  song('rain', '雨天仓库', 70, 53, 'dorian', [0, 3, 0, 6], 'lofi', 'pluck', 'half', { arp: true }),
  song('friday', '周五收工', 118, 64, 'major', [0, 5, 3, 4], 'dance', 'pluck', 'pulse'),
  song('bear', '小熊搬箱', 104, 67, 'penta', [0, 3, 4, 0], 'march', 'square', 'walk', { pad: false }),
  song('cloud', '云上分拣', 66, 58, 'lydian', [0, 4, 1, 0], 'none', 'bell', 'half', { arp: true }),
  song('merge', '慢慢汇流', 80, 62, 'dorian', [0, 6, 5, 3], 'soft', 'soft', 'half'),
  song('encoder', '快乐编码器', 128, 60, 'major', [0, 4, 1, 4], 'beat', 'square', 'octave', { arp: true }),
  song('stars', '星空传送带', 90, 52, 'minor', [0, 5, 3, 6], 'lofi', 'bell', 'pulse', { arp: true }),
  song('coffee', '午后咖啡', 92, 59, 'major', [1, 4, 0, 5], 'lofi', 'flute', 'walk'),
  song('robot', '机器人散步', 108, 50, 'dorian', [0, 0, 3, 4], 'march', 'square', 'pulse', { pad: false }),
  song('harbour', '海风码头', 100, 69, 'major', [0, 2, 3, 4], 'beat', 'flute', 'half'),
];

const frequency = (midi) => 440 * 2 ** ((midi - 69) / 12);

// note number of a step in the song's scale (steps may go past one octave)
function note(track, step, octave = 0) {
  const scale = SCALES[track.scale];
  const size = track.scale === 'penta' ? 5 : scale.length;
  const index = ((step % size) + size) % size;
  return track.root + scale[index] + 12 * (Math.floor(step / size) + octave);
}

function seeded(text) {
  let state = 2166136261;
  for (const ch of text) state = Math.imul(state ^ ch.charCodeAt(0), 16777619) >>> 0;
  return () => {
    state = (Math.imul(state, 48271) + 12345) >>> 0;
    return (state >>> 8) / 16777216;
  };
}

// the song's shape: 4 bars intro, then parts of 8 bars that go A A B A ...
function partOf(bar) {
  if (bar < 4) return 'intro';
  return Math.floor((bar - 4) / 8) % 4 === 2 ? 'B' : 'A';
}

const RHYTHMS = [[0, 4, 8, 12], [0, 3, 6, 8, 12], [0, 2, 4, 8, 10], [0, 6, 8, 14], [4, 6, 8, 12], [0, 8, 10, 12, 14], [0, 4, 6, 12]];

// All notes of one bar: { at (in 16ths), length (16ths), voice, midi, loud }
export function barNotes(track, bar) {
  const sixteenths = track.beats * 4;
  const chord = track.chords[bar % track.chords.length];
  const part = partOf(bar);
  const out = [];
  const add = (at, length, voice, midi, loud) => { if (at < sixteenths) out.push({ at, length, voice, midi, loud }); };

  if (track.pad) for (const step of [0, 2, 4]) add(0, sixteenths, 'pad', note(track, chord + step), 0.05);

  const bassRoot = note(track, chord, -2);
  if (track.bass === 'half') { add(0, sixteenths / 2, 'bass', bassRoot, 0.22); add(sixteenths / 2, sixteenths / 2, 'bass', bassRoot, 0.16); }
  if (track.bass === 'pulse') for (let at = 0; at < sixteenths; at += 2) add(at, 2, 'bass', bassRoot, at % 4 ? 0.12 : 0.2);
  if (track.bass === 'octave') for (let at = 0; at < sixteenths; at += 4) { add(at, 2, 'bass', bassRoot, 0.2); add(at + 2, 2, 'bass', bassRoot + 12, 0.12); }
  if (track.bass === 'walk') for (let at = 0, k = 0; at < sixteenths; at += 4, k++) add(at, 4, 'bass', note(track, chord + [0, 2, 4, 2][k % 4], -2), 0.2);

  if (track.arp && part !== 'intro') for (let at = 0; at < sixteenths; at += 2) add(at, 2, 'pluck', note(track, chord + [0, 2, 4, 7][(at / 2) % 4], 1), 0.035);

  // the tune: the same 8 bars every time a part comes back
  if (part !== 'intro') {
    const random = seeded(`${track.id}-${part}-${(bar - 4) % 8}`);
    const rhythm = RHYTHMS[Math.floor(random() * RHYTHMS.length)];
    let step = chord + [0, 2, 4][Math.floor(random() * 3)] + (part === 'B' ? 3 : 0);
    rhythm.forEach((at, i) => {
      const next = rhythm[i + 1] ?? sixteenths;
      add(at, Math.max(1, next - at), track.lead, note(track, step, 1), i === 0 ? 0.13 : 0.1);
      step += [-2, -1, -1, 1, 1, 2, 0][Math.floor(random() * 7)];
      step = Math.min(chord + 7, Math.max(chord - 3, step));
    });
  }

  const fill = bar % 8 === 3 ? 1 : 0;    // a small lift at the end of a phrase
  for (const line of DRUMS[track.drums]) {
    for (let at = 0; at < Math.min(sixteenths, line.length); at++) {
      const hit = line[at];
      if (hit === '.') continue;
      if (part === 'intro' && hit === 's') continue;
      add(at, 1, hit === 'k' ? 'kick' : hit === 's' ? 'snare' : 'hat', 0, hit === 'k' ? 0.32 : hit === 's' ? 0.12 : 0.05);
    }
  }
  if (fill && track.drums !== 'none' && part !== 'intro') for (const at of [sixteenths - 3, sixteenths - 1]) add(at, 1, 'snare', 0, 0.07);
  return out;
}

export const barSeconds = (track) => (track.beats * 60) / track.bpm;

const noiseBuffers = new WeakMap();
export function noise(context) {
  if (!noiseBuffers.has(context)) {
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = buffer.getChannelData(0);
    const random = seeded('noise');
    for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
    noiseBuffers.set(context, buffer);
  }
  return noiseBuffers.get(context);
}

// one sound with an envelope: quick rise, then falling to silence at the end
function shaped(context, out, time, loud, attack, length) {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(loud, time + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
  gain.connect(out);
  return gain;
}

function tone(context, to, time, length, type, hz, detune = 0) {
  const osc = context.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(hz, time);
  osc.detune.value = detune;
  osc.connect(to);
  osc.start(time);
  osc.stop(time + length + 0.05);
  return osc;
}

function lowpass(context, to, hz) {
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = hz;
  filter.connect(to);
  return filter;
}

function hiss(context, out, time, length, loud, type, hz) {
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = hz;
  filter.connect(shaped(context, out, time, loud, 0.002, length));
  const source = context.createBufferSource();
  source.buffer = noise(context);
  source.connect(filter);
  source.start(time, Math.random() * 0.5);
  source.stop(time + length + 0.02);
}

const VOICES = {
  kick(c, out, t, _length, _midi, loud) {
    tone(c, shaped(c, out, t, loud, 0.003, 0.22), t, 0.22, 'sine', 130).frequency.exponentialRampToValueAtTime(45, t + 0.12);
  },
  snare(c, out, t, _length, _midi, loud) { hiss(c, out, t, 0.16, loud, 'bandpass', 1800); },
  hat(c, out, t, _length, _midi, loud) { hiss(c, out, t, 0.05, loud, 'highpass', 7000); },
  bass(c, out, t, length, midi, loud) { tone(c, lowpass(c, shaped(c, out, t, loud, 0.01, length), 520), t, length, 'triangle', frequency(midi)); },
  pad(c, out, t, length, midi, loud) {
    const to = lowpass(c, shaped(c, out, t, loud, Math.min(0.5, length / 3), length + 0.2), 1100);
    for (const detune of [-7, 7]) tone(c, to, t, length + 0.2, 'sawtooth', frequency(midi), detune);
  },
  bell(c, out, t, length, midi, loud) {
    tone(c, shaped(c, out, t, loud, 0.004, length + 0.5), t, length + 0.5, 'sine', frequency(midi));
    tone(c, shaped(c, out, t, loud * 0.25, 0.004, 0.25), t, 0.25, 'sine', frequency(midi) * 2.76);
  },
  pluck(c, out, t, length, midi, loud) { tone(c, lowpass(c, shaped(c, out, t, loud, 0.004, Math.min(0.35, length + 0.1)), 3200), t, 0.4, 'triangle', frequency(midi)); },
  soft(c, out, t, length, midi, loud) { tone(c, shaped(c, out, t, loud, 0.05, length + 0.15), t, length + 0.15, 'sine', frequency(midi)); },
  square(c, out, t, length, midi, loud) { tone(c, lowpass(c, shaped(c, out, t, loud * 0.45, 0.008, length * 0.9 + 0.05), 2200), t, length, 'square', frequency(midi)); },
  flute(c, out, t, length, midi, loud) {
    const gain = shaped(c, out, t, loud, 0.06, length + 0.1);
    const osc = tone(c, gain, t, length + 0.1, 'sine', frequency(midi));
    const wobble = c.createOscillator();
    const depth = c.createGain();
    wobble.frequency.value = 5;
    depth.gain.value = 6;
    wobble.connect(depth);
    depth.connect(osc.detune);
    wobble.start(t);
    wobble.stop(t + length + 0.2);
  },
};

// Puts one bar into the audio context, starting at `time`. Returns the length of the bar.
export function scheduleBar(context, out, track, bar, time) {
  const sixteenth = barSeconds(track) / (track.beats * 4);
  for (const one of barNotes(track, bar)) {
    VOICES[one.voice](context, out, time + one.at * sixteenth, one.length * sixteenth, one.midi, one.loud);
  }
  return barSeconds(track);
}
