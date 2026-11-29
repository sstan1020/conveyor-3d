// Background music, made in the browser (no sound files): sixteen cheerful pieces in three groups
// (relaxed, Chinese New Year, Christmas), each with its own instruments, metre, groove and tune.
// Works with any audio context, also an offline one for testing. No screen code here.

// ----- notes -----

const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], penta: [0, 2, 4, 7, 9] };
// chords: [semitones above the key, kind]
const CHORDS = {
  I: [0, 'maj'], ii: [2, 'min'], iii: [4, 'min'], IV: [5, 'maj'], V: [7, 'maj'], vi: [9, 'min'], bVII: [10, 'maj'],
  Imaj7: [0, 'maj7'], I6: [0, 'six'], ii7: [2, 'm7'], II7: [2, 'dom'], iii7: [4, 'm7'], III7: [4, 'dom'],
  IVmaj7: [5, 'maj7'], V7: [7, 'dom'], vi7: [9, 'm7'], VI7: [9, 'dom'], I7: [0, 'dom'], IV7: [5, 'dom'],
};
const KINDS = { maj: [0, 4, 7, 12], min: [0, 3, 7, 12], dom: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], six: [0, 4, 7, 9] };

const frequency = (midi) => 440 * 2 ** ((midi - 69) / 12);
const words = (text) => text.trim().split(/\s+/);

// a tune bar: "degree:length ..." in sixteenths, "-" is a rest; degrees count up the scale from the key
function tuneBar(text) {
  let at = 0;
  const out = [];
  for (const word of words(text)) {
    const [what, length] = word.split(':');
    if (what !== '-') out.push({ at, length: Number(length), degree: parseInt(what, 10), sharp: what.endsWith('#') });
    at += Number(length);
  }
  return { notes: out, steps: at };
}
// a bass bar: R root, 3 third, 5 fifth, 6 sixth, 7 the chord's seventh, 8 octave, L the note under
// the next chord, "-" rest
function bassBar(text) {
  let at = 0;
  const out = [];
  for (const word of words(text)) {
    const [what, length] = word.split(':');
    if (what !== '-') out.push({ at, length: Number(length), what });
    at += Number(length);
  }
  return { notes: out, steps: at };
}

// ----- the pieces -----
// Three groups. The Christmas pieces and most of the New Year and relaxed ones are well-known old
// melodies that belong to everybody (public domain), each in its own band; the others are new.
// steps: sixteenths in a bar; beat: sixteenths in a beat (6 for six-eight); swing: how late the
// off-beats come (0..1 of a sixteenth); sections: bars of chords and tune; form: their order;
// pickup: the notes before the first bar. comp: the chord instrument: x = whole chord, 0 1 2 3 =
// one note of it; drums: one line each. level: evens out how loud the pieces are.

const piece = (id, name, group, style, more) => ({ id, name, group, style, steps: 16, beat: 4, swing: 0, scale: 'major', level: 1, ...more });

export const GROUPS = ['轻松', '新年', '圣诞'];

