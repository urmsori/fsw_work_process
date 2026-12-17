/* 작업 프로세스 편집기. 파일로 열면 폴더를, Confluence HTML Macro에 넣으면 하위 페이지를 읽고 고친다. */
(function () {
const VER = '0.3.1', NAME = 'FSW Work Process Editor';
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
const slug = s => s.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '');
const rootId = () => (DATA ? DATA.id : '');
const route = () => { const m = location.hash.match(/^#wp=(.*)$/); return m ? decodeURIComponent(m[1]) : ''; };
const go = id => { if (route() === id) render(); else location.hash = 'wp=' + encodeURIComponent(id); };
const link = id => el('button', { class: 'chip', onclick: () => go(id) }, ix.byId[id].ko);
const linkable = n => n.kind === 'item' || n.kind === 'phase';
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
const IO_KINDS = ['process', 'phase', 'type', 'item'], IO_FORMAT = 'fsw_work_process';
function exportTree() {
  const pick = n => ({ id: n.id, kind: n.kind, name: n.name, en: n.en, ko: n.ko, desc: n.desc || '',
    when: (n.when || []).map(w => (w.ref ? { ref: w.ref } : { text: w.text })), inputs: (n.inputs || []).slice(), outputs: (n.outputs || []).slice(), steps: (n.steps || []).slice(),
    children: (n.children || []).map(pick) });
  return JSON.stringify({ format: IO_FORMAT, version: 1, root: pick(DATA) }, null, 1) + '\n';
}
function pickImport() {
  const f = el('input', { type: 'file', accept: '.json,application/json' });
  f.addEventListener('change', async () => {
    if (!f.files[0]) return;
    let d = null;
    try { d = JSON.parse(await f.files[0].text()); } catch (e) { d = null; }
    importTree(d && d.format === IO_FORMAT ? d.root : null);
  });
  f.click();
}
/* 파일에 있는 것은 만들거나 고치고, 파일에 없는 작업 항목은 지운다. 이름이 같은 것을 같은 것으로 본다. */
async function importTree(src, quiet) {
  if (!src || src.kind !== 'root' || !Array.isArray(src.children)) return toast('편집기에서 내보낸 파일이 아니다.');
  const pairs = [], drop = [];
  (function walk(s, n, depth) {
    const used = new Set();
    (s.children || []).forEach(c => {
      const m = n ? n.children.find(x => !used.has(x) && (x.name === c.name || slug(x.en) === slug(c.en))) : null;
      if (m) used.add(m);
      pairs.push({ s: c, n: m || null, up: s, kind: IO_KINDS[depth] });
      if (depth + 1 < IO_KINDS.length) walk(c, m, depth + 1);
    });
    if (n) n.children.filter(x => !used.has(x) && x.kind === 'item').forEach(x => drop.push(x));
  })(src, DATA, 0);
  if (!quiet) {
    const v = await ask('가져오기', [], '가져오기', `파일에만 있는 ${pairs.filter(p => !p.n).length}개를 만들고, 파일에 없는 작업 항목 ${drop.length}개를 지운다. 나머지는 파일의 내용으로 고친다. ` + (store.deferred ? '저장을 눌러야 페이지에 쓴다.' : '파일에 바로 쓴다.'));
    if (!v) return;
  }
  const local = new Map([[src, DATA]]), map = {}, touched = new Set(), renamed = [], same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  try {
    for (const p of pairs) {
      const up = local.get(p.up), c = p.s;
      let n = p.n;
      if (!n) {
        const name = store.titled || !/^[a-z][a-z0-9_]*$/.test(c.name || '') ? slug(c.en) : c.name;
        n = fromDoc(parse(`# ${c.en}\n${c.ko}\n\n${c.desc || ''}\n` + (p.kind === 'item' || p.kind === 'phase' ? '\n## 시점\n\n## 입력\n\n## 출력\n' : '')), { id: `${up.id}/${name}`, kind: p.kind });
        n.h = await store.create(up, n);
        up.children.push(n); touched.add(n);
      }
      const want = { ko: c.ko, desc: c.desc || '', inputs: c.inputs || [], outputs: c.outputs || [], steps: c.steps || [] };
      if (!store.titled) want.en = c.en;
      Object.keys(want).forEach(k => {
        if (same(n[k] || (Array.isArray(want[k]) ? [] : ''), want[k])) return;
        n[k] = Array.isArray(want[k]) ? want[k].slice() : want[k]; touched.add(n);
        if (k === 'ko') renamed.push(n);
      });
      local.set(c, n); map[c.id] = n.id;
    }
    for (const p of pairs) {
      const n = local.get(p.s), when = (p.s.when || []).filter(w => !w.ref || map[w.ref]).map(w => (w.ref ? { ref: map[w.ref] } : { text: w.text }));
      if (!same(n.when || [], when)) { n.when = when; touched.add(n); }
    }
    for (const n of drop) {
      await store.remove(n);
      const up = ix.byId[ix.parent[n.id]];
      up.children = up.children.filter(x => x !== n);
      ix.all.forEach(x => { if ((x.when || []).some(w => w.ref === n.id)) { x.when = x.when.filter(w => w.ref !== n.id); touched.add(x); } });
    }
  } catch (e) { toast('가져오다 멈췄다. ' + e.message); }
  reindex(); unfold();
  renamed.forEach(n => users(n.id).forEach(u => touched.add(u)));
  await commit([...touched].filter(n => ix.byId[n.id] === n));
  toast(store.deferred ? '가져왔다. 저장을 누르면 페이지에 쓴다.' : '가져왔다.');
}

/* 폴더에 쓰기 */
function folderStore(handle) {
  const child = async (dir, name) => { try { return await dir.getDirectoryHandle(name); } catch (e) { return null; } };
  const write = async (dir, name, text) => { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close(); };
  const read = async (dir, name) => { try { return await (await (await dir.getFileHandle(name)).getFile()).text(); } catch (e) { return null; } };
  const fileName = n => (n.kind === 'item' ? n.name + '.md' : 'README.md');
  const text = (n, ix) => {
    n.doc.h1 = n.en; n.doc.ko = n.ko; setDesc(n.doc, n.desc);
    if (linkable(n)) {
      setList(n.doc, '시점', n.when.map(w => (w.ref ? (ix.byId[w.ref] ? `[${ix.byId[w.ref].ko}](${WP.href(n, ix.byId[w.ref])})` : `[${w.ref.split('/').pop()}](${WP.href(n, { id: w.ref, kind: n.kind })})`) : w.text)));
      setList(n.doc, '입력', n.inputs); setList(n.doc, '출력', n.outputs);
      if (n.kind === 'item') WP.setSteps(n.doc, n.steps || []);
    }
    return serialize(n.doc);
  };
  /* 작업 항목은 작업 유형 디렉토리 안의 파일이다. 나머지는 README.md를 둔 디렉토리다. */
  const fill = async (parent, kind, next) => {
    const found = [];
    for await (const [name, h] of parent.h.dir.entries()) {
      if (kind === 'item' ? h.kind === 'file' && name.endsWith('.md') && name !== 'README.md' : h.kind === 'directory') found.push([name.replace(/\.md$/, ''), h]);
    }
    for (const [name, h] of found.sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const dir = kind === 'item' ? parent.h.dir : h, t = await read(dir, kind === 'item' ? name + '.md' : 'README.md');
      if (t === null) continue;
      const n = fromDoc(parse(t), { id: `${parent.id}/${name}`, kind, h: { dir } });
      parent.children.push(n);
      if (next) await next(n);
    }
  };
  return {
    label: handle.name || '폴더',
    async load() {
      const base = await child(handle, 'work_process'), t = base && await read(base, 'README.md');
      if (!base) throw new Error('이 폴더에는 work_process 폴더가 없다. 저장소의 맨 위 폴더를 골라야 한다.');
      if (t === null) throw new Error('work_process/README.md가 없다.');
      const root = fromDoc(parse(t), { id: 'work_process', kind: 'root', h: { dir: base } });
      const rank = x => { const i = TYPE_ORDER.indexOf(x.name); return i < 0 ? 99 : i; };
      await fill(root, 'process', proc => fill(proc, 'phase', async phase => {
        await fill(phase, 'type', type => fill(type, 'item'));
        phase.children.sort((a, b) => rank(a) - rank(b));
      }));
      return root;
    },
    save: (n, ix) => write(n.h.dir, fileName(n), text(n, ix)),
    async create(parent, n) {
      if (n.kind !== 'item') {
        const dir = await parent.h.dir.getDirectoryHandle(n.name, { create: true });
        await write(dir, 'README.md', serialize(n.doc));
        return { dir };
      }
      await write(parent.h.dir, n.name + '.md', serialize(n.doc));
      return { dir: parent.h.dir };
    },
    remove: n => n.h.dir.removeEntry(n.name + '.md'),
    async move(n, type, name) {
      await write(type.h.dir, name + '.md', serialize(n.doc));
      await n.h.dir.removeEntry(n.name + '.md');
      return { dir: type.h.dir };
    },
    async artifacts(ix) {
      for (const proc of ix.all.filter(n => n.kind === 'process')) {
        const g = WP.graph(ix, proc);
        await write(proc.h.dir, proc.name + '.bpmn', WP.toBpmn(g));
        await write(proc.h.dir, proc.name + '.svg', WP.toSvg(g));
      }
    },
  };
}

/* Confluence 하위 페이지에 쓰기. 페이지 제목이 영문 이름이고, 깊이가 종류를 정한다. */
function confluenceStore(env) {
  const KINDS = ['process', 'phase', 'type', 'item'], MAX_PAGES = 3000, CONC = 4, SECTIONS = ['시점', '입력', '출력', '작업 스텝'];
  let prefix = '', space = '', count = 0;
  const dirty = new Set(), removed = [];
  const strip = t => String(t).replace(/^\s*\[[^\]]*\]\s*/, '');
  const key = t => strip(t).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const titleOf = n => (n.h && n.h.title && !n.h.moved ? n.h.title : (prefix ? prefix + ' ' : '') + n.en);
  const url = id => `${env.base}/pages/viewpage.action?pageId=${id}`;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  async function api(method, path, body) {
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['X-Atlassian-Token'] = 'no-check';
    if (body) headers['Content-Type'] = 'application/json; charset=utf-8';
    const r = await fetch(env.base + '/rest/api/content' + path, { method, credentials: 'same-origin', headers, body: body ? JSON.stringify(body) : undefined });
    const raw = await r.text();
    let d = null;
    try { d = raw ? JSON.parse(raw) : null; } catch (e) { d = null; }
    if (!r.ok) throw new Error(`${r.status} ${(d && d.message) || (r.status === 401 || r.status === 403 ? '권한이 없다' : '요청이 실패했다')}`);
    return d;
  }
  async function children(id) {
    const all = [], lim = 100;
    for (let start = 0; ; start += lim) {
      const d = await api('GET', `/${id}/child/page?limit=${lim}&start=${start}`), r = (d && d.results) || [];
      all.push(...r);
      if (!(r.length && ((d._links && d._links.next) || r.length >= lim))) break;
    }
    return all;
  }
  async function pool(list, fn) {
    const out = new Array(list.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(CONC, list.length) }, async () => { while (next < list.length) { const i = next++; out[i] = await fn(list[i]); } }));
    return out;
  }
  const fresh = id => api('GET', `/${id}?expand=body.storage,version`);

  /* storage 본문. 맨 바깥 요소만 보고, 고칠 곳만 찾아 바꾼다. 나머지는 그대로 둔다. */
  function top(s) {
    const re = /<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([A-Za-z][\w:.-]*)\b[^>]*?(\/?)>/g, out = [];
    let depth = 0, cur = null, m;
    while ((m = re.exec(s))) {
      if (!m[2]) continue;
      const name = m[2].toLowerCase();
      if (m[1]) {
        if (depth > 0) depth--;
        if (depth === 0 && cur) { cur.end = re.lastIndex; cur.innerEnd = m.index; out.push(cur); cur = null; }
      } else if (m[3] || /^(br|hr|img|col)$/.test(name)) {
        if (depth === 0) out.push({ name, start: m.index, end: re.lastIndex, inner: re.lastIndex, innerEnd: re.lastIndex });
      } else {
        if (depth === 0) cur = { name, start: m.index, inner: re.lastIndex };
        depth++;
      }
    }
    return out;
  }
  const decode = html => { const t = document.createElement('textarea'); t.innerHTML = html; return t.value; };
  const plain = html => decode(String(html).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, c) => esc(c)).replace(/<[^>]*>/g, '')).replace(/[\u00a0\u200b\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  function readBody(s) {
    const els = top(s), firstHead = els.findIndex(e => /^h[1-6]$/.test(e.name));
    const ps = els.slice(0, firstHead < 0 ? els.length : firstHead).filter(e => e.name === 'p' && plain(s.slice(e.inner, e.innerEnd)));
    const out = { koEl: ps[0], descEl: ps[1], ko: ps[0] ? plain(s.slice(ps[0].inner, ps[0].innerEnd)) : '', desc: ps[1] ? plain(s.slice(ps[1].inner, ps[1].innerEnd)) : '', sec: {} };
    els.forEach((e, i) => {
      if (!/^h[1-6]$/.test(e.name)) return;
      const title = plain(s.slice(e.inner, e.innerEnd)).replace(/^[\d.]+\s*/, '');
      if (!SECTIONS.includes(title) || out.sec[title]) return;
      const ul = els[i + 1] && /^[uo]l$/.test(els[i + 1].name) ? els[i + 1] : null, list = [];
      if (ul) s.slice(ul.inner, ul.innerEnd).replace(/<li\b[^>]*>([\s\S]*?)<\/li>/g, (_, li) => {
        const m = /ri:content-title="([^"]*)"/.exec(li), text = plain(li);
        if (m) list.push({ title: decode(m[1]), text }); else if (text) list.push({ text });
      });
      out.sec[title] = { h: e, ul, list };
    });
    return out;
  }
  const cdata = t => '<![CDATA[' + String(t).replace(/\]\]>/g, ']]]]\x3e<![CDATA[>') + ']]\x3e';
  const refLi = (target, ix) => `<li><ac:link><ri:page ri:content-title="${esc(titleOf(target)).replace(/"/g, '&quot;')}" /><ac:plain-text-link-body>${cdata(target.ko)}</ac:plain-text-link-body></ac:link></li>`;
  function wanted(n, ix) {
    const refs = n.when.filter(w => !w.ref || ix.byId[w.ref]);
    return {
      시점: refs.map(w => (w.ref ? { sig: 'R:' + key(titleOf(ix.byId[w.ref])) + '|' + ix.byId[w.ref].ko, html: refLi(ix.byId[w.ref], ix) } : { sig: 'T:' + w.text, html: `<li>${esc(w.text)}</li>` })),
      입력: n.inputs.map(t => ({ sig: 'T:' + t, html: `<li>${esc(t)}</li>` })),
      출력: n.outputs.map(t => ({ sig: 'T:' + t, html: `<li>${esc(t)}</li>` })),
      '작업 스텝': (n.steps || []).map(t => ({ sig: 'T:' + t, html: `<li>${esc(t)}</li>` })),
    };
  }
  function writeBody(s, n, ix) {
    const r = readBody(s), edits = [];
    let tail = '';
    const p = t => `<p>${esc(t)}</p>`;
    if (!r.koEl) edits.push([0, 0, p(n.ko) + (n.desc ? p(n.desc) : '')]);
    else {
      if (r.ko !== n.ko) edits.push([r.koEl.start, r.koEl.end, p(n.ko)]);
      if (!r.descEl) { if (n.desc) edits.push([r.koEl.end, r.koEl.end, p(n.desc)]); } else if (r.desc !== n.desc) edits.push([r.descEl.start, r.descEl.end, p(n.desc)]);
    }
    if (linkable(n)) {
      const want = wanted(n, ix);
      SECTIONS.forEach(title => {
        const tag = title === '작업 스텝' ? 'ol' : 'ul', sec = r.sec[title], html = want[title].length ? `<${tag}>${want[title].map(x => x.html).join('')}</${tag}>` : '';
        if (!sec) { if (tag === 'ul' || html) tail += `<h2>${title}</h2>${html}`; return; }
        const have = sec.list.map(x => (x.title ? 'R:' + key(x.title) + '|' + x.text : 'T:' + x.text));
        if (have.join('\n') === want[title].map(x => x.sig).join('\n')) return;
        edits.push(sec.ul ? [sec.ul.start, sec.ul.end, html] : [sec.h.end, sec.h.end, html]);
      });
    }
    edits.sort((a, b) => b[0] - a[0]).forEach(([a, b, t]) => { s = s.slice(0, a) + t + s.slice(b); });
    return s + tail;
  }

  function nodeOf(page, parent, kind) {
    const en = strip(page.title), body = (page.body && page.body.storage && page.body.storage.value) || '', b = readBody(body);
    const list = t => ((b.sec[t] || {}).list || []);
    return { id: parent.id + '/' + slug(en), kind, name: slug(en), en, ko: b.ko || en, desc: b.desc, children: [], path: page.title, url: url(page.id),
      when: list('시점').map(x => (x.title ? { title: x.title } : { text: x.text })), inputs: list('입력').map(x => x.text), outputs: list('출력').map(x => x.text), steps: list('작업 스텝').map(x => x.text),
      h: { id: String(page.id), base: body, title: page.title } };
  }
  async function fill(parent, depth) {
    if (depth >= KINDS.length) return;
    const kids = await children(parent.h.id);
    count += kids.length;
    if (count > MAX_PAGES) throw new Error(`페이지가 ${MAX_PAGES}개를 넘는다.`);
    parent.children = await pool(kids, async k => nodeOf(await fresh(k.id), parent, KINDS[depth]));
    if (KINDS[depth] === 'type') {
      const rank = t => { const i = TYPE_ORDER.findIndex(x => t.name === x || t.name.endsWith('_' + x)); return i < 0 ? 99 : i; };
      parent.children = parent.children.map((c, i) => [c, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]);
    }
    await pool(parent.children, c => fill(c, depth + 1));
  }
  const depthOf = (n, ix) => ix.ancestors(n.id).length;

  return {
    deferred: true, titled: true, fixed: true, label: 'Confluence',
    count: ix => dirty.size + removed.length + ix.all.filter(n => n.h && n.h.isNew).length,
    async load() {
      const page = await api('GET', `/${env.id}?expand=space`);
      space = page.space.key; prefix = (/^\s*(\[[^\]]*\])/.exec(page.title) || [])[1] || '';
      count = 0; dirty.clear(); removed.length = 0;
      const root = { id: 'work_process', kind: 'root', name: 'work_process', en: strip(page.title), ko: strip(page.title), desc: '', when: [], inputs: [], outputs: [], children: [],
        path: page.title, url: url(env.id), h: { id: String(env.id), root: true, title: page.title } };
      await fill(root, 0);
      const byTitle = {};
      (function walk(n) { byTitle[key(n.path)] = n.id; n.children.forEach(walk); })(root);
      (function walk(n) { n.when = n.when.map(w => (w.title ? { ref: byTitle[key(w.title)] || 'missing/' + w.title } : w)); n.children.forEach(walk); })(root);
      return root;
    },
    save(n) { if (n.h && !n.h.isNew && !n.h.root) dirty.add(n); },
    create: (parent, n) => { n.path = (prefix ? prefix + ' ' : '') + n.en; return { isNew: true }; },
    remove(n) { dirty.delete(n); if (!n.h.isNew) removed.push({ id: n.h.id, title: n.h.title }); },
    move(n) { if (!n.h.isNew) { n.h.moved = true; dirty.add(n); } return n.h; },
    /* 저장. 페이지마다 다시 읽어 읽은 뒤 바뀌지 않았는지 확인하고, 버전을 하나 올려 쓴다. */
    async flush(message, ix) {
      const log = [], renamed = new Set();
      const version = d => { const v = { number: d.version.number + 1 }; if (message) v.message = message; return v; };
      const put = async n => {
        const d = await fresh(n.h.id), now = d.body.storage.value;
        const ours = n.when.some(w => renamed.has(w.ref));
        if (now !== n.h.base && !ours) throw new Error('읽은 뒤에 페이지가 바뀌었다. 다시 읽어야 한다.');
        const body = { id: n.h.id, type: d.type || 'page', title: n.h.moved ? titleOf(n) : d.title, version: version(d), body: { storage: { value: writeBody(now, n, ix), representation: 'storage' } } };
        if (n.h.moved) body.ancestors = [{ id: ix.byId[ix.parent[n.id]].h.id }];
        await api('PUT', `/${n.h.id}`, body);
        const after = await fresh(n.h.id);
        if (n.h.moved) renamed.add(n.id);
        n.h = { id: n.h.id, base: after.body.storage.value, title: after.title };
        n.path = after.title; n.url = url(n.h.id);
      };
      const post = async n => {
        const parent = ix.byId[ix.parent[n.id]];
        if (!parent.h.id) throw new Error('상위 페이지가 만들어지지 않았다.');
        const d = await api('POST', '', { type: 'page', title: titleOf(n), space: { key: space }, ancestors: [{ id: parent.h.id }], body: { storage: { value: writeBody('', n, ix), representation: 'storage' } } });
        const after = await fresh(d.id);
        n.h = { id: String(d.id), base: after.body.storage.value, title: after.title };
        n.path = after.title; n.url = url(n.h.id);
      };
      const run = async (title, fn, done) => {
        try { await fn(); if (done) done(); log.push({ title, ok: true }); } catch (e) { log.push({ title, ok: false, msg: e.message }); }
      };
      const olds = [...dirty].filter(n => ix.byId[n.id] === n);
      for (const n of olds.filter(n => n.h.moved)) await run(titleOf(n), () => put(n), () => dirty.delete(n));
      for (const n of ix.all.filter(n => n.h && n.h.isNew).sort((a, b) => depthOf(a, ix) - depthOf(b, ix))) await run(titleOf(n), () => post(n));
      for (const n of olds.filter(n => dirty.has(n))) await run(titleOf(n), () => put(n), () => dirty.delete(n));
      for (const r of removed.slice()) await run(r.title + ' 지우기', () => api('DELETE', `/${r.id}`), () => removed.splice(removed.indexOf(r), 1));
      return log;
    },
    /* 이 편집기를 다른 페이지의 것으로 바꾼다. 첨부 파일과 HTML Macro만 바꾸고 나머지 본문은 그대로 둔다. */
    async update(source) {
      const FILE = 'work_process_editor.js', MARK = NAME + ' loader', end = '</ac:structured-macro>';
      const find = body => {
        const i = body.indexOf(MARK);
        if (i < 0) return null;
        const a = body.lastIndexOf('<ac:structured-macro', i), b = body.indexOf(end, i);
        return a < 0 || b < 0 ? null : { a, b: b + end.length };
      };
      const m = /^\d+$/.test(source) ? [0, source] : /[?&]pageId=(\d+)/.exec(source) || /\/pages\/(\d+)/.exec(source);
      if (!m) throw new Error('페이지 ID나 페이지 주소를 적어야 한다.');
      if (m[1] === String(env.id)) throw new Error('이 페이지 자신이다.');
      const get = id => fetch(`${env.base}/download/attachments/${id}/${FILE}`, { credentials: 'same-origin', cache: 'no-cache' });
      const theirs = await get(m[1]);
      if (!theirs.ok) throw new Error(`그 페이지에는 첨부 파일 ${FILE}이 없다.`);
      const blob = await theirs.blob(), text = await blob.text(), ver = (/const VER = '([^']+)'/.exec(text) || [])[1] || '', note = `${NAME} ${ver} (page ${m[1]})`;
      const src = (await fresh(m[1])).body.storage.value, from = find(src);
      if (!from) throw new Error('그 페이지에는 편집기의 HTML Macro가 없다.');
      const done = [], ours = await get(env.id);
      if (!ours.ok || (await ours.text()) !== text) {
        const list = await api('GET', `/${env.id}/child/attachment?filename=${encodeURIComponent(FILE)}`), old = ((list && list.results) || [])[0];
        const form = new FormData();
        form.append('file', blob, FILE); form.append('minorEdit', 'true'); form.append('comment', note);
        const up = await fetch(`${env.base}/rest/api/content/${env.id}/child/attachment${old ? `/${old.id}/data` : ''}`, { method: 'POST', credentials: 'same-origin', headers: { 'X-Atlassian-Token': 'nocheck' }, body: form });
        if (!up.ok) throw new Error(`${up.status} 첨부 파일을 올리지 못했다.`);
        done.push('첨부 파일');
      }
      const d = await fresh(env.id), now = d.body.storage.value, to = find(now);
      if (!to) throw new Error('이 페이지에서 편집기의 HTML Macro를 찾지 못했다.');
      const out = now.slice(0, to.a) + src.slice(from.a, from.b).replace(/\sac:macro-id="[^"]*"/, '') + now.slice(to.b);
      if (out !== now) {
        await api('PUT', `/${env.id}`, { id: String(env.id), type: d.type || 'page', title: d.title, version: { number: d.version.number + 1, message: note }, body: { storage: { value: out, representation: 'storage' } } });
        done.push('HTML Macro');
      }
      return done.length ? `${ver}로 바꿨다 (${done.join(', ')}). 페이지를 새로 고치면 적용된다.` : '이미 같은 편집기다.';
    },
  };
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
