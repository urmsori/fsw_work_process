/* 작업 프로세스 문서를 읽어 BPMN을 만든다. 브라우저와 node가 함께 쓴다. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.WP = api;
})(this, function () {
  const TYPE_ORDER = ['analysis', 'design', 'authoring', 'verification'];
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
  function setList(doc, title, list) {
    let s = doc.sections.find(x => x.title === title);
    if (!s) {
      /* 절은 시점, 입력, 재입력, 출력, 작업 스텝 순서로 둔다. */
      const at = doc.sections.findIndex(x => ORDER.indexOf(x.title) > ORDER.indexOf(title));
      s = { title, lines: [] };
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
  /* 도구가 읽는 제목은 ORDER의 여섯이다. 다른 제목은 설명이라 그대로 둔다. */
  const noteText = s => s.lines.map(l => l.replace(/\s+$/, '')).join('\n').replace(/^\n+|\n+$/g, '');
  const getNotes = doc => doc.sections.filter(s => !ORDER.includes(s.title)).map(s => ({ title: s.title, text: noteText(s) }));
  function setNotes(doc, notes) {
    notes = (notes || []).filter(x => x && String(x.title || '').trim() && !ORDER.includes(String(x.title).trim())).map(x => ({ title: String(x.title).trim(), text: String(x.text || '').replace(/\r/g, '').replace(/^\n+|\s+$/g, '') }));
    if (JSON.stringify(getNotes(doc)) === JSON.stringify(notes)) return;
    /* 있던 자리는 지키고, 없어진 것은 빼고, 새것은 끝에 붙인다. */
    const left = notes.slice();
    doc.sections = doc.sections.filter(sec => {
      if (ORDER.includes(sec.title)) return true;
      const i = left.findIndex(x => x.title === sec.title);
      if (i < 0) return false;
      const x = left.splice(i, 1)[0];
      if (noteText(sec) !== x.text) sec.lines = ['', ...(x.text ? [...x.text.split('\n'), ''] : [])];
      return true;
    });
    left.forEach(x => { const last = doc.sections[doc.sections.length - 1]; if (last && last.lines[last.lines.length - 1] !== '') last.lines.push(''); doc.sections.push({ title: x.title, lines: ['', ...(x.text ? [...x.text.split('\n'), ''] : [])] }); });
  }
  /* 안에 든 것의 순서를 적는 문서인가. 작업 프로세스, 작업 페이즈, 작업 유형이다. */
  const ordered = n => ['process', 'phase', 'type'].includes(n.kind);
  /* 작업 항목이나 작업 페이즈에 적힌 것을 문서로 옮긴다. 없는 절은 제목도 적지 않는다. */
  function toDoc(n, doc, lists) {
    doc.h1 = n.en; doc.ko = n.ko; setDesc(doc, n.desc);
    if (lists) {
      const opt = (title, list) => { if (list.length) setList(doc, title, list); else doc.sections = doc.sections.filter(x => x.title !== title); };
      opt('시점', (n.when || []).filter(w => w.text).map(w => w.text));
      setList(doc, '입력', n.inputs || []); opt('재입력', n.reinputs || []); setList(doc, '출력', n.outputs || []);
      if (n.kind === 'item') setSteps(doc, n.steps || []);
    }
    if (ordered(n)) setSteps(doc, n.order || [], '순서');
    /* 맨 위 README.md는 정의를 적는 곳이라 건드리지 않는다. */
    if (n.kind !== 'root') setNotes(doc, n.notes || []);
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
  const fileOf = n => (n.kind === 'item' ? n.id + '.md' : n.id + '/README.md');
  const dirOf = n => (n.kind === 'item' ? n.id.split('/').slice(0, -1).join('/') : n.id);
  const href = (n, target) => rel(dirOf(n), fileOf(target));
  function fromDoc(doc, n) {
    n.doc = doc; n.en = doc.h1; n.ko = doc.ko; n.desc = getDesc(doc); n.path = fileOf(n);
    n.name = n.id.split('/').pop();
    /* 시점은 순서와 다른 축이다. 글로만 적는다. */
    n.when = getList(doc, '시점').map(text => ({ text }));
    n.inputs = getList(doc, '입력'); n.reinputs = getList(doc, '재입력'); n.outputs = getList(doc, '출력'); n.steps = getSteps(doc); n.order = ordered(n) ? getSteps(doc, '순서') : []; n.notes = n.kind === 'root' ? [] : getNotes(doc); n.children = n.children || [];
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
  const MDLINK = /\[([^\]]*)\]\(([^)]*)\)/g, FILES = 'files/';
  const inName = text => String(text).replace(MDLINK, '$1').trim();
  const linkOf = text => (new RegExp(MDLINK.source).exec(String(text)) || [])[2] || '';
  const withLink = (text, url) => { const name = inName(text); return url ? `[${name.replace(/[\[\]]/g, '')}](${url})` : name; };
  /* 한글은 그대로 두고, 링크를 깨는 글자만 바꿔 적는다. */
  const fileLink = name => FILES + String(name).replace(/[%\s()<>[\]]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
  const fileOfLink = url => { if (!String(url).startsWith(FILES)) return ''; try { return decodeURIComponent(url.slice(FILES.length)); } catch (e) { return ''; } };
  function index(data) {
    const ix = { byId: {}, parent: {}, succs: {}, all: [], items: [], io: () => ({ producer: {}, consumers: {} }) };
    if (!data) return ix;
    (function walk(n, p) { ix.byId[n.id] = n; if (p) ix.parent[n.id] = p.id; (n.children || []).forEach(c => walk(c, n)); })(data, null);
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
    ix.phaseOf = up('phase'); ix.typeOf = up('type'); ix.processOf = up('process');
    ix.all.filter(n => n.kind === 'process').forEach(proc => {
      const linked = new Set();
      /* 작업 페이즈의 순서는 작업 페이즈에 적은 입력이 정한다. 적은 것이 없으면 그 안에서 가장 먼저 하는 작업 항목의 차례를 따른다. */
      const rank = (p, seen) => Math.max(-1, ...ix.refs(p).filter(r => !seen.includes(r)).map(r => rank(ix.byId[r], seen.concat(p.id)))) + 1;
      proc.children.forEach(p => ix.refs(p).forEach(r => { linked.add(p.id); linked.add(r); }));
      const depth = {}, deep = (n, seen) => (depth[n.id] !== undefined ? depth[n.id] : seen.includes(n.id) ? 0 : (depth[n.id] = Math.max(-1, ...ix.refs(n).map(r => deep(ix.byId[r], seen.concat(n.id)))) + 1));
      const first = p => { let m = Infinity; (function walk(n) { if (n.kind === 'item') m = Math.min(m, deep(n, [])); (n.children || []).forEach(walk); })(p); return m; };
      const key = p => [linked.has(p.id) ? 0 : 1, rank(p, []), first(p), p.id];
      proc.children.sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || (x[3] < y[3] ? -1 : 1); });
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
    ix.all.filter(n => ordered(n) && (n.order || []).length).forEach(n => { n.children = arrange(ix, n); });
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
  /* `## 순서`에 적은 차례로 놓는다. 적지 않은 것은 적은 것 뒤에 계산한 차례로 둔다.
     작업 항목은 입력이 정한 앞뒤가 먼저다. 앞에 와야 할 것이 남아 있으면 그것부터 놓는다. */
  function arrange(ix, n) {
    const list = n.order.map(x => x.toLowerCase()), at = c => { const i = list.indexOf(String(c.en).toLowerCase()); return i < 0 ? list.length : i; };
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
      (n.doc.sections || []).forEach(sec => {
        /* 다른 제목은 설명이라 보지 않는다. */
        if (!LIST.includes(sec.title) && !STEPS.includes(sec.title)) return undefined;
        if (sec.title === '순서' && !ordered(n)) return say('작업 항목에는 `## 순서`를 적지 않습니다');
        const ok = STEPS.includes(sec.title) ? l => /^\d+\.\s/.test(l) : l => l.startsWith('- ');
        const bad = sec.lines.find(l => l.trim() && !ok(l));
        if (bad !== undefined) say(`\`## ${sec.title}\`에 ${STEPS.includes(sec.title) ? '`1. `처럼 번호' : '`- `'}로 시작하지 않는 줄이 있습니다 (${bad.trim().slice(0, 20)})`);
      });
    });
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
    ix.all.forEach(n => {
      if (n.kind !== 'item') return;
      if (!n.inputs.length && !(n.reinputs || []).length) out.push({ id: n.id, msg: '입력이 없습니다' });
      if (!n.outputs.length) out.push({ id: n.id, msg: '출력이 없습니다' });
      if (ix.refs(n).some(p => reaches(ix, n.id, p))) out.push({ id: n.id, msg: '순서가 돌고 돕니다. 뒤에서 돌아와 다시 받는 것은 `## 재입력`에 적으세요' });
    });
    return out;
  }
  const externals = (ix, proc) => [...new Set(ix.items.filter(n => !proc || ix.processOf(n.id) === proc).flatMap(n => n.inputs.map(inName).filter(i => !ix.io(ix.processOf(n.id)).producer[i])))].sort();

  /* 그림의 자리. expanded가 없으면 모두 펼친다. keep이 있으면 그 작업 항목만 남긴다. */
  function graph(ix, proc, opt = {}) {
    const open = id => !opt.expanded || opt.expanded.has(id), keep = opt.keep || null, withData = opt.data !== false;
    /* 산출물을 그리는 줄만 높게 잡는다. */
    const ROW = withData ? 206 : 124, ROW_S = 124, X0 = HEAD_W * 3;
    const mine = ix.items.filter(n => ix.processOf(n.id) === proc.id), rank = {};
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
      const slot = n.lane.id + ':' + n.col;
      n.stack = stacks.get(slot) || 0;
      stacks.set(slot, n.stack + 1);
      n.lane.rows = Math.max(n.lane.rows, n.stack + 1);
    });
    let y = 0;
    nodes.forEach(n => { if (withData && n.kind === 'task' && (n.unit.node.outputs || []).length) n.lane.tall = true; });
    lanes.forEach(l => { l.row = l.tall ? ROW : ROW_S; l.y = y; l.h = l.rows * l.row; y += l.h; });
    nodes.forEach(n => {
      const x0 = X0 + n.col * COL_W, y0 = n.lane.y + n.stack * n.lane.row;
      n.cy = y0 + 22 + TASK_H / 2;
      n.box = n.kind === 'task' || n.kind === 'sub' ? [x0 + TASK_X, y0 + 22, TASK_W, TASK_H] : [x0 + TASK_X + (TASK_W - EV) / 2, n.cy - EV / 2, EV, EV];
      n.in = [n.box[0], n.cy]; n.out = [n.box[0] + n.box[2], n.cy];
      n.rowTop = y0; n.inId = n.outId = n.id;
    });

    lines.forEach(l => { l.x = X0 + cols.indexOf(l.rawCol) * COL_W + COL_W / 2; l.y = 0; l.h = Math.max(y, ROW); Object.assign(l, whenColor(l.name)); });

    const gateways = [], data = [], flows = [];
    const flow = (s, t, points, pair) => flows.push({ id: 'Flow_' + flows.length, s, t, points, pair: pair || null });
    units.forEach(u => {
      const node = u.task, x0 = X0 + node.col * COL_W;
      u.sources = [...u.preds.map(p => p.task), ...u.starts];
      if (u.sources.length > 1) {
        const g = { id: 'Join_' + u.id, kind: 'gateway', lane: u.lane, box: [x0 + 10, node.cy - GW / 2, GW, GW] };
        gateways.push(g);
        flow(g.id, node.id, [[x0 + 10 + GW, node.cy], node.in]);
        node.in = [x0 + 10, node.cy]; node.inId = g.id;
      }
      if (u.succs.length + (u.end ? 1 : 0) > 1) {
        const g = { id: 'Split_' + u.id, kind: 'gateway', lane: u.lane, box: [x0 + 270, node.cy - GW / 2, GW, GW] };
        gateways.push(g);
        flow(node.id, g.id, [node.out, [x0 + 270, node.cy]]);
        node.out = [x0 + 270 + GW, node.cy]; node.outId = g.id;
      }
      if (withData && !u.group) (u.node.outputs || []).forEach((name, n) => {
        data.push({ id: `Data_${u.id}_${n}`, name: inName(name), task: node, n, box: [node.box[0] + 10 + n * (DATA_W + 30), node.box[1] + TASK_H + 20, DATA_W, DATA_H] });
      });
    });
    const route = (src, dst) => {
      const [sx, sy] = src.out, [tx, ty] = dst.in, step = dst.col - src.col, mid = X0 + dst.col * COL_W - 5;
      if (sy === ty && step === 1) return [[sx, sy], [tx, ty]];
      if (step === 1) return [[sx, sy], [mid, sy], [mid, ty], [tx, ty]];
      const lift = src.rowTop + 8, near = sx + 12;
      return [[sx, sy], [near, sy], [near, lift], [mid, lift], [mid, ty], [tx, ty]];
    };
    units.forEach(u => {
      u.sources.forEach(src => flow(src.outId, u.task.inId, route(src, u.task), src.unit ? [src.unit.node.id, u.node.id] : null));
      if (u.end) flow(u.task.outId, u.endNode.id, route(u.task, u.endNode));
    });
    /* 재입력은 뒤에서 앞으로 돌아오는 선이다.  */
    const loops = new Set(), into = {}, lift = {};
    const slot = (map, key, max) => { const v = map[key] = (map[key] || 0) + 1; return (v - 1) % max; };
    mine.forEach(n => ix.loops(n).forEach(p => {
      const a = rep[p], b = rep[n.id];
      if (!a || !b || a === b || loops.has(a.id + '>' + b.id)) return;
      loops.add(a.id + '>' + b.id);
      /* 제 줄의 위로 올라가, 받는 쪽 상자의 바로 오른쪽에서 줄을 옮기고, 받는 쪽 상자의 위로 들어간다. 상자를 지나지 않는다. 같은 곳으로 돌아오는 선은 조금씩 벌린다. */
      const s = a.task, t = b.task, j = slot(into, t.id, 6), sx = s.box[0] + s.box[2] / 2 + 20, tx = t.box[0] + t.box[2] - 8 - j * 9;
      const ls = s.rowTop + 1.5 + slot(lift, s.rowTop, 4) * 1.6, lt = s.rowTop === t.rowTop ? ls : t.rowTop + 1.5 + slot(lift, t.rowTop, 4) * 1.6, vx = t.box[0] + t.box[2] + 6 + j * 4;
      const points = ls === lt ? [[sx, s.box[1]], [sx, ls], [tx, lt], [tx, t.box[1]]] : [[sx, s.box[1]], [sx, ls], [vx, ls], [vx, lt], [tx, lt], [tx, t.box[1]]];
      flows.push({ id: 'Flow_' + flows.length, s: s.id, t: t.id, points, pair: [a.node.id, b.node.id], loop: true, first: j === 0 });
    }));
    return { name: seg(proc.id), title: proc.ko, nodes, gateways, flows, data, lanes, phases, elements, withData, marks: lines, clash: [...bad], ranks: rank, cols,
      size: [X0 + Math.max(1, cols.length) * COL_W, Math.max(y, ROW)] };
  }

  /* BPMN 2.0 */
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function toBpmn(g) {
    const id = g.name.replace(/[^\p{L}\p{N}_]/gu, '_'), q = s => `"${esc(s)}"`;
    const out = ['<?xml version="1.0" encoding="UTF-8"?>',
      '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" ' +
      'xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" ' +
      `id="Definitions_${id}" targetNamespace="https://github.com/urmsori/fsw_work_process">`,
      `  <bpmn:collaboration id="Collaboration_${id}">`,
      `    <bpmn:participant id="Participant_${id}" name=${q(g.title)} processRef="Process_${id}" />`,
      '  </bpmn:collaboration>',
      `  <bpmn:process id="Process_${id}" name=${q(g.title)} isExecutable="false">`];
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
    g.data.forEach(d => out.push(`    <bpmn:dataObject id="${d.id}_Object" name=${q(d.name)} />`,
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
      g.data.filter(d => d.task === n).forEach(d => out.push(`      <bpmn:dataOutputAssociation id="${d.id}_Association">`,
        `        <bpmn:sourceRef>${n.id}_Out_${d.n}</bpmn:sourceRef>`, `        <bpmn:targetRef>${d.id}</bpmn:targetRef>`, '      </bpmn:dataOutputAssociation>'));
      out.push('    </bpmn:task>');
    });
    g.gateways.forEach(w => out.push(`    <bpmn:parallelGateway id="${w.id}">`, ...io(w.id), '    </bpmn:parallelGateway>'));
    g.flows.forEach(f => out.push(`    <bpmn:sequenceFlow id="${f.id}"${f.loop ? ' name="재입력"' : ''} sourceRef="${f.s}" targetRef="${f.t}" />`));
    out.push('  </bpmn:process>');

    const shape = (el, [x, y, w, h], extra = '') => [`      <bpmndi:BPMNShape id="${el}_di" bpmnElement="${el}"${extra}>`,
      `        <dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}" />`, '      </bpmndi:BPMNShape>'];
    const edge = (el, points) => [`      <bpmndi:BPMNEdge id="${el}_di" bpmnElement="${el}">`,
      ...points.map(([x, y]) => `        <di:waypoint x="${x}" y="${y}" />`), '      </bpmndi:BPMNEdge>'];
    const [width, height] = g.size, flat = ' isHorizontal="true"';
    out.push(`  <bpmndi:BPMNDiagram id="Diagram_${id}">`, `    <bpmndi:BPMNPlane id="Plane_${id}" bpmnElement="Collaboration_${id}">`,
      ...shape(`Participant_${id}`, [0, 0, width, height], flat));
    g.phases.forEach(p => {
      out.push(...shape(p.id, [HEAD_W, p.lanes[0].y, width - HEAD_W, p.lanes.reduce((a, l) => a + l.h, 0)], flat));
      if (p.lanes[0].type) p.lanes.forEach(l => out.push(...shape(l.id, [HEAD_W * 2, l.y, width - HEAD_W * 2, l.h], flat)));
    });
    g.nodes.forEach(n => out.push(...shape(n.id, n.box, n.kind === 'sub' ? ' isExpanded="false"' : '')));
    g.gateways.forEach(w => out.push(...shape(w.id, w.box)));
    g.data.forEach(d => {
      const [x, y, w] = d.box;
      out.push(...shape(d.id, d.box), ...edge(`${d.id}_Association`, [[x + w / 2, d.task.box[1] + TASK_H], [x + w / 2, y]]));
    });
    g.flows.forEach(f => out.push(...edge(f.id, f.points)));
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
    const [width, height] = g.size;
    const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="sans-serif" font-size="12">`,
      '<defs><marker id="arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto"><path d="M0,0 L10,4 L0,8 z" fill="#333"/></marker></defs>',
      `<rect width="${width}" height="${height}" fill="#fff"/>`];
    const label = (x, y, lines, size = 12) => {
      const first = y - (lines.length - 1) * (size + 2) / 2;
      lines.forEach((line, n) => out.push(`<text x="${x}" y="${first + n * (size + 2)}" text-anchor="middle" dominant-baseline="middle" font-size="${size}">${esc(line)}</text>`));
    };
    const header = (x, y, h, text) => out.push(`<text transform="translate(${x + HEAD_W / 2},${y + h / 2}) rotate(-90)" text-anchor="middle" dominant-baseline="middle" font-size="15">${esc(text)}</text>`);
    const frame = (x, y, w, h) => out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#333"/>`);
    frame(0, 0, width, height); header(0, 0, height, g.title);
    (g.marks || []).forEach(m => {
      const w = [...m.name].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 13 : 8), 16);
      out.push(`<line x1="${m.x}" y1="${m.y}" x2="${m.x}" y2="${m.y + m.h}" stroke="${m.line}" stroke-width="2" stroke-dasharray="8 5"/>`,
        `<rect x="${m.x - w / 2}" y="${m.y + 4}" width="${w}" height="20" rx="10" fill="${m.bg}" stroke="${m.line}"/>`, `<text x="${m.x}" y="${m.y + 15}" text-anchor="middle" dominant-baseline="middle" font-size="12" font-weight="bold" fill="${m.ink}">${esc(m.name)}</text>`);
    });
    g.phases.forEach(p => {
      const y = p.lanes[0].y, h = p.lanes.reduce((a, l) => a + l.h, 0);
      frame(HEAD_W, y, width - HEAD_W, h); header(HEAD_W, y, h, p.phase.ko);
      if (p.lanes[0].type) p.lanes.forEach(l => { frame(HEAD_W * 2, l.y, width - HEAD_W * 2, l.h); header(HEAD_W * 2, l.y, l.h, l.type.ko); });
    });
    g.flows.forEach(f => out.push(`<polyline points="${f.points.map(p => p.join(',')).join(' ')}" fill="none" stroke="${f.loop ? '#7a3fb5' : '#333'}"${f.loop ? ' stroke-dasharray="7 4"' : ''} marker-end="url(#arrow)"/>`));
    g.flows.filter(f => f.loop && f.first).forEach(f => { const [x, y] = f.points[f.points.length - 2], v = f.points.length > 4 ? f.points[2][0] : x; out.push(`<text x="${Math.max(x, v) + 5}" y="${y + 12}" font-size="10" fill="#7a3fb5">재입력</text>`); });
    g.data.forEach(d => {
      const [x, y, w, h] = d.box, ty = d.task.box[1] + TASK_H, lines = wrap(d.name, 7);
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
          const tw = Math.min(w, [...t].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 10 : 6), 10)), c = whenColor(t);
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

  return { ordered, whenColor, markOf, ORDER, inName, getNotes, setNotes, toDoc, linkOf, withLink, fileLink, fileOfLink, TYPE_ORDER, parse, serialize, getDesc, setDesc, getList, setList, getSteps, setSteps, norm, rel, fileOf, href, fromDoc, index, reaches, issues, externals, graph, toBpmn, toSvg };
});