export const TRACKS = [
  // ----- relaxed -----
  piece('twinkle', '小星星', '轻松', '八音盒', {
    bpm: 108, root: 72, level: 1.2,
    lead: { voice: 'musicbox', loud: 0.13 }, comp: { voice: 'musicbox', loud: 0.032, octave: -1, pattern: '0.1.2.1.0.1.2.1.', hold: 4 },
    bass: { voice: 'softbass', loud: 0.13, line: 'R:8 5:8' }, pad: { voice: 'strings', loud: 0.02 },
    drums: { shaker: '....x.......x...' }, loud: { shaker: 0.025 },
    sections: {
      A: { chords: 'I IV IV I', tune: ['0:4 0:4 4:4 4:4', '5:4 5:4 4:8', '3:4 3:4 2:4 2:4', '1:4 1:4 0:8'] },
      B: { chords: 'I V7 I V7', tune: ['4:4 4:4 3:4 3:4', '2:4 2:4 1:8', '4:4 4:4 3:4 3:4', '2:4 2:4 1:8'] },
    },
    form: 'ABABA',
  }),
  piece('ode', '欢乐颂', '轻松', '口哨和尤克里里', {
    bpm: 124, root: 62, level: 1,
    lead: { voice: 'whistle', loud: 0.085 }, comp: { voice: 'ukulele', loud: 0.075, octave: 0, pattern: 'x..x..x.x.x..x..', hold: 3 },
    bass: { voice: 'upright', loud: 0.2, line: 'R:4 5:4 R:4 5:4' },
    drums: { softkick: 'x.......x.......', clap: '....x.......x...', shaker: 'x.x.x.x.x.x.x.x.' },
    loud: { softkick: 0.22, clap: 0.12, shaker: 0.022 },
    sections: {
      A: { chords: 'I V7 I V I V7 I I', tune: ['2:4 2:4 3:4 4:4', '4:4 3:4 2:4 1:4', '0:4 0:4 1:4 2:4', '2:6 1:2 1:8', '2:4 2:4 3:4 4:4', '4:4 3:4 2:4 1:4', '0:4 0:4 1:4 2:4', '1:6 0:2 0:8'] },
      B: { chords: 'V I V V7', tune: ['1:4 1:4 2:4 0:4', '1:4 2:2 3:2 2:4 0:4', '1:4 2:2 3:2 2:4 1:4', '0:4 1:4 -3:8'] },
      C: { chords: 'I V7 I I', tune: ['2:4 2:4 3:4 4:4', '4:4 3:4 2:4 1:4', '0:4 0:4 1:4 2:4', '1:6 0:2 0:8'] },
    },
    form: 'ABCBC',
  }),
  piece('danube', '蓝色多瑙河', '轻松', '圆舞曲', {
    bpm: 172, root: 62, steps: 12, level: 1.35,
    lead: { voice: 'strings', loud: 0.075 }, comp: { voice: 'pizz', loud: 0.07, octave: 0, pattern: '....x...x...', hold: 2 },
    bass: { voice: 'upright', loud: 0.21, line: 'R:4 -:8' },
    drums: { softkick: 'x...........', hat: '....x...x...' }, loud: { softkick: 0.16, hat: 0.025 },
    pickup: '-:8 0:4',
    sections: {
      A: { chords: 'I I I I I I V7 V7', tune: ['0:4 2:4 4:4', '4:4 11:4 11:4', '-:4 9:4 9:4', '-:4 0:4 0:4', '0:4 2:4 4:4', '4:4 11:4 11:4', '-:4 10:4 10:4', '-:4 -1:4 -1:4'] },
      B: { chords: 'V7 V7 V7 V7 V7 V7 I I', tune: ['-1:4 1:4 5:4', '5:4 12:4 12:4', '-:4 10:4 10:4', '-:4 -1:4 -1:4', '-1:4 1:4 5:4', '5:4 12:4 12:4', '-:4 9:4 9:4', '-:4 0:4 0:4'] },
    },
    form: 'ABABA',
  }),
  piece('blue', '蓝天好天气', '轻松', '波萨诺瓦', {
    bpm: 124, root: 65, level: 0.78,
    lead: { voice: 'flute', loud: 0.13 }, comp: { voice: 'nylon', loud: 0.075, octave: 0, pattern: 'x..x..x...x..x..', hold: 3 },
    bass: { voice: 'upright', loud: 0.2, line: 'R:6 R:2 5:6 5:2' },
    drums: { rim: 'x..x..x...x..x..', shaker: 'xxxxxxxxxxxxxxxx', softkick: 'x..xx..xx..xx..x' },
    loud: { rim: 0.09, shaker: 0.018, softkick: 0.13 },
    sections: {
      A: { chords: 'Imaj7 VI7 ii7 V7', tune: ['-:2 4:2 6:3 7:3 6:2 4:4', '-:2 5:2 7:3 9:3 7:2 5:4', '-:2 3:2 5:3 8:3 7:2 5:4', '6:6 4:2 8:8'] },
      B: { chords: 'IVmaj7 III7 vi7 II7', tune: ['9:3 9:3 10:2 9:4 7:4', '8:3 8:3 9:2 8:4 6:4', '7:3 7:3 9:2 11:4 12:4', '10:6 8:2 5:8'] },
    },
    form: 'AABABA',
  }),
  piece('rain', '雨后彩虹', '轻松', '轻松摇摆', {
    bpm: 90, root: 58, swing: 0.55, level: 1.12,
    lead: { voice: 'vibes', loud: 0.13 }, comp: { voice: 'epiano', loud: 0.055, octave: 0, pattern: 'x......x..x.....', hold: 5 },
    bass: { voice: 'softbass', loud: 0.2, line: 'R:6 R:2 -:2 5:2 7:2 L:2' },
    drums: { softkick: 'x......x..x.....', brush: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
    loud: { softkick: 0.24, brush: 0.11, hat: 0.022 },
    sections: {
      A: { chords: 'IVmaj7 iii7 ii7 Imaj7', tune: ['-:4 9:2 7:2 10:6 9:2', '-:4 8:2 6:2 9:6 8:2', '-:2 5:2 7:2 8:2 10:4 12:4', '11:10 -:6'] },
      B: { chords: 'ii7 V7 iii7 VI7', tune: ['8:3 10:1 12:4 10:2 8:6', '11:3 13:1 15:4 13:2 11:6', '9:2 11:2 13:2 11:2 9:4 11:4', '12:4 11:2 9:2 7:8'] },
    },
    form: 'AABABA',
  }),
  piece('harbour', '海风码头', '轻松', '热带钢鼓', {
    bpm: 116, root: 67, level: 1.1,
    lead: { voice: 'steel', loud: 0.13 }, comp: { voice: 'marimba', loud: 0.075, octave: 0, pattern: '0..2..1.0..2..3.', hold: 2 },
    bass: { voice: 'softbass', loud: 0.2, line: 'R:3 R:3 5:2 8:3 5:3 R:2' },
    drums: { softkick: 'x.....x.x.....x.', conga: '...x..xx...x..xx', shaker: 'x.xxx.xxx.xxx.xx', cowbell: 'x...x..x..x.x...' },
    loud: { softkick: 0.24, conga: 0.14, shaker: 0.025, cowbell: 0.03 },
    sections: {
      A: { chords: 'I IV V I', tune: ['4:3 4:3 2:2 4:3 7:3 4:2', '5:3 5:3 3:2 5:3 7:3 10:2', '8:3 8:3 6:2 8:3 11:3 8:2', '7:3 4:3 2:2 0:8'] },
      B: { chords: 'IV I ii V', tune: ['10:2 10:1 10:1 -:2 12:2 10:3 7:3 -:2', '9:2 9:1 9:1 -:2 11:2 9:3 4:3 -:2', '8:3 10:3 12:2 15:3 12:3 10:2', '11:3 8:3 6:2 4:3 8:3 11:2'] },
    },
    form: 'AABABA',
  }),

  // ----- Chinese New Year -----
  piece('xinnian', '新年好', '新年', '扬琴和笙', {
    bpm: 128, root: 65, steps: 12, level: 1.05,
    lead: { voice: 'yangqin', loud: 0.12 }, comp: { voice: 'sheng', loud: 0.03, octave: 0, pattern: 'x.......x...', hold: 3 },
    bass: { voice: 'softbass', loud: 0.18, line: 'R:4 5:4 5:4' },
    drums: { bigdrum: 'x.......x...', wood: '....x...x.x.', smallgong: '....x.......' },
    loud: { bigdrum: 0.26, wood: 0.1, smallgong: 0.07 },
    sections: {
      A: { chords: 'I I I V7 V7 I V7 I', tune: ['0:2 0:2 0:4 -3:4', '2:2 2:2 2:4 0:4', '0:2 2:2 4:4 4:4', '3:2 2:2 1:8', '1:2 2:2 3:4 3:4', '2:2 1:2 2:4 0:4', '0:2 2:2 1:4 -3:4', '-1:2 1:2 0:8'] },
    },
    form: 'AAAA',
  }),
  piece('molihua', '茉莉花', '新年', '笛子和古筝', {
    bpm: 76, root: 62, level: 1.05,
    lead: { voice: 'dizi', loud: 0.1 }, comp: { voice: 'zheng', loud: 0.075, octave: 0, pattern: '0.2.3.2.1.2.3.2.', hold: 4 },
    bass: { voice: 'softbass', loud: 0.14, line: 'R:8 5:8' }, pad: { voice: 'strings', loud: 0.02 },
    drums: { wood: '........x.......' }, loud: { wood: 0.07 },
    sections: {
      A: { chords: 'I I I I', tune: ['2:4 2:2 4:2 5:2 7:2 7:2 5:2', '4:4 4:2 5:2 4:8', '2:4 2:2 4:2 5:2 7:2 7:2 5:2', '4:4 4:2 5:2 4:8'] },
      B: { chords: 'I IV I I', tune: ['4:4 4:4 4:4 2:2 4:2', '5:4 5:4 4:8', '2:4 1:2 2:2 4:4 2:2 1:2', '0:4 0:2 1:2 0:8'] },
      C: { chords: 'V I V I V V', tune: ['2:2 1:2 0:2 2:2 1:6 2:2', '4:4 5:2 7:2 4:8', '1:4 2:2 4:2 1:2 2:2 0:2 -2:2', '-3:8 -2:4 0:4', '1:6 2:2 0:2 1:2 0:2 -2:2', '-3:16'] },
    },
    form: 'ABC',
  }),
  piece('yingchun', '迎春曲', '新年', '二胡和琵琶', {
    bpm: 120, root: 62, scale: 'penta', level: 1.1,
    lead: { voice: 'erhu', loud: 0.085 }, comp: { voice: 'pipa', loud: 0.065, octave: 0, pattern: '0.2.3.2.0.2.3.12', hold: 2 },
    bass: { voice: 'softbass', loud: 0.18, line: 'R:4 R:2 R:2 5:4 8:4' },
    drums: { wood: 'x..x..x.x.x.x...', smallgong: '......x.......x.', shaker: 'x.x.x.x.x.x.x.x.', bigdrum: 'x.......x.....x.' },
    loud: { wood: 0.1, smallgong: 0.07, shaker: 0.03, bigdrum: 0.15 },
    sections: {
      A: { chords: 'I I V I', tune: ['5:2 5:2 7:2 5:2 3:4 5:4', '8:3 7:1 5:2 3:2 5:8', '4:2 5:2 7:2 8:2 7:2 5:2 4:4', '5:2 3:2 2:2 3:2 0:8'] },
      B: { chords: 'vi IV I V', tune: ['8:4 10:2 8:2 7:4 5:4', '7:2 8:2 7:2 5:2 3:8', '5:1 5:1 5:2 3:2 5:2 7:2 8:2 10:4', '9:2 8:2 7:2 5:2 4:8'] },
    },
    form: 'AABABA',
  }),
  piece('luogu', '锣鼓闹新春', '新年', '唢呐锣鼓', {
    bpm: 118, root: 62, steps: 8, scale: 'penta', level: 0.57,
    lead: { voice: 'suona', loud: 0.07 }, comp: { voice: 'sheng', loud: 0.026, octave: 0, pattern: 'x...x...', hold: 2 },
    bass: { voice: 'tuba', loud: 0.18, line: 'R:2 -:2 5:2 -:2' },
    drums: { bigdrum: 'x..xx.x.', tom: '..x...xx', smallgong: '..x...x.', cncymbal: 'x...x.x.', gong: 'x.......' },
    loud: { bigdrum: 0.28, tom: 0.12, smallgong: 0.06, cncymbal: 0.06, gong: 0.08 },
    sections: {
      A: { chords: 'I I I I', tune: ['5:2 5:2 3:2 5:2', '4:1 3:1 2:2 3:4', '5:2 5:2 6:2 7:2', '5:1 4:1 3:2 5:4'] },
      B: { chords: 'vi IV I I', tune: ['7:2 6:1 5:1 7:4', '5:2 4:1 3:1 5:4', '3:1 3:1 4:2 5:2 3:2', '2:1 1:1 2:2 0:4'] },
    },
    form: 'AABABAAB',
  }),
  piece('auld', '友谊地久天长', '新年', '手风琴和竖琴', {
    bpm: 96, root: 65, level: 0.84,
    lead: { voice: 'accordion', loud: 0.13 }, comp: { voice: 'harp', loud: 0.06, octave: 0, pattern: '0..1..2.3...2...', hold: 5 },
    bass: { voice: 'upright', loud: 0.18, line: 'R:6 R:2 5:4 8:4' }, pad: { voice: 'strings', loud: 0.024 },
    drums: { brush: '....x.......x.x.', softkick: 'x.......x.......' }, loud: { brush: 0.07, softkick: 0.12 },
    pickup: '-:12 -3:4',
    sections: {
      A: { chords: 'I V7 I IV I V7 IV I', tune: ['0:6 0:2 0:4 2:4', '1:6 0:2 1:4 2:4', '0:6 0:2 2:4 4:4', '5:12 5:4', '4:6 2:2 2:4 0:4', '1:6 0:2 1:4 2:4', '0:6 -2:2 -2:4 -3:4', '0:12 -3:4'] },
      B: { chords: 'I V7 I IV I V7 IV I', tune: ['4:6 2:2 2:4 0:4', '1:6 0:2 1:4 5:4', '4:6 2:2 2:4 4:4', '5:12 7:4', '4:6 2:2 2:4 0:4', '1:6 0:2 1:4 2:4', '0:6 -2:2 -2:4 -3:4', '0:12 -3:4'] },
    },
    form: 'ABAB',
  }),

  // ----- Christmas -----
  piece('jingle', '铃儿响叮当', '圣诞', '雪橇铃和钟琴', {
    bpm: 168, root: 67, level: 1.5,
    lead: { voice: 'glock', loud: 0.1 }, comp: { voice: 'nylon', loud: 0.065, octave: 0, pattern: '....x.......x.x.', hold: 2 },
    bass: { voice: 'upright', loud: 0.2, line: 'R:4 -:4 5:4 -:4' },
    drums: { sleigh: 'x.x.x.x.x.x.x.x.', softkick: 'x.......x.......', clap: '....x.......x...' },
    loud: { sleigh: 0.06, softkick: 0.2, clap: 0.09 },
    sections: {
      A: { chords: 'I I I IV IV V7 V7 I', tune: ['-3:4 2:4 1:4 0:4', '-3:12 -3:2 -3:2', '-3:4 2:4 1:4 0:4', '-2:16', '-2:4 3:4 2:4 1:4', '-1:16', '4:4 4:4 3:4 1:4', '2:16'] },
      B: { chords: 'I I I I IV I II7 V7', tune: ['2:4 2:4 2:8', '2:4 2:4 2:8', '2:4 4:4 0:6 1:2', '2:16', '3:4 3:4 3:6 3:2', '3:4 2:4 2:4 2:2 2:2', '2:4 1:4 1:4 2:4', '1:8 4:8'] },
      C: { chords: 'I I I I IV I V7 I', tune: ['2:4 2:4 2:8', '2:4 2:4 2:8', '2:4 4:4 0:6 1:2', '2:16', '3:4 3:4 3:6 3:2', '3:4 2:4 2:4 2:2 2:2', '4:4 4:4 3:4 1:4', '0:16'] },
    },
    form: 'ABCBC',
  }),
  piece('wish', '祝你圣诞快乐', '圣诞', '铜管圆舞', {
    bpm: 146, root: 67, steps: 12, level: 0.76,
    lead: { voice: 'brass', loud: 0.075 }, comp: { voice: 'pizz', loud: 0.07, octave: 0, pattern: '....x...x...', hold: 2 },
    bass: { voice: 'tuba', loud: 0.18, line: 'R:4 -:8' },
    drums: { sleigh: '....x...x...', march: '..........xx' }, loud: { sleigh: 0.07, march: 0.05 },
    pickup: '-:8 -3:4',
    sections: {
      A: { chords: 'I IV II7 V III7 vi V7 I', tune: ['0:4 0:2 1:2 0:2 -1:2', '-2:4 -2:4 -2:4', '1:4 1:2 2:2 1:2 0:2', '-1:4 -3:4 -3:4', '2:4 2:2 3:2 2:2 1:2', '0:4 -2:4 -3:2 -3:2', '-2:4 1:4 -1:4', '0:8 -3:4'] },
      B: { chords: 'I V ii V I V V7 I', tune: ['0:4 0:4 0:4', '-1:8 -1:4', '0:4 -1:4 -2:4', '-3:8 1:4', '2:4 1:4 0:4', '4:4 -3:4 -3:2 -3:2', '-2:4 1:4 -1:4', '0:8 -3:4'] },
    },
    form: 'ABABA',
  }),
  piece('deck', '装点厅堂', '圣诞', '合唱和风琴', {
    bpm: 126, root: 65, level: 0.74,
    lead: { voice: 'choir', loud: 0.09 }, comp: { voice: 'organ', loud: 0.035, octave: 0, pattern: 'x...x...x...x...', hold: 3 },
    bass: { voice: 'softbass', loud: 0.18, line: 'R:4 5:4 R:4 5:4' },
    drums: { sleigh: '..x...x...x...x.', chime: 'x...............' }, loud: { sleigh: 0.06, chime: 0.05 },
    sections: {
      A: { chords: 'I I V7 I', tune: ['4:6 3:2 2:4 1:4', '0:4 1:4 2:4 0:4', '1:2 2:2 3:2 1:2 2:6 1:2', '0:4 -1:4 0:8'] },
      B: { chords: 'V7 I II7 V', tune: ['1:6 2:2 3:4 1:4', '2:6 3:2 4:4 1:4', '2:2 3#:2 4:4 5:2 6:2 7:4', '6:4 5:4 4:8'] },
      C: { chords: 'I I IV I', tune: ['4:6 3:2 2:4 1:4', '0:4 1:4 2:4 0:4', '5:2 5:2 5:2 5:2 4:6 3:2', '2:4 1:4 0:8'] },
    },
    form: 'AABCAABC',
  }),
  piece('joy', '普世欢腾', '圣诞', '管钟和铜管', {
    bpm: 100, root: 62, level: 0.8,
    lead: { voice: 'tubular', loud: 0.13 }, comp: { voice: 'horn', loud: 0.04, octave: 0, pattern: 'x.......x.......', hold: 6 },
    bass: { voice: 'tuba', loud: 0.075, line: 'R:8 5:8' },
    drums: { timpani: 'x...........x.x.', cymbal: 'x...............', chime: '........x.......' }, loud: { timpani: 0.07, cymbal: 0.045, chime: 0.05 },
    sections: {
      A: { chords: 'I I V I', tune: ['7:4 6:3 5:1 4:6 3:2', '2:4 1:4 0:6 4:2', '5:6 5:2 6:6 6:2', '7:12 7:2 7:2'] },
      B: { chords: 'I I', tune: ['7:2 6:2 5:2 4:2 4:3 3:1 2:2 7:2', '7:2 6:2 5:2 4:2 4:3 3:1 2:2 2:2'] },
      C: { chords: 'I V7 I V7', tune: ['2:2 2:2 2:2 2:2 2:1 3:1 4:6', '3:1 2:1 1:2 1:2 1:2 1:2 1:1 2:1 3:4', '2:1 1:1 0:2 7:4 5:2 4:3 3:1 2:2', '3:4 2:4 1:4 0:4'] },
    },
    form: 'ABCABC',
  }),
  piece('silent', '平安夜', '圣诞', '钢片琴和竖琴', {
    bpm: 52, root: 60, steps: 12, beat: 6, level: 1.45,
    lead: { voice: 'celesta', loud: 0.13 }, comp: { voice: 'harp', loud: 0.055, octave: 0, pattern: '0.1.2.3.2.1.', hold: 6 },
    bass: { voice: 'softbass', loud: 0.12, line: 'R:12' }, pad: { voice: 'choir', loud: 0.016 },
    drums: {}, loud: {},
    sections: {
      A: { chords: 'I I V7 I IV I IV I V7 I V7 I', tune: ['4:3 5:1 4:2 2:6', '4:3 5:1 4:2 2:6', '8:4 8:2 6:6', '7:4 7:2 4:6', '5:4 5:2 7:3 6:1 5:2', '4:3 5:1 4:2 2:6', '5:4 5:2 7:3 6:1 5:2', '4:3 5:1 4:2 2:6', '8:4 8:2 10:3 8:1 6:2', '7:6 9:6', '7:2 4:2 2:2 4:3 3:1 1:2', '0:12'] },
    },
    form: 'AA',
  }),
];

// intro of two bars, then the sections in the order of the form
const INTRO = 2;
const parsed = new Map();    // track id -> its sections, read once
function partsOf(track) {
  if (!parsed.has(track.id)) {
    const read = (section) => ({ chords: words(section.chords).map((name) => CHORDS[name]), tune: section.tune.map(tuneBar) });
    const sections = Object.fromEntries(Object.entries(track.sections).map(([name, section]) => [name, read(section)]));
    const order = [...track.form].flatMap((name, section) => sections[name].tune.map((_, index) => ({ name, index, section })));
    parsed.set(track.id, { sections, order, bass: bassBar(track.bass.line), pickup: track.pickup ? tuneBar(track.pickup) : null });
  }
  return parsed.get(track.id);
}
for (const track of TRACKS) track.bars = INTRO + partsOf(track).order.length;

function degreeNote(track, degree) {
  const scale = SCALES[track.scale];
  const size = scale.length;
  return track.root + scale[((degree % size) + size) % size] + 12 * Math.floor(degree / size);
}
const chordRoot = (track, chord) => track.root - 12 + (chord[0] > 6 ? chord[0] - 12 : chord[0]);    // kept in one octave

// the number of a bar -> which section and which of its bars
function placeOf(track, bar) {
  const { order } = partsOf(track);
  if (bar < INTRO) return { intro: true, ...order[0] };
  return { intro: false, ...order[(bar - INTRO) % order.length] };
}

// All notes of one bar: { at (in sixteenths), length (sixteenths), voice, midi, loud }
export function barNotes(track, bar) {
  const parts = partsOf(track);
  const place = placeOf(track, bar);
  const part = parts.sections[place.name];
  const chord = part.chords[place.index];
  const following = placeOf(track, bar + 1);
  const nextChord = parts.sections[following.name].chords[following.index];
  const root = chordRoot(track, chord);
  const tones = KINDS[chord[1]];
  const out = [];
  const add = (at, length, voice, midi, loud) => { if (at < track.steps) out.push({ at, length, voice, midi, loud: loud * track.level }); };

  if (track.pad) for (const i of [0, 1, 2]) add(0, track.steps, track.pad.voice, root + 12 + tones[i], track.pad.loud);

  const { comp } = track;
  for (let at = 0; at < track.steps; at++) {
    const what = comp.pattern[at];
    if (what === '.') continue;
    const base = root + 12 + 12 * comp.octave;
    if (what === 'x') for (const i of [0, 1, 2, ...(tones[3] === 12 ? [] : [3])]) add(at, comp.hold, comp.voice, base + tones[i], comp.loud);
    else add(at, comp.hold, comp.voice, base + tones[Number(what)], comp.loud * 1.4);
  }

  const bassNote = { R: tones[0], 3: tones[1], 5: tones[2], 6: 9, 7: tones[3] === 12 ? 10 : tones[3], 8: 12,
    L: chordRoot(track, nextChord) - root - 1 };
  for (const note of parts.bass.notes) add(note.at, note.length, track.bass.voice, root - 12 + bassNote[note.what], track.bass.loud);

  const tune = (note, loud) => add(note.at, note.length, track.lead.voice, degreeNote(track, note.degree) + (note.sharp ? 1 : 0), loud);
  if (!place.intro) {
    const high = place.section >= 3;    // the later rounds: a second voice under the long notes
    for (const note of part.tune[place.index].notes) {
      tune(note, track.lead.loud);
      if (high && note.length >= 4 && !note.sharp) add(note.at, note.length, track.lead.voice, degreeNote(track, note.degree - 2), track.lead.loud * 0.4);
    }
  } else if (bar === INTRO - 1 && parts.pickup) {
    for (const note of parts.pickup.notes) tune(note, track.lead.loud);
  }

  for (const [drum, line] of Object.entries(track.drums)) {
    for (let at = 0; at < track.steps; at++) {
      if (line[at] !== 'x') continue;
      if (place.intro && bar === 0 && !['shaker', 'hat', 'sleigh', 'wood'].includes(drum) && at < track.steps / 2) continue;
      add(at, 1, drum, 0, track.loud[drum]);
    }
  }
  // a small lift before a new section
  if (!place.intro && place.index === part.tune.length - 1) {
    const kit = ['march', 'tom', 'bigdrum', 'conga', 'clap', 'rim', 'brush', 'timpani', 'wood'].find((d) => d in track.drums);
    if (kit) for (const at of [track.steps - 3, track.steps - 1]) add(at, 1, kit, 0, track.loud[kit] * 0.7);
  }
  return out;
}

export const barSeconds = (track) => (track.steps / track.beat) * (60 / track.bpm);

// ----- the instruments -----

const noiseBuffers = new WeakMap();
export function noise(context) {
  if (!noiseBuffers.has(context)) {
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = buffer.getChannelData(0);
    let state = 12345;
    for (let i = 0; i < data.length; i++) {
      state = (Math.imul(state, 48271) + 12345) >>> 0;
      data[i] = (state >>> 8) / 8388608 - 1;
    }
    noiseBuffers.set(context, buffer);
  }
  return noiseBuffers.get(context);
}

// a plucked string (Karplus and Strong): a burst of noise going round, losing its brightness
const strings = new WeakMap();
function stringSound(context, midi, soft, keep) {
  if (!strings.has(context)) strings.set(context, new Map());
  const made = strings.get(context);
  const key = `${midi}-${soft}-${keep}`;
  if (!made.has(key)) {
    const rate = context.sampleRate;
    const buffer = context.createBuffer(1, Math.floor(rate * 0.9), rate);
    const data = buffer.getChannelData(0);
    const length = Math.max(2, Math.round(rate / frequency(midi)));
    const ring = new Float32Array(length);
    let state = midi * 7919 + 1;
    let before = 0;
    for (let i = 0; i < length; i++) {
      state = (Math.imul(state, 48271) + 12345) >>> 0;
      before = soft * before + (1 - soft) * ((state >>> 8) / 8388608 - 1);    // a softer pick: less hiss
      ring[i] = before;
    }
    let level = 0;
    for (let i = 0; i < length; i++) level = Math.max(level, Math.abs(ring[i]));
    for (let i = 0, at = 0; i < data.length; i++, at = (at + 1) % length) {
      const next = ring[(at + 1) % length];
      data[i] = ring[at] / level;
      ring[at] = (ring[at] + next) * 0.5 * keep;
    }
    made.set(key, buffer);
  }
  return made.get(key);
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
// ... or one that holds its strength and lets go at the end (wind and bowed instruments)
function held(context, out, time, loud, attack, length, release = 0.06) {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(loud, time + attack);
  gain.gain.setValueAtTime(loud, time + Math.max(attack, length - release));
  gain.gain.linearRampToValueAtTime(0.0001, time + Math.max(attack, length) + release);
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
  osc.stop(time + length + 0.1);
  return osc;
}

function filtered(context, to, type, hz, q = 0.7) {
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = hz;
  filter.Q.value = q;
  filter.connect(to);
  return filter;
}

// slow swinging of the pitch (vibrato, cents) or of the strength (tremolo)
function swinging(context, target, time, length, speed, depth, after = 0) {
  const wave = context.createOscillator();
  const amount = context.createGain();
  wave.frequency.value = speed;
  amount.gain.setValueAtTime(0, time);
  amount.gain.linearRampToValueAtTime(depth, time + after + 0.01);
  wave.connect(amount);
  amount.connect(target);
  wave.start(time);
  wave.stop(time + length + 0.2);
}

// a second wave that bends the first one quickly: bells, electric piano, steel drums
function bent(context, out, time, length, hz, ratio, strength, fade, loud, attack = 0.004) {
  const carrier = tone(context, shaped(context, out, time, loud, attack, length), time, length, 'sine', hz);
  const mod = context.createOscillator();
  const amount = context.createGain();
  mod.frequency.value = hz * ratio;
  amount.gain.setValueAtTime(hz * strength, time);
  amount.gain.exponentialRampToValueAtTime(hz * 0.01, time + fade);
  mod.connect(amount);
  amount.connect(carrier.frequency);
  mod.start(time);
  mod.stop(time + length + 0.1);
  return carrier;
}

function hiss(context, out, time, length, loud, type, hz, q = 0.7, attack = 0.002) {
  const filter = filtered(context, shaped(context, out, time, loud, attack, length), type, hz, q);
  const source = context.createBufferSource();
  source.buffer = noise(context);
  source.connect(filter);
  source.start(time, (time * 13.7) % 0.4);    // another piece of the noise each time
  source.stop(time + length + 0.02);
}

function plucked(context, out, time, length, midi, loud, soft, keep, bright) {
  const source = context.createBufferSource();
  source.buffer = stringSound(context, midi, soft, keep);
  source.connect(filtered(context, shaped(context, out, time, loud, 0.002, Math.min(0.9, length + 0.35)), 'lowpass', bright));
  source.start(time);
  source.stop(time + Math.min(0.9, length + 0.4));
  return source;
}

const drop = (osc, time, to, over) => { osc.frequency.exponentialRampToValueAtTime(to, time + over); return osc; };

const VOICES = {
  // keys and mallets
  musicbox(c, o, t, len, m, v) { bent(c, o, t, len + 0.9, frequency(m), 3.01, 0.7, 0.2, v); tone(c, shaped(c, o, t, v * 0.18, 0.002, 0.5), t, 0.5, 'sine', frequency(m) * 5.4); },
  vibes(c, o, t, len, m, v) { const g = shaped(c, o, t, v, 0.006, len + 0.7); swinging(c, g.gain, t, len + 0.7, 5.5, v * 0.25, 0.15); tone(c, g, t, len + 0.7, 'sine', frequency(m)); tone(c, shaped(c, o, t, v * 0.22, 0.003, 0.18), t, 0.18, 'sine', frequency(m) * 4); },
  marimba(c, o, t, _len, m, v) { tone(c, shaped(c, o, t, v, 0.003, 0.34), t, 0.34, 'sine', frequency(m)); tone(c, shaped(c, o, t, v * 0.35, 0.002, 0.07), t, 0.07, 'sine', frequency(m) * 3.93); },
  steel(c, o, t, len, m, v) { const osc = bent(c, o, t, Math.min(0.75, len + 0.3), frequency(m), 2, 1.1, 0.25, v, 0.012); osc.frequency.setValueAtTime(frequency(m) * 1.03, t); osc.frequency.exponentialRampToValueAtTime(frequency(m), t + 0.05); tone(c, shaped(c, o, t, v * 0.2, 0.01, 0.3), t, 0.3, 'sine', frequency(m) * 2.995); },
  epiano(c, o, t, len, m, v) { bent(c, o, t, len + 0.45, frequency(m), 1, 1.4, 0.35, v, 0.008); tone(c, shaped(c, o, t, v * 0.08, 0.002, 0.12), t, 0.12, 'sine', frequency(m) * 8); },
  organ(c, o, t, len, m, v) { const g = held(c, o, t, v, 0.008, len * 0.85, 0.03); for (const [k, s] of [[1, 1], [2, 0.55], [3, 0.35], [4, 0.2], [6, 0.1]]) tone(c, filtered(c, g, 'lowpass', 5000), t, len, 'sine', frequency(m) * k).detune.value = (k - 1) * 0.5; },
  // plucked strings
  nylon(c, o, t, len, m, v) { plucked(c, o, t, len, m, v, 0.55, 0.996, 3200); },
  pizz(c, o, t, _len, m, v) { plucked(c, o, t, 0.05, m, v * 1.2, 0.65, 0.985, 2200); },
  zheng(c, o, t, len, m, v) { const s = plucked(c, o, t, len + 0.2, m, v, 0.15, 0.997, 6500); s.playbackRate.setValueAtTime(1.012, t); s.playbackRate.exponentialRampToValueAtTime(1, t + 0.09); },
  // wind and bellows
  flute(c, o, t, len, m, v) { const g = held(c, o, t, v, 0.05, len * 0.92, 0.07); const osc = tone(c, g, t, len + 0.1, 'sine', frequency(m)); swinging(c, osc.detune, t, len, 5, 9, 0.12); tone(c, held(c, o, t, v * 0.08, 0.04, len * 0.9), t, len, 'sine', frequency(m) * 2); hiss(c, o, t, 0.07, v * 0.12, 'bandpass', frequency(m) * 2, 3, 0.01); },
  whistle(c, o, t, len, m, v) { const g = held(c, o, t, v, 0.018, len * 0.85, 0.035); const osc = tone(c, g, t, len + 0.05, 'sine', frequency(m + 12)); osc.frequency.setValueAtTime(frequency(m + 12) * 0.95, t); osc.frequency.exponentialRampToValueAtTime(frequency(m + 12), t + 0.035); swinging(c, osc.detune, t, len, 6.5, 14, 0.1); },
  dizi(c, o, t, len, m, v) { const g = held(c, o, t, v, 0.025, len * 0.88, 0.05); const osc = tone(c, g, t, len, 'triangle', frequency(m + 12)); osc.frequency.setValueAtTime(frequency(m + 14), t); osc.frequency.setValueAtTime(frequency(m + 12), t + 0.035); swinging(c, osc.detune, t, len, 6, 18, 0.14); tone(c, filtered(c, held(c, o, t, v * 0.12, 0.02, len * 0.85), 'bandpass', 3400, 4), t, len, 'sawtooth', frequency(m + 12)); },
  brass(c, o, t, len, m, v) { const g = held(c, o, t, v, 0.035, len * 0.85, 0.07); const f = filtered(c, g, 'lowpass', 500, 1.2); f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(3600, t + 0.07); f.frequency.linearRampToValueAtTime(1800, t + 0.3); for (const d of [-6, 6]) tone(c, f, t, len, 'sawtooth', frequency(m), d); },
  horn(c, o, t, len, m, v) { const g = held(c, o, t, v, 0.03, len * 0.8, 0.05); tone(c, filtered(c, g, 'lowpass', 1100), t, len, 'sawtooth', frequency(m)); },
  strings(c, o, t, len, m, v) { const g = held(c, o, t, v, Math.min(0.45, len / 3), len, 0.25); const f = filtered(c, g, 'lowpass', 1500); for (const d of [-11, 0, 11]) tone(c, f, t, len + 0.2, 'sawtooth', frequency(m), d); },
  // electronic
  // bells and soft keys
  glock(c, o, t, len, m, v) { tone(c, shaped(c, o, t, v, 0.002, len + 0.55), t, len + 0.55, 'sine', frequency(m + 12)); tone(c, shaped(c, o, t, v * 0.22, 0.001, 0.16), t, 0.16, 'sine', frequency(m + 12) * 2.76); },
  celesta(c, o, t, len, m, v) { tone(c, shaped(c, o, t, v, 0.006, len + 0.8), t, len + 0.8, 'sine', frequency(m)); tone(c, shaped(c, o, t, v * 0.16, 0.003, 0.5), t, 0.5, 'sine', frequency(m) * 4.01); },
  tubular(c, o, t, len, m, v) { for (const [k, s, fade] of [[1, 1, 1.3], [2.01, 0.35, 0.8], [2.99, 0.22, 0.55], [4.2, 0.12, 0.3]]) tone(c, shaped(c, o, t, v * s, 0.003, Math.max(fade, len * 0.8)), t, Math.max(fade, len), 'sine', frequency(m) * k); },
  // more strings and voices
  ukulele(c, o, t, _len, m, v) { plucked(c, o, t + (m % 12) * 0.0022, 0.1, m + 12, v, 0.3, 0.993, 4800); },
  harp(c, o, t, len, m, v) { plucked(c, o, t, len + 0.4, m, v, 0.45, 0.998, 3000); },
  choir(c, o, t, len, m, v) { const g = held(c, o, t, v, Math.min(0.09, len / 3), len * 0.9, 0.14); for (const [hz, s] of [[720, 1], [1150, 0.7]]) { const band = filtered(c, g, 'bandpass', hz, 3.5); for (const d of [-9, 8]) { const osc = tone(c, band, t, len + 0.1, 'sawtooth', frequency(m), d); swinging(c, osc.detune, t, len, 5.2, 10 * s, 0.15); } } },
  accordion(c, o, t, len, m, v) { const g = held(c, o, t, v * 0.6, 0.035, len * 0.85, 0.06); swinging(c, g.gain, t, len, 6.5, v * 0.12); const f = filtered(c, g, 'lowpass', 2300); tone(c, f, t, len, 'sawtooth', frequency(m), -9); tone(c, f, t, len, 'square', frequency(m), 9); },
  // Chinese instruments
  suona(c, o, t, len, m, v) { const g = held(c, o, t, v, 0.018, len * 0.9, 0.035); const band = filtered(c, g, 'bandpass', 1750, 1.1); for (const [type, d] of [['sawtooth', -5], ['square', 6]]) { const osc = tone(c, band, t, len + 0.05, type, frequency(m + 12), d); osc.frequency.setValueAtTime(frequency(m + 12) * 0.93, t); osc.frequency.exponentialRampToValueAtTime(frequency(m + 12), t + 0.045); swinging(c, osc.detune, t, len, 7, 28, 0.09); } },
  erhu(c, o, t, len, m, v) { const g = held(c, o, t, v, 0.07, len * 0.94, 0.08); const body = filtered(c, filtered(c, g, 'lowpass', 2600), 'peaking', 1100, 2); body.gain.value = 7; const osc = tone(c, body, t, len + 0.1, 'sawtooth', frequency(m)); osc.frequency.setValueAtTime(frequency(m - 1.4), t); osc.frequency.exponentialRampToValueAtTime(frequency(m), t + 0.09); swinging(c, osc.detune, t, len, 5.8, 30, 0.18); },
  yangqin(c, o, t, len, m, v) { plucked(c, o, t, len, m + 12, v, 0.08, 0.9955, 7000); if (len > 0.2) plucked(c, o, t + 0.07, len, m + 12, v * 0.45, 0.08, 0.9955, 7000); },
  pipa(c, o, t, len, m, v) { for (let i = 0; i < (len > 0.3 ? 4 : 1); i++) plucked(c, o, t + i * 0.055, 0.08, m, v * (i ? 0.5 : 1), 0.12, 0.99, 5200); },
  sheng(c, o, t, len, m, v) { const g = held(c, o, t, v, 0.03, len * 0.85, 0.05); const f = filtered(c, g, 'lowpass', 3200); tone(c, f, t, len, 'triangle', frequency(m)); tone(c, f, t, len, 'square', frequency(m + 12), 4); tone(c, f, t, len, 'triangle', frequency(m + 7), -4); },
  // basses
  softbass(c, o, t, len, m, v) { tone(c, filtered(c, shaped(c, o, t, v, 0.012, len + 0.08), 'lowpass', 600), t, len, 'triangle', frequency(m)); },
  upright(c, o, t, len, m, v) { plucked(c, o, t, Math.min(0.5, len), m, v * 0.9, 0.75, 0.998, 900); tone(c, shaped(c, o, t, v * 0.7, 0.01, Math.min(0.5, len) + 0.1), t, len, 'sine', frequency(m)); },
  tuba(c, o, t, len, m, v) { const g = held(c, o, t, v, 0.03, len * 0.8, 0.05); tone(c, filtered(c, g, 'lowpass', 340), t, len, 'sawtooth', frequency(m)); tone(c, held(c, o, t, v * 0.6, 0.03, len * 0.8), t, len, 'sine', frequency(m)); },
  // drums
  softkick(c, o, t, _l, _m, v) { drop(tone(c, shaped(c, o, t, v, 0.008, 0.2), t, 0.2, 'sine', 95), t, 48, 0.14); },
  march(c, o, t, _l, _m, v) { hiss(c, o, t, 0.09, v, 'highpass', 1500); tone(c, shaped(c, o, t, v * 0.7, 0.001, 0.05), t, 0.05, 'triangle', 240); },
  brush(c, o, t, _l, _m, v) { hiss(c, o, t, 0.22, v, 'bandpass', 2600, 0.6, 0.03); },
  clap(c, o, t, _l, _m, v) { for (const [late, size] of [[0, 0.7], [0.012, 0.8], [0.024, 1]]) hiss(c, o, t + late, late === 0.024 ? 0.12 : 0.012, v * size, 'bandpass', 1300); },
  rim(c, o, t, _l, _m, v) { tone(c, shaped(c, o, t, v, 0.001, 0.035), t, 0.035, 'square', 1750); },
  wood(c, o, t, _l, _m, v) { tone(c, shaped(c, o, t, v, 0.001, 0.07), t, 0.07, 'sine', 900); tone(c, shaped(c, o, t, v * 0.5, 0.001, 0.03), t, 0.03, 'sine', 1430); },
  tom(c, o, t, _l, _m, v) { drop(tone(c, shaped(c, o, t, v, 0.003, 0.16), t, 0.16, 'sine', 180), t, 92, 0.13); },
  conga(c, o, t, _l, _m, v) { const high = Math.round(t * 100) % 3 === 0; drop(tone(c, shaped(c, o, t, v, 0.002, 0.13), t, 0.13, 'sine', high ? 390 : 270), t, high ? 330 : 220, 0.08); },
  cowbell(c, o, t, _l, _m, v) { const f = filtered(c, shaped(c, o, t, v, 0.001, 0.13), 'bandpass', 850, 3); tone(c, f, t, 0.13, 'square', 560); tone(c, f, t, 0.13, 'square', 845); },
  hat(c, o, t, _l, _m, v) { hiss(c, o, t, 0.04, v, 'highpass', 7500); },
  shaker(c, o, t, _l, _m, v) { hiss(c, o, t, 0.06, v, 'bandpass', 5800, 1.2, 0.018); },
  cymbal(c, o, t, _l, _m, v) { hiss(c, o, t, 0.9, v, 'highpass', 4200); },
  sleigh(c, o, t, _l, _m, v) { for (const late of [0, 0.019, 0.041]) hiss(c, o, t + late, 0.05, v * 0.8, 'highpass', 6800); for (const hz of [4300, 5250, 6150]) tone(c, shaped(c, o, t, v * 0.12, 0.001, 0.12), t, 0.12, 'sine', hz); },
  chime(c, o, t, _l, _m, v) { for (const [hz, s] of [[1046, 1], [1568, 0.5], [2637, 0.25]]) tone(c, shaped(c, o, t, v * s, 0.003, 1.1), t, 1.1, 'sine', hz); },
  timpani(c, o, t, _l, _m, v) { drop(tone(c, shaped(c, o, t, v, 0.004, 0.5), t, 0.5, 'sine', 108), t, 96, 0.3); hiss(c, o, t, 0.05, v * 0.25, 'lowpass', 500); },
  bigdrum(c, o, t, _l, _m, v) { drop(tone(c, shaped(c, o, t, v, 0.003, 0.3), t, 0.3, 'sine', 150), t, 58, 0.16); hiss(c, o, t, 0.06, v * 0.35, 'lowpass', 900); },
  smallgong(c, o, t, _l, _m, v) { for (const [hz, s] of [[590, 1], [1180, 0.45], [1630, 0.25]]) drop(tone(c, shaped(c, o, t, v * s, 0.002, 0.42), t, 0.42, 'sine', hz), t, hz * 1.22, 0.2); },
  cncymbal(c, o, t, _l, _m, v) { hiss(c, o, t, 0.22, v, 'bandpass', 3400, 0.8); for (const hz of [2150, 2890]) tone(c, shaped(c, o, t, v * 0.18, 0.001, 0.16), t, 0.16, 'square', hz); },
  gong(c, o, t, _l, _m, v) { hiss(c, o, t, 0.7, v * 0.5, 'bandpass', 900, 2); for (const [hz, s] of [[196, 1], [277, 0.5], [415, 0.3]]) drop(tone(c, shaped(c, o, t, v * s, 0.004, 0.9), t, 0.9, 'sine', hz * 1.04), t, hz, 0.25); },
};

// Puts one bar into the audio context, starting at `time`. Returns the length of the bar.
export function scheduleBar(context, out, track, bar, time) {
  const sixteenth = barSeconds(track) / track.steps;
  for (const one of barNotes(track, bar)) {
    // swing: the second half of each pair of sixteenths comes a little late
    const late = track.swing && one.at % 4 === 2 ? track.swing : track.swing && one.at % 2 === 1 ? track.swing / 2 : 0;
    VOICES[one.voice](context, out, time + (one.at + late) * sixteenth, one.length * sixteenth, one.midi, one.loud);
  }
  return barSeconds(track);
}
