// The background music: ready-made recordings, files in music/. Taken from Pixabay (free to use
// under the Pixabay Content License): light, easy, cheerful tracks (ukulele, acoustic guitar,
// whistle, playful piano), not marked as made by AI. Their loudness is set to about the same, soft
// level (gain only, not packed again). Several are registered with YouTube Content ID: playing
// them on this page is fine, a video of the page with them uploaded to YouTube may get a claim.
// No screen code here.

const PAGE = 'https://pixabay.com/music/';
const track = (id, name, by, page) => ({ id, name, by, file: `music/${id}.mp3`, page: `${PAGE}${page}-${id}/` });

// { id, name (shown), by (who made it), file, page (where it came from) }; the first one plays on
// a first start
export const TRACKS = [
  track('113443', '快乐尤克里里', 'PaulYudin', 'happy-childrens-tunes-fun-happy-ukulele'),
  track('190123', '宝宝笑脸', 'angel4leon', 'happy-childrens-tunes-baby-smile'),
  track('562628', '轻松开心', 'AtlasAudio', 'happy-childrens-tunes-background-happy'),
  track('512480', '阳光尤克里里', 'BombinSound', 'happy-childrens-tunes-happy-ukulele'),
  track('198120', '快乐早晨', 'PaulYudin', 'happy-childrens-tunes-fun-morning'),
  track('337575', '好心情吉他', 'NastelBom', 'acoustic-group-cheerful'),
  track('169134', '俏皮小钢琴', 'HarumachiMusic', 'happy-childrens-tunes-every-day-playful-cute-piano'),
  track('205913', '早安宝贝', 'marmixer', 'happy-childrens-tunes-good-morning-baby'),
  track('318778', '开心口哨', 'MaksymMalko', 'acoustic-group-whistle-happy-background-music'),
  track('617574', '轻快尤克里里', 'AtlasAudio', 'happy-childrens-tunes-happy-ukulele'),
];
