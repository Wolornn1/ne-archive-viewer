export function render(data, env) {
  const {byId, copyUrl, pageUrl, toast} = env;
  const pages = new Map();
  for (const version of data.versions) {
    if (!pages.has(version.url)) pages.set(version.url, []);
    pages.get(version.url).push(version);
  }
  for (const list of pages.values()) list.sort((a, b) => Date.parse(b.when) - Date.parse(a.when));

  const clock = new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Krasnoyarsk'
  });
  const full = new Intl.DateTimeFormat('ru-RU', {dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Krasnoyarsk'});
  const time = value => value ? clock.format(new Date(value)) : '—';
  const when = value => value ? full.format(new Date(value)) : '—';
  const el = (tag, className, parent, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    if (parent) parent.append(node);
    return node;
  };

  const summary = data.summary || {};
  const stats = byId('stats');
  stats.replaceChildren();
  const counter = (label, value) => {
    const node = el('span', null, stats);
    node.append(label + ' ');
    el('b', null, node, value);
  };
  counter('адресов', String(pages.size));
  counter('версий', String(data.versions.length));
  counter('обход', time(summary.time));

  const site = () => byId('search').dataset.site || '';
  let selected = '';
  let selectedVersion = 0;

  function isPage(url, versions) {
    const path = new URL(url).pathname;
    return versions.some(version => version.media === 'text/html') || path === '/' ||
      (!path.startsWith('/_ne/') && !path.startsWith('/events/') && !/\.[a-z0-9]+$/i.test(path));
  }

  function rows() {
    const query = byId('search').value.toLowerCase().trim();
    const siteFilter = site();
    const changed = byId('changes').checked;
    const list = [];
    for (const [url, versions] of pages) {
      if (!isPage(url, versions)) continue;
      if (siteFilter && !new URL(url).hostname.endsWith(siteFilter)) continue;
      if (changed && versions.length < 2) continue;
      if (query && !url.toLowerCase().includes(query) &&
          !versions.some(version => (version.text || []).some(line => line.toLowerCase().includes(query)))) continue;
      list.push(url);
    }
    if (query) {
      const rank = url => {
        const path = new URL(url).pathname.toLowerCase().replace(/^\//, '');
        return path === query ? 0 : url.toLowerCase().includes(query) ? 1 : 2;
      };
      list.sort((a, b) => rank(a) - rank(b));
    }
    return list;
  }

  function fillCatalog() {
    const list = byId('index');
    list.replaceChildren();
    const items = rows();
    if (!items.length) {
      el('p', 'empty', list, 'Ничего не нашлось. Измени запрос или фильтр.');
      show('');
      return;
    }
    for (const url of items) {
      const versions = pages.get(url);
      const parsed = new URL(url);
      const row = el('button', 'row', list);
      row.type = 'button';
      row.dataset.url = url;
      row.setAttribute('role', 'listitem');
      const dot = el('span', 'site ' + (parsed.hostname.includes('netwitch') ? 'tw' : 'yt'), row);
      dot.setAttribute('aria-hidden', 'true');
      const body = el('span', null, row);
      el('span', 'path', body, (parsed.pathname + parsed.search) || '/');
      el('span', 'meta', body, parsed.hostname + ' · ' + time(versions[0].when));
      el('span', 'count', row, String(versions.length));
      row.onclick = () => { selected = url; selectedVersion = 0; show(url); };
    }
    if (!items.includes(selected)) { selected = items[0]; selectedVersion = 0; }
    for (const node of list.children) node.setAttribute('aria-current', String(node.dataset.url === selected));
    show(selected);
  }

  function tape(parent, versions, url) {
    const wrap = el('div', 'tape-wrap', parent);
    const line = el('div', 'tape', wrap);
    line.setAttribute('role', 'group');
    line.setAttribute('aria-label', 'Версии страницы, от старой к новой');
    for (let index = versions.length - 1; index >= 0; index--) {
      const version = versions[index];
      const tick = el('button', 'tick', line);
      tick.type = 'button';
      tick.setAttribute('aria-pressed', String(index === selectedVersion));
      tick.setAttribute('aria-label', when(version.when) + ', HTTP ' + version.status);
      el('span', null, tick);
      el('span', 'when', tick, time(version.when));
      tick.onclick = () => { selectedVersion = index; show(url); };
    }
    const legend = el('div', 'tape-legend', wrap);
    const current = versions[selectedVersion];
    legend.append(document.createTextNode('момент: '));
    el('b', null, legend, when(current.when));
    legend.append(document.createTextNode(' · версий: ' + versions.length));
    if (versions.length > 1) {
      legend.append(document.createTextNode(' · ← → листают ленту'));
    }
    line.addEventListener('keydown', event => {
      if (event.key === 'ArrowLeft' && selectedVersion < versions.length - 1) {
        selectedVersion++; show(url); event.preventDefault();
      } else if (event.key === 'ArrowRight' && selectedVersion > 0) {
        selectedVersion--; show(url); event.preventDefault();
      }
    });
    line.querySelector('.tick[aria-pressed="true"]')?.setAttribute('tabindex', '0');
    line.dataset.versions = String(versions.length);
    return line;
  }

  async function mount(frame, version) {
    const screen = frame.querySelector('.screen');
    const iframe = frame.querySelector('iframe');
    const veil = frame.querySelector('.veil');
    const ready = () => screen.classList.add('done');
    iframe.onload = () => { if (iframe.src) ready(); };
    veil.replaceChildren();
    if (version.files.copy) {
      el('b', null, veil, 'Открываю страницу');
      el('span', null, veil, when(version.when));
      try {
        iframe.src = await copyUrl(version.files.copy);
        setTimeout(ready, 1200);
      } catch (error) {
        el('b', null, veil, 'Не удалось открыть копию');
        toast(String(error.message || error));
      }
    } else if (version.files.page) {
      el('b', null, veil, 'Копия ещё не снята');
      el('span', null, veil, 'Доступен текстовый снимок этой версии.');
      const open = el('button', 'btn', veil, 'Показать текстовый снимок');
      open.type = 'button';
      open.onclick = async () => {
        try {
          iframe.src = await pageUrl(version.files.page);
          setTimeout(ready, 900);
        } catch (error) { toast(String(error.message || error)); }
      };
    } else {
      el('b', null, veil, 'Нет сохранённой копии');
    }
  }

  function frame(parent, label, version) {
    const card = el('article', 'frame', parent);
    const bar = el('div', 'frame-bar', card);
    el('span', 'site ' + (version.url.includes('netwitch') ? 'tw' : 'yt'), bar).setAttribute('aria-hidden', 'true');
    el('span', 'tag', bar, label);
    el('time', null, bar, time(version.when));
    const screen = el('div', 'screen', card);
    const iframe = document.createElement('iframe');
    iframe.title = 'Сохранённая страница ' + new URL(version.url).pathname;
    iframe.setAttribute('sandbox', 'allow-same-origin');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    screen.append(iframe);
    el('div', 'veil', screen);
    mount(card, version);
    const foot = el('div', 'frame-foot', card);
    const zoom = el('button', null, foot, 'во весь экран');
    zoom.type = 'button';
    zoom.onclick = async () => {
      try {
        let src = iframe.src;
        if (!src) {
          if (version.files.copy) src = await copyUrl(version.files.copy);
          else if (version.files.page) src = await pageUrl(version.files.page);
        }
        if (!src) { toast('Для этой версии копии страницы нет.'); return; }
        byId('screen-title').textContent = new URL(version.url).hostname + new URL(version.url).pathname;
        const dialog = byId('screen');
        dialog.querySelector('iframe').src = src;
        if (!dialog.open) dialog.showModal();
      } catch (error) { toast(String(error.message || error)); }
    };
    if (version.files.copy) {
      const save = el('button', null, foot, 'скачать HTML');
      save.type = 'button';
      save.onclick = async () => {
        try {
          const anchor = document.createElement('a');
          anchor.href = await copyUrl(version.files.copy);
          anchor.download = 'page.html';
          anchor.click();
        } catch (error) { toast(String(error.message || error)); }
      };
    }
    const live = el('a', null, foot, 'на сайте');
    live.href = version.url;
    live.target = '_blank';
    live.rel = 'noopener noreferrer';
    return card;
  }

  function followers(parent, versions) {
    const tracked = versions.filter(version => version.followers && version.followers.value)
      .slice().sort((a, b) => Date.parse(a.when) - Date.parse(b.when));
    if (!tracked.length) return;
    const panel = el('section', 'panel', parent);
    el('h3', null, panel, 'Подписчики и фолловеры');
    const latest = tracked[tracked.length - 1];
    const now = el('p', 'follow-now', panel);
    el('b', null, now, latest.followers.text);
    el('span', null, now, when(latest.when));
    if (tracked.length < 2) return;
    const list = el('ul', 'rows', panel);
    for (let index = tracked.length - 1; index > 0; index--) {
      const entry = tracked[index];
      const previous = tracked[index - 1].followers.value;
      const delta = entry.followers.value - previous;
      const row = el('li', null, list);
      el('time', null, row, time(entry.when));
      el('span', 'val', row, entry.followers.text);
      el('span', 'delta ' + (delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'), row,
        delta > 0 ? '+' + delta : String(delta));
    }
  }

  function diff(parent, older, newer) {
    if (!older || !newer) return;
    const panel = el('section', 'panel', parent);
    el('h3', null, panel, 'Что изменилось');
    const added = (newer.text || []).filter(line => !(older.text || []).includes(line));
    const removed = (older.text || []).filter(line => !(newer.text || []).includes(line));
    const linksIn = (newer.refs || []).filter(link => !(older.refs || []).includes(link));
    const linksOut = (older.refs || []).filter(link => !(newer.refs || []).includes(link));
    if (!added.length && !removed.length && !linksIn.length && !linksOut.length) {
      el('p', 'muted', panel, 'Текст и ссылки совпадают.');
      return;
    }
    const grid = el('div', 'diff-grid', panel);
    const column = (title, text, links) => {
      const box = el('div', 'diff', grid);
      const total = text.length + links.length;
      el('h4', null, box, title + (total ? ' · ' + total : ''));
      if (!total) { el('p', 'muted', box, 'Нет.'); return; }
      const list = el('ul', null, box);
      for (const item of text.slice(0, 24)) el('li', classNameFor(title), list, item);
      for (const item of links.slice(0, 12)) {
        const row = el('li', classNameFor(title), list);
        const link = document.createElement('a');
        link.href = item;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = item;
        row.append(link);
      }
    };
    function classNameFor(title) {
      return title.startsWith('Добав') || title.startsWith('Новые') ? 'plus' : 'minus';
    }
    column('Добавилось', added, linksIn);
    column('Пропало', removed, linksOut);
  }

  function show(url) {
    selected = url || '';
    for (const node of byId('index').children) node.setAttribute('aria-current', String(node.dataset.url === selected));
    const stage = byId('stage');
    stage.replaceChildren();
    if (!url) {
      const panel = el('section', 'panel', stage);
      el('h3', null, panel, 'Пусто');
      el('p', 'muted', panel, 'Выбери страницу в каталоге слева.');
      return;
    }
    const versions = pages.get(url);
    if (selectedVersion >= versions.length) selectedVersion = 0;
    const parsed = new URL(url);

    const head = el('div', 'head', stage);
    el('h2', null, head, parsed.pathname + parsed.search);
    el('span', 'host', head, parsed.hostname);
    const open = el('a', 'open', head, 'открыть на сайте');
    open.href = url;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';

    tape(stage, versions, url);

    const current = versions[selectedVersion];
    const older = versions[selectedVersion + 1];
    const frames = el('div', 'frames' + (older ? '' : ' single'), stage);
    if (older) frame(frames, 'Было', older);
    frame(frames, older ? 'Стало' : 'Версия', current);

    const ledger = el('div', 'ledger', stage);
    followers(ledger, versions);
    diff(ledger, older, current);
  }

  byId('search').oninput = fillCatalog;
  byId('changes').onchange = fillCatalog;
  for (const button of document.querySelectorAll('.segment button')) {
    button.onclick = () => {
      for (const other of document.querySelectorAll('.segment button')) {
        other.setAttribute('aria-pressed', String(other === button));
      }
      byId('search').dataset.site = button.dataset.site;
      fillCatalog();
    };
  }
  byId('screen-close').onclick = () => {
    const dialog = byId('screen');
    dialog.querySelector('iframe').src = '';
    dialog.close();
  };
  byId('screen').addEventListener('close', () => {
    byId('screen').querySelector('iframe').src = '';
  });

  fillCatalog();
}
