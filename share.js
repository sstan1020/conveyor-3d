// The share button: passes on the address of what is on the screen. A built line goes along inside
// the address (the parts and the operator panel, never a program).
// A phone shows its own share list. A computer copies the address.
const button = document.getElementById('share');
const toast = document.getElementById('toast');
let hideAfter = 0;

function say(text, seconds = 3) {
  toast.textContent = text;
  toast.hidden = false;
  // the install reminder lies at the same place: the message goes above it
  const reminder = document.getElementById('install').getBoundingClientRect();
  const low = reminder.height > 0 && reminder.top > innerHeight / 2;
  toast.style.bottom = low ? `${Math.round(innerHeight - reminder.top + 8)}px` : '';
  clearTimeout(hideAfter);
  hideAfter = setTimeout(() => { toast.hidden = true; }, seconds * 1000);
}
// other parts of the page ask for a message this way (update.js)
addEventListener('sim3d-say', (event) => say(event.detail.text, event.detail.seconds));

// only the page, the chosen sample and the built line: nothing else from the address is passed on
async function address() {
  const base = location.origin + location.pathname;
  const line = window.simLine?.();    // main.js: a line from outside (or being built) is on the screen
  if (line) {
    const { packLine } = await import('app/link');
    return `${base}?sample=build#line=${await packLine(line)}`;
  }
  const query = new URLSearchParams(location.search);
  const sample = query.get('layout') ?? query.get('sample');    // ?layout=sort is the sample sort
  return sample === 'sort' ? `${base}?sample=${sample}` : base;
}

button.addEventListener('click', async () => {
  const url = await address();
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {    // a finger device
    try {
      await navigator.share({ title: document.title, url });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;    // the person closed the share list
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    const onlyThisPc = ['localhost', '127.0.0.1'].includes(location.hostname);
    say(onlyThisPc ? '已复制。注意：本机地址，别人打不开' : '链接已复制');
  } catch {
    say(`复制不了，请长按选中：${url}`, 20);
  }
});
