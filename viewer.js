export function render(data, env) {
  const {byId, copyUrl, pageUrl, rawPage, toast} = env;
  const pages = new Map();
  for (const version of data.versions) {
    if (!pages.has(version.url)) pages.set(version.url, []);
    pages.get(version.url).push(version);
  }
  for (const list of pages.values()) list.sort((a, b) => Date.parse(b.when) - Date.parse(a.when));

  const clock = new Intl.DateTimeFormat('ru-RU', {dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Krasnoyarsk'});
  const time = value => value ? clock.format(new Date(value)) : '—';
  const el = (tag, className, parent) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (parent) parent.append(node);
    return node;
  };

  const summary = data.summary || {};
  const stats = byId('stats');
  stats.replaceChildren();
  const chip = (label, value) => {
    const node = el('span', 'chip', stats);
    node.append(label + ' ');
    const strong = el('b', null, node);
    strong.textContent = value;
    return node;
  };
  chip('адресов', String(pages.size));
  chip('версий', String(data.versions.length));
  chip('последний обход', time(summary.time));

  let selected = '';
  let beforeIndex = 0;
  let afterIndex = 0;

  function isPage(url, versions) {
    const pathname = new URL(url).pathname;
    return versions.some(version => version.media === 'text/html') || pathname === '/' ||
      (!pathname.startsWith('/_ne/') && !pathname.startsWith('/events/') && !/\.[a-z0-9]+$/i.test(pathname));
  }

  function filtered() {
    const query = byId('search').value.toLowerCase().trim();
    const site = byId('site').value;
    const scope = byId('scope').value;
    const changed = byId('changes').value;
    const rows = [];
    for (const [url, versions] of pages) {
      if (scope === 'pages' && !isPage(url, versions)) continue;
      if (scope === 'assets' && isPage(url, versions)) continue;
      if (site && !new URL(url).hostname.endsWith(site)) continue;
      if (changed && versions.length < 2) continue;
      if (query && !url.toLowerCase().includes(query) &&
          !versions.some(version => (version.text || []).some(line => line.toLowerCase().includes(query)))) continue;
      rows.push(url);
    }
    if (query) {
      const rank = url => {
        const pathname = new URL(url).pathname.toLowerCase().replace(/^\//, '');
        return pathname === query ? 0 : url.toLowerCase().includes(query) ? 1 : 2;
      };
      rows.sort((a, b) => rank(a) - rank(b));
    }
    return rows;
  }

  function fillIndex() {
    const list = byId('index');
    list.replaceChildren();
    const rows = filtered();
    if (!rows.length) {
      el('p', 'empty', list).textContent = 'Ничего не нашлось. Попробуй другой запрос.';
      show('');
      return;
    }
    for (const url of rows) {
      const versions = pages.get(url);
      const button = el('button', 'entry', list);
      button.type = 'button';
      button.dataset.url = url;
      button.setAttribute('role', 'listitem');
      const title = el('strong', null, button);
      const parsed = new URL(url);
      title.textContent = (parsed.pathname + parsed.search) || '/';
      const meta = el('small', null, button);
      const host = el('span', null, meta);
      host.textContent = parsed.hostname;
      const count = el('span', null, meta);
      count.textContent = versions.length + (versions.length === 1 ? ' версия' : ' версий');
      const last = el('span', null, meta);
      last.textContent = 'изменено ' + time(versions[0].when);
      if (versions.some((version, index) => index > 0 && version.hash !== versions[0].hash)) {
        const dot = el('span', 'dot', meta);
        dot.title = 'Есть изменения';
      }
      button.onclick = () => { beforeIndex = 1; afterIndex = 0; show(url); };
    }
    const keep = rows.includes(selected) ? selected : rows[0];
    for (const node of list.children) node.setAttribute('aria-current', String(node.dataset.url === keep));
    if (!rows.includes(selected)) { beforeIndex = 1; afterIndex = 0; }
    show(keep);
  }

  function versionOptions(select, versions, index) {
    select.replaceChildren();
    versions.forEach((version, position) => {
      const option = document.createElement('option');
      option.value = String(position);
      option.textContent = time(version.when) + ' · HTTP ' + version.status;
      if (position === index) option.selected = true;
      select.append(option);
    });
  }

  async function showPage(frame, version, host) {
    frame.classList.remove('loaded');
    const iframe = frame.querySelector('iframe');
    iframe.onload = () => { if (iframe.src) frame.classList.add('loaded'); };
    const hint = frame.querySelector('.hint');
    hint.replaceChildren();
    const title = el('strong', null, hint);
    const note = document.createElement('span');
    if (version.files.copy) {
      title.textContent = 'Открываю страницу…';
      note.textContent = 'Сохранённая копия от ' + time(version.when);
      hint.append(note);
      try {
        frame.querySelector('iframe').src = await copyUrl(version.files.copy);
        setTimeout(() => frame.classList.add('loaded'), 1200);
      } catch (error) {
        title.textContent = 'Не удалось открыть копию';
        hint.append(String(error.message || error));
        toast(String(error.message || error));
      }
    } else if (version.files.page) {
      title.textContent = 'Копия страницы ещё не снята';
      note.textContent = 'Пока можно открыть текстовый снимок этой версии. Копия появится при следующем изменении.';
      hint.append(note);
      const open = el('button', 'btn', hint);
      open.type = 'button';
      open.textContent = 'Показать текстовый снимок';
      open.onclick = () => { frame.querySelector('iframe').src = ''; openText(frame, version); };
    } else {
      title.textContent = 'Нет сохранённой копии';
      hint.append(note);
    }
    frame.querySelector('iframe').onload = () => frame.classList.add('loaded');
  }

  async function openText(frame, version) {
    try {
      frame.querySelector('iframe').src = await pageUrl(version.files.page);
      setTimeout(() => frame.classList.add('loaded'), 800);
    } catch (error) {
      toast(String(error.message || error));
    }
  }

  function view(parent, label, versions, index, onChange, single) {
    const card = el('article', 'view', parent);
    const head = el('div', 'view-head', card);
    const name = el('span', 'label', head);
    name.textContent = label;
    const select = el('select', null, head);
    select.setAttribute('aria-label', label + ': версия');
    versionOptions(select, versions, index);
    select.onchange = () => onChange(Number(select.value));

    const version = versions[index];
    const frame = el('div', 'frame', card);
    const hint = el('div', 'hint', frame);
    const iframe = document.createElement('iframe');
    iframe.title = 'Сохранённая страница ' + new URL(version.url).pathname;
    iframe.setAttribute('sandbox', 'allow-same-origin');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    frame.append(iframe);
    showPage(frame, version);

    const actions = el('div', 'view-actions', card);
    const full = el('button', 'btn', actions);
    full.type = 'button';
    full.textContent = 'Во весь экран';
    full.onclick = async () => {
      try {
        let src = iframe.src;
        if (!src) {
          if (version.files.copy) src = await copyUrl(version.files.copy);
          else if (version.files.page) src = await pageUrl(version.files.page);
        }
        if (!src) { toast('Для этой версии пока нет копии страницы.'); return; }
        openScreen(src, version);
      } catch (error) { toast(String(error.message || error)); }
    };
    if (version.files.copy) {
      const save = el('button', 'btn', actions);
      save.type = 'button';
      save.textContent = 'Скачать HTML';
      save.onclick = async () => {
        try {
          const url = await copyUrl(version.files.copy);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = 'page.html';
          anchor.click();
        } catch (error) { toast(String(error.message || error)); }
      };
    }
    const external = el('a', 'btn', actions);
    external.href = version.url;
    external.target = '_blank';
    external.rel = 'noopener noreferrer';
    external.textContent = 'На сайте';
    external.style.borderBottom = '0';
    return card;
  }

  function openScreen(src, version) {
    const dialog = byId('screen');
    byId('screen-title').textContent = new URL(version.url).hostname + new URL(version.url).pathname;
    const frame = dialog.querySelector('iframe');
    frame.src = src;
    if (!dialog.open) dialog.showModal();
  }

  function followersCard(parent, versions) {
    const tracked = versions.filter(version => version.followers && version.followers.value)
      .slice().sort((a, b) => Date.parse(a.when) - Date.parse(b.when));
    if (!tracked.length) return;
    const card = el('section', 'followers', parent);
    const title = el('h3', null, card);
    title.textContent = 'Подписчики и фолловеры';
    const now = el('p', 'follower-now', card);
    const value = el('b', null, now);
    const latest = tracked[tracked.length - 1];
    value.textContent = latest.followers.text;
    const note = el('span', null, now);
    note.textContent = 'на ' + time(latest.when);
    if (tracked.length < 2) return;
    const list = el('ul', 'timeline', card);
    let previous = null;
    for (const entry of tracked) {
      const delta = previous === null ? null : entry.followers.value - previous;
      previous = entry.followers.value;
      if (delta === null) continue;
      const row = el('li', null, list);
      const when = el('time', null, row);
      when.textContent = time(entry.when);
      const text = el('span', null, row);
      text.textContent = entry.followers.text;
      const change = el('span', 'delta ' + (delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'), row);
      change.textContent = delta > 0 ? '+' + delta : delta < 0 ? String(delta) : '0';
    }
  }

  function changesCard(parent, before, after) {
    if (!before || !after) return;
    const oldText = new Set(before.text || []);
    const newText = new Set(after.text || []);
    const added = (after.text || []).filter(item => !oldText.has(item));
    const removed = (before.text || []).filter(item => !newText.has(item));
    const oldRefs = new Set(before.refs || []);
    const newRefs = new Set(after.refs || []);
    const linksIn = (after.refs || []).filter(item => !oldRefs.has(item));
    const linksOut = (before.refs || []).filter(item => !newRefs.has(item));
    const card = el('section', 'changes', parent);
    const title = el('h3', null, card);
    title.textContent = 'Что изменилось';
    if (!added.length && !removed.length && !linksIn.length && !linksOut.length) {
      el('p', null, card).textContent = 'Содержимое и ссылки совпадают.';
      return;
    }
    const grid = el('div', 'grid', card);
    const column = (label, items, className) => {
      const box = el('div', null, grid);
      const heading = el('h4', null, box);
      heading.textContent = label + (items.length ? ' · ' + items.length : '');
      if (!items.length) { el('p', null, box).textContent = 'Нет.'; return; }
      const list = el('ul', null, box);
      for (const item of items.slice(0, 40)) {
        const row = el('li', className, list);
        row.textContent = item;
      }
    };
    column('Добавился текст', added, 'plus');
    column('Пропал текст', removed, 'minus');
    if (linksIn.length || linksOut.length) {
      column('Новые ссылки', linksIn, 'plus');
      column('Ушедшие ссылки', linksOut, 'minus');
    }
  }

  function show(url) {
    selected = url || '';
    for (const node of byId('index').children) node.setAttribute('aria-current', String(node.dataset.url === selected));
    const stage = byId('stage');
    stage.replaceChildren();
    if (!url) {
      const empty = el('section', 'changes', stage);
      el('h3', null, empty).textContent = 'Архив';
      el('p', null, empty).textContent = 'Выбери страницу слева.';
      return;
    }
    const versions = pages.get(url);
    if (beforeIndex >= versions.length) beforeIndex = Math.min(1, versions.length - 1);
    if (afterIndex >= versions.length) afterIndex = 0;
    const parsed = new URL(url);

    const head = el('div', 'stage-head', stage);
    const title = el('h2', null, head);
    title.textContent = parsed.pathname + parsed.search;
    const host = el('p', 'host', head);
    host.textContent = parsed.hostname;
    const link = el('a', 'site-link', head);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Открыть на сайте';

    const views = el('div', 'views' + (versions.length > 1 ? '' : ' single'), stage);
    const afterVersion = versions[afterIndex];
    if (versions.length > 1) {
      view(views, 'Было', versions, beforeIndex, value => { beforeIndex = value; show(url); });
    }
    view(views, versions.length > 1 ? 'Стало' : 'Версия', versions, afterIndex,
      value => { afterIndex = value; show(url); });

    if (versions.length > 1) {
      followersCard(stage, versions);
      changesCard(stage, versions[beforeIndex], afterVersion);
    } else {
      followersCard(stage, versions);
    }
  }

  byId('search').oninput = () => { selected = ''; fillIndex(); };
  byId('site').onchange = () => { selected = ''; fillIndex(); };
  byId('scope').onchange = () => { selected = ''; fillIndex(); };
  byId('changes').onchange = () => { selected = ''; fillIndex(); };
  fillIndex();
}
