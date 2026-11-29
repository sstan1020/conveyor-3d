// Automatic update. A page that stays open (a phone app brought back, a window left open on a PC)
// keeps its old files, so it asks for the newest version number itself:
// every minute, when it comes back to the front, and when the connection returns.
// A newer version: the page opens itself again and then says so. With your own SCL program loaded,
// or changes to a shared line not yet saved, it does not: an orange 更新 button appears in the menu,
// and the menu button turns orange. Else there is no such button.
const running = Number(new URL(import.meta.url).searchParams.get('v'));
const ASK_EVERY = 60 * 1000;
const TRY_AGAIN_AFTER = 2 * 60 * 1000;    // if opening again still gave the old version
const NOTE_KEY = 'sim3d-reloaded-for';
const FRESH = 'u';    // the extra word in the address that no stored copy has seen

// The newest page is asked for under a new address: a plain reload can get the old start page for
// minutes (the copies the public server keeps live ten minutes)
function openNewest(version) {
  const address = new URL(location.href);
  address.searchParams.set(FRESH, `${version}.${Date.now().toString(36)}`);
  location.replace(address);
}
// the extra word has done its work: the address in the bar is the plain one again
{
  const address = new URL(location.href);
  if (address.searchParams.has(FRESH)) {
    address.searchParams.delete(FRESH);
    history.replaceState(history.state, '', address);
  }
}

const refresh = document.getElementById('refresh');
let newestSeen = running;
refresh.addEventListener('click', () => openNewest(newestSeen));

// share.js shows the short messages
const say = (text, seconds) => dispatchEvent(new CustomEvent('sim3d-say', { detail: { text, seconds } }));

// what opening again would throw away, in words
const wouldBeLost = () => (document.body.dataset.ownProgram ? 'SCL 要重选'
  : document.body.dataset.unsaved ? '没存的改动会丢' : '');

// a newer version, but the page does not open again by itself: the 更新 button appears and stays
function offer() {
  if (refresh.classList.contains('newer')) return;
  refresh.classList.add('newer');
  refresh.hidden = false;
  document.getElementById('menuButton').classList.add('newer');    // seen while the menu is closed
  say(`有新版本：打开菜单点“更新”${wouldBeLost() ? `（${wouldBeLost()}）` : ''}`, 8);
}

// after this page opened itself again, say so once
try {
  const note = JSON.parse(sessionStorage.getItem(NOTE_KEY));
  if (note !== null && note.version === running && !note.said) {
    say(`已自动更新到版本 ${running}`, 6);
    sessionStorage.setItem(NOTE_KEY, JSON.stringify({ ...note, said: true }));
  }
} catch { /* no place for the note: nothing to say */ }

async function newestVersion() {
  // "?check" makes sw.js and the server's cache step aside, so this is what is published now
  const answer = await fetch(`./index.html?check=${Date.now()}`, { cache: 'no-store' });
  const found = answer.ok && /main\.js\?v=(\d+)/.exec(await answer.text());
  return found ? Number(found[1]) : null;
}

// never again and again if the new files still do not arrive
function triedJustNow(version) {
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
    newestSeen = newest;
    if (wouldBeLost() || triedJustNow(newest)) {
      offer();
      return;
    }
    try {
      sessionStorage.setItem(NOTE_KEY, JSON.stringify({ version: newest, at: Date.now() }));
    } catch {    // without a place for the note a loop could not be stopped: only offer the button
      offer();
      return;
    }
    openNewest(newest);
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
