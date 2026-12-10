import { render } from './viewer.js';

const byId = id => document.getElementById(id);
const base = 'https://raw.githubusercontent.com/Wolornn1/ne-archive-viewer/vault/';
const keyStorage = 'ne-archive-viewer-key-v1';
const tokenStorage = 'ne-archive-viewer-token-v1';
const attemptStorage = 'ne-archive-viewer-token-v1-at';
const coder = new TextEncoder();

let cryptoKey = null;
let activeSecret = '';
let loadId = 0;
let summaryCache = null;
let timers = false;
const blobs = new Map();

function stored(name) {
  try { return localStorage.getItem(name) || sessionStorage.getItem(name) || ''; } catch { return ''; }
}
function keep(name, value) {
  try { localStorage.setItem(name, value); } catch {}
}
function forget(name) {
  try { localStorage.removeItem(name); sessionStorage.removeItem(name); } catch {}
}

function human(error) {
  if (error && error.name === 'OperationError') return 'Ключ не подошёл. Проверь личную ссылку.';
  return (error && error.message) || String(error);
}

function toast(message) {
  const node = document.createElement('div');
  node.textContent = message;
  node.style.cssText = 'position:fixed;left:20px;bottom:20px;z-index:60;max-width:min(420px,80vw);' +
    'padding:12px 16px;border-radius:12px;background:rgba(21,32,43,.96);border:1px solid #2b3b4b;' +
    'color:#ece7de;font:500 13.5px/1.5 Manrope,system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.45);' +
    'opacity:0;transform:translateY(6px);transition:opacity .2s ease,transform .2s ease';
  document.body.append(node);
  requestAnimationFrame(() => { node.style.opacity = '1'; node.style.transform = 'none'; });
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transform = 'translateY(6px)';
    setTimeout(() => node.remove(), 260);
  }, 4200);
}

async function decrypt(name, {catalog = false, optional = false, key = cryptoKey} = {}) {
  const valid = catalog ? ['catalog.bin', 'initial.bin'].includes(name)
    : /^objects\/[a-f0-9]{2}\/[a-f0-9]{64}\.bin$/.test(name);
  if (!valid) throw Error('Некорректный адрес снимка.');
  const response = await fetch(base + name, {cache: catalog ? 'no-store' : 'default', credentials: 'omit'});
  if (optional && response.status === 404) return null;
  if (!response.ok) throw Error('Архив сейчас недоступен. Попробуй ещё раз.');
  const data = new Uint8Array(await response.arrayBuffer());
  return crypto.subtle.decrypt(
    {name: 'AES-GCM', iv: data.slice(0, 12), additionalData: coder.encode(name)}, key, data.slice(12));
}

function decrypted(name) {
  if (!blobs.has(name)) {
    blobs.set(name, decrypt(name).catch(error => {blobs.delete(name);throw error;}));
  }
  return blobs.get(name);
}

const rendered = new Map();

async function pageUrl(name) {
  const key = 'page:' + name;
  if (!rendered.has(key)) {
    rendered.set(key, decrypted(name)
      .then(bytes => URL.createObjectURL(new Blob([bytes], {type: 'text/html'})))
      .catch(error => { rendered.delete(key); throw error; }));
  }
  return rendered.get(key);
}

async function originalUrl(version) {
  const key = 'raw:' + version.path;
  if (!rendered.has(key)) {
    rendered.set(key, decrypted(version.files.raw).then(async bytes => {
      let html = await new Response(
        new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      const base = '<base href="' + version.url + '">';
      html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + base) : base + html;
      return URL.createObjectURL(new Blob([html], {type: 'text/html'}));
    }).catch(error => { rendered.delete(key); throw error; }));
  }
  return rendered.get(key);
}

