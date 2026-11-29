// The background music: ready-made recordings, files in music/. Taken from Pixabay (free to use
// under the Pixabay Content License). Only tracks that are neither marked as made by AI nor
// registered with YouTube Content ID (checked on each track's page, 2026-11-30). No screen code here.

export const GROUPS = ['轻松', '新年'];

const PAGE = 'https://pixabay.com/music/';
const track = (id, name, group, by, page) => ({ id, name, group, by, file: `music/${id}.mp3`, page: `${PAGE}${page}-${id}/` });

// { id, name (shown), group, by (who made it), file, page (where it came from) }
export const TRACKS = [
  track('155926', '古风 · 抒情', '轻松', 'ET11LX', 'china-chinese-ancient-style-music-love-et11lx-%E5%8F%A4%E9%A3%8E-%E6%8A%92%E6%83%85-%E8%AF%86'),
  track('155927', '古风 · 涟漪', '轻松', 'ET11LX', 'china-ripple-chinese-ancient-style-music-romantic-love-et11lx-%E5%8F%A4%E9%A3%8E-%E6%8A%92%E6%83%85-%E6%B6%9F%E6%BC%AA'),
  track('147545', '笛声小夜曲', '轻松', 'NourishedByMusic', 'world-chinese-flute-serenade'),
  track('190421', '新年笛声', '新年', 'NourishedByMusic', 'china-chinese-new-year-flute'),
  track('12312', '传统小调', '新年', 'AntipodeanWriter', 'china-chinese-traditional-tune'),
  track('617551', '中国风', '新年', 'AtlasAudio', 'china-chinese-traditional'),
];
