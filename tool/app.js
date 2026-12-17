/* 작업 프로세스 편집기. 파일로 열면 폴더를, Confluence HTML Macro에 넣으면 하위 페이지를 읽고 고친다. */
(function () {
const VER = '0.3.1';
const { NAME, slug, linkable, folderStore, confluenceStore } = WPModel;
const EMBEDDED = /*DATA*/null;
const { parse, serialize, setDesc, setList, fromDoc, TYPE_ORDER } = WP;
const KIND = { root: '저장소', process: '작업 프로세스', phase: '작업 단계', type: '작업 유형', item: '작업 항목' };
const CHECK = '!check';
const rootEl = document.getElementById('wp');
if (!rootEl) return;
rootEl.innerHTML = `
  <div class="bar">
    <button class="nav" data-act="back" title="뒤로" aria-label="뒤로">&#8592;</button>
    <button class="nav" data-act="forward" title="앞으로" aria-label="앞으로">&#8594;</button>
    <button class="nav" data-act="up" title="위로" aria-label="위로">&#8593;</button>
    <div class="address" data-id="address"></div>
    <input class="search" data-id="search" type="search" placeholder="찾기" aria-label="찾기">
    <button class="btn" data-act="check" data-id="check"></button>
    <button class="btn primary" data-act="save" data-id="save" hidden></button>
    <button class="btn" data-act="open" data-id="open"></button>
    <button class="btn" data-act="full" data-id="full" title="창 전체로 넓히거나 되돌린다">넓게</button>
  </div>
  <div class="panes">
    <nav class="tree" data-id="tree" aria-label="트리"></nav>
    <main class="main"><div class="tools" data-id="tools"></div><div class="flow" data-id="flow"></div></main>
    <aside class="props" data-id="props" aria-label="속성"></aside>
  </div>
  <div class="toast" data-id="toast" role="status"></div>
  <dialog data-id="dialog"></dialog>
  <svg class="wire" data-id="wire"><line hidden></line></svg>`;
const $ = id => rootEl.querySelector(`[data-id="${id}"]`);
let DATA = EMBEDDED, store = null, ix = WP.index(DATA);
const expanded = new Set();
let current = '', sel = '', seen = null, focusOn = false, showData = true, query = '';
/* 숨긴 것. 그림에서만 빠지고 문서는 그대로다. */
const hidden = new Set((() => { try { return JSON.parse(localStorage.getItem('wp-hidden')) || []; } catch (e) { return []; } })());
const saveHidden = () => { try { localStorage.setItem('wp-hidden', JSON.stringify([...hidden])); } catch (e) { /* 저장하지 못해도 쓸 수 있다 */ } };
const isHidden = id => ix.ancestors(id).some(a => hidden.has(a));
const EYE = off => `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M1 8s2.5-4.5 7-4.5S15 8 15 8s-2.5 4.5-7 4.5S1 8 1 8z"/><circle cx="8" cy="8" r="2"/>${off ? '<path d="M2.5 13.5l11-11"/>' : ''}</svg>`;

/* 화면 도구 */
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false) e.setAttribute(k, v);
  }
  kids.flat().forEach(k => e.append(k));
  return e;
};
let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 3200);
}
function ask(heading, fields, ok, note) {
  return new Promise(resolve => {
    const d = $('dialog'), inputs = {};
    const form = el('form', { method: 'dialog' }, el('h3', {}, heading), note ? el('div', { class: 'note' }, note) : '');
    fields.forEach(f => { inputs[f.name] = el('input', { placeholder: f.placeholder || '', value: f.value || '' }); form.append(el('label', {}, f.label), inputs[f.name]); });
    form.append(el('div', { class: 'actions' },
      ok ? el('button', { class: 'btn', type: 'button', onclick: () => d.close('') }, '취소') : '',
      el('button', { class: 'btn primary', value: 'ok' }, ok || '닫기')));
    d.replaceChildren(form);
    d.onclose = () => resolve(d.returnValue === 'ok' ? Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value.trim()])) : null);
    d.showModal();
  });
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {
    const t = el('textarea'); t.value = text; document.body.append(t); t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
    t.remove();
    return ok;
  }
}
/* 지금 보이는 그림을 SVG나 PNG로 받는다. 접거나 숨긴 것은 빠진다. */
async function savePicture(name, kind) {
  if (!viewer) return;
  try {
    const { svg } = await viewer.saveSVG();
    if (kind === 'svg') return download(name + '.svg', svg);
    const img = new Image(), url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('그림을 읽지 못했다.')); img.src = url; });
    const scale = Math.min(2, 16000 / Math.max(img.width, img.height, 1)), c = el('canvas');
    c.width = Math.ceil(img.width * scale); c.height = Math.ceil(img.height * scale);
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    c.toBlob(b => { const a = el('a', { href: URL.createObjectURL(b), download: name + '.png' }); document.body.append(a); a.click(); a.remove(); }, 'image/png');
  } catch (e) { toast('그림을 받지 못했다. ' + e.message); }
}
function download(name, text) {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/xml' })), download: name });
  document.body.append(a); a.click(); a.remove();
}
const rootId = () => (DATA ? DATA.id : '');
const route = () => { const m = location.hash.match(/^#wp=(.*)$/); return m ? decodeURIComponent(m[1]) : ''; };
const go = id => { if (route() === id) render(); else location.hash = 'wp=' + encodeURIComponent(id); };
const link = id => el('button', { class: 'chip', onclick: () => go(id) }, ix.byId[id].ko);
const unfold = () => ix.all.forEach(n => { if (n.kind !== 'type' && n.kind !== 'item') expanded.add(n.id); });
function toggle(id) { expanded.has(id) ? expanded.delete(id) : expanded.add(id); render(true); }
function reindex() { ix = WP.index(DATA); }
const childId = (type, name) => `${type.id}/${name}`;

/* 고치기 */
async function commit(nodes) {
  reindex();
  try {
    for (const n of new Set(nodes)) await store.save(n, ix);
    if (store.artifacts) await store.artifacts(ix);
    if (!store.deferred) toast('저장했다.');
  } catch (e) { toast('저장하지 못했다. ' + e.message); }
  render(true);
}
const users = id => ix.all.filter(x => (x.when || []).some(w => w.ref === id));
function setField(n, key, value) {
  value = value.trim();
  if (!value || n[key] === value) return render(true);
  if (key === 'en' && store.titled) {
    if (ix.all.some(x => x !== n && slug(x.en) === slug(value))) { toast('같은 영문 이름의 페이지가 이미 있다.'); return render(true); }
    n.en = value;
    return moveItem(n, ix.byId[ix.parent[n.id]], slug(value), true);
  }
  n[key] = value;
  return commit(key === 'ko' ? [n, ...users(n.id)] : [n]);
}
function connect(a, b) {
  const n = ix.byId[b];
  if (!n || !ix.byId[a] || a === b || ix.byId[a].kind !== n.kind) return;
  if (n.when.some(w => w.ref === a)) return toast('이미 이어져 있다.');
  if (WP.reaches(ix, b, a)) return toast('이으면 순서가 돌고 돈다.');
  n.when.push({ ref: a });
  return commit([n]);
}
async function cut(a, b) {
  const v = await ask('순서 끊기', [], '끊기', `${ix.byId[a].ko} 다음에 ${ix.byId[b].ko}를 하는 순서를 끊는다.`);
  if (!v) return;
  ix.byId[b].when = ix.byId[b].when.filter(w => w.ref !== a);
  return commit([ix.byId[b]]);
}
function listEdit(n, key, list) { n[key] = list; return commit([n]); }
async function createItem(type) {
  const v = await ask(`${type.ko}에 새 작업 항목`, [
    { name: 'en', label: '영문 이름', placeholder: 'Code Review' },
    { name: 'ko', label: '국문 이름', placeholder: '코드 리뷰' },
    { name: 'desc', label: '설명 한 문장', placeholder: '코드를 읽고 인터페이스를 충족하는지 확인한다.' }], '만들기');
  if (!v) return;
  const name = slug(v.en);
  if (!name || !v.ko || !v.desc) return toast('영문 이름, 국문 이름, 설명을 모두 적어야 한다.');
  if (!store.titled && !/^[a-z][a-z0-9_]*$/.test(name)) return toast('영문 이름은 영문자와 숫자로 적는다.');
  const id = childId(type, name);
  if (ix.byId[id] || (store.titled && ix.all.some(x => slug(x.en) === name))) return toast('같은 이름이 이미 있다.');
  try {
    const n = fromDoc(parse(`# ${v.en}\n${v.ko}\n\n${v.desc}\n\n## 시점\n\n## 입력\n\n## 출력\n`), { id, kind: 'item' });
    n.h = await store.create(type, n);
    type.children.push(n);
    type.children.sort((a, b) => (a.id < b.id ? -1 : 1));
    reindex(); expanded.add(type.id);
    if (store.artifacts) await store.artifacts(ix);
    if (!store.deferred) toast('만들었다.');
    go(id);
  } catch (e) { toast('만들지 못했다. ' + e.message); }
}
async function removeItem(n) {
  const used = users(n.id);
  const v = await ask(`${n.ko} 지우기`, [], '지우기', `${n.en}을 지운다.` + (used.length ? ` 이것을 시점으로 삼은 ${used.length}곳에서 링크도 지운다.` : ''));
  if (!v) return;
  const up = ix.parent[n.id];
  try {
    await store.remove(n);
    used.forEach(u => { u.when = u.when.filter(w => w.ref !== n.id); });
    ix.byId[up].children = ix.byId[up].children.filter(c => c !== n);
    await commit(used); go(up);
  } catch (e) { toast('지우지 못했다. ' + e.message); }
}
async function moveItem(n, type, name, renamed) {
  const id = childId(type, name), old = n.id;
  if (id === old && !renamed) return render(true);
  if (!store.titled && !/^[a-z][a-z0-9_]*$/.test(name)) { toast('파일 이름은 영문 소문자, 숫자, 밑줄로 적는다.'); return render(true); }
  if (id !== old && ix.byId[id]) { toast('같은 이름이 이미 있다.'); return render(true); }
  try {
    n.h = await store.move(n, type, name);
    const from = ix.byId[ix.parent[old]];
    from.children = from.children.filter(c => c !== n);
    type.children.push(n);
    type.children.sort((a, b) => (a.id < b.id ? -1 : 1));
    Object.assign(n, { id, name });
    if (!store.titled) n.path = WP.fileOf(n);
    ix.all.forEach(x => (x.when || []).forEach(w => { if (w.ref === old) w.ref = id; }));
    reindex();
    await commit([n, ...users(id)]);
    go(id);
  } catch (e) { toast('옮기지 못했다. ' + e.message); }
}

/* 내보내기와 가져오기. 폴더와 Confluence가 같은 파일을 주고받는다. */
const exportTree = () => JSON.stringify(WPModel.exportTree(DATA), null, 1) + '\n';
function pickImport() {
  const f = el('input', { type: 'file', accept: '.json,application/json' });
  f.addEventListener('change', async () => {
    if (!f.files[0]) return;
    let d = null;
    try { d = JSON.parse(await f.files[0].text()); } catch (e) { d = null; }
    importTree(d && d.format === WPModel.IO_FORMAT ? d.root : null);
  });
  f.click();
}
/* 파일에 있는 것은 만들거나 고치고, 파일에 없는 작업 항목은 지운다. */
async function importTree(src, quiet) {
  if (!src || src.kind !== 'root' || !Array.isArray(src.children)) return toast('편집기에서 내보낸 파일이 아니다.');
  const plan = WPModel.planTree(DATA, src);
  if (!quiet) {
    const v = await ask('가져오기', [], '가져오기', `파일에만 있는 ${plan.pairs.filter(p => !p.n).length}개를 만들고, 파일에 없는 작업 항목 ${plan.drop.length}개를 지운다. 나머지는 파일의 내용으로 고친다. ` + (store.deferred ? '저장을 눌러야 페이지에 쓴다.' : '파일에 바로 쓴다.'));
    if (!v) return;
  }
  let touched = [];
  try { touched = await WPModel.applyPlan(DATA, store, plan); } catch (e) { toast('가져오다 멈췄다. ' + e.message); }
  reindex(); unfold();
  await commit(touched.filter(n => ix.byId[n.id] === n));
  toast(store.deferred ? '가져왔다. 저장을 누르면 페이지에 쓴다.' : '가져왔다.');
}

function detect() {
  const meta = name => { const m = document.querySelector(`meta[name="${name}"]`); return m ? m.getAttribute('content') || '' : ''; };
  const A = window.AJS;
  let base = '', id = '';
  try { if (A && typeof A.contextPath === 'function') base = A.contextPath() || ''; } catch (e) { base = ''; }
  if (!base) base = meta('ajs-context-path');
  try { if (A && A.params && A.params.pageId) id = String(A.params.pageId); } catch (e) { id = ''; }
  if (!id) id = meta('ajs-page-id');
  const inside = !!(A || meta('ajs-version-number') || id);
  if (!id && inside) { const m = /[?&]pageId=(\d+)/.exec(location.search); if (m) id = m[1]; }
  return { base, id, inside };
}

async function mount(next) {
  try { DATA = await next.load(); } catch (e) { toast(e.message); return false; }
  store = next; reindex(); unfold(); render();
  return true;
}
async function openFolder() {
  if (!window.showDirectoryPicker) return toast('이 브라우저는 폴더를 열 수 없다. Chrome이나 Edge로 열어야 한다.');
  try {
    const next = folderStore(await showDirectoryPicker({ mode: 'readwrite' }));
    if (await mount(next)) toast(`${next.label}을 열었다. 고치면 바로 파일에 쓴다.`);
  } catch (e) { if (e.name !== 'AbortError') toast('폴더를 열지 못했다. ' + e.message); }
}
async function saveAll() {
  const n = store.count(ix);
  if (!n) return;
  const v = await ask('저장', [{ name: 'msg', label: '변경 설명 (페이지 버전에 남는다)' }], '저장 확인', `바뀐 페이지 ${n}개를 Confluence에 쓴다.`);
  if (!v) return;
  $('save').disabled = true; $('save').textContent = '저장하는 중';
  const log = await store.flush(v.msg, ix), bad = log.filter(l => !l.ok);
  $('save').disabled = false;
  reindex(); render(true);
  if (!bad.length) return toast(`${log.length}개 페이지를 저장했다.`);
  await ask('저장하지 못한 페이지', [], '', el('ul', {}, bad.map(l => el('li', {}, `${l.title} — ${l.msg}`))));
}
async function reload() {
  if (store.count(ix) && !(await ask('다시 읽기', [], '버리고 다시 읽기', `저장하지 않은 변경 ${store.count(ix)}개를 버린다.`))) return;
  if (await mount(store)) toast('다시 읽었다.');
}
async function updateApp() {
  let saved = '';
  try { saved = localStorage.getItem('wp-update-from') || ''; } catch (e) { saved = ''; }
  const v = await ask('편집기 업데이트', [{ name: 'src', label: '새 편집기가 있는 페이지의 ID나 주소', value: saved }], '바꾸기',
    '이 페이지의 첨부 파일과 HTML Macro를 그 페이지의 것으로 바꾼다. 나머지 본문은 그대로 둔다.' + (store.count(ix) ? ' 저장하지 않은 변경은 새로 고칠 때 사라진다.' : ''));
  if (!v || !v.src) return;
  try {
    const msg = await store.update(v.src);
    try { localStorage.setItem('wp-update-from', v.src); } catch (e) { /* 저장소를 못 써도 된다 */ }
    toast(msg);
  } catch (e) { toast('바꾸지 못했다. ' + e.message); }
}
function appSource() {
  const parts = [...document.querySelectorAll('[data-wp-src]')].map(e => e.outerHTML);
  return `<!-- ${NAME} loader -->\n<div id="wp" class="wp auto">X00 ${NAME}: script did not run.</div>\n${parts.join('\n')}\n`;
}

/* 트리 */
function renderTree() {
  const tree = $('tree');
  tree.replaceChildren();
  if (!DATA) return;
  if (query) {
    const hits = ix.all.filter(n => n.kind !== 'root' && (n.ko + ' ' + n.en).toLowerCase().includes(query));
    tree.append(hits.length ? el('ul', {}, hits.map(n => el('li', {}, row(n, false)))) : el('p', { class: 'empty' }, '찾는 것이 없다.'));
    return;
  }
  const build = n => {
    const li = el('li', {}, row(n, true));
    if ((n.children || []).length && expanded.has(n.id)) li.append(el('ul', {}, n.children.map(build)));
    return li;
  };
  tree.append(el('ul', {}, build(DATA)));
}
function row(n, withCaret) {
  const has = (n.children || []).length > 0;
  const caret = el('span', { class: 'caret' }, withCaret && has ? (expanded.has(n.id) ? '\u25BE' : '\u25B8') : '');
  if (withCaret && has) caret.addEventListener('click', e => { e.stopPropagation(); toggle(n.id); });
  const b = el('button', { class: `row k-${n.kind}${n.id === current ? ' current' : ''}`, 'data-node': n.id, onclick: () => go(n.id) },
    caret, el('span', { class: 'dot' }), n.ko, n.h && n.h.isNew ? el('span', { class: 'new' }, '새로') : '');
  if (!['phase', 'type', 'item'].includes(n.kind)) return b;
  const off = hidden.has(n.id), tip = off ? '그림에 보이기' : '그림에서 숨기기';
  const eye = el('button', { class: 'eye' + (off ? ' off' : ''), title: tip, 'aria-label': `${n.ko} ${tip}`, onclick: () => { if (off) hidden.delete(n.id); else hidden.add(n.id); saveHidden(); render(true); } });
  eye.innerHTML = EYE(off);
  return el('div', { class: 'rowline' + (isHidden(n.id) ? ' dim' : '') }, b, eye);
}
$('tree').addEventListener('keydown', e => {
  const rows = [...$('tree').querySelectorAll('.row')], i = rows.indexOf(document.activeElement);
  if (i < 0) return;
  const n = ix.byId[rows[i].dataset.node];
  const focus = id => { render(true); const r = [...$('tree').querySelectorAll('.row')].find(x => x.dataset.node === id); if (r) r.focus(); };
  if (e.key === 'ArrowDown' && rows[i + 1]) rows[i + 1].focus();
  else if (e.key === 'ArrowUp' && rows[i - 1]) rows[i - 1].focus();
  else if (e.key === 'ArrowRight' && (n.children || []).length) { expanded.add(n.id); focus(n.id); }
  else if (e.key === 'ArrowLeft') { if (expanded.has(n.id)) { expanded.delete(n.id); focus(n.id); } else if (ix.parent[n.id]) focus(ix.parent[n.id]); }
  else return;
  e.preventDefault();
});

/* BPMN 그림 */
let viewer = null, G = null, lastXml = '', lastProc = '', lastSel = null, marked = [], drawing = 0, handles = !!store;
const isItem = id => ix.byId[id] && ix.byId[id].kind === 'item';
const procOf = () => (DATA && (ix.byId[ix.processOf(sel)] || ix.all.find(n => n.kind === 'process'))) || null;
function makeViewer() {
  const css = getComputedStyle(rootEl), v = name => css.getPropertyValue(name).trim();
  viewer = new BpmnJS({ container: $('flow'), bpmnRenderer: { defaultFillColor: v('--panel'), defaultStrokeColor: v('--text'), defaultLabelColor: v('--text') } });
  const bus = viewer.get('eventBus');
  bus.on('element.click', e => {
    const f = G.flows.find(x => x.id === e.element.id);
    if (f) {
      if (!store || !f.pair) return;
      return isItem(f.pair[0]) && isItem(f.pair[1]) ? cut(f.pair[0], f.pair[1]) : toast('접힌 것 사이의 순서는 펼친 뒤에 끊는다.');
    }
    const id = G.elements[e.element.id];
    if (id) go(id);
  });
  bus.on('element.dblclick', e => { const id = G.elements[e.element.id]; if (id && !isItem(id)) toggle(id); });
}
function wire(from) {
  const line = $('wire').querySelector('line'), start = from.getBoundingClientRect();
  const x1 = start.left + start.width / 2, y1 = start.top + start.height / 2;
  const move = ev => { line.hidden = false; line.setAttribute('x1', x1); line.setAttribute('y1', y1); line.setAttribute('x2', ev.clientX); line.setAttribute('y2', ev.clientY); };
  return new Promise(resolve => {
    const up = ev => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      line.hidden = true;
      const hit = document.elementFromPoint(ev.clientX, ev.clientY), target = hit && hit.closest('[data-element-id]');
      resolve(target ? G.elements[target.getAttribute('data-element-id')] : null);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
}
function mark() {
  const canvas = viewer.get('canvas'), registry = viewer.get('elementRegistry');
  marked.forEach(([id, cls]) => { if (registry.get(id)) canvas.removeMarker(id, cls); });
  marked = [];
  const add = (id, cls) => { if (registry.get(id)) { canvas.addMarker(id, cls); marked.push([id, cls]); } };
  Object.entries(G.elements).forEach(([eid, id]) => {
    add(eid, 'pick');
    if (id !== sel) return;
    add(eid, 'sel');
    if (eid.startsWith('Lane_')) add(eid, 'lane');
  });
  G.flows.forEach(f => { if (f.pair && f.pair.includes(sel)) add(f.id, 'hot'); });
  if (sel !== lastSel) {
    const eid = Object.keys(G.elements).find(k => G.elements[k] === sel && !k.startsWith('Lane_')), shape = eid && registry.get(eid);
    if (shape) canvas.scrollToElement(shape, 60);
  }
  lastSel = sel;
}
async function draw(keep) {
  const proc = procOf();
  $('flow').hidden = !proc;
  if (!proc) return;
  let only = null;
  if (focusOn && ix.byId[sel] && ['phase', 'type', 'item'].includes(ix.byId[sel].kind)) {
    const core = ix.items.filter(n => ix.ancestors(n.id).includes(sel));
    only = new Set(core.map(n => n.id));
    core.forEach(n => { ix.refs(n).forEach(p => only.add(p)); (ix.succs[n.id] || []).forEach(s => only.add(s)); });
  }
  if (hidden.size) {
    const shown = ix.items.filter(n => !isHidden(n.id) && (!only || only.has(n.id))).map(n => n.id);
    only = new Set(shown);
  }
  G = WP.graph(ix, proc, { expanded, keep: only, data: showData });
  const xml = WP.toBpmn(G), turn = ++drawing;
  if (!viewer) makeViewer();
  if (xml !== lastXml || handles !== !!store) {
    const canvas = viewer.get('canvas'), box = keep && lastProc === proc.id && lastXml ? canvas.viewbox() : null;
    try { await viewer.importXML(xml); } catch (e) { return toast('그림을 그리지 못했다. ' + e.message); }
    if (turn !== drawing) return;
    lastXml = xml; lastProc = proc.id; marked = []; handles = !!store;
    if (box) canvas.viewbox(box);
    else {
      canvas.zoom('fit-viewport', 'auto');
      if (canvas.zoom() < 0.5) { canvas.zoom(0.5); const vb = canvas.viewbox(); canvas.viewbox({ x: 0, y: 0, width: vb.width, height: vb.height }); lastSel = null; }
    }
    if (store) {
      const overlays = viewer.get('overlays');
      G.nodes.filter(n => n.kind === 'task').forEach(n => {
        const h = el('div', { class: 'handle', title: '끌어서 다음에 할 것에 잇는다' });
        h.addEventListener('pointerdown', async e => {
          e.stopPropagation(); e.preventDefault();
          const to = await wire(h), from = G.elements[n.id];
          if (!to || to === from) return;
          if (isItem(to)) connect(from, to); else toast('접힌 것에는 이을 수 없다. 펼친 뒤 작업 항목에 잇는다.');
        });
        h.addEventListener('mousedown', e => e.stopPropagation());
        h.addEventListener('click', e => e.stopPropagation());
        overlays.add(n.id, { position: { right: 7, top: 28 }, html: h });
      });
    }
  }
  mark();
}
function renderTools() {
  const tools = $('tools'), proc = procOf();
  if (!DATA && env.inside) return tools.replaceChildren(el('div', { class: 'blank' }, el('p', {}, 'Confluence 하위 페이지를 읽는 중이다.')));
  if (!DATA) {
    return tools.replaceChildren(el('div', { class: 'blank' }, el('h2', {}, '작업 프로세스 편집기'), el('p', {}, '저장소 폴더를 열면 작업 프로세스를 둘러보고 고칠 수 있다.'),
      el('button', { class: 'btn primary', onclick: openFolder }, '폴더 열기')));
  }
  if (!proc) {
    const seed = store && store.deferred && EMBEDDED;
    return tools.replaceChildren(el('div', { class: 'blank' }, el('p', {}, '이 페이지 아래에 작업 프로세스 페이지가 없다.'),
      seed ? el('button', { class: 'btn primary', onclick: () => importTree(EMBEDDED, true) }, '내장된 작업 프로세스 올리기') : '', ' ',
      store ? el('button', { class: 'btn', onclick: pickImport }, '가져오기') : ''));
  }
  const groups = ix.all.filter(n => (n.kind === 'phase' || n.kind === 'type') && ix.processOf(n.id) === proc.id);
  const tool = (label, tip, fn, on) => el('button', { class: 'btn' + (on ? ' on' : ''), title: tip, onclick: fn }, label);
  const zoom = step => () => viewer && viewer.get('zoomScroll').stepZoom(step);
  const picked = ix.byId[sel], type = picked && (picked.kind === 'type' ? picked : picked.kind === 'item' ? ix.byId[ix.parent[sel]] : null);
  const add = el('button', { class: 'btn primary', title: type ? `${type.ko}에 작업 항목을 더한다` : '작업 유형이나 작업 항목을 먼저 고른다', onclick: () => createItem(type) }, '새 작업 항목');
  add.disabled = !type;
  tools.replaceChildren(
    el('strong', {}, proc.ko),
    tool('모두 펼치기', '작업 항목까지 모두 보인다', () => { groups.forEach(g => expanded.add(g.id)); render(); }),
    tool('유형까지', '작업 유형까지만 보인다', () => { groups.forEach(g => (g.kind === 'phase' ? expanded.add(g.id) : expanded.delete(g.id))); render(); }),
    tool('모두 접기', '작업 단계만 보인다', () => { groups.forEach(g => expanded.delete(g.id)); render(); }),
    tool('포커스', '고른 것과 그 앞뒤만 보인다', () => { focusOn = !focusOn; lastXml = ''; render(); }, focusOn),
    tool('산출물', '작업 항목이 만드는 것을 그린다', () => { showData = !showData; render(true); }, showData),
    tool('\u2212', '작게', zoom(-1)), tool('+', '크게', zoom(1)),
    tool('맞춤', '한눈에 들어오게 맞춘다', () => viewer && viewer.get('canvas').zoom('fit-viewport', 'auto')),
    tool('BPMN 받기', '모두 펼친 BPMN 파일을 내려받는다', () => download(proc.name + '.bpmn', WP.toBpmn(WP.graph(ix, proc)))),
    tool('SVG 받기', '지금 보이는 그림을 SVG로 내려받는다', () => savePicture(proc.name, 'svg')),
    tool('PNG 받기', '지금 보이는 그림을 PNG로 내려받는다', () => savePicture(proc.name, 'png')),
    tool('내보내기', '작업 프로세스를 파일 하나로 내려받는다. 다른 곳의 편집기가 가져올 수 있다', () => download('work_process.json', exportTree())),
    store ? tool('가져오기', '내보낸 파일에 맞춰 만들고 고치고 지운다', pickImport) : '',
    hidden.size ? tool('모두 보이기', '숨긴 것을 모두 보인다', () => { hidden.clear(); saveHidden(); render(true); }) : '',
    store ? add : '',
    el('span', { class: 'hint' }, store ? '점을 끌어 잇는다. 선을 눌러 끊는다. 두 번 누르면 펼치거나 접는다.' : '누르면 고른다. 두 번 누르면 펼치거나 접는다.'));
}

/* 속성 */
function renderProps() {
  const box = $('props');
  if (!DATA) return box.replaceChildren();
  if (current === CHECK) {
    const found = WP.issues(ix), ext = WP.externals(ix);
    return box.replaceChildren(el('h2', {}, '검사'), el('p', {}, found.length ? `고칠 것이 ${found.length}개 있다.` : '고칠 것이 없다.'),
      el('ul', { class: 'issues' }, found.map(i => el('li', {}, link(i.id), i.msg))),
      el('h2', { style: 'margin-top:16px' }, '밖에서 받는 입력'), el('p', {}, ext.length ? ext.join(', ') : '없다'),
      el('p', { class: 'hint' }, '어느 작업 항목의 출력도 아닌 입력이다. 밖에서 받는 자료가 여기에 나온다.'));
  }
  const { byId, succs, producer, consumers, parent } = ix;
  const from = i => el('span', {}, i, ' ', producer[i] && producer[i] !== current ? link(producer[i]) : '');
  const to = o => el('span', {}, o, ' ', (consumers[o] || []).filter(c => c !== current).map(link));
  const n = byId[current], dl = el('dl');
  const add = (k, v) => dl.append(el('dt', {}, k), el('dd', {}, v));
  const list = xs => el('ul', {}, xs.map(x => el('li', {}, x)));
  const where = () => (n.url ? el('a', { href: n.url }, n.path) : n.h && n.h.isNew ? '저장하면 페이지가 생긴다' : store ? n.path : el('a', { href: n.path }, n.path));
  if (!store || (n.h && n.h.root)) {
    add('이름', n.ko); add('영문 이름', n.en); add('종류', KIND[n.kind]);
    if (n.desc) add('설명', n.desc);
    if ((n.when || []).length) add('시점', list(n.when.map(w => (w.ref ? (byId[w.ref] ? link(w.ref) : w.ref) : w.text))));
    if ((succs[n.id] || []).length) add('다음', list(succs[n.id].map(link)));
    if ((n.inputs || []).length) add('입력', list(n.inputs.map(from)));
    if ((n.outputs || []).length) add('출력', list(n.outputs.map(to)));
    if ((n.steps || []).length) add('작업 스텝', el('ol', {}, n.steps.map(x => el('li', {}, x))));
    if ((n.children || []).length) add('안에 든 것', `${KIND[n.children[0].kind]} ${n.children.length}개`);
    add('문서', where());
    if (store && store.deferred) dl.append(el('dt', {}, '편집기'), el('dd', {}, `${NAME} ${VER}`), el('dd', {},
      el('button', { class: 'btn', onclick: async () => toast((await copyText(appSource())) ? '편집기를 복사했다. 다른 페이지의 HTML Macro에 붙여 넣는다.' : '복사하지 못했다.') }, '편집기 복사'), ' ',
      el('button', { class: 'btn', onclick: updateApp }, '편집기 업데이트'), ' ', el('button', { class: 'btn', onclick: reload }, '다시 읽기')));
    return box.replaceChildren(dl);
  }
  const field = (key, label) => add(label, el('input', { value: n[key] || '', 'aria-label': label, onchange: e => setField(n, key, e.target.value) }));
  const lines = (rows, onRemove) => rows.map((r, i) => el('div', { class: 'line' }, el('span', {}, r), el('button', { class: 'x', title: '빼기', 'aria-label': '빼기', onclick: () => onRemove(i) }, '\u00D7')));
  const adder = (placeholder, options, onAdd) => {
    const id = 'wp-opts-' + placeholder.replace(/\s/g, ''), input = el('input', { placeholder, list: id, 'aria-label': placeholder });
    input.addEventListener('change', () => { const v = input.value.trim(); if (v) onAdd(v); });
    return [input, el('datalist', { id }, options.map(o => el('option', { value: o })))];
  };
  add('종류', KIND[n.kind]);
  field('ko', '국문 이름');
  if (store.titled && n.kind !== 'item') add('영문 이름', n.en); else field('en', '영문 이름');
  field('desc', '설명');
  if (n.kind === 'item') {
    if (!store.titled) add('파일 이름', el('input', { value: n.name, 'aria-label': '파일 이름', onchange: e => moveItem(n, byId[parent[n.id]], e.target.value.trim()) }));
    const types = ix.all.filter(t => t.kind === 'type' && ix.processOf(t.id) === ix.processOf(n.id));
    add('작업 유형', el('select', { 'aria-label': '작업 유형', onchange: e => moveItem(n, byId[e.target.value], n.name) },
      types.map(t => el('option', { value: t.id, selected: t.id === parent[n.id] && 'selected' }, `${byId[ix.phaseOf(t.id)].ko} \u203A ${t.ko}`))));
  }
  if (linkable(n)) {
    const peers = ix.all.filter(x => x.kind === n.kind && x.id !== n.id && ix.processOf(x.id) === ix.processOf(n.id) && !n.when.some(w => w.ref === x.id));
    const pick = el('select', { 'aria-label': '먼저 끝나야 하는 것', onchange: e => { if (e.target.value) connect(e.target.value, n.id); } },
      el('option', { value: '' }, '먼저 끝나야 하는 것 고르기'),
      peers.map(x => el('option', { value: x.id }, n.kind === 'item' ? `${byId[ix.phaseOf(x.id)].ko} \u203A ${x.ko}` : x.ko)));
    add('시점', [
      ...lines(n.when.map(w => (w.ref ? (byId[w.ref] ? link(w.ref) : w.ref) : w.text)), i => listEdit(n, 'when', n.when.filter((_, j) => j !== i))),
      pick, ...adder('시작하는 때를 글로 적기', [], v => listEdit(n, 'when', [...n.when, { text: v }]))]);
    if ((succs[n.id] || []).length) add('다음', list(succs[n.id].map(link)));
    const names = [...new Set(ix.items.flatMap(x => x.outputs))].sort();
    add('입력', [...lines(n.inputs.map(from), i => listEdit(n, 'inputs', n.inputs.filter((_, j) => j !== i))),
      ...adder('입력 더하기', names.filter(v => !n.inputs.includes(v)), v => { if (!n.inputs.includes(v)) listEdit(n, 'inputs', [...n.inputs, v]); })]);
    add('출력', [...lines(n.outputs.map(to), i => listEdit(n, 'outputs', n.outputs.filter((_, j) => j !== i))),
      ...adder('출력 더하기', [], v => { if (!n.outputs.includes(v)) listEdit(n, 'outputs', [...n.outputs, v]); })]);
    if (n.kind === 'item') {
      const steps = n.steps || [];
      add('작업 스텝', [...lines(steps.map((v, i) => `${i + 1}. ${v}`), i => listEdit(n, 'steps', steps.filter((_, j) => j !== i))),
        ...adder('작업 스텝 더하기', [], v => listEdit(n, 'steps', [...steps, v])),
        el('p', { class: 'hint' }, '작업 항목 안에서 혼자 순서대로 하는 일이다.')]);
    }
  }
  add('문서', where());
  if (n.kind === 'item') dl.append(el('dd', {}, el('button', { class: 'btn bad', style: 'margin-top:16px', onclick: () => removeItem(n) }, '이 작업 항목 지우기')));
  box.replaceChildren(dl);
}

/* 주소와 이동 */
function renderBar() {
  const a = $('address');
  a.replaceChildren();
  if (current === CHECK) a.append(el('button', { onclick: () => go(rootId()) }, DATA.ko), el('span', { class: 'sep' }, '\u203A'), el('button', {}, '검사'));
  else if (DATA) ix.ancestors(current).forEach((id, i) => {
    if (i) a.append(el('span', { class: 'sep' }, '\u203A'));
    a.append(el('button', { onclick: () => go(id) }, ix.byId[id].ko));
  });
  rootEl.querySelector('[data-act="up"]').disabled = !DATA || (current !== CHECK && !ix.parent[current]);
  const count = DATA ? WP.issues(ix).length : 0, check = $('check'), open = $('open'), save = $('save');
  check.textContent = `검사 ${count}`;
  check.className = 'btn' + (count ? ' warn' : '');
  check.hidden = !DATA;
  open.textContent = store ? `편집 중 (${store.label})` : '폴더 열어 고치기';
  open.title = store ? '다른 폴더를 열거나 다시 읽는다' : '저장소 폴더를 열면 고칠 수 있다';
  open.hidden = env.inside;
  const pending = store && store.deferred ? store.count(ix) : 0;
  save.hidden = !(store && store.deferred);
  save.disabled = !pending;
  save.textContent = `저장 (${pending}개 페이지)`;
}
function render(keep) {
  const id = route();
  current = DATA && (id === CHECK || ix.byId[id]) ? id : rootId();
  if (current !== CHECK) sel = current;
  if (DATA && current !== seen && current !== CHECK) ix.ancestors(current).slice(0, -1).forEach(a => expanded.add(a));
  seen = current;
  renderBar(); renderTree(); renderTools(); renderProps();
  if (DATA) draw(keep === true); else $('flow').hidden = true;
  const r = $('tree').querySelector('.row.current');
  if (r) r.scrollIntoView({ block: 'nearest' });
}
const acts = {
  back: () => history.back(), forward: () => history.forward(),
  up: () => { if (current === CHECK) go(rootId()); else if (ix.parent[current]) go(ix.parent[current]); },
  check: () => go(CHECK), open: openFolder, save: saveAll,
  full: () => { rootEl.classList.toggle('full'); $('full').textContent = rootEl.classList.contains('full') ? '되돌리기' : '넓게'; if (viewer) viewer.get('canvas').resized(); },
};
rootEl.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', acts[b.dataset.act]));
$('search').oninput = e => { query = e.target.value.trim().toLowerCase(); renderTree(); };
rootEl.addEventListener('keydown', e => e.stopPropagation());
addEventListener('hashchange', () => render());
addEventListener('beforeunload', e => { if (store && store.deferred && store.count(ix)) { e.preventDefault(); e.returnValue = ''; } });
const env = detect();
window.WPApp = { mount, folderStore, confluenceStore, appSource, saveAll, state: () => ({ ix, G, sel, store, DATA, viewer }) };

if (env.inside) {
  rootEl.classList.add('embedded');
  DATA = null; reindex(); render();
  if (!env.id) toast('X01 현재 페이지 ID를 알 수 없다.');
  else { const s = confluenceStore(env); s.rootKey = env.id; mount(s); }
} else { unfold(); render(); }
})();
