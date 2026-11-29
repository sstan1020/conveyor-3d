// "Install it on this device": registers the offline store, and on every page that is not running as
// the installed app reminds to install it. A web page may not create an icon by itself, the person
// always has to confirm. ✕ closes the reminder for this page; the next page reminds again.
const box = document.getElementById('install');
const text = document.getElementById('installText');
const button = document.getElementById('installButton');

// the offline store gets the same version number as this file
const version = new URL(import.meta.url).search;
if ('serviceWorker' in navigator) navigator.serviceWorker.register(`./sw.js${version}`).catch(() => {});

// opened from the installed icon: nothing to remind of
const isInstalledWindow = ['standalone', 'minimal-ui', 'window-controls-overlay']
  .some((mode) => matchMedia(`(display-mode: ${mode})`).matches) || navigator.standalone === true;
const agent = navigator.userAgent;
const isApple = /iPhone|iPad|iPod/.test(agent) || (agent.includes('Macintosh') && navigator.maxTouchPoints > 1);
const isInsideChatApp = /MicroMessenger|WhatsApp|Instagram|FBAN|FBAV|Line\//.test(agent) || / QQ\//.test(agent);
const AGAIN = '（装过了就从桌面图标打开）';

// without an offer of the browser the steps are written out, for the browser in use
function steps() {
  if (isInsideChatApp) return '装到本地：点右上角菜单，选“在浏览器打开”，打开后再安装';
  if (isApple) return '装到本地：点浏览器的“分享”按钮，再选“添加到主屏幕”';
  if (/Android/.test(agent)) return '装到本地：打开浏览器菜单，选“安装应用”或“添加到主屏幕”';
  if (/Edg\//.test(agent)) return `装到本地：点右上角 ⋯，选“应用”→“将此站点作为应用安装”${AGAIN}`;
  if (/Chrome\//.test(agent)) return `装到本地：点地址栏右边的安装图标，或在浏览器菜单里找“安装”${AGAIN}`;
  if (/Macintosh/.test(agent) && /Safari\//.test(agent)) return '装到本地：点菜单“文件”→“添加到程序坞”';
  return '装到本地：请用 Edge 或 Chrome 打开本页，再安装';
}

let closed = false;    // closed on this page
function show(message, withButton) {
  if (isInstalledWindow || closed) return;
  text.textContent = message;
  button.hidden = !withButton;
  box.hidden = false;
}
function close() {
  closed = true;
  box.hidden = true;
}
document.getElementById('installClose').addEventListener('click', close);

// Android, and Chrome or Edge on a PC: the browser says when the page may be installed
let offer = null;
addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  offer = event;
  show('装到本地，像 App 一样打开', true);
});
button.addEventListener('click', async () => {
  if (!offer) return;
  const asked = offer;
  offer = null;    // one offer works only once
  close();
  await asked.prompt();
});
addEventListener('appinstalled', close);

show(steps(), false);    // at once, on every page; an offer of the browser puts the button in its place
