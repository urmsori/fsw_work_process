#!/usr/bin/env node
/* 작업 일정의 줄과 Jira 이슈를 맞춘다. 마지막으로 맞춘 모습을 기억해 칸마다 어느 쪽이 바뀌었는지 가린다. Jira 8.14 이상의 서버에 REST API 2판으로 접속한다. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const WP = require('./core.js'), M = require('./model.js'), { ROOT, fsDir } = require('./sync.js');

/* 어디를 맞출지는 o가 정한다. 비우면 이 저장소다. o.conf와 o.token은 값이거나 값을 주는 함수다. */
const HERE = { root: ROOT, configFile: path.join(__dirname, 'jira.json'), baseFile: path.join(__dirname, 'jira_base.json') };
const LABEL = { state: '상태', start: '시작', end: '종료' }, STATES = { new: '', indeterminate: WP.DOING, done: WP.DONE }, CELL = '이슈';
const json = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };

async function config(o) {
  const val = async v => (typeof v === 'function' ? v() : v), c = await val(o.conf) || (o.configFile && json(o.configFile)), token = await val(o.token) || (o === HERE ? process.env.JIRA_TOKEN : '') || '';
  if (!c || !/^https?:\/\/\S+$/i.test(c.base || '')) return { error: o.needConf || 'tool/jira.json에 {"base": "Jira 주소", "project": "프로젝트 키", "issueType": "이슈 유형", "start": "시작 날짜 칸의 이름"}을 적어야 합니다. start는 없어도 됩니다.' };
  if (!token) return { error: o.needToken || '환경 변수 JIRA_TOKEN에 Jira 개인 액세스 토큰을 넣어야 합니다.' };
  return { base: String(c.base).trim().replace(/\/+$/, ''), project: String(c.project || '').trim(), type: String(c.issueType || '').trim(), start: String(c.start || '').trim(), token };
}
/* Jira에 묻는다. 다른 곳으로 넘기는 답은 따라가지 않는다. 토큰이 다른 곳으로 가지 않게 한다. */
async function call(c, method, at, body) {
  let r, text;
  try {
    r = await fetch(c.base + '/rest/api/2/' + at, { method, redirect: 'manual', signal: AbortSignal.timeout(30000), headers: Object.assign({ Authorization: 'Bearer ' + c.token, Accept: 'application/json' }, body ? { 'Content-Type': 'application/json' } : {}), body: body && JSON.stringify(body) });
    text = await r.text();
  } catch (e) { throw new Error(`Jira에 닿지 못했습니다 (${(e.cause && (e.cause.code || e.cause.message)) || e.message})`); }
  let d = null;
  try { d = text ? JSON.parse(text) : null; } catch (e) { d = undefined; }
  if (r.status >= 300 && r.status < 400) throw new Error(`Jira가 다른 주소로 넘깁니다 (${String(r.headers.get('location') || '').split('?')[0]}). 설정에 적은 주소를 확인하세요.`);
  if (r.ok) { if (d === undefined) throw new Error('Jira가 아닌 답이 왔습니다. 설정에 적은 주소를 확인하세요.'); return d; }
  const told = d && [...(d.errorMessages || []), ...Object.entries(d.errors || {}).map(([k, v]) => `${k}: ${v}`)].join(' ');
  throw Object.assign(new Error(r.status === 401 ? 'Jira가 토큰을 받지 않습니다. 토큰이 맞는지, 기한이 지나지 않았는지 확인하세요.' : told || (r.status === 403 ? 'Jira에서 할 권한이 없습니다.' : `Jira의 답 ${r.status}`)), { status: r.status, errors: (d && d.errors) || {}, messages: (d && d.errorMessages) || [] });
}
/* 몇 개씩 나누어 한꺼번에 부른다. */
async function each(list, fn) { const out = [], todo = list.map((x, i) => [x, i]); await Promise.all(Array.from({ length: 6 }, async () => { while (todo.length) { const [x, i] = todo.shift(); out[i] = await fn(x, i); } })); return out; }

