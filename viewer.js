export function render(data, env) {
  const {byId, copyUrl, pageUrl, originalUrl, toast} = env;
  const pages = new Map();
  for (const version of data.versions) {
    if (!pages.has(version.url)) pages.set(version.url, []);
    pages.get(version.url).push(version);
  }
  for (const list of pages.values()) list.sort((a, b) => Date.parse(b.when) - Date.parse(a.when));

  const changeCount = new Map();
  for (const [url, versions] of pages) {
    let count = 0;
    for (let index = 0; index < versions.length - 1; index++) {
      if (versions[index].hash !== versions[index + 1].hash ||
          versions[index].status !== versions[index + 1].status) count++;
    }
    changeCount.set(url, count);
  }

  const clock = new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Krasnoyarsk'
  });
  const long = new Intl.DateTimeFormat('ru-RU', {dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Krasnoyarsk'});
  const time = value => value ? clock.format(new Date(value)) : '—';
  const when = value => value ? long.format(new Date(value)) : '—';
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

  let siteFilter = '';
  let selectedUrl = '';
  let selectedVersion = 0;
  let lastUrl = '';
  let mode = 'page';
  let logPagesOnly = true;

  function isPage(url, versions) {
    const path = new URL(url).pathname;
    return versions.some(version => version.media === 'text/html') || path === '/' ||
      (!path.startsWith('/_ne/') && !path.startsWith('/events/') && !/\.[a-z0-9]+$/i.test(path));
  }

  function rows() {
    const query = byId('search').value.toLowerCase().trim();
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
        const address = new URL(url);
        const path = (address.pathname + address.search).toLowerCase();
        const bare = path.replace(/^\//, '');
        if (bare === query || path === query) return 0;
        if (bare.startsWith(query) || path.startsWith(query)) return 1;
        if (path.includes(query)) return 2;
        if (address.hostname.includes(query)) return 3;
        return 4;
      };
      list.sort((a, b) => rank(a) - rank(b) || a.length - b.length);
    }
    return list;
  }

  function catalogMarkup(items) {
    const list = byId('index');
    list.replaceChildren();
    if (!items.length) {
      el('p', 'empty', list, 'Ничего не нашлось. Измени запрос или фильтр.');
      return;
    }
    for (const url of items) {
      const versions = pages.get(url);
      const parsed = new URL(url);
      const row = el('button', 'row', list);
      row.type = 'button';
      row.dataset.url = url;
      row.setAttribute('role', 'listitem');
      el('span', 'site ' + (parsed.hostname.includes('netwitch') ? 'tw' : 'yt'), row).setAttribute('aria-hidden', 'true');
      const body = el('span', null, row);
      el('span', 'path', body, (parsed.pathname + parsed.search) || '/');
      el('span', 'meta', body, parsed.hostname + ' · ' + time(versions[0].when) +
        (changeCount.get(url) ? ' · изм. ' + changeCount.get(url) : ''));
      el('span', 'count', row, String(versions.length));
      row.onclick = () => {
        const catalog = document.querySelector('.catalog');
        if (window.innerWidth <= 900) catalog.classList.remove('open');
        const changedPage = selectedUrl !== url;
        mode = 'page';
        byId('log').setAttribute('aria-pressed', 'false');
        selectedUrl = url;
        if (changedPage) selectedVersion = 0;
        paintCurrent();
        show(url, true);
        if (window.innerWidth <= 900) {
          byId('stage').scrollIntoView({behavior: 'smooth', block: 'start'});
        }
      };
    }
  }

  function paintCurrent() {
    for (const node of byId('index').children) {
      const active = node.dataset.url === selectedUrl;
      node.setAttribute('aria-current', String(active));
      if (active) node.setAttribute('tabindex', '0');
      else node.removeAttribute('tabindex');
    }
  }

  function fillCatalog() {
    const items = rows();
    byId('found').textContent = items.length + ' стр. из ' + pages.size + ' адресов';
    const previous = selectedUrl;
    if (!items.includes(selectedUrl)) selectedUrl = items.includes(lastUrl) ? lastUrl : (items[0] || '');
    catalogMarkup(items);
    paintCurrent();
    if (selectedUrl !== previous || !byId('stage').children.length) {
      if (selectedUrl !== previous) selectedVersion = 0;
      show(selectedUrl);
    }
  }

  function syncAddress(versions) {
    const params = new URLSearchParams();
    if (selectedUrl) {
      params.set('page', selectedUrl);
      const version = versions[selectedVersion];
      if (version) params.set('moment', version.when);
    }
    const query = params.toString();
    history.replaceState(null, '', location.pathname + (query ? '?' + query : ''));
  }

  function tape(parent, versions) {
    const wrap = el('div', 'tape-wrap', parent);
    const line = el('div', 'tape', wrap);
    line.setAttribute('role', 'group');
    line.setAttribute('aria-label', 'Версии страницы, от старой к новой');
    for (let index = versions.length - 1; index >= 0; index--) {
      const version = versions[index];
      const tick = el('button', 'tick', line);
      tick.type = 'button';
      tick.dataset.index = String(index);
      tick.setAttribute('aria-pressed', String(index === selectedVersion));
      tick.setAttribute('aria-label', when(version.when) + ', HTTP ' + version.status);
      el('span', null, tick);
      el('span', 'when', tick, time(version.when));
      tick.onclick = () => {
        if (selectedVersion === index) return;
        selectedVersion = index;
        show(selectedUrl, true);
      };
    }
    const legend = el('div', 'tape-legend', wrap);
    const current = versions[selectedVersion];
    const tools = el('div', 'tape-tools', wrap);
    const older = el('button', 'btn', tools, '‹ старше');
    older.type = 'button';
    older.disabled = selectedVersion >= versions.length - 1;
    older.onclick = () => { if (selectedVersion < versions.length - 1) { selectedVersion++; show(selectedUrl, true); } };
    const newer = el('button', 'btn', tools, 'новее ›');
    newer.type = 'button';
    newer.disabled = selectedVersion <= 0;
    newer.onclick = () => { if (selectedVersion > 0) { selectedVersion--; show(selectedUrl, true); } };
    const jump = document.createElement('input');
    jump.type = 'date';
    jump.className = 'jump';
    jump.setAttribute('aria-label', 'Перейти к дате');
    jump.value = current.when.slice(0, 10);
    jump.onchange = () => {
      const value = jump.value;
      if (!value) return;
      const index = versions.findIndex(version => version.when.slice(0, 10) <= value);
      selectedVersion = index >= 0 ? index : versions.length - 1;
      show(selectedUrl, true);
    };
    tools.append(jump);
    const details = el('details', 'versions', wrap);
    el('summary', null, details, 'Список версий · ' + versions.length);
    const list = el('div', 'vlist', details);
    for (let index = 0; index < versions.length; index++) {
      const item = versions[index];
      const older = versions[index + 1];
      const row = el('button', 'vrow', list);
      row.type = 'button';
      row.setAttribute('aria-current', String(index === selectedVersion));
      el('time', null, row, time(item.when));
      el('span', 'val', row, 'HTTP ' + item.status);
      const notes = [];
      if (index === selectedVersion) notes.push('сейчас');
      if (older && item.hash && older.hash && item.hash !== older.hash) notes.push('изменение');
      if (!older) notes.push('первая');
      el('span', 'note', row, notes.join(' · '));
      row.onclick = () => { if (selectedVersion !== index) { selectedVersion = index; show(selectedUrl, true); } };
    }
    legend.append(document.createTextNode('момент: '));
    el('b', null, legend, when(current.when));
    legend.append(document.createTextNode(' · версий: ' + versions.length));
    if (versions.length > 1) legend.append(document.createTextNode(' · ← → листают'));
    return line;
  }

  async function mount(card, version) {
    const screen = card.querySelector('.screen');
    const iframe = card.querySelector('iframe');
    const veil = card.querySelector('.veil');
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
      el('b', null, veil, 'Полной копии нет');
      el('span', null, veil, 'Открываю текстовый снимок этой версии.');
      try {
        iframe.src = await pageUrl(version.files.page);
        setTimeout(ready, 900);
      } catch (error) { toast(String(error.message || error)); }
    } else {
      el('b', null, veil, 'Нет сохранённой копии');
    }
  }

  function frame(parent, label, version) {
    const card = el('article', 'frame', parent);
    const bar = el('div', 'frame-bar', card);
    el('span', 'site ' + (version.url.includes('netwitch') ? 'tw' : 'yt'), bar).setAttribute('aria-hidden', 'true');
    el('span', 'tag', bar, label + (version.files.copy ? '' : ' · текст'));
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
    if (version.files.raw && String(version.media || '').startsWith('text/html') && originalUrl) {
      const saveOriginal = el('button', null, foot, 'скачать оригинал');
      saveOriginal.type = 'button';
      saveOriginal.onclick = async () => {
        try {
          const anchor = document.createElement('a');
          anchor.href = await originalUrl(version);
          anchor.download = 'page-original.html';
          anchor.click();
        } catch (error) { toast(String(error.message || error)); }
      };
    }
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
    const live = el('a', null, foot, 'на сайте сейчас');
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
      const delta = entry.followers.value - tracked[index - 1].followers.value;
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
      const plus = title.startsWith('Добав');
      for (const item of text.slice(0, 24)) el('li', plus ? 'plus' : 'minus', list, item);
      for (const item of links.slice(0, 12)) {
        const row = el('li', plus ? 'plus' : 'minus', list);
        const link = document.createElement('a');
        link.href = item;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = item;
        row.append(link);
      }
    };
    column('Добавилось', added, linksIn);
    column('Пропало', removed, linksOut);
  }

  function changes() {
    const out = [];
    for (const [url, versions] of pages) {
      for (let index = 0; index < versions.length; index++) {
        const version = versions[index];
        const older = versions[index + 1];
        if (!older) {
          out.push({url, when: version.when, index, added: 0, removed: 0, links: 0,
                    status: version.status, before: version.status, first: true});
          continue;
        }
        const added = (version.text || []).filter(line => !(older.text || []).includes(line)).length;
        const removed = (older.text || []).filter(line => !(version.text || []).includes(line)).length;
        const links = (version.refs || []).filter(link => !(older.refs || []).includes(link)).length +
          (older.refs || []).filter(link => !(version.refs || []).includes(link)).length;
        if (!added && !removed && !links && version.status === older.status && version.hash === older.hash) continue;
        out.push({url, when: version.when, index, added, removed, links,
                  addedLines: (version.text || []).filter(line => !(older.text || []).includes(line)),
                  removedLines: (older.text || []).filter(line => !(version.text || []).includes(line)),
                  status: version.status, before: older.status,
                  file: !added && !removed && !links && version.status === older.status});
      }
    }
    out.sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
    return out;
  }

  function showLog() {
    history.replaceState(null, '', location.pathname);
    const stage = byId('stage');
    stage.replaceChildren();
    let entries = changes();
    if (siteFilter) entries = entries.filter(entry => new URL(entry.url).hostname.endsWith(siteFilter));
    if (logPagesOnly) entries = entries.filter(entry => {
      const versions = pages.get(entry.url);
      return versions && isPage(entry.url, versions);
    });
    const logQuery = byId('search').value.toLowerCase().trim();
    if (logQuery) entries = entries.filter(entry => {
      if (entry.url.toLowerCase().includes(logQuery)) return true;
      const versions = pages.get(entry.url) || [];
      if (versions.some(version => (version.text || []).some(line => line.toLowerCase().includes(logQuery)))) return true;
      const diffLines = [...(entry.addedLines || []), ...(entry.removedLines || [])];
      return diffLines.some(line => line.toLowerCase().includes(logQuery));
    });
    const head = el('div', 'head', stage);
    el('h2', null, head, 'Журнал изменений');
    el('span', 'host', head, entries.length + ' записей · каждая правка, даже одна строка');
    const pagesOnly = el('label', 'toggle', head);
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = logPagesOnly;
    checkbox.onchange = () => { logPagesOnly = checkbox.checked; showLog(); };
    pagesOnly.append(checkbox, document.createTextNode(' только страницы'));
    const save = el('button', 'share', head, 'скачать журнал');
    save.type = 'button';
    save.onclick = () => {
      const rowsOut = changes().map(entry => ({url: entry.url, when: entry.when, added: entry.added,
        removed: entry.removed, links: entry.links, status: entry.status}));
      const anchorTag = document.createElement('a');
      anchorTag.href = URL.createObjectURL(new Blob([JSON.stringify(rowsOut, null, 2)], {type: 'application/json'}));
      anchorTag.download = 'ne-changes.json';
      anchorTag.click();
    };
    if (!entries.length) { el('p', 'muted', stage, 'Изменений пока нет.'); return; }
    if (entries.length > 250) el('p', 'muted', stage, 'Показаны первые 250 из ' + entries.length + '. Уточни поиск или сайт.');
    const list = el('div', 'log', stage);
    for (const entry of entries.slice(0, 250)) {
      const parsed = new URL(entry.url);
      const row = el('button', 'change', list);
      row.type = 'button';
      el('time', null, row, time(entry.when));
      const where = el('span', 'where', row);
      el('span', null, where, (parsed.pathname + parsed.search) || '/');
      el('small', null, where, parsed.hostname);
      const nums = el('span', 'nums', row);
      if (entry.added) el('span', 'plus', nums, '+' + entry.added);
      if (entry.removed) el('span', 'minus', nums, '−' + entry.removed);
      if (entry.links) el('span', null, nums, '↔' + entry.links);
      if (entry.file) el('span', 'status', nums, 'файл');
      if (entry.first) el('span', 'status', nums, 'впервые');
      if (entry.status !== entry.before) el('span', 'status', nums, entry.before + '→' + entry.status);
      row.onclick = () => {
        mode = 'page';
        byId('log').setAttribute('aria-pressed', 'false');
        selectedUrl = entry.url;
        selectedVersion = entry.index;
        show(entry.url, true);
        window.scrollTo({top: 0, behavior: 'smooth'});
      };
    }
  }

  function show(url, focusTape) {
    selectedUrl = url || '';
    for (const node of byId('index').children) {
      node.setAttribute('aria-current', String(node.dataset.url === selectedUrl));
    }
    const stage = byId('stage');
    stage.replaceChildren();
    if (!url) {
      syncAddress([]);
      const panel = el('section', 'panel', stage);
      el('h3', null, panel, 'Пусто');
      el('p', 'muted', panel, 'Выбери страницу в каталоге.');
      return;
    }
    const versions = pages.get(url);
    lastUrl = url;
    if (selectedVersion >= versions.length) selectedVersion = 0;
    const parsed = new URL(url);
    syncAddress(versions);

    const head = el('div', 'head', stage);
    el('h2', null, head, parsed.pathname + parsed.search);
    el('span', 'host', head, parsed.hostname);
    const facts = el('span', 'facts', head);
    const fact = (label, value) => { const node = el('span', null, facts); node.append(label + ' '); el('b', null, node, value); };
    fact('версий', String(versions.length));
    fact('изменений', String(changeCount.get(url) || 0));
    fact('HTTP', String(versions[selectedVersion].status));
    if (versions[selectedVersion].media) fact('тип', versions[selectedVersion].media.replace('text/', ''));
    const share = el('button', 'share', head, 'ссылка на момент');
    share.type = 'button';
    share.onclick = async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        toast('Ссылка скопирована. Она открывает этот момент.');
      } catch {
        toast('Не удалось скопировать ссылку.');
      }
    };
    const open = el('a', 'open', head, 'открыть на сайте');
    open.href = url;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';

    const line = tape(stage, versions);

    const current = versions[selectedVersion];
    const older = versions[selectedVersion + 1];
    const frames = el('div', 'frames' + (older ? '' : ' single'), stage);
    if (older) frame(frames, 'Было', older);
    frame(frames, older ? 'Стало' : 'Версия', current);

    const ledger = el('div', 'ledger', stage);
    followers(ledger, versions);
    diff(ledger, older, current);

    const activeTick = line.querySelector('.tick[aria-pressed="true"]');
    activeTick?.scrollIntoView({block: 'nearest', inline: 'center'});
    if (focusTape) activeTick?.focus({preventScroll: true});
  }

  function restore() {
    const params = new URLSearchParams(location.search);
    const wanted = params.get('page');
    if (wanted && pages.has(wanted)) selectedUrl = wanted;
    const moment = params.get('moment');
    if (moment && selectedUrl) {
      const versions = pages.get(selectedUrl);
      const index = versions.findIndex(version => version.when === moment);
      if (index >= 0) selectedVersion = index;
    }
  }

  let typing;
  const refresh = () => { if (mode === 'log') showLog(); else fillCatalog(); };

  byId('catalog-toggle').onclick = () => {
    const catalog = document.querySelector('.catalog');
    const open = catalog.classList.toggle('open');
    byId('catalog-toggle').setAttribute('aria-pressed', String(open));
    if (open) byId('search').focus();
  };

  document.addEventListener('keydown', event => {
    if (event.target.closest('input, select, textarea, dialog')) return;
    if (byId('screen').open || mode !== 'page' || !selectedUrl) return;
    const versions = pages.get(selectedUrl);
    if (!versions) return;
    if (event.key === 'ArrowLeft' && selectedVersion < versions.length - 1) {
      selectedVersion++; show(selectedUrl, true); event.preventDefault();
    } else if (event.key === 'ArrowRight' && selectedVersion > 0) {
      selectedVersion--; show(selectedUrl, true); event.preventDefault();
    }
  });
  byId('search').oninput = () => { clearTimeout(typing); typing = setTimeout(refresh, 130); };
  byId('log').onclick = () => {
    mode = mode === 'log' ? 'page' : 'log';
    byId('log').setAttribute('aria-pressed', String(mode === 'log'));
    if (mode === 'log') showLog(); else show(selectedUrl);
  };
  byId('changes').onchange = fillCatalog;
  for (const button of document.querySelectorAll('.segment button')) {
    button.onclick = () => {
      for (const other of document.querySelectorAll('.segment button')) {
        other.setAttribute('aria-pressed', String(other === button));
      }
      siteFilter = button.dataset.site;
      if (mode === 'log') showLog(); else fillCatalog();
    };
  }
  const totop = byId('totop');
  if (totop) {
    window.addEventListener('scroll', () => totop.classList.toggle('show', window.scrollY > 500), {passive: true});
    totop.onclick = () => window.scrollTo({top: 0, behavior: 'smooth'});
  }

  byId('screen-close').onclick = () => {
    const dialog = byId('screen');
    dialog.querySelector('iframe').src = '';
    dialog.close();
  };
  byId('screen').addEventListener('close', () => {
    byId('screen').querySelector('iframe').src = '';
  });

  document.addEventListener('keydown', event => {
    const tag = document.activeElement && document.activeElement.tagName;
    if (event.key === '/' && tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') {
      event.preventDefault();
      byId('search').focus();
    }
  });

  restore();
  fillCatalog();
}
