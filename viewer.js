
export function render(data, byId, encryptedFile, attempt) {
async function pageCopy(name){
  const source=await encryptedFile(name,'application/gzip');
  const raw=await fetch(source).then(response=>response.arrayBuffer());
  const text=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return URL.createObjectURL(new Blob([text],{type:'text/html'}));
}
const pages = new Map();
for (const version of data.versions) {
  if (!pages.has(version.url)) pages.set(version.url, []);
  pages.get(version.url).push(version);
}
function make(tag, label, parent) {
  const node=document.createElement(tag);
  if(label!==undefined) node.textContent=label;
  if(parent) parent.append(node);
  return node;
}
function link(label, href, parent) {
  const node=make('a',label,parent);
  node.href=href;
  node.rel='noopener noreferrer';
  return node;
}
const clock=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'medium',timeZone:'Asia/Krasnoyarsk'});
function time(value) { return value ? clock.format(new Date(value)) : '—'; }
const report = data.summary;
byId('summary').textContent = `${pages.size} адресов с архивом · ${data.versions.length} версий · последний обход ${time(report.time)}`;
byId('health').replaceChildren();
make('li',`Проверено за обход: ${report.checked ?? 0}. Известно адресов: ${report.tracked ?? 0}. В очереди: ${report.queued ?? 0}.`,byId('health'));
for(const [url, error] of report.problems || []) make('li',url+' — '+error,byId('health'));
for(const [url,status] of Object.entries(report.entry_status || {})) make('li',`HTTP ${status} · ${url}`,byId('health'));
let selected = byId('pages').querySelector('[aria-current=true]')?.dataset.url || '';
function isPage(url, versions) {
  const pathname=new URL(url).pathname;
  return versions.some(version=>version.media==='text/html') ||
      pathname==='/' || (!pathname.startsWith('/_ne/') && !pathname.startsWith('/events/') && !/\.[a-z0-9]+$/i.test(pathname));
}
function versionPanel(parent, label, versions, index, refresh) {
  const box=make('section',undefined,parent);box.className='box';
  make('h3',label,box);
  const control=make('select',undefined,box);
  control.setAttribute('aria-label',label);
  for (const [i,v] of versions.entries()) {
    const option=make('option',`${time(v.when)} · HTTP ${v.status}`,control);
    option.value=i;
  }
  control.value=index;
  control.onchange=()=>refresh(Number(control.value));
  const version=versions[index];
  const shot=version.files.shot;
  const copy=version.files.copy;
  const img=make('img',undefined,box);
  if(shot){
    img.alt='Снимок страницы';img.className='shot';
    encryptedFile(shot,'image/jpeg').then(url=>{img.src=url;}).catch(()=>{img.alt='Снимок недоступен';});
  } else {
    img.alt='Текстовый снимок страницы';
    encryptedFile(version.files.preview,'image/svg+xml').then(url=>{img.src=url;}).catch(()=>{img.alt='Снимок недоступен';});
  }
  if(version.followers&&version.followers.text){
    make('p','Подписчики: '+version.followers.text,box).className='muted';
  }
  const actions=make('div',undefined,box);actions.className='tools';
  if(copy){
    const openPage=make('button','Открыть страницу',actions);
    openPage.onclick=()=>attempt(async()=>{
      const dialog=byId('snapshot');
      const frame=dialog.querySelector('iframe');
      const picture=dialog.querySelector('img');
      frame.src=await pageCopy(copy);
      frame.hidden=false;picture.hidden=true;picture.removeAttribute('src');
      if(!dialog.open) dialog.showModal();
    });
    const savePage=make('button','Скачать страницу',actions);
    savePage.onclick=()=>attempt(async()=>{
      const anchor=document.createElement('a');
      anchor.download='page.html';
      anchor.href=await pageCopy(copy);
      anchor.click();
    });
  }
  const open=make('button',copy?'Открыть снимок':(shot?'Открыть снимок страницы':'Текстовый снимок'),actions);
  open.onclick=()=>attempt(async()=> {
    const dialog=byId('snapshot');
    const picture=dialog.querySelector('img');
    const frame=dialog.querySelector('iframe');
    if(shot){
      picture.src=await encryptedFile(shot,'image/jpeg');
      picture.hidden=false;frame.hidden=true;frame.removeAttribute('src');
    } else {
      frame.src=await encryptedFile(version.files.page,'text/html');
      frame.hidden=false;picture.hidden=true;picture.removeAttribute('src');
    }
    if (!dialog.open) dialog.showModal();
  });
  if(shot){
    const saveShot=make('button','Скачать снимок',actions);
    saveShot.onclick=()=>attempt(async()=>{
      const anchor=document.createElement('a');
      anchor.download='snapshot.jpg';
      anchor.href=await encryptedFile(shot,'image/jpeg');
      anchor.click();
    });
  }
  if(version.files.raw){
    const download=make('button','Скачать оригинал',actions);
    download.onclick=()=>attempt(async()=>{
      const anchor=document.createElement('a');
      anchor.download='original.gz';
      anchor.href=await encryptedFile(version.files.raw,'application/gzip');
      anchor.click();
    });
  }
}
function differences(parent,label,before,after) {
  make('h3',label,parent);
  const old=new Set(before), current=new Set(after);
  const added=after.filter(item=>!old.has(item)), removed=before.filter(item=>!current.has(item));
  if(!added.length&&!removed.length) {make('p','Изменений в этом разделе нет.',parent);return;}
  const list=make('ul',undefined,parent);
  for(const [items,prefix,style] of [[added,'+','plus'],[removed,'−','minus']])
    for(const text of items) {
      const row=make('li',prefix+' ',list);row.className=style;
      if(label==='Ссылки и ресурсы' && /^https?:\/\//i.test(text)) link(text,text,row);
      else row.append(text);
    }
}
function show(url, before, after=0) {
  selected=url;
  for(const item of byId('pages').children) item.setAttribute('aria-current',String(item.dataset.url===url));
  const target=byId('detail');target.replaceChildren();
  if(!url){make('h2','Нет подходящих адресов',target);return;}
  const versions=pages.get(url);
  if(before===undefined){
    const different=versions.findIndex(version=>version.status!==versions[after].status || version.hash!==versions[after].hash);
    before=different>=0?different:1;
  }
  make('h2',new URL(url).hostname + new URL(url).pathname,target);
  const original=link('Открыть на сайте ↗',url,make('p',undefined,target));original.target='_blank';
  const pair=make('div',undefined,target);pair.className='pair';
  if(versions.length>1) versionPanel(pair,'Было',versions,before,i=>show(url,i,after));
  versionPanel(pair,versions.length>1?'Стало':'Исходный снимок',versions,after,i=>show(url,before,i));
  const tracked=versions.filter(version=>version.followers&&version.followers.value)
    .slice().sort((a,b)=>Date.parse(a.when)-Date.parse(b.when));
  if(tracked.length){
    make('h3','Подписчики и фолловеры',target);
    const list=make('ul',undefined,target);
    let previous=null;
    for(const entry of tracked){
      const delta=previous===null?null:entry.followers.value-previous;
      const label=delta===null?'':delta===0?' (без изменений)':' ('+(delta>0?'+':'')+delta+')';
      const row=make('li',time(entry.when)+' — '+entry.followers.text+label,list);
      if(delta>0) row.className='plus'; else if(delta<0) row.className='minus';
      previous=entry.followers.value;
    }
  }
  if(versions.length<2){make('p','Сравнение появится, когда бот сохранит следующую версию.',target);return;}
  const a=versions[before], b=versions[after];
  if(a.status!==b.status)make('p',`HTTP ${a.status} → ${b.status}`,target);
  if (a.hash!==b.hash && !a.text.length && !b.text.length) make('p','Содержимое ресурса изменилось.',target);
  differences(target,'Текст страницы',a.text,b.text);
  differences(target,'Ссылки и ресурсы',a.refs,b.refs);
}
function filter() {
  const query=byId('query').value.toLowerCase().trim(), site=byId('site').value, kind=byId('kind').value;
  const list=byId('pages');list.replaceChildren();
  const matches=[];
  const scope=byId('scope').value;
  const byAddress=[...pages];
  if(query) {
    const rank=url=>new URL(url).pathname.toLowerCase().replace(/^\//,'')===query ? 0
      : url.toLowerCase().includes(query) ? 1 : 2;
    byAddress.sort(([a],[b])=>rank(a)-rank(b));
  }
  for(const [url,versions] of byAddress){
    if(scope==='pages'&&!isPage(url,versions) || scope==='assets'&&isPage(url,versions))continue;
    if(site&&!new URL(url).hostname.endsWith(site)) continue;
    if(kind&&!versions.some(v=>v.status!==versions[0].status||v.hash!==versions[0].hash))continue;
    if(query&&!url.toLowerCase().includes(query)&&!versions.some(v=>v.text.some(line=>line.toLowerCase().includes(query))))continue;
    matches.push(url);
    const button=make('button',undefined,list);button.dataset.url=url;
    make('strong',new URL(url).pathname+new URL(url).search,button);
    make('span',`${new URL(url).hostname} · версий: ${versions.length}`,button).className='muted';
    button.onclick=()=>show(url);
  }
  show(matches.includes(selected)?selected:matches[0]);
}
byId('query').oninput=filter;byId('site').onchange=filter;byId('scope').onchange=filter;byId('kind').onchange=filter;filter();

}