const dayOf = t => String(t || '').trim().slice(0, 10), clockOf = t => String(t || '').trim().slice(10);
const hash = v => crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex');
/* 작업 일정 문서의 자리. work_process 아래의 작업 일정만 읽고 쓴다. */
function fileOf(o, id) {
  id = String(id || '').replace(/\\/g, '/').replace(/\.md$/, '');
  if (!/^work_process\/[^/.][^/]*\/work_schedule\/[^/.][^/]*$/.test(id)) throw new Error('작업 일정이 아닙니다.');
  return { id, file: path.join(o.root, id + '.md') };
}
/* 적힌 줄을 다시 읽어, 본 것과 같을 때만 고친다. */
function writeRows(file, was, next) {
  const doc = WP.parse(fs.readFileSync(file, 'utf8'));
  if (JSON.stringify(WP.getRows(doc)) !== JSON.stringify(was)) throw new Error('그사이 작업 일정이 바뀌어 적지 못했습니다.');
  WP.setRows(doc, next); fs.writeFileSync(file, WP.serialize(doc)); return WP.getRows(WP.parse(fs.readFileSync(file, 'utf8')));
}

async function read(o, id) {
  const c = await config(o);
  if (c.error) return c;
  const at = fileOf(o, id);
  if (!fs.existsSync(at.file)) throw new Error('작업 일정 파일이 없습니다. 먼저 저장하세요.');
  const ix = WP.index(await M.folderStore(fsDir(o.root)).load()), node = ix.byId[at.id];
  if (!node) throw new Error('작업 일정을 읽지 못했습니다.');
  const rows = WP.getRows(WP.parse(fs.readFileSync(at.file, 'utf8'))), plan = WP.planOf(ix, Object.assign({}, node, { rows })).rows;
  const all = json(o.baseFile) || {}, base = (all[c.base] || {})[at.id] || {}, notes = [], list = [], free = [], count = {}, note = (x, msg) => notes.push({ i: x.i, ko: x.ko, msg });
  let field = '';
  if (c.start) {
    const f = (await call(c, 'GET', 'field') || []).filter(f => f.id === c.start || f.name === c.start), good = f.filter(f => f.schema && f.schema.type === 'date');
    if (good.length !== 1) return { error: !f.length ? `Jira에 ${c.start} 칸이 없습니다. 시작 날짜 칸의 이름을 확인하세요.` : good.length ? `Jira에 ${c.start} 칸이 여럿입니다. 이름 대신 ${good.map(f => f.id).join(', ')} 가운데 하나를 적으세요.` : `Jira의 ${c.start} 칸은 날짜만 적는 칸이 아닙니다.` };
    field = good[0].id;
  }
  plan.forEach(x => {
    const text = (x.r.more || {})[CELL];
    if (!text) { if (x.item) free.push({ i: x.i, ko: x.ko, title: `${node.ko} · ${x.ko}` }); return; }
    const got = WP.issueOf(text);
    if (!got) return note(x, `이슈의 번호를 읽을 수 없습니다 (${text})`);
    if (got.url && got.url.toLowerCase() !== `${c.base}/browse/${got.key}`.toLowerCase()) return note(x, `다른 Jira의 이슈입니다 (${got.url})`);
    list.push({ x, key: got.key, link: !!got.url });
  });
  const found = await each(list, async v => {
    try { return await call(c, 'GET', `issue/${v.key}?fields=status,duedate${field ? ',' + field : ''}`); }
    catch (e) { if (e.status === 404) { note(v.x, `${v.key}가 없거나 볼 권한이 없습니다`); return null; } throw e; }
  });
  found.forEach(r => { if (r) count[r.key] = (count[r.key] || 0) + 1; });
  const issues = list.map((v, n) => ({ ...v, r: found[n] })).filter(v => v.r && (count[v.r.key] === 1 || void note(v.x, `두 줄에 같은 이슈를 적었습니다 (${v.r.key})`)));
  return { c, at, rows, plan, base, field, notes, free, issues, all };
}
/* 상태 범주. 갈 곳에 범주가 없으면 상태의 목록에서 찾는다. */
async function catOf(c, s) {
  if (s && s.statusCategory && s.statusCategory.key) return s.statusCategory.key;
  c.cats = c.cats || call(c, 'GET', 'status').then(l => Object.fromEntries(l.map(x => [x.id, (x.statusCategory || {}).key])));
  return (await c.cats)[(s || {}).id];
}
async function waysOf(c, key, state) {
  const out = [];
  for (const t of (await call(c, 'GET', `issue/${key}/transitions`) || {}).transitions || []) if (t.isAvailable !== false && STATES[await catOf(c, t.to)] === state) out.push({ id: String(t.id), name: t.to && t.to.name && t.to.name !== t.name ? `${t.name} (${t.to.name})` : t.name });
  return out;
}
/* 칸마다 견준다. */
async function compare(s) {
  const changes = [], same = [];
  await each(s.issues, async v => {
    const { x, key, r } = v, f = r.fields || {}, base = s.base[key] || {}, cat = STATES[await catOf(s.c, f.status)];
    const put = async (field, local, remote, show) => {
      const b = base[field], c = { i: x.i, ko: x.ko, key, field, label: LABEL[field], local, remote, show };
      if (local === remote) { if (b !== local) same.push({ key, field, value: local }); return; }
      c.dir = b === undefined ? (!local ? 'pull' : !remote ? 'push' : 'conflict') : b === local ? 'pull' : b === remote ? 'push' : 'conflict';
      if (field === 'state' && c.dir !== 'pull') {
        c.ways = await waysOf(s.c, key, local);
        if (!c.ways.length && c.dir === 'push') return void s.notes.push({ i: x.i, ko: x.ko, msg: `${key}의 상태를 ${show}에서 ${local || '시작 전'}${local === WP.DONE ? '로' : '으로'} 바꾸는 전환이 없습니다` });
      }
      changes.push(c);
    };
    if (!['', WP.DOING, WP.DONE].includes(x.r.state || '')) s.notes.push({ i: x.i, ko: x.ko, msg: `모르는 상태입니다 (${x.r.state})` });
    else if (cat === undefined) s.notes.push({ i: x.i, ko: x.ko, msg: `${key}의 상태 범주를 알 수 없습니다 (${(f.status || {}).name})` });
    else await put('state', x.r.state || '', cat, (f.status || {}).name || '');
    for (const [k, id] of [['start', s.field], ['end', 'duedate']]) if (id) {
      if (Number.isNaN(WP.timeOf(x.r[k]))) s.notes.push({ i: x.i, ko: x.ko, msg: `${LABEL[k]} 날짜를 읽을 수 없습니다 (${x.r[k]})` });
      else await put(k, dayOf(x.r[k]), dayOf(f[id]), dayOf(f[id]));
    }
  });
  const at = { state: 0, start: 1, end: 2 }, by = v => v.key + at[v.field]; changes.sort((a, b) => a.i - b.i || at[a.field] - at[b.field]); same.sort((a, b) => (by(a) < by(b) ? -1 : 1)); s.notes.sort((a, b) => a.i - b.i);
  const links = s.issues.filter(v => !v.link).map(v => v.key);
  return { changes, same, links, free: s.free, notes: s.notes, seen: hash([s.rows, changes, same, s.free, s.notes, s.c.base, s.c.project, s.c.type, s.field]) };
}
async function status(o, id) {
  try {
    const s = await read(o || HERE, id);
    if (s.error) return { configured: false, error: s.error };
    const d = await compare(s);
    return Object.assign({ configured: true, base: s.c.base, project: s.c.project, type: s.c.type }, d);
  } catch (e) { return { configured: true, error: e.message }; }
}
/* 보여 준 것을 옮긴다. p.choices는 남길 쪽, p.ways는 고른 전환이고 둘 다 `이슈 칸`마다 적는다. p.create는 새 이슈를 만들 줄이다. */
async function apply(o, id, p = {}) {
  o = o || HERE;
  const log = [], done = {}, keep = (key, field, v) => { (done[key] = done[key] || {})[field] = v; };
  let s, d;
  try { s = await read(o, id); if (s.error) return { ok: false, error: s.error, log }; d = await compare(s); } catch (e) { return { ok: false, error: e.message, log }; }
  if (p.seen !== d.seen) return { ok: false, changed: true, error: '확인하는 사이에 작업 일정이나 Jira에서 바뀐 것이 있습니다. 다시 확인하세요.', log };
  const c = s.c, name = x => `${x.key} ${x.label}`, need = d.changes.find(x => x.dir === 'conflict' && !['local', 'remote'].includes((p.choices || {})[`${x.key} ${x.field}`]));
  if (need) return { ok: false, error: `양쪽이 다 바뀐 것을 선택하지 않았습니다 (${name(need)})`, log };
  const free = new Set(d.free.map(x => x.i)), make = [...new Set(p.create || [])].filter(i => free.has(i));
  if (make.length && (!c.project || !c.type)) return { ok: false, error: '새 이슈를 만들려면 설정에 프로젝트 키와 이슈 유형을 적어야 합니다.', log };
  const side = x => (x.dir === 'conflict' ? p.choices[`${x.key} ${x.field}`] : x.dir === 'pull' ? 'remote' : 'local');
  d.same.forEach(x => keep(x.key, x.field, x.value));
  let rows = s.rows;
  /* 줄에 적을 것을 먼저 적는다. */
  const pulls = d.changes.filter(x => side(x) === 'remote'), link = key => `[${key}](${c.base}/browse/${key})`;
  if (pulls.length || d.links.length) {
    try {
      const next = rows.map(r => ({ ...r }));
      pulls.forEach(x => { next[x.i][x.field] = x.field === 'state' ? x.remote : x.remote && x.remote + clockOf(next[x.i][x.field]); });
      s.issues.filter(v => !v.link).forEach(v => { next[v.x.i].more = { ...next[v.x.i].more, [CELL]: link(v.key) }; });
      rows = writeRows(s.at.file, rows, next);
      pulls.forEach(x => { keep(x.key, x.field, x.remote); log.push({ title: name(x), ok: true }); });
    } catch (e) { return { ok: false, error: e.message, log }; }
  }
  const idOf = f => (f === 'end' ? 'duedate' : s.field), pushDate = (key, f, v) => call(c, 'PUT', 'issue/' + key, { fields: { [idOf(f)]: v || null } });
  const move = async (key, state, ways, way) => {
    const t = ways.length === 1 ? ways[0] : ways.find(w => w.id === String(way));
    if (!t) throw new Error(ways.length ? `전환이 여럿입니다. 다시 동기화해서 선택하세요 (${ways.map(w => w.name).join(', ')})` : '맞는 전환이 없습니다.');
    await call(c, 'POST', `issue/${key}/transitions`, { transition: { id: t.id } });
  };
  /* 이슈마다 차례로 보낸다. 끝난 이슈는 고칠 수 없는 곳이 있어, 끝낼 때는 날짜를 먼저 보내고 다시 열 때는 상태를 먼저 보낸다. */
  const byKey = {}; d.changes.filter(x => side(x) === 'local').forEach(x => (byKey[x.key] = byKey[x.key] || []).push(x));
  await each(Object.values(byKey), async list => {
    const last = list.some(x => x.field === 'state' && x.local === WP.DONE);
    for (const x of list.sort((a, b) => ((a.field === 'state') - (b.field === 'state')) * (last ? 1 : -1))) {
      try { await (x.field === 'state' ? move(x.key, x.local, x.ways, (p.ways || {})[x.key]) : pushDate(x.key, x.field, x.local)); keep(x.key, x.field, x.local); log.push({ title: name(x), ok: true }); } catch (e) { log.push({ title: name(x), ok: false, msg: e.message }); }
    }
  });
  /* 새 이슈는 하나씩 만들고, 만들 때마다 번호를 적는다. 도중에 멈춰도 같은 이슈를 또 만들지 않는다. */
  for (const i of make) {
    const x = d.free.find(v => v.i === i), r = rows[i], dates = {}, bad = {};
    [['start', s.field], ['end', 'duedate']].forEach(([k, f]) => { if (f && WP.timeOf(r[k])) dates[f] = dayOf(r[k]); });
    let key = '';
    try {
      const body = extra => ({ fields: { project: { key: c.project }, issuetype: { name: c.type }, summary: x.title.slice(0, 250), ...extra } });
      let got;
      try { got = await call(c, 'POST', 'issue', body(dates)); } catch (e) {
        /* 만드는 화면에 날짜 칸이 없으면 날짜 없이 만든다. */
        const no = Object.keys(e.errors || {}); if (e.status !== 400 || !no.length || (e.messages || []).length || !no.every(f => dates[f])) throw e;
        no.forEach(f => { bad[f] = e.errors[f]; delete dates[f]; }); got = await call(c, 'POST', 'issue', body(dates));
      }
      key = got && got.key; if (!key) throw new Error('Jira가 새 이슈의 번호를 주지 않았습니다.');
      rows = writeRows(s.at.file, rows, rows.map((v, j) => (j === i ? { ...v, more: { ...v.more, [CELL]: link(key) } } : v)));
      log.push({ title: `${key} ${x.ko}`, ok: true });
    } catch (e) { log.push({ title: x.ko, ok: false, msg: key ? `${key}를 만들었지만 줄에 적지 못했습니다. ${e.message} 줄의 이슈 칸에 ${key}를 적으세요` : e.message }); if (key) break; continue; }
    [['start', s.field], ['end', 'duedate']].forEach(([k, f]) => { if (!f) return; keep(key, k, dates[f] || ''); if (bad[f]) log.push({ title: `${key} ${LABEL[k]}`, ok: false, msg: bad[f] }); });
    try {
      const now = STATES[await catOf(c, ((await call(c, 'GET', `issue/${key}?fields=status`)).fields || {}).status)];
      if (now !== undefined) keep(key, 'state', now);
      if (now !== undefined && now !== (r.state || '') && ['', WP.DOING, WP.DONE].includes(r.state || '')) { await move(key, r.state || '', await waysOf(c, key, r.state || '')); keep(key, 'state', r.state || ''); }
    } catch (e) { log.push({ title: `${key} 상태`, ok: false, msg: e.message }); }
  }
  /* 옮기지 못한 칸은 예전 모습을 그대로 둔다. 다음에 다시 견준다. */
  const all = json(o.baseFile) || {}, site = all[c.base] = all[c.base] || {}, mine = site[s.at.id] = site[s.at.id] || {};
  Object.entries(done).forEach(([k, v]) => { mine[k] = Object.assign({}, mine[k], v); });
  /* 줄에서 뺀 이슈는 잊는다. */
  const left = new Set(rows.map(r => WP.issueOf((r.more || {})[CELL] || '')).filter(Boolean).map(v => v.key)); Object.keys(mine).forEach(k => { if (!left.has(k)) delete mine[k]; });
  fs.writeFileSync(o.baseFile, JSON.stringify(all, null, 1) + '\n');
  return { ok: log.every(x => x.ok), log };
}
module.exports = { status, apply };

