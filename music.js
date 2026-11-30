// The background music: ready-made recordings, files in music/. Taken from Pixabay (free to use
// under the Pixabay Content License): popular cheerful tracks, not marked as made by AI. They are
// registered with YouTube Content ID: playing them on this page is fine, a video of the page with
// them uploaded to YouTube may get a claim. No screen code here.

const PAGE = 'https://pixabay.com/music/';
const track = (id, name, by, page) => ({ id, name, by, file: `music/${id}.mp3`, page: `${PAGE}${page}-${id}/` });

// { id, name (shown), by (who made it), file, page (where it came from) }, most downloaded first;
// the first one plays on a first start
export const TRACKS = [
  track('193123', '口哨欢乐行', 'Top-Flow', 'happy-childrens-tunes-whistle-joyride'),
  track('270159', '夏日回忆', 'Top-Flow', 'upbeat-summer-memories'),
  track('513936', '欢快放克', 'LightBeatsMusic', 'funk-joyful-rhythm-walk-funk'),
  track('165132', '快乐摇滚', 'Top-Flow', 'indie-pop-happy-rock'),
  track('176565', '日出律动', 'Top-Flow', 'pop-sunrise-groove'),
  track('300654', '活力流行', 'HitsLab', 'upbeat-upbeat-upbeat-music'),
];
