// "Put it on the desktop": registers the offline store and shows the install hint.
// A web page may not create an icon by itself, the person always has to confirm.
const CLOSED_KEY = 'sim3d-install-closed';
const box = document.getElementById('install');
const text = document.getElementById('installText');
const button = document.getElementById('installButton');

// the offline store gets the same version number as this file
const version = new URL(import.meta.url).search;
if ('serviceWorker' in navigator) navigator.serviceWorker.register(`./sw.js${version}`).catch(() => {});

const isInstalledWindow = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const agent = navigator.userAgent;
const isApple = /iPhone|iPad|iPod/.test(agent) || (agent.includes('Macintosh') && navigator.maxTouchPoints > 1);
const isInsideChatApp = /MicroMessenger|WhatsApp|Instagram|FBAN|FBAV|Line\//.test(agent) || / QQ\//.test(agent);

function closedBefore() {
  try { return localStorage.getItem(CLOSED_KEY) === '1'; } catch { return false; }
}

function show(message, withButton) {
  if (isInstalledWindow || closedBefore()) return;
  text.textContent = message;
  button.hidden = !withButton;
  box.hidden = false;
}

document.getElementById('installClose').addEventListener('click', () => {
  box.hidden = true;
  try { localStorage.setItem(CLOSED_KEY, '1'); } catch { /* a private window cannot remember it */ }
});

// Android, and Chrome or Edge on a PC: the browser says when the page may be installed
let offer = null;
addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  offer = event;
  show('装到桌面，像 App 一样打开', true);
});
button.addEventListener('click', async () => {
  if (!offer) return;
  box.hidden = true;
  const asked = offer;
  offer = null;    // one offer works only once
  await asked.prompt();
});
addEventListener('appinstalled', () => { box.hidden = true; });

// these two give no such offer, so the steps are written out
if (isInsideChatApp) show('要装到桌面：点右上角菜单，选“在浏览器打开”', false);
else if (isApple) show('装到桌面：点浏览器的“分享”按钮，再选“添加到主屏幕”', false);