if (require.main === module) {
  const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i < 0 ? '' : args[i + 1] || ''; }, id = args[0] ? path.relative(ROOT, path.resolve(args[0])) : '';
  (async () => {
    if (!id) throw new Error('작업 일정의 파일을 적으세요. 예: node tool/jira.js work_process/bar_work_process/work_schedule/bar_1_0.md');
    const s = await status(HERE, id); if (s.error) throw new Error(s.error);
    const say = v => v || '비어 있음', arrow = { push: x => `Jira로 보냅니다: ${say(x.show)} → ${say(x.local)}`, pull: x => `작업 일정에 적습니다: ${say(x.local)} → ${say(x.remote)}`, conflict: x => `양쪽이 다릅니다: 작업 일정 ${say(x.local)}, Jira ${say(x.show)}` };
    s.changes.forEach(x => console.log(`${x.key} ${x.ko} ${x.label} ${arrow[x.dir](x)}`)); s.notes.forEach(x => console.log(`옮기지 않습니다: ${x.i + 1}번째 줄 ${x.ko} — ${x.msg}`));
    if (s.free.length) console.log(`이슈가 없는 줄 ${s.free.length}개: ${s.free.map(x => `${x.i + 1} ${x.ko}`).join(', ')}`);
    if (!s.changes.length && !s.same.length && !s.links.length) console.log('작업 일정과 Jira가 같습니다.');
    if (args[1] !== 'apply') return console.log('동기화하려면 뒤에 apply를 붙이세요. 양쪽이 다른 것은 --prefer local이나 --prefer remote로 정하세요. 새 이슈를 만들 줄은 --create 1,3처럼 적으세요.');
    const r = await apply(HERE, id, { seen: s.seen, choices: Object.fromEntries(s.changes.filter(x => x.dir === 'conflict').map(x => [`${x.key} ${x.field}`, opt('--prefer')])), create: opt('--create').split(',').filter(Boolean).map(n => Number(n) - 1) });
    if (r.error) throw new Error(r.error);
    r.log.filter(x => !x.ok).forEach(x => console.error(`옮기지 못했습니다: ${x.title} — ${x.msg}`)); console.log(r.ok ? '동기화했습니다.' : '일부를 옮기지 못했습니다.'); process.exit(r.ok ? 0 : 1);
  })().catch(e => { console.error(e.message); process.exit(1); });
}
