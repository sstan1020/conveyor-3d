// The share button: passes on the address of the sample that is on the screen.
// A phone shows its own share list. A computer copies the address.
const button = document.getElementById('share');
const toast = document.getElementById('toast');
let hideAfter = 0;

function say(text, seconds = 3) {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(hideAfter);
  hideAfter = setTimeout(() => { toast.hidden = true; }, seconds * 1000);
}
// other parts of the page ask for a message this way (update.js)
addEventListener('sim3d-say', (event) => say(event.detail.text, event.detail.seconds));

// only the page and the chosen sample: nothing else from the address is passed on
function address() {
  const sample = new URLSearchParams(location.search).get('sample') === 'merge' ? '?sample=merge' : '';
  return location.origin + location.pathname + sample;
}

button.addEventListener('click', async () => {
  const url = address();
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
    say(onlyThisPc ? '已复制。注意：这是本机地址，别人打不开' : '链接已复制，可以粘贴发给别人');
  } catch {
    say(`复制不了，请长按选中这个链接：${url}`, 20);
  }
});
