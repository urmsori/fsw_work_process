/* 작업 프로세스 문서를 읽어 BPMN을 만든다. 브라우저와 node가 함께 쓴다. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.WP = api;
})(this, function () {
  const TYPE_ORDER = ['analysis', 'design', 'authoring', 'verification'];
  /* 입출력물의 설명을 두는 디렉토리. 작업 프로세스 바로 아래에 있고, 작업 페이즈가 아니다. */
  const SHELF = 'work_product', LINKS = '링크', REFER = '참고 작업 프로세스';
  /* 종류마다 따로 읽는 제목. 다른 종류에서는 자유로운 제목이다. */
  /* 작업 페이즈가 아니면서 작업 프로세스 바로 아래에 있는 것. 디렉토리의 이름과, 나무에서 담는 곳의 이름이다. */
  const SHELVES = { product: SHELF, schedule: 'work_schedule' }, HOLDS = { product: 'products', schedule: 'schedules' }, PLAN = '일정';
  const OWN = { product: LINKS, process: REFER, schedule: PLAN };
  const kids = n => [...(n.children || []), ...(n.products || []), ...(n.schedules || [])];
  /* 파일 하나로 된 것인가. 나머지는 README.md를 둔 디렉토리다. */
  const isFile = n => n.kind === 'item' || !!SHELVES[n.kind];
  const idIn = (parent, kind, name) => (SHELVES[kind] ? `${parent.id}/${SHELVES[kind]}/${name}` : `${parent.id}/${name}`);
  const ORDER = ['시점', '입력', '재입력', '출력', '작업 스텝', '순서'];
  /* 네모는 칸을 채울 만큼 크게 그린다. 칸에는 합치는 곳, 네모, 나누는 곳이 차례로 들어간다. */
  const COL_W = 320, TASK_X = 62, HEAD_W = 30, TASK_W = 196, TASK_H = 80, GW = 40, EV = 36, DATA_W = 36, DATA_H = 46;

  /* README.md */
  function parse(text) {
    const lines = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n');
    const doc = { h1: (lines[0] || '').replace(/^#\s*/, ''), ko: lines[1] || '', pre: [], sections: [], head: /^# \S/.test(lines[0] || '') };
    let cur = null;
    lines.slice(2).forEach(line => {
      if (line.startsWith('## ')) { cur = { title: line.slice(3).trim(), lines: [] }; doc.sections.push(cur); }
      else (cur ? cur.lines : doc.pre).push(line);
    });
    return doc;
  }
  function serialize(doc) {
    const out = ['# ' + doc.h1, doc.ko, ...doc.pre];
    doc.sections.forEach(s => out.push('## ' + s.title, ...s.lines));
    return out.join('\n').replace(/\n+$/, '') + '\n';
  }
  /* 설명은 이름 다음부터 첫 `## ` 제목 앞까지다. 없어도 되고, 여러 줄이어도 된다. */
  const getDesc = doc => doc.pre.map(l => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  function setDesc(doc, value) {
    value = String(value || '').replace(/\r/g, '').replace(/^\n+|\s+$/g, '');
    if (getDesc(doc) === value && doc.pre.length) return;
    doc.pre = value ? ['', ...value.split('\n'), ''] : [''];
  }
  const getList = (doc, title) => ((doc.sections.find(s => s.title === title) || {}).lines || []).filter(l => l.startsWith('- ')).map(l => l.slice(2).trim());
  const gap = l => { if (l[l.length - 1] !== '') l.push(''); };
  function setList(doc, title, list) {
    let s = doc.sections.find(x => x.title === title);
    if (!s) {
      /* 절은 시점, 입력, 재입력, 출력, 작업 스텝 순서로 둔다. */
      const at = doc.sections.findIndex(x => ORDER.indexOf(x.title) > ORDER.indexOf(title));
      s = { title, lines: [] };
      /* 앞의 글과 제목 사이는 한 줄 띄운다. */
      if (at < 0 ? !doc.sections.length : !at) gap(doc.pre); else gap(doc.sections[(at < 0 ? doc.sections.length : at) - 1].lines);
      if (at < 0) doc.sections.push(s); else doc.sections.splice(at, 0, s);
    }
    const rest = s.lines.filter(l => l.trim() && !l.startsWith('- '));
    s.lines = ['', ...list.map(v => '- ' + v), ...(list.length ? [''] : []), ...(rest.length ? [...rest, ''] : [])];
  }
  /* 작업 스텝과 순서는 번호 목록이다. 없으면 절도 두지 않는다. */
  const getSteps = (doc, title = '작업 스텝') => ((doc.sections.find(s => s.title === title) || {}).lines || []).filter(l => /^\d+\.\s/.test(l)).map(l => l.replace(/^\d+\.\s+/, '').trim());
  function setSteps(doc, list, title = '작업 스텝') {
    let s = doc.sections.find(x => x.title === title);
    if (!list.length) { if (s) doc.sections.splice(doc.sections.indexOf(s), 1); return; }
    if (!s) { s = { title, lines: [] }; doc.sections.push(s); const last = doc.sections[doc.sections.length - 2]; if (last && last.lines[last.lines.length - 1] !== '') last.lines.push(''); }
    const rest = s.lines.filter(l => l.trim() && !/^\d+\.\s/.test(l));
    s.lines = ['', ...list.map((v, i) => `${i + 1}. ${v}`), '', ...(rest.length ? [...rest, ''] : [])];
  }
  /* 작업 일정의 표. 모르는 칸은 more에 담아 그대로 둔다. */
  const COLS = [['item', '작업 항목'], ['start', '시작'], ['end', '종료'], ['state', '상태'], ['out', '산출물']], DONE = '완료', DOING = '진행';
  const cellsOf = l => l.trim().replace(/^\|/, '').replace(/(^|[^\\])\|$/, '$1').replace(/\\\|/g, '\u0001').split('|').map(c => c.replace(/\u0001/g, '|').trim());
  const rowText = cells => '| ' + cells.map(c => String(c || '').replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()).join(' | ') + ' |';
  const tableOf = doc => { const s = doc.sections.find(x => x.title === PLAN), l = s ? s.lines.filter(x => /^\s*\|/.test(x)) : []; return { s, head: l.length ? cellsOf(l[0]) : [], body: l.slice(1).filter(x => !/^[\s|:-]+$/.test(x) || !/-/.test(x)).map(cellsOf) }; };
  const isPlan = doc => tableOf(doc).head.includes(COLS[0][1]);
  function getRows(doc) {
    const { head, body } = tableOf(doc);
    if (!head.includes(COLS[0][1])) return [];
    return body.filter(c => c.some(Boolean)).map(c => {
      const r = {}, more = {}, at = t => c[head.indexOf(t)] || '';
      COLS.forEach(([k, t]) => { r[k] = at(t); });
      head.forEach((t, i) => { if (t && !COLS.some(x => x[1] === t) && c[i]) more[t] = c[i]; });
      if (Object.keys(more).length) r.more = more;
      return r;
    });
  }
  /* 견줄 때 쓰는 줄. 다른 칸은 적힌 차례가 달라도 같은 것으로 본다. */
  const plainRows = rows => (rows || []).map(r => { const v = {}; COLS.forEach(([k]) => { v[k] = String(r[k] || '').trim(); }); const more = Object.entries(r.more || {}).filter(x => x[1]).sort((a, b) => (a[0] < b[0] ? -1 : 1)); if (more.length) v.more = Object.fromEntries(more); return v; });
  function setRows(doc, rows) {
    const { s: had, head: was } = tableOf(doc), trim = r => JSON.stringify([COLS.map(([k]) => String(r[k] || '').trim()), r.more || {}]);
    if (had && was.includes(COLS[0][1]) && JSON.stringify(getRows(doc).map(trim)) === JSON.stringify(rows.map(trim))) return;
    const head = was.includes(COLS[0][1]) ? was.slice() : [];
    [...COLS.map(c => c[1]), ...rows.flatMap(r => Object.keys(r.more || {}))].forEach(t => { if (!head.includes(t)) head.push(t); });
    const s = had || { title: PLAN, lines: [] };
    if (!had) { gap(doc.sections.length ? doc.sections[doc.sections.length - 1].lines : doc.pre); doc.sections.push(s); }
    const first = s.lines.findIndex(l => /^\s*\|/.test(l)), text = l => l.join('\n').replace(/^\n+|\n+$/g, ''), rest = l => l.filter(x => !/^\s*\|/.test(x));
    const before = text(first < 0 ? s.lines : s.lines.slice(0, first)), after = text(first < 0 ? [] : rest(s.lines.slice(first)));
    const key = t => (COLS.find(c => c[1] === t) || [])[0];
    s.lines = ['', ...(before ? [before, ''] : []), rowText(head), rowText(head.map(() => '---')), ...rows.map(r => rowText(head.map(t => (key(t) ? r[key(t)] : (r.more || {})[t])))), '', ...(after ? [after, ''] : [])];
  }
  /* 날짜를 밀리초로 바꾼다. 시간대는 따지지 않는다. 종료에 날짜만 있으면 그날의 끝이다. 읽을 수 없으면 NaN, 비었으면 null이다. */
  const DAY = 86400000;
  function timeOf(text, end) {
    text = String(text || '').trim();
    if (!text) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(text);
    if (!m) return NaN;
    const day = Date.UTC(+m[1], m[2] - 1, +m[3]), d = new Date(day);
    if (d.getUTCMonth() !== m[2] - 1 || d.getUTCDate() !== +m[3] || +(m[4] || 0) > 23 || +(m[5] || 0) > 59) return NaN;
    return m[4] ? day + (+m[4] * 60 + +m[5]) * 60000 : end ? day + DAY : day;
  }
  const timeText = (ms, clock, end) => { const t = new Date(clock || !end ? ms : ms - DAY).toISOString(); return clock ? `${t.slice(0, 10)} ${t.slice(11, 16)}` : t.slice(0, 10); };
  /* 지금. 시간대를 뺀 이곳의 시각이다. */
  const nowTime = (d = new Date()) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
  /* 산출물 칸에 든 링크 */
  const outLinks = text => [...String(text || '').matchAll(MDLINK)].map(m => ({ name: m[1].trim(), url: m[2].trim(), all: m[0] }));
  /* 이슈 칸. `BAR-12`, 이슈의 주소, `[BAR-12](주소)`를 읽는다. 하나로 읽을 수 없으면 null이다. */
  function issueOf(text) {
    text = String(text || '').trim();
    const l = outLinks(text), url = l.length === 1 && l[0].all === text ? l[0].url : /^https?:\/\/\S+$/i.test(text) ? text : '', KEY = /^[A-Z][A-Z0-9_]*-\d+$/i;
    if (!url) return KEY.test(text) ? { key: text.toUpperCase(), url: '' } : null;
    const m = /^(https?:\/\/[^?#]*\/browse\/([A-Z][A-Z0-9_]*-\d+))\/?(?:[?#].*)?$/i.exec(url);
    return m && (!l.length || !KEY.test(l[0].name) || l[0].name.toUpperCase() === m[2].toUpperCase()) ? { key: m[2].toUpperCase(), url: m[1] } : null;
  }
  function setOut(text, name, url) {
    const had = outLinks(text).find(l => l.name === name), now = url ? withLink(name, url) : '';
    if (had && now) return String(text).replace(had.all, () => now);
    if (had) return String(text).replace(had.all, '').replace(/,\s*(?=,|$)/g, '').replace(/^\s*,\s*/, '').trim();
    return now ? [String(text || '').trim(), now].filter(Boolean).join(', ') : String(text || '');
  }
  /* 작업 일정을 셈한다. 작업 항목을 찾고, 기간과 앞뒤와 산출물을 붙인다. 앞의 것은 표에서 위로 가장 가까운 줄이고, 위에 없으면 아래의 첫 줄이다. */
  function planOf(ix, n, now = nowTime()) {
    const proc = ix.processOf(n.id), byEn = {};
    ix.items.filter(x => ix.processOf(x.id) === proc).forEach(x => { byEn[String(x.en).toLowerCase()] = x; });
    const rows = (n.rows || []).map((r, i) => {
      const item = byEn[r.item.toLowerCase()] || null, s = timeOf(r.start), e = timeOf(r.end, true), ok = v => v !== null && !Number.isNaN(v), links = outLinks(r.out);
      const a = ok(s) ? s : ok(e) ? Math.floor((e - 1) / DAY) * DAY : null, b = ok(e) ? e : ok(s) ? (Math.floor(s / DAY) + 1) * DAY : null;
      const outs = item ? [...new Set(item.outputs.map(inName))].map(name => ({ name, url: (links.find(l => l.name === name) || {}).url || '' })) : [];
      return { i, r, item, ko: item ? item.ko : r.item, a, b: b !== null && b < a ? a : b, open: a !== null && !(ok(s) && ok(e)), bad: Number.isNaN(s) || Number.isNaN(e), back: ok(s) && ok(e) && e < s,
        done: r.state === DONE, late: r.state !== DONE && ok(e) && e < now, outs, links: links.filter(l => !outs.some(o => o.name === l.name)) };
    });
    rows.forEach(x => {
      x.prev = !x.item ? [] : ix.refs(x.item).map(id => { const same = rows.filter(y => y.item && y.item.id === id); return same.filter(y => y.i < x.i).pop() || same[0]; }).filter(Boolean).map(y => y.i);
      x.early = x.prev.filter(i => x.a !== null && rows[i].b !== null && rows[i].b > x.a && Math.floor((rows[i].b - 1) / DAY) > Math.floor(x.a / DAY));
    });
    const dated = rows.filter(x => x.a !== null), need = rows.flatMap(x => x.outs), done = rows.filter(x => x.done).length;
    return { rows, done, total: rows.length, rate: rows.length ? Math.floor(done / rows.length * 100) : 0, late: rows.filter(x => x.late).length, need: need.length, got: need.filter(o => o.url).length,
      a: dated.length ? Math.min(...dated.map(x => x.a)) : null, b: dated.length ? Math.max(...dated.map(x => x.b)) : null };
  }
  /* 새 작업 일정의 줄. 작업 항목을 입력이 정한 차례로 놓는다. 시작하는 날이 있으면 하나에 하루씩 잡고, 앞의 것이 끝난 다음 날에 시작한다. */
  function firstRows(ix, proc, start) {
    const list = [], depth = {}, deep = (n, seen) => (depth[n.id] !== undefined ? depth[n.id] : seen.includes(n.id) ? 0 : (depth[n.id] = Math.max(-1, ...ix.refs(n).map(r => deep(ix.byId[r], seen.concat(n.id)))) + 1));
    proc.children.forEach(ph => ph.children.forEach(t => list.push(...t.children)));
    const at = timeOf(start), day = n => (at === null || Number.isNaN(at) ? '' : timeText(at + deep(n, []) * DAY));
    return list.map((n, i) => ({ n, i, d: deep(n, []) })).sort((x, y) => x.d - y.d || x.i - y.i).map(({ n }) => ({ item: n.en, start: day(n), end: day(n), state: '', out: '' }));
  }
  /* 도구가 읽는 제목은 ORDER의 여섯이다. 다른 제목은 설명이라 그대로 둔다. */
  const noteText = s => s.lines.map(l => l.replace(/\s+$/, '')).join('\n').replace(/^\n+|\n+$/g, '');
  const getNotes = doc => doc.sections.filter(s => !ORDER.includes(s.title)).map(s => ({ title: s.title, text: noteText(s) }));
  function setNotes(doc, notes, keep) {
    const mine = t => ORDER.includes(t) || t === keep;
    notes = (notes || []).filter(x => x && String(x.title || '').trim() && !ORDER.includes(String(x.title).trim())).map(x => ({ title: String(x.title).trim(), text: String(x.text || '').replace(/\r/g, '').replace(/^\n+|\s+$/g, '') }));
    if (JSON.stringify(getNotes(doc).filter(x => x.title !== keep)) === JSON.stringify(notes)) return;
    /* 있던 자리는 지키고, 없어진 것은 빼고, 새것은 끝에 붙인다. */
    const left = notes.slice();
    doc.sections = doc.sections.filter(sec => {
      if (mine(sec.title)) return true;
      const i = left.findIndex(x => x.title === sec.title);
      if (i < 0) return false;
      const x = left.splice(i, 1)[0];
      if (noteText(sec) !== x.text) sec.lines = ['', ...(x.text ? [...x.text.split('\n'), ''] : [])];
      return true;
    });
    left.forEach(x => { const last = doc.sections[doc.sections.length - 1]; gap(last ? last.lines : doc.pre); doc.sections.push({ title: x.title, lines: ['', ...(x.text ? [...x.text.split('\n'), ''] : [])] }); });
  }
  /* 안에 든 것의 순서를 적는 문서인가. 작업 프로세스, 작업 페이즈, 작업 유형이다. */
  const ordered = n => ['process', 'phase', 'type'].includes(n.kind);
  /* 작업 항목이나 작업 페이즈에 적힌 것을 문서로 옮긴다. 없는 절은 제목도 적지 않는다. */
  /* 새 문서의 글. */
  const blankDoc = (kind, f) => `# ${f.en}\n${f.ko}\n${f.desc ? `\n${f.desc}\n` : ''}` + (kind === 'item' ? '\n## 입력\n\n## 출력\n' : kind === 'schedule' ? `\n## ${PLAN}\n\n${rowText(COLS.map(c => c[1]))}\n${rowText(COLS.map(() => '---'))}\n` : '');
  function toDoc(n, doc, lists) {
    doc.h1 = n.en; doc.ko = n.ko; setDesc(doc, n.desc);
    if (lists) {
      const opt = (title, list) => { if (list.length) setList(doc, title, list); else doc.sections = doc.sections.filter(x => x.title !== title); };
      opt('시점', (n.when || []).filter(w => w.text).map(w => w.text));
      /* 작업 항목은 입력과 출력이 꼭 있어야 해서 제목을 남긴다. 작업 페이즈는 적은 것만 둔다. */
      const io = n.kind === 'item' ? (title, list) => setList(doc, title, list) : opt;
      io('입력', n.inputs || []); opt('재입력', n.reinputs || []); io('출력', n.outputs || []);
      if (n.kind === 'item') setSteps(doc, n.steps || []);
    }
    if (ordered(n)) setSteps(doc, n.order || [], '순서');
    /* 맨 위 README.md는 정의를 적는 곳이라 건드리지 않는다. */
    if (n.kind !== 'root') setNotes(doc, n.notes || [], OWN[n.kind] || '');
    if (n.kind === 'product') setList(doc, LINKS, n.links || []);
    if (n.kind === 'schedule') setRows(doc, n.rows || []);
    /* 참고할 것이 없으면 제목도 적지 않는다. 목록이 아닌 글이 있으면 그대로 둔다. */
    if (n.kind === 'process') { const s = doc.sections.find(x => x.title === REFER); if ((n.refer || []).length || (s && s.lines.some(l => l.trim() && !l.startsWith('- ')))) setList(doc, REFER, n.refer || []); else doc.sections = doc.sections.filter(x => x !== s); }
    return doc;
  }
  function norm(path) {
    const out = [];
    path.split('/').forEach(p => { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); });
    return out.join('/');
  }
  function rel(from, to) {
    const a = from.split('/'), b = to.split('/');
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/') || '.';
  }
  /* 작업 항목은 파일이고, 나머지는 README.md를 둔 디렉토리다. */
  const fileOf = n => (isFile(n) ? n.id + '.md' : n.id + '/README.md');
  const dirOf = n => (isFile(n) ? n.id.split('/').slice(0, -1).join('/') : n.id);
  const href = (n, target) => rel(dirOf(n), fileOf(target));
  function fromDoc(doc, n) {
    n.doc = doc; n.en = doc.h1; n.ko = doc.ko; n.desc = getDesc(doc); n.path = fileOf(n);
    n.name = n.id.split('/').pop();
    /* 시점은 순서와 다른 축이다. 글로만 적는다. */
    n.when = getList(doc, '시점').map(text => ({ text }));
    n.inputs = getList(doc, '입력'); n.reinputs = getList(doc, '재입력'); n.outputs = getList(doc, '출력'); n.steps = getSteps(doc); n.order = ordered(n) ? getSteps(doc, '순서') : []; n.notes = n.kind === 'root' ? [] : getNotes(doc); if (n.kind === 'product') { n.links = getList(doc, LINKS); n.notes = n.notes.filter(x => x.title !== LINKS); } if (n.kind === 'process') { n.refer = getList(doc, REFER); n.notes = n.notes.filter(x => x.title !== REFER); } n.children = n.children || [];
    if (n.kind === 'schedule') { n.rows = getRows(doc); n.notes = n.notes.filter(x => x.title !== PLAN); }
    return n;
  }

  /* 시점마다 색을 하나 준다. 글자가 같으면 색도 같다. */
  const WHEN = [['#e7f0fb', '#2f6fb7', '#12406f'], ['#fdebd3', '#b9741a', '#6b3f05'], ['#e3f4e6', '#3b8f4a', '#1c5127'], ['#f4e6f7', '#8d4aa3', '#532063'],
    ['#fde4e4', '#b84a4a', '#6e1f1f'], ['#e2f3f3', '#2f8a8a', '#104f4f'], ['#f3f0d8', '#8a7d1f', '#4d4508'], ['#e9e9ee', '#5d5d75', '#2c2c3d']];
  const whenColor = text => { let h = 0; for (const ch of String(text)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; const [bg, line, ink] = WHEN[h % WHEN.length]; return { bg, line, ink }; };

  /* 시점을 `○○부터`, `○○까지`로 적으면 ○○이 기준점이다. 그 밖의 글은 기준점이 아니다. */
  const markOf = text => { const m = /^(.+?)\s*(부터|까지)$/.exec(String(text).trim()); return m ? { name: m[1].trim(), from: m[2] === '부터' } : null; };
  const marksOf = n => (n.when || []).map(w => markOf(w.text)).filter(Boolean);

  /* 색인 */
  /* 입력과 출력에는 `[이름](주소)`로 링크를 걸 수 있다. 이름은 링크를 뗀 글자다. 주소가 `files/파일 이름`이면 그 문서 옆 files 폴더의 파일이다. */
  const MDLINK = /\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)/g, FILES = 'files/';
  /* 링크에 이름이 없으면 주소만 적는다. */
  const BARE = /^<?(https?:\/\/[^\s<>]+)>?$/i, bareUrl = text => (BARE.exec(String(text).trim()) || [])[1] || '';
  const inName = text => { const name = String(text).replace(MDLINK, '$1').trim(); return bareUrl(name) || name; };
  const linkOf = text => (new RegExp(MDLINK.source).exec(String(text)) || [])[2] || bareUrl(text);
  const withLink = (text, url) => { const name = inName(text); return url && name === url ? url : url ? `[${name.replace(/[\[\]]/g, '')}](${url})` : name; };
  /* 한글은 그대로 두고, 링크를 깨는 글자만 바꿔 적는다. */
  const fileLink = name => FILES + String(name).replace(/[%\s()<>[\]]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
  const fileOfLink = url => { if (!String(url).startsWith(FILES)) return ''; try { return decodeURIComponent(url.slice(FILES.length)); } catch (e) { return ''; } };
  function index(data) {
    const ix = { byId: {}, parent: {}, succs: {}, loose: [], all: [], items: [], io: () => ({ producer: {}, consumers: {} }) };
    if (!data) return ix;
    /* 만든 차례나 읽은 차례와 상관없이 같은 문서에서 같은 그림이 나오게, 정한 차례로 센다. */
    const base = c => (c.kind === 'schedule' ? 101 : c.kind === 'product' ? 100 : c.kind === 'type' && TYPE_ORDER.includes(c.name) ? TYPE_ORDER.indexOf(c.name) : 99);
    (function walk(n, p) { ix.byId[n.id] = n; if (p) ix.parent[n.id] = p.id; kids(n).slice().sort((a, b) => base(a) - base(b) || (a.id < b.id ? -1 : 1)).forEach(c => walk(c, n)); })(data, null);
    ix.all = Object.values(ix.byId);
    ix.ancestors = id => { const a = []; for (let x = id; x; x = ix.parent[x]) a.unshift(x); return a; };
    /* 순서는 입력이 정한다. 입력을 출력으로 내는 것이 앞이다. 작업 항목은 작업 항목끼리, 작업 페이즈는 작업 페이즈끼리 본다. */
    /* 같은 이름의 출력을 여럿이 내면 받는 쪽은 그 모두의 뒤다. */
    const made = {};
    ix.all.forEach(n => (n.outputs || []).forEach(o => { const k = n.kind + '|' + ix.ancestors(n.id)[1] + '|' + inName(o); (made[k] = made[k] || []).push(n.id); }));
    const from = (n, list) => [...new Set(list.flatMap(i => made[n.kind + '|' + ix.ancestors(n.id)[1] + '|' + inName(i)] || []).filter(r => r !== n.id))];
    /* 재입력은 뒤에서 돌아와 다시 받는 것이다. 이어지기는 하지만 순서는 정하지 않는다. */
    ix.refs = n => from(n, n.inputs || []);
    ix.loops = n => from(n, n.reinputs || []);
    ix.texts = n => (n.when || []).filter(w => w.text).map(w => w.text);
    const up = kind => id => ix.ancestors(id).find(x => ix.byId[x].kind === kind);
    /* 입력이나 출력의 이름으로 그것을 설명하는 문서를 찾는다. 국문 이름이 같으면 그 문서다. */
    ix.productOf = (id, name) => { const proc = ix.byId[ix.processOf(id)]; return (proc && (proc.products || []).find(x => x.ko === inName(name))) || null; };
    ix.phaseOf = up('phase'); ix.typeOf = up('type'); ix.processOf = up('process');
    /* 입출력물은 작업 항목에 딸린 것이 아니다. 같은 작업 프로세스에서 이름이 같으면 하나다. 설명 문서가 없는 것도 하나로 센다. */
    const plainId = (proc, name) => idIn(ix.byId[proc], 'product', '=' + encodeURIComponent(name));
    ix.all.filter(n => n.kind === 'item' || n.kind === 'phase').forEach(n => [...n.inputs, ...(n.reinputs || []), ...(n.outputs || [])].forEach(t => {
      const name = inName(t), proc = ix.processOf(n.id), id = name && plainId(proc, name);
      if (!name || ix.byId[id] || ix.productOf(n.id, name)) return;
      const x = { id, kind: 'product', loose: true, name: '', en: '', ko: name, desc: '', links: [], notes: [], children: [] };
      ix.byId[id] = x; ix.parent[id] = proc; ix.loose.push(x);
    }));
    ix.goodOf = (id, name) => ix.productOf(id, name) || ix.byId[plainId(ix.processOf(id), inName(name))] || null;
    ix.all.filter(n => n.kind === 'process').forEach(proc => {
      const linked = new Set();
      /* 작업 페이즈의 순서는 작업 페이즈에 적은 입력이 정한다. 적은 것이 없으면 작업 항목 사이의 흐름을 따르고, 그래도 같으면 먼저 하는 작업 항목이 든 쪽이 앞이다. */
      const rank = (p, seen) => Math.max(-1, ...ix.refs(p).filter(r => !seen.includes(r)).map(r => rank(ix.byId[r], seen.concat(p.id)))) + 1;
      proc.children.forEach(p => ix.refs(p).forEach(r => { linked.add(p.id); linked.add(r); }));
      const depth = {}, deep = (n, seen) => (depth[n.id] !== undefined ? depth[n.id] : seen.includes(n.id) ? 0 : (depth[n.id] = Math.max(-1, ...ix.refs(n).map(r => deep(ix.byId[r], seen.concat(n.id)))) + 1));
      const first = p => { let m = Infinity; (function walk(n) { if (n.kind === 'item') m = Math.min(m, deep(n, [])); (n.children || []).forEach(walk); })(p); return m; };
      const flow = {}, ahead = {}, go = (a, b) => flow[a.id + '>' + b.id] || 0;
      proc.children.forEach(ph => (function walk(n) { if (n.kind === 'item') ix.refs(n).forEach(r => { const a = ix.phaseOf(r); if (a && a !== ph.id) flow[a + '>' + ph.id] = (flow[a + '>' + ph.id] || 0) + 1; }); (n.children || []).forEach(walk); })(ph));
      const after = (p, seen) => (ahead[p.id] !== undefined ? ahead[p.id] : seen.includes(p.id) ? 0 : (ahead[p.id] = Math.max(-1, ...proc.children.filter(a => go(a, p) > go(p, a)).map(a => after(a, seen.concat(p.id)))) + 1));
      const key = p => [linked.has(p.id) ? 0 : 1, rank(p, []), linked.has(p.id) ? 0 : after(p, []), first(p), p.id];
      proc.children.slice().sort((a, b) => (a.id < b.id ? -1 : 1)).forEach(p => after(p, []));
      proc.children.sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || x[3] - y[3] || (x[4] < y[4] ? -1 : 1); });
      /* 작업 유형의 순서는 작업 유형 사이의 흐름을 따른다. 앞 작업 유형의 출력을 받는 작업 유형이 뒤다. 흐름이 없으면 이름 순서다. */
      proc.children.forEach(ph => {
        const cnt = {}, tr = {};
        ph.children.forEach(t => t.children.forEach(n => ix.refs(n).forEach(r => { const a = ix.typeOf(r); if (a && a !== t.id && ix.phaseOf(r) === ph.id) cnt[a + '>' + t.id] = (cnt[a + '>' + t.id] || 0) + 1; })));
        const before = t => ph.children.filter(a => (cnt[a.id + '>' + t.id] || 0) > (cnt[t.id + '>' + a.id] || 0));
        const trank = (t, seen) => (tr[t.id] !== undefined ? tr[t.id] : seen.includes(t.id) ? 0 : (tr[t.id] = Math.max(-1, ...before(t).map(a => trank(a, seen.concat(t.id)))) + 1));
        /* 서로 도는 작업 유형이 있어도 읽은 차례와 상관없이 같은 순서가 나오게, 정한 차례로 먼저 센다. */
        const base = t => { const k = TYPE_ORDER.indexOf(t.name); return k < 0 ? 99 : k; };
        ph.children.sort((a, b) => base(a) - base(b) || (a.id < b.id ? -1 : 1));
        ph.children.forEach(t => trank(t, []));
        const tk = t => [trank(t, []), base(t), t.id];
        ph.children.sort((a, b) => { const x = tk(a), y = tk(b); return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : 1); });
      });
    });
    ix.items = ix.all.filter(n => n.kind === 'item');
    ix.all.forEach(n => ix.refs(n).forEach(p => (ix.succs[p] = ix.succs[p] || []).push(n.id)));
    ix.all.filter(n => n.kind === 'type' || (ordered(n) && (n.order || []).length)).forEach(n => { n.children = arrange(ix, n); });
    /* 그림은 정한 차례로 세고, 화면의 목록은 트리의 차례를 따른다. */
    ix.fixed = ix.items; ix.all = []; (function walk(n) { ix.all.push(n); kids(n).forEach(walk); })(data); ix.items = ix.all.filter(n => n.kind === 'item');
    /* 만드는 곳과 받는 곳은 작업 프로세스 안에서만 찾는다. */
    const io = {};
    ix.io = proc => io[proc] || { producer: {}, consumers: {} };
    ix.items.forEach(n => {
      const proc = ix.processOf(n.id), m = io[proc] = io[proc] || { producer: {}, consumers: {} };
      (n.outputs || []).map(inName).forEach(o => { if (!m.producer[o]) m.producer[o] = n.id; });
      [...(n.inputs || []), ...(n.reinputs || [])].forEach(i => (m.consumers[inName(i)] = m.consumers[inName(i)] || []).push(n.id));
    });
    return ix;
  }
  /* 작업 페이즈가 밖과 주고받는 것. 안의 작업 항목에서 모은다. 안에서만 쓰는 것은 뺀다. */
  function across(ix, ph) {
    const names = list => [...new Set((list || []).map(inName))], proc = ix.processOf(ph.id), all = ix.items.filter(x => ix.processOf(x.id) === proc);
    const mine = ph.children.flatMap(t => t.children), other = all.filter(x => ix.phaseOf(x.id) !== ph.id);
    const get = (list, ...keys) => new Set(list.flatMap(x => keys.flatMap(k => names(x[k])))), made = get(mine, 'outputs'), used = get(mine, 'inputs', 'reinputs'), sent = get(other, 'inputs', 'reinputs');
    const inputs = [...get(mine, 'inputs')].filter(x => !made.has(x));
    return { inputs, reinputs: [...get(mine, 'reinputs')].filter(x => !made.has(x) && !inputs.includes(x)), outputs: [...made].filter(x => sent.has(x) || !used.has(x)) };
  }
  /* `## 순서`에 적은 차례로 놓는다. 적지 않은 것은 적은 것 뒤에 계산한 차례로 둔다.
     작업 항목은 적지 않았어도 입력이 정한 앞뒤를 따른다. 앞에 와야 할 것이 남아 있으면 그것부터 놓는다. */
  function arrange(ix, n) {
    const list = (n.order || []).map(x => x.toLowerCase()), at = c => { const i = list.indexOf(String(c.en).toLowerCase()); return i < 0 ? list.length : i; };
    const left = n.children.map((c, i) => [at(c), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
    if (n.kind !== 'type') return left;
    const out = [], before = new Map(left.map(c => [c, left.filter(x => x !== c && reaches(ix, x.id, c.id))]));
    while (left.length) { const i = left.findIndex(c => !before.get(c).some(x => left.includes(x))); out.push(left.splice(Math.max(0, i), 1)[0]); }
    return out;
  }
  function reaches(ix, from, to, seen = new Set()) {
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return (ix.succs[from] || []).some(s => reaches(ix, s, to, seen));
  }
  /* 두 모습을 견준다. 달라진 칸과 줄만 돌려준다. */
  const FIELDS = [['ko', '국문 이름'], ['en', '영문 이름'], ['desc', '설명'], ['rows', PLAN], ['when', '시점'], ['inputs', '입력'], ['reinputs', '재입력'], ['steps', '작업 스텝'], ['outputs', '출력'], ['links', '링크'], ['refer', REFER], ['order', '순서'], ['notes', '다른 제목']];
  const linesOf = (n, key) => { const v = n && n[key]; return !v || !v.length ? [] : typeof v === 'string' ? v.split('\n') : key === 'when' ? v.map(w => w.text) : key === 'rows' ? v.map(r => [r.item, [r.start, r.end].filter(Boolean).join(' ~ '), r.state, r.out, ...Object.entries(r.more || {}).map(x => x.join(' '))].filter(Boolean).join(' · ')) : key === 'order' ? [v.map((x, i) => `${i + 1}. ${x}`).join('  ')] : key === 'notes' ? v.flatMap(x => ['## ' + x.title, ...String(x.text || '').split('\n').filter(Boolean)]) : v; };
  /* 줄마다 견준다. 달라진 줄만 돌려준다. */
  function lineDiff(a, b) {
    const t = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1)), out = [];
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    for (let i = 0, j = 0; i < a.length || j < b.length;) {
      if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; } else if (j >= b.length || (i < a.length && t[i + 1][j] >= t[i][j + 1])) out.push(['-', a[i++]]); else out.push(['+', b[j++]]);
    }
    return out;
  }
  const fieldDiff = (a, b) => FIELDS.map(([key, label]) => ({ key, label, lines: lineDiff(linesOf(a, key), linesOf(b, key)) })).filter(f => f.lines.length);
  /* 주는 곳이 없는 입력이 어느 출력의 이름을 잘못 적은 것인지 본다. `주문`과 `주문서`처럼 비슷해도 다른 것이 많아 좁게 잡는다.
     띄어쓰기나 기호나 `들`만 다르거나, 낱자 하나만 다르거나, 아무도 받지 않는 출력과 한 글자만 다를 때다. */
  const plain = t => String(t).toLowerCase().replace(/들(?=\s|$)/g, '').replace(/[^\p{L}\p{N}]/gu, '');
  const letters = c => { const k = c.charCodeAt(0) - 0xAC00; return k < 0 || k > 11171 ? null : [Math.floor(k / 588), Math.floor(k % 588 / 28), k % 28]; };
  function alike(a, b, idle) {
    const x = [...plain(a)], y = [...plain(b)];
    if (!x.length || !y.length) return false;
    if (x.join('') === y.join('')) return true;
    if (Math.min(x.length, y.length) < 3 || Math.abs(x.length - y.length) > 1) return false;
    let i = 0; while (i < x.length && i < y.length && x[i] === y[i]) i++;
    const [p, q] = [x.slice(i), y.slice(i)], tail = (u, v) => u.join('') === v.join('');
    if (p.length === q.length) {
      if (!tail(p.slice(1), q.slice(1))) return false;
      const m = letters(p[0]), n = letters(q[0]);
      return !!m && !!n && (idle || m.filter((v, k) => v !== n[k]).length === 1);
    }
    const [long, short] = p.length > q.length ? [p, q] : [q, p];
    return idle && !!letters(long[0]) && tail(long.slice(1), short);
  }
  function issues(ix) {
    const out = [];
    const seen = {};
    ix.all.filter(n => n.kind !== 'root').forEach(n => { const k = ix.processOf(n.id) + '|' + String(n.en).toLowerCase(); if (seen[k]) out.push({ id: n.id, msg: `영문 이름이 겹칩니다 (${seen[k].path})` }); else seen[k] = n; });
    /* 형식. 맨 위 README.md는 정의를 적는 곳이라 보지 않는다. */
    const LIST = ['시점', '입력', '재입력', '출력'], STEPS = ['작업 스텝', '순서'];
    ix.all.filter(n => n.kind !== 'root' && n.doc).forEach(n => {
      const say = msg => out.push({ id: n.id, msg });
      if (n.doc.head === false) say('첫 줄이 `# 영문 이름`이 아닙니다');
      if (!String(n.ko || '').trim() || /^#/.test(n.ko)) say('둘째 줄에 국문 이름이 없습니다');
      if (OWN[n.kind] && n.kind !== 'schedule') {
        const bad = (n.doc.sections.filter(x => x.title === OWN[n.kind]).flatMap(x => x.lines)).find(l => l.trim() && !l.startsWith('- '));
        if (bad !== undefined) say(`\`## ${OWN[n.kind]}\`에 \`- \`로 시작하지 않는 줄이 있습니다 (${bad.trim().slice(0, 20)})`);
      }
      (n.doc.sections || []).forEach(sec => {
        /* 다른 제목은 설명이라 보지 않는다. */
        if (!LIST.includes(sec.title) && !STEPS.includes(sec.title)) return undefined;
        if (sec.title === '순서' && !ordered(n)) return say('작업 항목에는 `## 순서`를 적지 않습니다');
        const ok = STEPS.includes(sec.title) ? l => /^\d+\.\s/.test(l) : l => l.startsWith('- ');
        const bad = sec.lines.find(l => l.trim() && !ok(l));
        if (bad !== undefined) say(`\`## ${sec.title}\`에 ${STEPS.includes(sec.title) ? '`1. `처럼 번호' : '`- `'}로 시작하지 않는 줄이 있습니다 (${bad.trim().slice(0, 20)})`);
      });
    });
    /* 입출력물은 국문 이름으로 입력과 출력에 이어진다. 이름이 겹치거나 쓰는 곳이 없으면 알린다. */
    ix.all.filter(n => n.kind === 'process' && (n.products || []).length).forEach(proc => {
      const used = new Set(), had = new Set();
      ix.all.filter(n => (n.kind === 'item' || n.kind === 'phase') && ix.processOf(n.id) === proc.id).forEach(n => [...n.inputs, ...(n.reinputs || []), ...n.outputs].forEach(t => used.add(inName(t))));
      proc.products.forEach(x => {
        if (had.has(x.ko)) out.push({ id: x.id, msg: `\`${x.ko}\`를 설명하는 문서가 둘입니다` });
        else if (!used.has(x.ko)) out.push({ id: x.id, msg: '이 이름을 입력이나 출력에 적은 곳이 없습니다. 국문 이름을 입력이나 출력의 이름과 같게 적으세요' });
        had.add(x.ko);
      });
    });
    /* 작업 일정의 표. 끝난 줄의 작업 항목은 나중에 없어져도 된다. */
    ix.all.filter(n => n.kind === 'schedule').forEach(n => {
      const say = msg => out.push({ id: n.id, msg }), { head } = n.doc ? tableOf(n.doc) : { head: [COLS[0][1]] };
      if (!head.includes(COLS[0][1])) return say(`\`## ${PLAN}\`에 \`${COLS[0][1]}\` 칸이 있는 표가 없습니다`);
      const had = {};
      planOf(ix, n).rows.forEach(x => {
        const at = `${x.i + 1}번째 줄`, issue = (x.r.more || {})['이슈'], got = issue && issueOf(issue);
        if (issue && !got) say(`${at}(${x.ko})의 이슈를 읽을 수 없습니다. \`BAR-12\`처럼 하나만 적으세요`);
        if (got && had[got.key]) say(`${at}(${x.ko})의 이슈 ${got.key}를 ${had[got.key]}번째 줄에도 적었습니다`); else if (got) had[got.key] = x.i + 1;
        if (!x.item && !x.done) say(`${at}의 \`${x.r.item}\`가 이 작업 프로세스에 없습니다. 작업 항목의 영문 이름을 적으세요`);
        if (x.bad) say(`${at}(${x.ko})의 날짜를 읽을 수 없습니다. \`2026-03-02\`나 \`2026-03-02 09:00\`처럼 적으세요`);
        else if (x.back) say(`${at}(${x.ko})의 종료가 시작보다 앞입니다`);
      });
    });
    /* 참고 작업 프로세스에는 다른 작업 프로세스의 국문 이름을 적는다. */
    const procs = ix.all.filter(n => n.kind === 'process');
    procs.forEach(n => (n.refer || []).filter(t => !procs.some(x => x !== n && x.ko === t)).forEach(t => out.push({ id: n.id, msg: `\`## ${REFER}\`에 적은 \`${t}\`가 없습니다. 다른 작업 프로세스의 국문 이름을 적으세요` })));
    /* 순서에 적은 이름은 바로 아래에 있어야 하고, 한 번만 적는다. */
    ix.all.filter(n => ordered(n)).forEach(n => {
      const had = new Set();
      (n.order || []).forEach(x => {
        const k = x.toLowerCase();
        if (had.has(k)) out.push({ id: n.id, msg: `\`## 순서\`에 \`${x}\`가 두 번 있습니다` });
        else if (!(n.children || []).some(c => String(c.en).toLowerCase() === k)) out.push({ id: n.id, msg: `\`## 순서\`에 적은 \`${x}\`가 이 안에 없습니다. 바로 아래에 있는 것의 영문 이름을 적으세요` });
        had.add(k);
      });
    });
    /* `○○부터`인 것의 출력이 `○○까지`인 것으로 흘러가면 시점과 순서가 어긋난 것이다. */
    ix.all.filter(n => n.kind === 'process').forEach(proc => {
      const marks = {};
      ix.items.filter(n => ix.processOf(n.id) === proc.id).forEach(n => marksOf(n).forEach(m => { const k = marks[m.name] = marks[m.name] || { until: [], from: [] }; (m.from ? k.from : k.until).push(n); }));
      Object.entries(marks).forEach(([name, k]) => k.until.forEach(b => {
        const a = k.from.find(x => x === b || reaches(ix, x.id, b.id));
        if (a) out.push({ id: b.id, msg: a === b ? `시점에 \`${name}부터\`와 \`${name}까지\`가 함께 있습니다` : `\`${name}까지\`인데 \`${name}부터\`인 ${a.ko}의 출력이 여기로 옵니다` });
      }));
    });
    /* 이름을 잘못 적으면 외부 입력이 되어 연결이 조용히 끊긴다. 설명 문서가 있는 이름은 일부러 적은 것으로 본다. */
    ix.items.forEach(n => {
      const proc = ix.processOf(n.id), m = ix.io(proc);
      [...new Set([...n.inputs, ...(n.reinputs || [])].map(inName))].filter(t => !m.producer[t] && !(ix.productOf(n.id, t) || {}).doc).forEach(t => {
        const to = Object.keys(m.producer).find(o => alike(t, o, !m.consumers[o]));
        if (to) out.push({ id: n.id, hint: true, from: t, to, msg: `입력 \`${t}\`의 주는 곳이 없습니다. 출력 \`${to}\`의 이름을 잘못 적은 것이면 똑같이 고치세요. 서로 다른 것이면 \`${t}\`의 설명을 적으세요` });
      });
    });
    ix.all.forEach(n => {
      if (n.kind !== 'item') return;
      if (!n.inputs.length && !(n.reinputs || []).length) out.push({ id: n.id, msg: '입력이 없습니다' });
      if (!n.outputs.length) out.push({ id: n.id, msg: '출력이 없습니다' });
      [...n.inputs, ...(n.reinputs || []), ...n.outputs].filter(t => bareUrl(inName(t))).forEach(t => out.push({ id: n.id, msg: `입력이나 출력의 이름이 주소입니다 (${inName(t).slice(0, 40)}). 이름을 적고, 주소는 그 입출력물의 링크에 적으세요` }));
      if (ix.refs(n).some(p => reaches(ix, n.id, p))) out.push({ id: n.id, msg: '순서가 돌고 돕니다. 뒤에서 돌아와 다시 받는 것은 `## 재입력`에 적으세요' });
    });
    return out;
  }
  /* 외부 입력. 같은 작업 프로세스의 어느 출력도 아닌 입력이다. */
  const extOf = (ix, n) => { const made = ix.io(ix.processOf(n.id)).producer; return n.inputs.map(inName).filter((i, k, all) => !made[i] && all.indexOf(i) === k); };
  /* 시점 딱지가 상자 위의 x 자리를 덮는지 본다. 덮으면 화살표를 딱지까지만 긋는다. */
  const tagW = t => Math.min(TASK_W, [...t].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 10 : 6), 10));
  const tagged = (n, x0, x) => { let at = x0; return (n.when || []).slice(0, 3).some(w => { const from = at; at += tagW(w.text) + 3; return x >= from && x <= at; }); };
  const externals = (ix, proc) => [...new Set(ix.items.filter(n => !proc || ix.processOf(n.id) === proc).flatMap(n => extOf(ix, n)))].sort();

  /* 줄기의 색. 나란한 줄기를 눈으로 가르려는 것이고 뜻은 없다. 재입력은 늘 보라색이다. */
  const INKS = ['#333333', '#0b7285', '#2b8a3e', '#a61e4d', '#8a5a00', '#4c6a92'], LOOP_INK = '#7a3fb5';
  /* 칸의 경계는 바탕일 뿐이라 선보다 훨씬 옅게 긋는다. 작업 페이즈의 경계가 작업 유형의 경계보다 조금 진하다. */
  const EDGE = '#d9dce1', EDGE_IN = '#eceef1';
  /* 상자와 선의 자리. 한 곳에서 나온 선은 한 줄기로 가다가 갈라지고, 다른 곳에서 나온 선과는 같은 길을 쓰지 않는다.
     세로로 가는 길은 칸과 칸 사이에, 가로로 멀리 가는 길은 줄의 위쪽에 둔다. 선이 많으면 그 자리를 넓힌다.
     room은 고치기 전의 자리다. 있으면 넓히지 않고 그 안에서 좁혀 놓아 상자가 움직이지 않는다. */
  function place({ units, nodes, lanes, lines, cols, withData, room, tall, low, X0, loops, over }) {
    const PITCH = 10, LIFT = 8, gateways = [], data = [], flows = [], nets = new Map();
    const add = (map, key, v) => (map[key] = map[key] || []).push(v);
    units.forEach(u => {
      u.sources = [...u.preds.map(p => p.task), ...u.starts];
      const outs = [...u.succs.map(t => t.task), ...(u.end ? [u.endNode] : [])];
      if (u.sources.length > 1) { u.join = { id: 'Join_' + u.id, kind: 'gateway', lane: u.lane }; gateways.push(u.join); u.task.inId = u.join.id; }
      if (outs.length > 1) { u.split = { id: 'Split_' + u.id, kind: 'gateway', lane: u.lane }; gateways.push(u.split); u.task.outId = u.split.id; }
    });
    const links = [], link = (src, dst, pair) => { const l = { src, dst, pair, straight: dst.col === src.col + 1 && dst.rowKey === src.rowKey }; links.push(l); if (!nets.has(src)) nets.set(src, { src, links: [] }); nets.get(src).links.push(l); };
    units.forEach(u => { u.sources.forEach(src => link(src, u.task, src.unit ? [src.unit.node.id, u.node.id] : null)); if (u.end) link(u.task, u.endNode, null); });

    /* 가로 길. 줄마다 겹치지 않는 것끼리 한 길을 쓴다. */
    const rows = {}, want = (key, from, to) => { const h = { from, to }; add(rows, key, h); return h; };
    nets.forEach(net => {
      const c0 = net.src.col + 1, far = net.links.filter(l => l.dst.col !== c0).map(l => l.dst.col);
      if (far.length) net.lift = want(net.src.rowKey, Math.min(c0, ...far) - 0.5, Math.max(c0, ...far) - 0.5);
    });
    const seen = {}, turn = id => { seen[id] = (seen[id] || 0) + 1; return seen[id] - 1; };
    const backs = loops.map(([a, b]) => {
      const s = a.task, t = b.task, same = s.rowKey === t.rowKey, k = { a, b, s, t, same, i: turn('t' + t.id), j: turn('s' + s.id) };
      if (same) k.ls = k.lt = want(s.rowKey, Math.min(s.col, t.col), Math.max(s.col, t.col));
      else { k.ls = want(s.rowKey, Math.min(s.col, t.col + 0.5), Math.max(s.col, t.col + 0.5)); k.lt = want(t.rowKey, t.col, t.col + 0.5); }
      return k;
    });
    const roomNow = { lanes: lanes.map(l => l.id), cols: {}, rows: {}, over: {}, stacks: Object.fromEntries(nodes.map(n => [n.id, [n.slot, n.stack]])) };
    let y = 0;
    lanes.forEach(l => {
      /* 고치는 동안에는 비게 된 줄도 그대로 둔다. */
      if (room) while (room.rows[l.id + ':' + l.rows] !== undefined) l.rows++;
      l.y = y; l.tops = [];
      for (let i = 0; i < l.rows; i++) {
        const key = l.id + ':' + i, list = (rows[key] || []).sort((p, q) => p.from - q.from || q.to - p.to), ends = [];
        list.forEach(h => { let t = ends.findIndex(e => e < h.from); if (t < 0) t = ends.length; ends[t] = h.to; h.t = t; });
        const cap = room && room.rows[key] !== undefined ? room.rows[key] : ends.length, step = ends.length > cap ? Math.max(5, cap * LIFT) / ends.length : LIFT;
        list.forEach(h => { h.y = y + (h.t + 1) * step; });
        /* 외부 입력은 상자 위에 그린다. 고치는 동안에는 새로 생긴 것의 자리만 늘리고, 없어진 것의 자리는 그대로 둔다. */
        const head = Math.max(over[key] || 0, (room && room.over[key]) || 0);
        roomNow.rows[key] = cap; roomNow.over[key] = head; l.tops[i] = y + cap * LIFT + head;
        y += cap * LIFT + head + (l.tall ? tall : low);
      }
      l.h = y - l.y;
    });
    nodes.forEach(n => { n.top = n.lane.tops[n.stack] + 22; n.cy = n.top + TASK_H / 2; });

    /* 세로 길. 칸 사이마다 엇갈림이 적은 차례로 놓는다. L과 R은 왼쪽과 오른쪽으로 뻗는 가로선의 높이다. */
    const gaps = {}, at = (net, c) => { net.v = net.v || {}; if (!net.v[c]) { net.v[c] = { L: [], R: [] }; add(gaps, c, net.v[c]); } return net.v[c]; };
    nets.forEach(net => {
      const c0 = net.src.col + 1, side = (v, c, other) => v[other > c ? 'R' : 'L'].push(net.lift.y);
      if (net.lift || net.links.some(l => !l.straight)) at(net, c0).L.push(net.src.cy);
      net.links.forEach(l => { if (!l.straight || net.v) at(net, l.dst.col).R.push(l.dst.cy); });
      if (net.lift) Object.keys(net.v).map(Number).forEach(c => { if (net.lift.from < c - 0.5) side(net.v[c], c, -1); if (net.lift.to > c - 0.5) side(net.v[c], c, 1e9); });
    });
    backs.filter(k => !k.same).forEach(k => { const v = at(k, k.t.col + 1); v[k.s.col > k.t.col ? 'R' : 'L'].push(k.ls.y); v.L.push(k.lt.y); });
    const colX = [], near = new Map();
    nets.forEach((net, src) => { net.key = [...src.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7); Object.values(net.v || {}).forEach(v => { v.of = net; }); near.set(net, new Set()); });
    let x = X0;
    for (let c = 0; c <= cols.length; c++) {
      const list = gaps[c] || [];
      list.forEach(v => { const all = [...v.L, ...v.R]; v.lo = Math.min(...all) - 12; v.hi = Math.max(...all) + 12; });
      const hits = (ys, v) => ys.filter(h => h > v.lo && h < v.hi).length, cost = (p, q) => hits(p.R, q) + hits(q.L, p);
      const order = list.slice().sort((p, q) => p.lo - q.lo || p.hi - q.hi);
      for (let pass = 0, moved = true; moved && pass < 6; pass++) {
        moved = false;
        list.forEach(v => {
          const from = order.indexOf(v); order.splice(from, 1);
          let now = order.reduce((s, q) => s + cost(v, q), 0), best = now, to = 0; const costs = [now];
          order.forEach((q, i) => { now += cost(q, v) - cost(v, q); costs.push(now); if (now < best) { best = now; to = i + 1; } });
          if (costs[from] <= best) to = from; else moved = true;
          order.splice(to, 0, v);
        });
      }
      order.forEach((v, i) => { v.t = Math.max(-1, ...order.slice(0, i).filter(q => q.lo < v.hi && v.lo < q.hi).map(q => q.t)) + 1; });
      list.forEach(v => list.forEach(q => { if (v !== q && v.of && q.of && Math.abs(v.t - q.t) < 3 && v.lo < q.hi && q.lo < v.hi) near.get(v.of).add(q.of); }));
      const n = Math.max(0, ...list.map(v => v.t + 1)), raw = cols[c] === undefined ? 'end' : cols[c], cap = room && room.cols[raw] !== undefined ? room.cols[raw] : n;
      roomNow.cols[raw] = cap;
      const wide = cap ? 14 + (cap - 1) * PITCH : 0, step = n > cap ? wide / n : PITCH;
      list.forEach(v => { v.x = x + (n > cap ? 0 : 4) + v.t * step; });
      x += wide; colX[c] = x; x += COL_W;
    }
    x = colX[cols.length];
    /* 색은 나온 곳의 이름으로 정하고, 가까이 나란한 줄기와 겹칠 때만 다른 색으로 바꾼다. */
    nets.forEach(net => {
      const used = [...near.get(net)].map(q => q.ink).filter(Boolean), count = c => used.filter(u => u === c).length;
      net.ink = net.v ? INKS.map((c, i) => INKS[(net.key + i) % INKS.length]).reduce((a, c) => (count(c) < count(a) ? c : a)) : INKS[0];
    });

    nodes.forEach(n => {
      const x0 = colX[n.col];
      n.box = n.kind === 'task' || n.kind === 'sub' ? [x0 + TASK_X, n.top, TASK_W, TASK_H] : [x0 + TASK_X + (TASK_W - EV) / 2, n.cy - EV / 2, EV, EV];
      n.outX = n.box[0] + n.box[2];
    });
    lines.forEach(l => { l.x = colX[cols.indexOf(l.rawCol)] + COL_W / 2; l.y = 0; l.h = Math.max(y, tall); Object.assign(l, whenColor(l.name)); });
    const flow = f => flows.push(Object.assign({ id: 'Flow_' + flows.length, pair: null }, f));
    units.forEach(u => {
      const n = u.task, x0 = colX[n.col];
      if (u.join) { u.join.box = [x0 + 10, n.cy - GW / 2, GW, GW]; flow({ s: u.join.id, t: n.id, net: u.join.id, points: [[x0 + 10 + GW, n.cy], [n.box[0], n.cy]] }); }
      if (u.split) { u.split.box = [x0 + 270, n.cy - GW / 2, GW, GW]; flow({ s: n.id, t: u.split.id, net: 'to' + u.split.id, points: [[n.outX, n.cy], [x0 + 270, n.cy]] }); n.outX = x0 + 270 + GW; }
      if (roomNow.over[n.rowKey]) (u.ext || []).forEach((name, i, all) => {
        const x = n.box[0] + 10 + i * (all.length > 3 ? DATA_W + 30 : 94), foot = tagged(u.node, n.box[0], x + DATA_W / 2) ? n.box[1] - 17 : n.box[1];
        data.push({ id: `Ext_${u.id}_${i}`, name, task: n, n: u.node.inputs.map(inName).indexOf(name), ext: true, foot, box: [x, n.box[1] - 38 - DATA_H, DATA_W, DATA_H] });
      });
      if (withData && !u.group) (u.node.outputs || []).forEach((name, i, all) => {
        data.push({ id: `Data_${u.id}_${i}`, name: inName(name), task: n, n: i, box: [n.box[0] + 10 + i * (all.length > 3 ? DATA_W + 30 : 94), n.box[1] + TASK_H + 20, DATA_W, DATA_H] });
      });
    });
    /* 들어가는 자리. 여럿이 들어가면 높이를 나누어 서로 겹치지 않게 한다. 바로 왼쪽에서 곧게 오는 선이 가운데다. */
    const taken = new Set([...nets.keys()].map(n => n.col + '|' + n.rowKey)), into = new Map();
    links.forEach(l => { if (!into.has(l.dst)) into.set(l.dst, []); into.get(l.dst).push(l); });
    into.forEach((list, dst) => {
      const net = l => nets.get(l.src), xOf = l => net(l).v[dst.col].x, from = l => (dst.col === l.src.col + 1 && !(net(l).lift && dst.col !== l.src.col + 1) ? l.src.cy : net(l).lift.y);
      const bent = list.filter(l => !l.straight), up = bent.filter(l => from(l) <= dst.cy).sort((a, b) => xOf(b) - xOf(a)), down = bent.filter(l => from(l) > dst.cy).sort((a, b) => xOf(a) - xOf(b));
      const mid = taken.has((dst.col - 1) + '|' + dst.rowKey), gate = dst.inId !== dst.id, max = gate ? 17 : 14, set = (l, dy) => {
        l.y = dst.cy + dy;
        l.x = gate ? colX[dst.col] + 10 + Math.abs(dy) : dst.kind === 'end' ? dst.box[0] + EV / 2 - Math.sqrt(EV * EV / 4 - dy * dy) : dst.box[0];
      };
      list.filter(l => l.straight).forEach(l => set(l, 0));
      if (mid) { const p = Math.min(gate ? 8 : 14, max / Math.max(up.length, down.length, 1)); up.forEach((l, i) => set(l, (i - up.length) * p)); down.forEach((l, i) => set(l, (i + 1) * p)); }
      else { const all = [...up, ...down], p = Math.min(8, 2 * max / Math.max(1, all.length - 1)); all.forEach((l, i) => set(l, (i - (all.length - 1) / 2) * p)); }
    });
    links.forEach(l => {
      const net = nets.get(l.src), c0 = l.src.col + 1, o = [l.src.outX, l.src.cy], e = [l.x, l.y];
      let points = [o, e];
      if (!l.straight) {
        const v0 = net.v[c0].x;
        points = l.dst.col === c0 ? [o, [v0, o[1]], [v0, e[1]], e] : [o, [v0, o[1]], [v0, net.lift.y], [net.v[l.dst.col].x, net.lift.y], [net.v[l.dst.col].x, e[1]], e];
      }
      flow({ s: l.src.outId, t: l.dst.inId, net: l.src.outId, points, pair: l.pair, ink: net.ink });
    });
    /* 재입력은 뒤에서 앞으로 돌아오는 선이다. 제 줄의 위로 올라가, 받는 쪽 상자의 바로 오른쪽에서 줄을 옮기고, 받는 쪽 상자의 위로 들어간다. */
    backs.forEach(k => {
      const sx = k.s.box[0] + TASK_W / 2 + 20 - k.j * Math.min(9, 100 / seen['s' + k.s.id]), tx = k.t.box[0] + TASK_W - 8 - k.i * Math.min(9, 60 / seen['t' + k.t.id]), vx = k.same ? 0 : k.v[k.t.col + 1].x;
      const points = k.same ? [[sx, k.s.top], [sx, k.ls.y], [tx, k.lt.y], [tx, k.t.top]] : [[sx, k.s.top], [sx, k.ls.y], [vx, k.ls.y], [vx, k.lt.y], [tx, k.lt.y], [tx, k.t.top]];
      flow({ s: k.s.id, t: k.t.id, net: `${k.s.id}>${k.t.id}`, points, pair: [k.a.node.id, k.b.node.id], loop: true, first: k.i === 0, ink: LOOP_INK });
    });
    trace(flows);
    return { gateways, data, flows, size: { box: [x, Math.max(y, tall)], room: roomNow } };
  }

  /* 선의 모양. 한 줄기에서 갈라지는 곳에는 점을 찍고, 상관없는 선과 엇갈리는 곳은 넘어가게 그린다. */
  function trace(flows) {
    const R = 4, vert = [], nets = {};
    flows.forEach(f => {
      f.points = f.points.filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
      f.points.slice(1).forEach((q, i) => {
        const p = f.points[i], g = { net: f.net, p, q };
        (nets[f.net] = nets[f.net] || []).push(g);
        if (p[0] === q[0]) vert.push({ net: f.net, x: p[0], lo: Math.min(p[1], q[1]), hi: Math.max(p[1], q[1]) });
      });
    });
    vert.sort((a, b) => a.x - b.x);
    flows.forEach(f => {
      const P = f.points, last = P.length - 1, d = [], n = v => Math.round(v * 100) / 100;
      f.dots = P.slice(1, last).filter(([x, y]) => {
        const dirs = new Set();
        nets[f.net].forEach(({ p, q }) => {
          if (p[1] === q[1] && p[1] === y) { const lo = Math.min(p[0], q[0]), hi = Math.max(p[0], q[0]); if (x >= lo && x <= hi) { if (x > lo) dirs.add('l'); if (x < hi) dirs.add('r'); } }
          if (p[0] === q[0] && p[0] === x) { const lo = Math.min(p[1], q[1]), hi = Math.max(p[1], q[1]); if (y >= lo && y <= hi) { if (y > lo) dirs.add('u'); if (y < hi) dirs.add('d'); } }
        });
        return dirs.size > 2;
      });
      f.dots.forEach(([x, y]) => d.push(`M${n(x - 2)},${n(y)} a2,2 0 1,0 4,0 a2,2 0 1,0 -4,0 M${n(x - 3.5)},${n(y)} a3.5,3.5 0 1,0 7,0 a3.5,3.5 0 1,0 -7,0`));
      d.push(`M${n(P[0][0])},${n(P[0][1])}`);
      f.hops = 0;
      for (let i = 1; i <= last; i++) {
        const p = P[i - 1], q = P[i], len = Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]), s = [Math.sign(q[0] - p[0]), Math.sign(q[1] - p[1])];
        if (s[1] === 0) {
          const lo = Math.min(p[0], q[0]), hi = Math.max(p[0], q[0]), xs = [...new Set(vert.filter(v => v.net !== f.net && v.x > lo && v.x < hi && v.lo < p[1] && v.hi > p[1]).map(v => v.x))];
          if (s[0] < 0) xs.reverse();
          f.hops += xs.length;
          xs.forEach((x, k) => {
            const r = Math.min(R, x - lo, hi - x, ...(k ? [Math.abs(x - xs[k - 1]) / 2] : []), ...(k < xs.length - 1 ? [Math.abs(xs[k + 1] - x) / 2] : []));
            d.push(`L${n(x - s[0] * r)},${n(p[1])} A${n(r)},${n(r)} 0 0 ${s[0] > 0 ? 1 : 0} ${n(x + s[0] * r)},${n(p[1])}`);
          });
        }
        d.push(`L${n(q[0])},${n(q[1])}`);
      }
      f.d = d.join(' ');
    });
  }

  /* 그림의 자리. expanded가 없으면 모두 펼친다. keep이 있으면 그 작업 항목만 남긴다. */
  function graph(ix, proc, opt = {}) {
    const open = id => !opt.expanded || opt.expanded.has(id), keep = opt.keep || null, withData = opt.data !== false;
    /* 산출물을 그리는 줄만 높게 잡는다. */
    const ROW = withData ? 206 : 124, ROW_S = 124, X0 = HEAD_W * 3;
    const mine = ix.fixed.filter(n => ix.processOf(n.id) === proc.id), rank = {};
    /* 기준점은 `○○까지`인 것을 모두 왼쪽에, `○○부터`인 것을 모두 오른쪽에 두고 그 사이에 세로줄로 긋는다. 순서와 어긋나는 기준점은 긋지 않는다. */
    const marks = {}, bad = new Set(), withMarks = opt.marks !== false;
    if (withMarks) mine.forEach(n => marksOf(n).forEach(m => { const k = marks[m.name] = marks[m.name] || { name: m.name, until: [], from: [] }; (m.from ? k.from : k.until).push(n); }));
    Object.values(marks).forEach(k => { if (k.from.some(a => k.until.some(b => a === b || reaches(ix, a.id, b.id)))) bad.add(k.name); });
    const mrank = {};
    const rkMark = (k, seen) => {
      if (mrank[k.name] !== undefined) return mrank[k.name];
      if (seen.has('|' + k.name)) return 0;
      seen.add('|' + k.name);
      return mrank[k.name] = Math.max(-1, ...k.until.map(n => rk(n, seen))) + 1;
    };
    const rk = (n, seen) => {
      if (rank[n.id] !== undefined) return rank[n.id];
      if (seen.has(n.id)) return 0;
      seen.add(n.id);
      /* `까지`인 것이 하나도 없는 기준점은 아무것도 밀지 않는다. */
      const after = withMarks ? marksOf(n).filter(m => m.from && !bad.has(m.name) && marks[m.name].until.length).map(m => rkMark(marks[m.name], seen) + 1) : [];
      return rank[n.id] = Math.max(-1, ...after, ...ix.refs(n).filter(p => ix.byId[p].kind === 'item').map(p => rk(ix.byId[p], seen))) + 1;
    };
    /* 고치는 동안에는 있던 칸을 붙잡는다. 붙잡은 것은 순서가 바뀌어도 제자리에 있고, 새것만 순서대로 놓인다. */
    if (opt.hold) mine.forEach(n => { if (opt.hold[n.id] !== undefined) rank[n.id] = opt.hold[n.id]; });
    mine.forEach(n => rk(n, new Set()));

    const used = new Set(), elements = {};
    const seg = id => id.split('/').pop();
    const key = n => ix.ancestors(n.id).filter(a => ['phase', 'type', 'item'].includes(ix.byId[a].kind)).map(seg).join('_');
    const mkid = (prefix, n) => {
      const base = prefix + '_' + key(n).replace(/[^\p{L}\p{N}_]/gu, '_');
      let id = base;
      for (let i = 2; used.has(id); i++) id = base + '_' + i;
      used.add(id); elements[id] = n.id;
      return id;
    };

    let lanes = [];
    const units = [], rep = {};
    const addUnit = (node, members, lane) => {
      const ms = keep ? members.filter(m => keep.has(m.id)) : members;
      if (!ms.length) return;
      const group = node.kind !== 'item';
      const u = { node, lane, group, id: mkid(group ? 'Sub' : 'Task', node), rank: Math.min(...ms.map(m => rank[m.id])),
        events: [...new Set(ms.flatMap(ix.texts))], end: !group && !(ix.succs[node.id] || []).length, count: members.length, preds: [], succs: [] };
      units.push(u);
      ms.forEach(m => { rep[m.id] = u; });
    };
    proc.children.forEach(ph => {
      if (!open(ph.id) || !ph.children.length) {
        const lane = { phase: ph, type: null }; lanes.push(lane);
        return addUnit(ph, mine.filter(n => ix.phaseOf(n.id) === ph.id), lane);
      }
      ph.children.forEach(ty => {
        const lane = { phase: ph, type: ty }; lanes.push(lane);
        if (!open(ty.id)) addUnit(ty, ty.children, lane); else ty.children.forEach(it => addUnit(it, [it], lane));
      });
    });
    if (keep) lanes = lanes.filter(l => units.some(u => u.lane === l));
    lanes.forEach(l => { l.id = mkid('Lane', l.type || l.phase); l.phaseId = l.type ? null : l.id; });
    /* 고치는 동안에는 칸의 차례도 그대로 둔다. 새 칸은 바로 앞에 있던 칸 뒤에 놓는다. */
    if (opt.room) {
      const was = l => opt.room.lanes.indexOf(l.id), top = new Map();
      let ph = -1, ty = -1;
      lanes.forEach(l => { if (!top.has(l.phase)) { const at = lanes.filter(x => x.phase === l.phase).map(was).filter(i => i >= 0); ph = at.length ? Math.min(...at) : ph + 0.001; ty = -1; top.set(l.phase, ph); } ty = was(l) < 0 ? ty + 0.001 : was(l); l.key = [top.get(l.phase), ty]; });
      lanes.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
    }
    const phases = [];
    lanes.forEach(l => {
      let p = phases.find(x => x.phase === l.phase);
      if (!p) { p = { phase: l.phase, lanes: [], id: l.type ? mkid('Lane', l.phase) : l.id }; phases.push(p); }
      p.lanes.push(l);
    });

    const pairs = new Set();
    mine.forEach(n => ix.refs(n).forEach(p => {
      const a = rep[p], b = rep[n.id];
      if (!a || !b || a === b || pairs.has(a.id + '>' + b.id)) return;
      pairs.add(a.id + '>' + b.id); b.preds.push(a); a.succs.push(b);
    }));

    /* 순서를 적은 작업 프로세스는 같은 칸에서도 그 차례로 쌓는다. */
    const seq = {}, listed = ix.all.some(n => (n.order || []).length && (n === proc || ix.processOf(n.id) === proc.id));
    if (listed) { let k = 0; (function walk(n) { seq[n.id] = k++; n.children.forEach(walk); })(proc); }
    units.sort((a, b) => a.rank - b.rank || (listed ? seq[a.node.id] - seq[b.node.id] : a.node.id < b.node.id ? -1 : 1));
    const nodes = [];
    units.forEach(u => {
      u.starts = u.preds.length ? [] : [{ id: `Start_${u.id}_0`, kind: 'start', name: '', lane: u.lane, rawCol: u.rank }];
      u.task = { id: u.id, kind: u.group ? 'sub' : 'task', name: u.node.ko, when: u.events, unit: u, lane: u.lane, rawCol: u.rank + 1 };
      nodes.push(...u.starts, u.task);
      if (u.end) { u.endNode = { id: `End_${u.id}`, kind: 'end', name: '', lane: u.lane, rawCol: u.rank + 2 }; nodes.push(u.endNode); }
    });
    /* 세로줄은 제 칸을 하나 차지한다. 접힌 묶음이 양쪽에 걸치면 그 그림에서는 긋지 않는다. */
    const lines = [];
    Object.values(marks).forEach((k, at0) => {
      if (bad.has(k.name)) return;
      const at = (k.until.length ? rkMark(k, new Set()) + 1.5 : Math.min(...k.from.map(n => rank[n.id] + (ix.refs(n).length ? 0.5 : -0.5)))) + at0 * 0.001, left = new Set(k.until.map(n => rep[n.id]).filter(Boolean)), right = new Set(k.from.map(n => rep[n.id]).filter(Boolean));
      if (!left.size && !right.size) return;
      if ([...left].some(u => right.has(u) || u.rank + (u.end ? 2 : 1) > at) || [...right].some(u => u.rank + (u.preds.length ? 1 : 0) < at)) return;
      lines.push({ id: 'Mark_' + lines.length, name: k.name, rawCol: at });
    });
    /* 붙잡는 동안에는 있던 칸도 그대로 둔다. 비게 된 칸을 당기면 뒤의 것이 모두 움직인다. */
    const cols = [...new Set([...(opt.cols || []), ...nodes.map(n => n.rawCol), ...lines.map(l => l.rawCol)])].sort((a, b) => a - b), stacks = new Map();
    lanes.forEach(l => { l.rows = 1; });
    nodes.forEach(n => {
      n.col = cols.indexOf(n.rawCol);
      n.slot = n.lane.id + ':' + n.col;
      if (!stacks.has(n.slot)) stacks.set(n.slot, new Set());
      const was = opt.room && opt.room.stacks[n.id];
      n.stack = was && was[0] === n.slot ? was[1] : -1;
      if (n.stack >= 0) stacks.get(n.slot).add(n.stack);
    });
    /* 고치는 동안에 새로 생긴 시작과 끝은 빈 줄이 있을 때만 그린다. 줄을 늘리면 그 아래가 모두 밀린다. 자동 정렬하면 그린다. */
    if (opt.room) nodes.slice().forEach(n => {
      if (n.stack >= 0 || (n.kind !== 'start' && n.kind !== 'end')) return;
      let at = 0; while (stacks.get(n.slot).has(at)) at++;
      if (at === 0 || opt.room.rows[n.lane.id + ':' + at] !== undefined || opt.room.rows[n.lane.id + ':0'] === undefined) return;
      const u = units.find(x => x.starts.includes(n) || x.endNode === n);
      if (n.kind === 'start') u.starts = u.starts.filter(x => x !== n); else { u.end = false; u.endNode = null; }
      nodes.splice(nodes.indexOf(n), 1);
    });
    /* 고치는 동안에는 있던 줄에 그대로 두고, 새것만 빈 줄에 놓는다. */
    nodes.forEach(n => {
      const used = stacks.get(n.slot);
      if (n.stack < 0) { n.stack = 0; while (used.has(n.stack)) n.stack++; used.add(n.stack); }
      n.lane.rows = Math.max(n.lane.rows, n.stack + 1);
    });
    nodes.forEach(n => { if (withData && n.kind === 'task' && (n.unit.node.outputs || []).length) n.lane.tall = true; n.rowKey = n.lane.id + ':' + n.stack; n.inId = n.outId = n.id; });
    const over = {};
    if (withData) units.filter(u => !u.group).forEach(u => { u.ext = extOf(ix, u.node); if (u.ext.length) over[u.task.rowKey] = Math.max(over[u.task.rowKey] || 0, 62 + DATA_H - 22 + 14 * Math.min(3, Math.max(...u.ext.map(t => wrap(t, 7).length)) - 1)); });
    const { gateways, data, flows, size } = place({ units, nodes, lanes, lines, cols, withData, room: opt.room || null, tall: ROW, low: ROW_S, X0, over,
      loops: mine.flatMap(n => ix.loops(n).map(p => [rep[p], rep[n.id]])).filter(([a, b], i, all) => a && b && a !== b && all.findIndex(x => x[0] === a && x[1] === b) === i) });
    return { name: seg(proc.id), title: proc.ko, nodes, gateways, flows, data, lanes, phases, elements, withData, marks: lines, clash: [...bad], ranks: rank, cols,
      size: size.box, room: size.room };
  }

  /* BPMN 2.0 */
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function toBpmn(g) {
    const id = g.name.replace(/[^\p{L}\p{N}_]/gu, '_'), q = s => `"${esc(s)}"`;
    const out = ['<?xml version="1.0" encoding="UTF-8"?>',
      '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" ' +
      'xmlns:bioc="http://bpmn.io/schema/bpmn/biocolor/1.0" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" ' +
      `id="Definitions_${id}" targetNamespace="https://github.com/urmsori/fsw_work_process">`,
      `  <bpmn:collaboration id="Collaboration_${id}">`,
      `    <bpmn:participant id="Participant_${id}" name=${q(g.title)} processRef="Process_${id}" />`,
      '  </bpmn:collaboration>',
      `  <bpmn:process id="Process_${id}" name=${q(g.title)} isExecutable="false">`];
    const outer = g.data.filter(d => d.ext);
    if (outer.length) out.push(`    <bpmn:ioSpecification id="Process_${id}_Io">`, ...outer.map(d => `      <bpmn:dataInput id="${d.id}" name=${q(d.name)} />`),
      '      <bpmn:inputSet>', ...outer.map(d => `        <bpmn:dataInputRefs>${d.id}</bpmn:dataInputRefs>`), '      </bpmn:inputSet>', '      <bpmn:outputSet />', '    </bpmn:ioSpecification>');
    const members = lane => [...g.nodes, ...g.gateways].filter(n => n.lane === lane).map(n => `            <bpmn:flowNodeRef>${n.id}</bpmn:flowNodeRef>`);
    if (g.phases.length) {
      out.push(`    <bpmn:laneSet id="LaneSet_${id}">`);
      g.phases.forEach(p => {
        out.push(`      <bpmn:lane id="${p.id}" name=${q(p.phase.ko)}>`);
        if (p.lanes[0].type) {
          out.push(`        <bpmn:childLaneSet id="LaneSet_${p.id}">`);
          p.lanes.forEach(l => out.push(`          <bpmn:lane id="${l.id}" name=${q(l.type.ko)}>`, ...members(l), '          </bpmn:lane>'));
          out.push('        </bpmn:childLaneSet>');
        } else out.push(...members(p.lanes[0]));
        out.push('      </bpmn:lane>');
      });
      out.push('    </bpmn:laneSet>');
    }
    const incoming = {}, outgoing = {};
    g.flows.forEach(f => { (outgoing[f.s] = outgoing[f.s] || []).push(f.id); (incoming[f.t] = incoming[f.t] || []).push(f.id); });
    const io = n => [...(incoming[n] || []).map(f => `      <bpmn:incoming>${f}</bpmn:incoming>`), ...(outgoing[n] || []).map(f => `      <bpmn:outgoing>${f}</bpmn:outgoing>`)];
    g.data.filter(d => !d.ext).forEach(d => out.push(`    <bpmn:dataObject id="${d.id}_Object" name=${q(d.name)} />`,
      `    <bpmn:dataObjectReference id="${d.id}" name=${q(d.name)} dataObjectRef="${d.id}_Object" />`));
    g.nodes.forEach(n => {
      if (n.kind === 'start') return out.push(`    <bpmn:startEvent id="${n.id}" name=${q(n.name)}>`, ...io(n.id), '    </bpmn:startEvent>');
      if (n.kind === 'end') return out.push(`    <bpmn:endEvent id="${n.id}">`, ...io(n.id), '    </bpmn:endEvent>');
      const doc = n.unit.node;
      if (n.kind === 'sub') return out.push(`    <bpmn:subProcess id="${n.id}" name=${q(n.name)}>`,
        `      <bpmn:documentation>${esc(doc.desc || '')}</bpmn:documentation>`, ...io(n.id), '    </bpmn:subProcess>');
      const bare = t => withLink(t, ''), ins = (doc.inputs || []).map(bare), outs = (doc.outputs || []).map(bare), steps = (doc.steps || []).map((v, i) => `\n${i + 1}. ${v}`).join('');
      out.push(`    <bpmn:task id="${n.id}" name=${q(n.name)}>`,
        `      <bpmn:documentation>${esc(`${doc.desc || ''}${(doc.when || []).length ? '\n시점: ' + doc.when.map(w => w.text).join(', ') : ''}\n입력: ${ins.join(', ')}${(doc.reinputs || []).length ? '\n재입력: ' + doc.reinputs.map(bare).join(', ') : ''}\n출력: ${outs.join(', ')}${steps}`)}</bpmn:documentation>`, ...io(n.id),
        `      <bpmn:ioSpecification id="${n.id}_Io">`,
        ...ins.map((v, i) => `        <bpmn:dataInput id="${n.id}_In_${i}" name=${q(v)} />`),
        ...outs.map((v, i) => `        <bpmn:dataOutput id="${n.id}_Out_${i}" name=${q(v)} />`),
        '        <bpmn:inputSet>', ...ins.map((_, i) => `          <bpmn:dataInputRefs>${n.id}_In_${i}</bpmn:dataInputRefs>`), '        </bpmn:inputSet>',
        '        <bpmn:outputSet>', ...outs.map((_, i) => `          <bpmn:dataOutputRefs>${n.id}_Out_${i}</bpmn:dataOutputRefs>`), '        </bpmn:outputSet>',
        '      </bpmn:ioSpecification>');
      g.data.filter(d => d.task === n && d.ext).forEach(d => out.push(`      <bpmn:dataInputAssociation id="${d.id}_Association">`,
        `        <bpmn:sourceRef>${d.id}</bpmn:sourceRef>`, `        <bpmn:targetRef>${n.id}_In_${d.n}</bpmn:targetRef>`, '      </bpmn:dataInputAssociation>'));
      g.data.filter(d => d.task === n && !d.ext).forEach(d => out.push(`      <bpmn:dataOutputAssociation id="${d.id}_Association">`,
        `        <bpmn:sourceRef>${n.id}_Out_${d.n}</bpmn:sourceRef>`, `        <bpmn:targetRef>${d.id}</bpmn:targetRef>`, '      </bpmn:dataOutputAssociation>'));
      out.push('    </bpmn:task>');
    });
    g.gateways.forEach(w => out.push(`    <bpmn:parallelGateway id="${w.id}">`, ...io(w.id), '    </bpmn:parallelGateway>'));
    g.flows.forEach(f => out.push(`    <bpmn:sequenceFlow id="${f.id}"${f.loop ? ' name="재입력"' : ''} sourceRef="${f.s}" targetRef="${f.t}" />`));
    out.push('  </bpmn:process>');

    const shape = (el, [x, y, w, h], extra = '') => [`      <bpmndi:BPMNShape id="${el}_di" bpmnElement="${el}"${extra}>`,
      `        <dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}" />`, '      </bpmndi:BPMNShape>'];
    const edge = (el, points, ink) => [`      <bpmndi:BPMNEdge id="${el}_di" bpmnElement="${el}"${ink && ink !== INKS[0] ? ` bioc:stroke="${ink}"` : ''}>`,
      ...points.map(([x, y]) => `        <di:waypoint x="${x}" y="${y}" />`), '      </bpmndi:BPMNEdge>'];
    const [width, height] = g.size, flat = ' isHorizontal="true"';
    out.push(`  <bpmndi:BPMNDiagram id="Diagram_${id}">`, `    <bpmndi:BPMNPlane id="Plane_${id}" bpmnElement="Collaboration_${id}">`,
      ...shape(`Participant_${id}`, [0, 0, width, height], flat + ` bioc:stroke="${EDGE}"`));
    g.phases.forEach(p => {
      out.push(...shape(p.id, [HEAD_W, p.lanes[0].y, width - HEAD_W, p.lanes.reduce((a, l) => a + l.h, 0)], flat + ` bioc:stroke="${EDGE}"`));
      if (p.lanes[0].type) p.lanes.forEach((l, i, all) => out.push(...shape(l.id, [HEAD_W * 2, l.y + (i ? 0 : 1), width - HEAD_W * 2 - 1, l.h - (i ? 0 : 1) - (i < all.length - 1 ? 0 : 1)], flat + ` bioc:stroke="${EDGE_IN}"`)));
    });
    g.nodes.forEach(n => out.push(...shape(n.id, n.box, n.kind === 'sub' ? ' isExpanded="false"' : '')));
    g.gateways.forEach(w => out.push(...shape(w.id, w.box)));
    g.data.forEach(d => {
      const [x, y, w, h] = d.box;
      if (d.ext) {
        const tall = wrap(d.name, 7).length * 14, at = shape(d.id, d.box), mid = x + w / 2;
        at.splice(2, 0, '        <bpmndi:BPMNLabel>', `          <dc:Bounds x="${mid - 45}" y="${y - tall - 5}" width="90" height="${tall}" />`, '        </bpmndi:BPMNLabel>');
        return out.push(...at, ...edge(`${d.id}_Association`, [[mid, y + h], [mid, d.foot]]));
      }
      return out.push(...shape(d.id, d.box), ...edge(`${d.id}_Association`, [[x + w / 2, d.task.box[1] + TASK_H], [x + w / 2, y]]));
    });
    g.flows.forEach(f => out.push(...edge(f.id, f.points, f.ink)));
    out.push('    </bpmndi:BPMNPlane>', '  </bpmndi:BPMNDiagram>', '</bpmn:definitions>', '');
    return out.join('\n');
  }

  /* GitHub에서 바로 보이는 그림 */
  function wrap(text, limit) {
    const lines = [];
    let line = '';
    text.split(' ').forEach(word => {
      if (line && line.length + 1 + word.length > limit) { lines.push(line); line = word; } else line = (line + ' ' + word).trim();
    });
    return line ? [...lines, line] : lines;
  }
  function toSvg(g) {
    const [width, height] = g.size, mark = c => (!c || c.startsWith('#333') ? 'arrow' : 'arrow' + c.slice(1));
    const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="sans-serif" font-size="12">`,
      `<defs>${['#333', ...INKS.slice(1), LOOP_INK].map(c => `<marker id="${mark(c)}" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L10,4 L0,8 z" fill="${c}"/></marker>`).join('')}</defs>`,
      `<rect width="${width}" height="${height}" fill="#fff"/>`];
    const label = (x, y, lines, size = 12) => {
      const first = y - (lines.length - 1) * (size + 2) / 2;
      lines.forEach((line, n) => out.push(`<text x="${x}" y="${first + n * (size + 2)}" text-anchor="middle" dominant-baseline="middle" font-size="${size}">${esc(line)}</text>`));
    };
    const header = (x, y, h, text) => out.push(`<text transform="translate(${x + HEAD_W / 2},${y + h / 2}) rotate(-90)" text-anchor="middle" dominant-baseline="middle" font-size="15">${esc(text)}</text>`);
    const frame = (x, y, w, h, c = EDGE) => out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${c}"/>`);
    frame(0, 0, width, height); header(0, 0, height, g.title);
    (g.marks || []).forEach(m => {
      const w = [...m.name].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 13 : 8), 16);
      out.push(`<line x1="${m.x}" y1="${m.y}" x2="${m.x}" y2="${m.y + m.h}" stroke="${m.line}" stroke-width="2" stroke-dasharray="8 5"/>`,
        `<rect x="${m.x - w / 2}" y="${m.y + 4}" width="${w}" height="20" rx="10" fill="${m.bg}" stroke="${m.line}"/>`, `<text x="${m.x}" y="${m.y + 15}" text-anchor="middle" dominant-baseline="middle" font-size="12" font-weight="bold" fill="${m.ink}">${esc(m.name)}</text>`);
    });
    g.phases.forEach(p => {
      const y = p.lanes[0].y, h = p.lanes.reduce((a, l) => a + l.h, 0);
      header(HEAD_W, y, h, p.phase.ko);
      if (p.lanes[0].type) p.lanes.forEach(l => { frame(HEAD_W * 2, l.y, width - HEAD_W * 2, l.h, EDGE_IN); header(HEAD_W * 2, l.y, l.h, l.type.ko); });
      frame(HEAD_W, y, width - HEAD_W, h);
    });
    g.flows.forEach(f => out.push(`<path d="${f.d}" fill="none" stroke="${f.ink || '#333'}"${f.loop ? ' stroke-dasharray="7 4"' : ' stroke-width="1.5"'} marker-end="url(#${mark(f.ink)})"/>`));
    g.flows.filter(f => f.loop && f.first).forEach(f => { const [x, y] = f.points[f.points.length - 2], v = f.points.length > 4 ? f.points[2][0] : x; out.push(`<text x="${Math.max(x, v) + 5}" y="${y + 12}" font-size="10" fill="#7a3fb5">재입력</text>`); });
    g.data.forEach(d => {
      const [x, y, w, h] = d.box, ty = d.task.box[1] + TASK_H, lines = wrap(d.name, 7);
      if (d.ext) {
        out.push(`<line x1="${x + w / 2}" y1="${y + h}" x2="${x + w / 2}" y2="${d.foot}" stroke="#333" stroke-dasharray="3,3" marker-end="url(#arrow)"/>`,
          `<path d="M${x},${y} h${w - 10} l10,10 v${h - 10} h${-w} z" fill="#fff" stroke="#333"/>`, `<path d="M${x + 5},${y + 9} h8 v-4 l7,7 l-7,7 v-4 h-8 z" fill="#fff" stroke="#333"/>`);
        return label(x + w / 2, y - 10 - (lines.length - 1) * 6.5, lines, 11);
      }
      out.push(`<line x1="${x + w / 2}" y1="${ty}" x2="${x + w / 2}" y2="${y}" stroke="#333" stroke-dasharray="3,3" marker-end="url(#arrow)"/>`,
        `<path d="M${x},${y} h${w - 10} l10,10 v${h - 10} h${-w} z" fill="#fff" stroke="#333"/>`);
      label(x + w / 2, y + h + 10 + (lines.length - 1) * 6.5, lines, 11);
    });
    g.nodes.forEach(n => {
      const [x, y, w, h] = n.box;
      if (n.kind === 'task' || n.kind === 'sub') {
        out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="#fff" stroke="#333"/>`);
        label(x + w / 2, y + h / 2 - (n.kind === 'sub' ? 6 : 0), wrap(n.name, 11), 15);
        /* 시점은 작업 항목 위에 딱지로 적는다. */
        let tx = x;
        (n.when || []).slice(0, 3).forEach(t => {
          const tw = tagW(t), c = whenColor(t);
          out.push(`<rect x="${tx}" y="${y - 16}" width="${tw}" height="14" rx="7" fill="${c.bg}" stroke="${c.line}"/>`, `<text x="${tx + tw / 2}" y="${y - 5.5}" font-size="9.5" text-anchor="middle" fill="${c.ink}">${esc(t)}</text>`);
          tx += tw + 3;
        });
        if (n.kind === 'sub') out.push(`<path d="M${x + w / 2 - 7},${y + h - 16} h14 v14 h-14 z M${x + w / 2 - 4},${y + h - 9} h8 M${x + w / 2},${y + h - 13} v8" fill="none" stroke="#333"/>`);
      } else {
        out.push(`<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${w / 2}" fill="#fff" stroke="#333" stroke-width="${n.kind === 'end' ? 3 : 1}"/>`);
        if (n.name) { const lines = wrap(n.name, 9); label(x + w / 2, y + h + 12 + (lines.length - 1) * 6.5, lines, 11); }
      }
    });
    g.gateways.forEach(w => {
      const [x, y, s] = w.box, cx = x + s / 2, cy = y + s / 2;
      out.push(`<path d="M${cx},${y} L${x + s},${cy} L${cx},${y + s} L${x},${cy} z" fill="#fff" stroke="#333"/>`,
        `<path d="M${cx - 9},${cy} h18 M${cx},${cy - 9} v18" stroke="#333" stroke-width="2.5"/>`);
    });
    out.push('</svg>', '');
    return out.join('\n');
  }

  return { FIELDS, linesOf, lineDiff, fieldDiff, blankDoc, across, SHELF, SHELVES, HOLDS, COLS, DONE, DOING, DAY, isPlan, plainRows, getRows, setRows, timeOf, timeText, nowTime, outLinks, issueOf, setOut, planOf, firstRows, LINKS, REFER, kids, isFile, idIn, extOf, ordered, whenColor, markOf, ORDER, inName, getNotes, setNotes, toDoc, linkOf, bareUrl, withLink, fileLink, fileOfLink, TYPE_ORDER, parse, serialize, getDesc, setDesc, getList, setList, getSteps, setSteps, norm, rel, fileOf, href, fromDoc, index, reaches, issues, externals, graph, toBpmn, toSvg };
});