async function copyUrl(name) {
  const key = 'copy:' + name;
  if (!rendered.has(key)) {
    rendered.set(key, decrypted(name).then(async bytes => {
      const html = await new Response(
        new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      return URL.createObjectURL(new Blob([html], {type: 'text/html'}));
    }).catch(error => { rendered.delete(key); throw error; }));
  }
  return rendered.get(key);
}

async function rawPage(version) {
  const bytes = await decrypted(version.files.raw);
  let html = await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  html = html.replace(/<script\b[\s\S]*?<\/script>/gi, '');
  const base = '<base href="' + version.url + '">';
  html = /<head[^>]*>/i.test(html)
    ? html.replace(/<head[^>]*>/i, match => match + base)
    : base + html;
  return URL.createObjectURL(new Blob([html], {type: 'text/html'}));
}

function normalize(versions) {
  return versions.filter(({url, files}) => {
    if (!files) return false;
    try {
      const address = new URL(url);
      return address.protocol === 'https:' &&
        ['www.neyoutube.com', 'neyoutube.com', 'netwitch.tv', 'www.netwitch.tv'].includes(address.hostname);
    } catch { return false; }
  });
}

async function load(secret) {
  secret = String(secret || '').trim();
  if (!/^[\w-]{43}$/.test(secret)) throw Error('Введи полный ключ из личной ссылки.');
  const generation = ++loadId;
  const bytes = Uint8Array.from(atob(secret.replace(/-/g, '+').replace(/_/g, '/') + '='), ch => ch.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['decrypt']);
  const [main, seed] = await Promise.all(['catalog.bin', 'initial.bin'].map((name, index) =>
    decrypt(name, {catalog: true, optional: index === 1, key})
      .then(buffer => buffer && JSON.parse(new TextDecoder().decode(buffer)))));
  if (generation !== loadId) return;
  const merged = new Map(normalize([...(seed?.versions || []), ...main.versions]).map(version => [version.path, version]));
  const versions = [...merged.values()].sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
  cryptoKey = key;
  activeSecret = secret;
  keep(keyStorage, secret);
  byId('gate').hidden = true;
  byId('viewer').hidden = false;
  summaryCache = main.summary || {};
  render({versions, summary: summaryCache}, {byId, copyUrl, pageUrl, rawPage, originalUrl, toast});
  maybeDispatch(summaryCache);
  startTimers();
}

function token() { return stored(tokenStorage); }
function showTokenState() {
  byId('token-state').textContent = token()
    ? 'Токен сохранён: проверка запускается сама, когда архив устаревает.'
    : 'Токен не задан. Проверку можно запустить кнопкой «Проверить сейчас».';
}
byId('save-token').onclick = () => {
  keep(tokenStorage, byId('token').value.trim());
  byId('token').value = '';
  showTokenState();
  toast('Токен сохранён на этом устройстве.');
};
showTokenState();

async function dispatch(manual) {
  const value = token();
  if (!value) {
    toast('Нет токена. Добавь его в блоке «Автообновление».');
    return false;
  }
  const last = Number(localStorage.getItem(attemptStorage) || 0);
  if (!manual && Date.now() - last < 30 * 60 * 1000) return false;
  localStorage.setItem(attemptStorage, String(Date.now()));
  const response = await fetch(
    'https://api.github.com/repos/Wolornn1/ne-site-monitor/actions/workflows/ne-archive.yml/dispatches',
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + value,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      },
      body: JSON.stringify({ref: 'main'})
    });
  if (response.status === 204) {
    toast('Проверка запущена. Обновление появится через пару минут.');
    setTimeout(() => pollArchive().catch(() => {}), 60 * 1000);
    setTimeout(() => pollArchive().catch(() => {}), 180 * 1000);
    setTimeout(() => pollArchive().catch(() => {}), 300 * 1000);
    return true;
  }
  const message = response.status === 401 || response.status === 403
    ? 'Токен не подошёл или у него нет права Actions: запись.'
    : 'GitHub не принял запуск: код ' + response.status + '.';
  if (manual) toast(message);
  return false;
}

byId('check').onclick = () => dispatch(true).catch(error => toast(String(error.message || error)));
byId('invite').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.origin + location.pathname + '#key=' + activeSecret);
    toast('Личная ссылка скопирована. Она открывает архив.');
  } catch {
    toast('Не удалось скопировать ссылку.');
  }
};
byId('refresh').onclick = () => load(activeSecret).catch(error => toast(String(error.message || error)));
byId('lock').onclick = () => {
  forget(keyStorage);
  location.reload();
};
byId('screen-close').onclick = () => {
  const dialog = byId('screen');
  dialog.querySelector('iframe').src = '';
  dialog.close();
};
byId('screen').addEventListener('close', () => {
  byId('screen').querySelector('iframe').src = '';
});

function startTimers() {
  if (timers) return;
  timers = true;
  setInterval(() => {
    if (document.hidden) return;
    pollArchive().catch(() => {});
  }, 2 * 60 * 1000);
  setInterval(() => {
    if (document.hidden) return;
    maybeDispatch(summaryCache || {});
  }, 20 * 60 * 1000);
}

async function pollArchive() {
  if (!cryptoKey || !activeSecret) return;
  const buffer = await decrypt('catalog.bin', {catalog: true, key: cryptoKey});
  const catalog = JSON.parse(new TextDecoder().decode(buffer));
  const time = catalog.summary && catalog.summary.time;
  if (time && summaryCache && time !== summaryCache.time) {
    toast('Архив обновился — обновляю страницу.');
    await load(activeSecret);
  }
}

function maybeDispatch(summary) {
  if (!token()) return;
  const at = Date.parse(summary && summary.time || '');
  if (!Number.isFinite(at) || Date.now() - at > 2 * 3600 * 1000 + 10 * 60 * 1000) {
    dispatch(false).catch(() => {});
  }
}

byId('unlock').onsubmit = event => {
  event.preventDefault();
  const message = byId('message');
  message.textContent = 'Открываю архив…';
  load(byId('key').value).catch(error => { message.textContent = human(error); });
};

const fromLink = new URLSearchParams(location.hash.slice(1)).get('key');
if (fromLink) history.replaceState(null, '', location.pathname + location.search);
const remembered = fromLink || stored(keyStorage);
if (remembered) {
  load(remembered).catch(error => { byId('message').textContent = human(error); });
}
