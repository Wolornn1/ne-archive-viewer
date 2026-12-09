import { render } from './viewer.js';

const byId = id => document.getElementById(id);
const base = 'https://raw.githubusercontent.com/Wolornn1/ne-archive-viewer/vault/';
const storage = 'ne-archive-viewer-key-v1';
const coder = new TextEncoder();
const decoder = new TextDecoder();
let cryptoKey;
let activeSecret;
let loadId = 0;
const objects = new Map();

async function decrypt(name, { catalog = false, optional = false, key = cryptoKey } = {}) {
  const valid = catalog ? ['catalog.bin', 'initial.bin'].includes(name)
    : /^objects\/[a-f0-9]{2}\/[a-f0-9]{64}\.bin$/.test(name);
  if (!valid) throw Error('Некорректный адрес снимка.');
  const response = await fetch(base + name, { cache: catalog ? 'no-store' : 'default', credentials: 'omit' });
  if (optional && response.status === 404) return null;
  if (!response.ok) throw Error('Архив сейчас недоступен. Повтори попытку чуть позже.');
  const data = new Uint8Array(await response.arrayBuffer());
  return crypto.subtle.decrypt({ name:'AES-GCM', iv:data.slice(0,12), additionalData:coder.encode(name) },
    key, data.slice(12));
}

function encryptedFile(name, type) {
  if (!objects.has(name)) {
    const file = decrypt(name).then(bytes => URL.createObjectURL(new Blob([bytes], {type})))
      .catch(error => {objects.delete(name);throw error;});
    objects.set(name,file);
  }
  return objects.get(name);
}

function releaseObjects() {
  for (const promise of objects.values()) promise.then(URL.revokeObjectURL).catch(()=>{});
  objects.clear();
}

function notice(message) {
  const target = byId('viewer').hidden ? byId('message') : byId('monitor');
  target.hidden = false;
  target.textContent = message;
}
async function attempt(action) {
  try { await action(); }
  catch (error) {
    notice(error.name === 'OperationError' ? 'Ключ не подошёл. Проверь личную ссылку.' : error.message);
  }
}

function normalize(versions) {
  return versions.filter(({url,files}) => {
    try {
      const address = new URL(url);
      return address.protocol === 'https:' && ['www.neyoutube.com','neyoutube.com','netwitch.tv','www.netwitch.tv']
        .includes(address.hostname) && files;
    } catch { return false; }
  });
}

async function load(secret) {
  secret = secret.trim();
  if (!/^[\w-]{43}$/.test(secret)) throw Error('Введи полный ключ из личной ссылки.');
  const generation = ++loadId;
  const bytes = Uint8Array.from(atob(secret.replace(/-/g,'+').replace(/_/g,'/')+'='), c=>c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['decrypt']);
  notice('Открываю историю…');
  const [main, seed] = await Promise.all(['catalog.bin','initial.bin'].map((name,index) =>
    decrypt(name,{catalog:true, optional:index===1, key}).then(buffer=>buffer && JSON.parse(decoder.decode(buffer)))));
  if (generation !== loadId) return;
  const versions = new Map(normalize([...(seed?.versions || []), ...main.versions]).map(v=>[v.path,v]));
  const archive = [...versions.values()].sort((a,b)=>Date.parse(b.when)-Date.parse(a.when) || b.path.localeCompare(a.path));
  releaseObjects();
  cryptoKey=key;
  activeSecret=secret;
  try { localStorage.setItem(storage,secret); } catch {}
  byId('gate').hidden=true;
  byId('viewer').hidden=false;
  byId('tools').hidden=false;
  byId('key').value='';
  const pause = main.retry_after > Date.now()/1000
    ? ' · пауза до ' + new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Krasnoyarsk'})
      .format(new Date(main.retry_after*1000)) : '';
  notice('Проверки запускаются при открытии архива' + pause);
  render({versions:archive, summary:main.summary},byId,encryptedFile,attempt);
  maybeRefresh(main.summary);
}

byId('unlock').onsubmit = event => {
  event.preventDefault();
  attempt(()=>load(byId('key').value));
};
byId('refresh').onclick = () => attempt(()=>load(activeSecret));
byId('lock').onclick = () => {
  try { localStorage.removeItem(storage); sessionStorage.removeItem(storage); } catch {}
  location.reload();
};

const tokenKey = 'ne-archive-viewer-token-v1';
const attemptKey = 'ne-archive-viewer-token-v1-at';
function token() { try { return localStorage.getItem(tokenKey) || ''; } catch { return ''; } }
function showTokenState() {
  byId('token-state').textContent = token()
    ? 'Токен сохранён: проверка запускается сама, когда архив устаревает.'
    : 'Токен не задан. Без него проверку можно запустить только кнопкой ниже.';
}
byId('save-token').onclick = () => {
  try { localStorage.setItem(tokenKey, byId('token').value.trim()); } catch {}
  byId('token').value = '';
  showTokenState();
  notice('Токен сохранён на этом устройстве.');
};
showTokenState();

async function dispatchRun(manual) {
  if (!token()) {
    notice('Нет токена: добавь его в блоке «Автообновление без ПК».');
    return;
  }
  const last = Number(localStorage.getItem(attemptKey) || 0);
  if (!manual && Date.now() - last < 30 * 60 * 1000) return;
  localStorage.setItem(attemptKey, String(Date.now()));
  const response = await fetch('https://api.github.com/repos/Wolornn1/ne-site-monitor/actions/workflows/ne-archive.yml/dispatches', {
    method: 'POST',
    headers: {Authorization: 'Bearer ' + token(), Accept: 'application/vnd.github+json',
              'X-GitHub-Api-Version': '2022-11-28'},
    body: JSON.stringify({ref: 'main'})
  });
  if (response.status === 204) {
    notice('Проверка запущена. Обновление появится через пару минут.');
    return;
  }
  throw Error(response.status === 401 || response.status === 403
    ? 'Токен не подошёл или у него нет права Actions: запись.'
    : 'GitHub не принял запуск: код ' + response.status + '.');
}
byId('check').onclick = () => attempt(() => dispatchRun(true));
function maybeRefresh(summary) {
  if (!token()) return;
  const at = Date.parse(summary && summary.time || '');
  if (!Number.isFinite(at) || Date.now() - at > 2 * 3600 * 1000 + 10 * 60 * 1000) {
    dispatchRun(false).catch(() => {});
  }
}
byId('invite').onclick = () => attempt(async()=>{
  await navigator.clipboard.writeText(location.origin+location.pathname+'#key='+activeSecret);
  notice('Личная ссылка скопирована. Она открывает архив.');
});
byId('snapshot').addEventListener('close',()=>{
  byId('snapshot').querySelector('iframe').removeAttribute('src');
  byId('snapshot').querySelector('img').removeAttribute('src');
});

const fromLink = new URLSearchParams(location.hash.slice(1)).get('key');
if (fromLink) history.replaceState(null,'',location.pathname+location.search);
let remembered;
try { remembered=localStorage.getItem(storage) || sessionStorage.getItem(storage); } catch {}
if (fromLink || remembered) attempt(()=>load(fromLink || remembered));
