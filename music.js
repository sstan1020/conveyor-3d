// The background music: ready-made recordings, files in music/. Taken from Pixabay (free to use
// under the Pixabay Content License): popular cheerful tracks, not marked as made by AI. They are
// registered with YouTube Content ID: playing them on this page is fine, a video of the page with
// them uploaded to YouTube may get a claim. No screen code here.

const PAGE = 'https://pixabay.com/music/';
const track = (id, name, by, page) => ({ id, name, by, file: `music/${id}.mp3`, page: `${PAGE}${page}-${id}/` });

// { id, name (shown), by (who made it), file, page (where it came from) }, most downloaded first
// (counted on Pixabay, 2026-11-30); the first one plays on a first start
export const TRACKS = [
  track('201745', '动感电子', 'moodmode', 'funk-no-copyright-music'),
  track('148320', '快乐日子', 'Top-Flow', 'pop-happy-day'),
  track('193123', '口哨欢乐行', 'Top-Flow', 'happy-childrens-tunes-whistle-joyride'),
  track('393139', '奔跑之夜', 'Alex_MakeMusic', 'funk-running-night'),
  track('270159', '夏日回忆', 'Top-Flow', 'upbeat-summer-memories'),
  track('513936', '欢快放克', 'LightBeatsMusic', 'funk-joyful-rhythm-walk-funk'),
  track('165132', '快乐摇滚', 'Top-Flow', 'indie-pop-happy-rock'),
  track('541097', '放克舞步', 'AlexGuz', 'funk-funk-amp-breakbeat-upbeat-advertising-happy-cook'),
  track('176565', '日出律动', 'Top-Flow', 'pop-sunrise-groove'),
  track('300654', '活力流行', 'HitsLab', 'upbeat-upbeat-upbeat-music'),
  track('260010', '真心话', 'Denys_Brodovskyi', 'future-bass-tell-me-the-truth'),
  track('510786', '欢舞之夜', 'AleXZavesa', 'upbeat-dance-playful-night'),
  track('427121', '律动好心情', 'Bransboynd', 'beats-groovy-vibe'),
  track('477929', '开心口哨', 'PaulYudin', 'happy-childrens-tunes-happy-happy-music'),
  track('628850', '活力电子', 'lNPLUSMUSIC', 'funk-background-music'),
  track('468332', '趣味放克', 'GR0ZA', 'funk-fun-fun-music'),
  track('513014', '开心时光', 'PaulYudin', 'happy-childrens-tunes-happy-happy-music'),
  track('628248', '阳光好心情', 'ikoliks_aj', 'alternative-upbeat-upbeat-music'),
];
