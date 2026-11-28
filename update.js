// Automatic update. A page that stays open (a phone app brought back, a window left open on a PC)
// keeps its old files, so it asks for the newest version number itself:
// every minute, when it comes back to the front, and when the connection returns.
// A newer version: the page reloads. With your own SCL program loaded it only offers a button,
// because a reload would throw the program away.
const running = Number(new URL(import.meta.url).searchParams.get('v'));
const ASK_EVERY = 60 * 1000;
const TRY_AGAIN_AFTER = 10 * 60 * 1000;    // if a reload still gave the old version
const NOTE_KEY = 'sim3d-reloaded-for';

const notice = document.getElementById('update');
// by hand: the button at the top right, and the button of the notice
for (const id of ['refresh', 'updateButton']) document.getElementById(id).addEventListener('click', () => location.reload());

async function newestVersion() {
  // "?check" makes sw.js and the server's cache step aside, so this is what is published now
  const answer = await fetch(`./index.html?check=${Date.now()}`, { cache: 'no-store' });
  const found = answer.ok && /main\.js\?v=(\d+)/.exec(await answer.text());
  return found ? Number(found[1]) : null;
}

// never reload again and again if the new files have not arrived everywhere yet
function reloadedJustNow(version) {
  try {
    const note = JSON.parse(sessionStorage.getItem(NOTE_KEY));
    return note !== null && note.version === version && Date.now() - note.at < TRY_AGAIN_AFTER;
  } catch { return false; }
}

let asking = false;
async function check() {
  if (asking || document.visibilityState !== 'visible') return;
  asking = true;
  try {
    const newest = await newestVersion();
    if (!(newest > running)) return;
    if (document.body.dataset.ownProgram || reloadedJustNow(newest)) {
      notice.hidden = false;
      return;
    }
    try {
      sessionStorage.setItem(NOTE_KEY, JSON.stringify({ version: newest, at: Date.now() }));
    } catch {    // without a place for the note a loop could not be stopped: only offer the button
      notice.hidden = false;
      return;
    }
    location.reload();
  } catch {
    // no connection: ask again later
  } finally {
    asking = false;
  }
}

setInterval(check, ASK_EVERY);
document.addEventListener('visibilitychange', check);
addEventListener('pageshow', check);
addEventListener('online', check);
