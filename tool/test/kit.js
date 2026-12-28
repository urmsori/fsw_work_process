/* 검사에 쓰는 것. 작은 작업 프로세스, 편집기를 연 브라우저, 흉내 Confluence. */
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const ROOT = path.join(__dirname, '../..'), P = 'work_process/bar_work_process';
const WP = require('../core.js'), { start } = require('../serve.js');
const item = (en, ko, io, more = '') => `# ${en}\n${ko}\n` + Object.entries(io).map(([t, l]) => `\n## ${t}\n\n${l.map(x => '- ' + x).join('\n')}\n`).join('') + more;
/* 요청 → 계획 → 제품 → 결과. 결과는 계획으로 돌아온다. */
const FILES = {
  'README.md': '# Bar Work Process\nBar 작업 프로세스\n\nBar를 만든다.\n\n## 순서\n\n1. Build\n2. Test\n',
  'build/README.md': '# Build\n만들기\n\n## 입력\n\n- 요청\n\n## 재입력\n\n- 결과\n\n## 출력\n\n- 제품\n\n## 순서\n\n1. Build Design\n2. Build Authoring\n',
  'build/design/README.md': '# Build Design\n만들기 설계\n', 'build/authoring/README.md': '# Build Authoring\n만들기 작성\n',
  'build/design/plan.md': item('Plan', '계획 세우기', { 시점: ['PDR까지'], 입력: ['요청'], 재입력: ['결과'], 출력: ['계획'] }),
  'build/authoring/make.md': item('Make', '제품 만들기', { 입력: ['계획'], 출력: ['제품'] }, '\n## 메모\n\n도구가 모르는   글이다.\n'),
  'test/README.md': '# Test\n시험\n\n## 입력\n\n- 제품\n\n## 출력\n\n- 결과\n', 'test/verification/README.md': '# Test Verification\n시험 검증\n',
  'test/verification/check.md': item('Check', '확인하기', { 입력: ['제품'], 출력: ['결과'] }),
  'work_schedule/first.md': '# First\n첫 일정\n\n## 일정\n\n| 작업 항목 | 시작 | 종료 | 상태 | 산출물 | 담당 |\n| --- | --- | --- | --- | --- | --- |\n| Plan | 2026-03-02 | 2026-03-04 | 완료 | [계획](https://example.com/plan) | 가 |\n| Make | 2026-03-03 | 2026-03-06 | 진행 |  | 나 |\n| Check | 2026-03-09 10:00 | 2026-03-09 12:00 |  |  | 다 |\n| Check | 2026-03-11 |  |  |  |  |\n| Make |  |  |  |  |  |\n',
};
function folder(files = FILES) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-test-')), put = (f, s) => { const at = path.join(root, f); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, s); };
  put('work_process/README.md', fs.readFileSync(path.join(ROOT, 'work_process/README.md'), 'utf8'));
  Object.entries(files).forEach(([f, s]) => put(`${P}/${f}`, s));
  return { root, put: (f, s) => put(`${P}/${f}`, s), read: f => fs.readFileSync(path.join(root, P, f), 'utf8'), has: f => fs.existsSync(path.join(root, P, f)), drop: () => fs.rmSync(root, { recursive: true, force: true }) };
}
/* 편집기를 연다. 끝나면 스스로 닫는다. */
async function editor(browser, o = {}) {
  const dir = o.dir || folder(o.files), server = await start({ root: dir.root, port: 0, page: path.join(ROOT, 'work_process_editor.html'), sync: o.sync || (() => ({})), jira: o.jira || (() => ({})) });
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1500, height: 900 } }, o.context)), p = await ctx.newPage(), errors = [];
  p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(String(e)));
  if (o.edit !== false) await ctx.addInitScript(() => { try { if (localStorage.getItem('wp-edit') === null) localStorage.setItem('wp-edit', 'true'); } catch (e) { /* 저장을 막은 곳 */ } });
  const url = `http://127.0.0.1:${server.address().port}/`, ready = () => p.waitForFunction(P => window.WPApp && WPApp.state().ix && WPApp.state().ix.byId[P], P);
  await p.goto(url); if (o.files === undefined || o.wait !== false) await ready();
  const E = { p, dir, errors, url, ready, wait: t => p.waitForTimeout(t || 350),
    go: async id => { await p.evaluate(id => { location.hash = 'wp=' + encodeURIComponent(id); }, `${P}/${id}`.replace(/\/$/, '')); await p.waitForFunction(id => (WPApp.state().sel || '') === id, `${P}/${id}`.replace(/\/$/, '')); await E.wait(); },
    node: id => p.evaluate(id => { const n = WPApp.state().ix.byId[id]; return n && JSON.parse(JSON.stringify({ ko: n.ko, en: n.en, desc: n.desc, when: n.when, inputs: n.inputs, reinputs: n.reinputs, outputs: n.outputs, steps: n.steps, rows: n.rows })); }, `${P}/${id}`),
    save: async () => { await p.keyboard.press('Control+s'); await p.waitForFunction(() => { const s = WPApp.state(); return s.store.count(s.ix) === 0; }); await E.wait(200); },
    ai: (tool, a) => p.evaluate(async ([t, a]) => { try { return await WPApp.ai.AI_DO[t](a || {}); } catch (e) { return { error: e.message }; } }, [tool, a]),
    close: async () => { await ctx.close(); server.closeAllConnections(); server.close(); dir.drop(); } };
  return E;
}
/* 페이지를 만들고 고치고 지우는 것만 흉내 낸다. */
async function confluence() {
  const pages = {}; let seq = 100;
  const add = (title, parent, body) => { const id = String(seq++); return (pages[id] = { id, title, parent, body, version: 1 }); }, kids = id => Object.values(pages).filter(p => p.parent === id);
  const view = p => ({ id: p.id, type: 'page', title: p.title, space: { key: 'S' }, version: { number: p.version }, body: { storage: { value: p.body, representation: 'storage' } } });
  const top = add('[ABC] Work Process', null, '<p>top</p>');
  const server = http.createServer((q, r) => { let raw = ''; q.on('data', c => { raw += c; }); q.on('end', () => {
    const u = new URL(q.url, 'http://x'), send = (c, d) => { r.statusCode = c; r.setHeader('content-type', 'application/json'); r.end(d ? JSON.stringify(d) : ''); }, body = raw && /json/.test(q.headers['content-type'] || '') ? JSON.parse(raw) : null, m = /\/content\/(\d+)(\/child\/(page|attachment))?/.exec(u.pathname), p = m && pages[m[1]];
    /* 페이지 안에서 열린 편집기 */
    if (u.pathname === '/editor') { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end(fs.readFileSync(path.join(ROOT, 'work_process_editor.html'))); }
    if (q.headers.authorization !== 'Bearer secret-token') return send(401, { message: 'token' });
    if (m && m[3] === 'page') return send(200, { results: kids(m[1]).slice(+u.searchParams.get('start') || 0).map(p => ({ id: p.id, title: p.title })), _links: {} });
    if (m && m[3] && q.method === 'POST') { (p.files = p.files || []).push((/filename="([^"]*)"/.exec(raw) || [])[1]); return send(200, {}); }
    if (m && m[3]) return send(200, { results: [] });
    if (q.method === 'POST') return send(200, view(add(body.title, String(body.ancestors[0].id), body.body.storage.value)));
    if (!p) return send(404, { message: 'none' });
    if (q.method === 'DELETE') { delete pages[p.id]; return send(204); }
    if (q.method === 'PUT') { if (body.version.number !== p.version + 1) return send(409, { message: 'version' }); Object.assign(p, { title: body.title, body: body.body.storage.value, version: p.version + 1 }); if (body.ancestors) p.parent = String(body.ancestors[0].id); }
    send(200, view(p));
  }); });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return { pages, add, top, base: `http://127.0.0.1:${server.address().port}`, page: en => Object.values(pages).find(p => p.title.replace(/^\[[^\]]*\]\s*/, '') === en), edit: (en, a, b) => { const p = Object.values(pages).find(p => p.title.endsWith('] ' + en)); if (!p.body.includes(a)) throw new Error(`${en}에 ${a}가 없다`); p.body = p.body.replace(a, b); p.version++; }, options: dir => ({ root: dir.root, conf: { base: `http://127.0.0.1:${server.address().port}`, pageId: top.id }, token: 'secret-token', baseFile: path.join(dir.root, 'base.json') }), close: () => { server.closeAllConnections(); server.close(); } };
}
/* 이슈를 읽고 만들고 고치는 것만 흉내 낸다. 상태는 할 일, 하는 중, 검토, 끝냄, 버림이다. 끝난 이슈는 날짜를 고칠 수 없다. */
async function jira() {
  const S = { 1: ['할 일', 'new'], 2: ['하는 중', 'indeterminate'], 3: ['검토', 'indeterminate'], 4: ['끝냄', 'done'], 5: ['버림', 'done'] }, issues = {}, calls = [], set = { create: true, ways: [1, 2, 4, 5] };
  const add = (key, f = {}) => (issues[key] = Object.assign({ status: 1, duedate: null, customfield_7: null }, f)), st = id => ({ id: String(id), name: S[id][0], statusCategory: { key: S[id][1] } });
  const server = http.createServer((q, r) => { let raw = ''; q.on('data', c => { raw += c; }); q.on('end', () => {
    const u = new URL(q.url, 'http://x'), send = (c, d) => { r.statusCode = c; r.setHeader('content-type', 'application/json'); r.end(d ? JSON.stringify(d) : ''); }, no = errors => send(400, { errorMessages: [], errors }), body = raw && JSON.parse(raw), at = u.pathname.replace(/^\/jira\/rest\/api\/2\//, ''), m = /^issue\/([^/]+)(\/transitions)?$/.exec(at), it = m && issues[m[1]];
    if (set.away) { r.statusCode = 302; r.setHeader('location', set.away); return r.end(); }
    if (q.headers.authorization !== 'Bearer secret-token') return send(401);
    if (q.method !== 'GET') calls.push([q.method, at, body]);
    if (at === 'field') return send(200, [{ id: 'duedate', name: '기한', schema: { type: 'date' } }, { id: 'customfield_7', name: '시작일', custom: true, schema: { type: 'date' } }, { id: 'customfield_8', name: '시작 시각', custom: true, schema: { type: 'datetime' } }]);
    if (at === 'issue') { const f = body.fields; if (f.project.key !== 'BAR' || f.issuetype.name !== '작업') return no({ issuetype: '없는 유형' }); if (!set.create && (f.duedate || f.customfield_7)) return no(Object.fromEntries(['duedate', 'customfield_7'].filter(k => f[k]).map(k => [k, '화면에 없는 칸']))); const key = 'BAR-' + (100 + Object.keys(issues).length); add(key, { summary: f.summary, duedate: f.duedate || null, customfield_7: f.customfield_7 || null }); return send(201, { id: '1', key }); }
    if (!it) return send(404, { errorMessages: ['없는 이슈'], errors: {} });
    if (m[2] && q.method === 'GET') return send(200, { transitions: set.ways.filter(w => w !== it.status).map(w => ({ id: '9' + w, name: `${S[w][0]}으로`, to: st(w) })) });
    if (m[2]) { it.status = +body.transition.id.slice(1); return send(204); }
    if (q.method === 'PUT') { if (S[it.status][1] === 'done') return no({ duedate: '끝난 이슈' }); Object.assign(it, body.fields); return send(204); }
    send(200, { key: m[1], fields: { status: st(it.status), duedate: it.duedate, customfield_7: it.customfield_7 } });
  }); });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}/jira`;
  return { issues, calls, set, add, base, options: (dir, more) => ({ root: dir.root, conf: Object.assign({ base, project: 'BAR', issueType: '작업', start: '시작일' }, more), token: 'secret-token', baseFile: path.join(dir.root, 'jira_base.json') }), close: () => { server.closeAllConnections(); server.close(); } };
}
module.exports = { jira, ROOT, P, WP, FILES, folder, editor, confluence };
