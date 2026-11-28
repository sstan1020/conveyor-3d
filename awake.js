// A phone or tablet keeps its screen on while this page is in front, like an operator panel.
// The browser gives this lock only to a page in front, and takes it back when the page goes to the
// back, so it is asked for again each time the page returns, and at a touch if it was refused.
// A computer is left alone: its screen saving stays as it was set.
const handheld = matchMedia('(pointer: coarse)');

let lock = null;
let asking = false;
async function keepOn() {
  if (!handheld.matches || !('wakeLock' in navigator)) return;
  if (document.visibilityState !== 'visible' || asking || (lock !== null && !lock.released)) return;
  asking = true;
  try {
    lock = await navigator.wakeLock.request('screen');
  } catch {
    // refused, for example by a battery saver: try again at the next touch or return
  } finally {
    asking = false;
  }
}

keepOn();
document.addEventListener('visibilitychange', keepOn);
addEventListener('pageshow', keepOn);
addEventListener('pointerdown', keepOn, { passive: true });
