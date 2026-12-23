#!/usr/bin/env node
/* PC의 문서와 Confluence 하위 페이지를 맞춘다. 마지막으로 맞춘 모습을 기억해 어느 쪽이 바뀌었는지 가린다. */
const fs = require('fs'), path = require('path');
const WP = require('./core.js'), M = require('./model.js');
const ROOT = path.dirname(__dirname), CONFIG = path.join(__dirname, 'confluence.json'), BASE = path.join(__dirname, 'confluence_base.json');

/* 디스크의 폴더를 폴더 핸들처럼 쓴다. folderStore가 그대로 읽고 쓴다. */
function fsDir(dir, name) {
  const file = n => ({
    kind: 'file', name: n,
    getFile: async () => new Blob([fs.readFileSync(path.join(dir, n))]),
    createWritable: async () => { const parts = []; return { write: async t => { parts.push(typeof t === 'string' ? Buffer.from(t) : Buffer.from(await t.arrayBuffer())); }, close: async () => fs.writeFileSync(path.join(dir, n), Buffer.concat(parts)) }; },
  });
  const has = n => fs.existsSync(path.join(dir, n));
  return {
    kind: 'directory', name: name || path.basename(dir),
    async* entries() { for (const e of fs.readdirSync(dir, { withFileTypes: true })) yield [e.name, e.isDirectory() ? fsDir(path.join(dir, e.name), e.name) : file(e.name)]; },
    async getDirectoryHandle(n, o) {
      if (o && o.create) fs.mkdirSync(path.join(dir, n), { recursive: true }); else if (!has(n)) throw new Error('없는 폴더입니다.');
      return fsDir(path.join(dir, n), n);
    },
    async getFileHandle(n, o) { if (!(o && o.create) && !has(n)) throw new Error('없는 파일입니다.'); return file(n); },
    removeEntry: async (n, o) => fs.rmSync(path.join(dir, n), { recursive: !!(o && o.recursive) }),
  };
}

/* 어디를 맞출지는 o가 정한다. 비우면 이 저장소다. VSCode 확장은 폴더와 설정과 토큰을 넘긴다.
   o.conf와 o.token은 값이거나 값을 주는 함수다. */
const HERE = { root: ROOT, configFile: CONFIG, baseFile: BASE };
async function config(o) {
  const val = async v => (typeof v === 'function' ? v() : v);
  let c = await val(o.conf) || null;
  if (!c) { try { c = JSON.parse(fs.readFileSync(o.configFile, 'utf8')); } catch (e) { c = null; } }
  const token = await val(o.token) || (o === HERE ? process.env.CONFLUENCE_TOKEN : '') || '';
  if (!c || !c.base || !c.pageId) return { error: o.needConf || 'tool/confluence.json에 {"base": "Confluence 주소", "pageId": "맨 위 페이지 ID"}를 적어야 합니다.' };
  if (!token) return { error: o.needToken || '환경 변수 CONFLUENCE_TOKEN에 Confluence 개인 액세스 토큰을 넣어야 합니다.' };
  return { env: { base: String(c.base).replace(/\/$/, ''), id: String(c.pageId), headers: { Authorization: 'Bearer ' + token } } };
}

/* 나무를 이름 경로로 편다. 양쪽의 ID가 달라도 영문 이름이 같으면 같은 것이다. */
/* 입출력물은 작업 페이즈와 이름이 겹쳐도 갈리게 앞에 ~를 붙인다. */
const keyOf = (k, c) => (k ? k + '/' : '') + (c.kind === 'product' ? '~' : '') + M.slug(c.en);
function flat(root) {
  const key = {}, out = {}, order = [];
  (function walk(n, k) { WP.kids(n).forEach(c => { const ck = keyOf(k, c); key[c.id] = ck; walk(c, ck); }); })(root, '');
  (function walk(n) {
    WP.kids(n).forEach(c => {
      out[key[c.id]] = { kind: c.kind, name: c.name, en: c.en, ko: c.ko || c.en, desc: c.desc || '',
        when: (c.when || []).filter(w => w.text).map(w => ({ text: w.text })),
        inputs: (c.inputs || []).slice(), reinputs: (c.reinputs || []).slice(), outputs: (c.outputs || []).slice(), steps: (c.steps || []).slice(), order: (c.order || []).slice(), links: (c.links || []).slice(), notes: (c.notes || []).map(x => ({ title: x.title, text: x.text })) };
      order.push(key[c.id]); walk(c);
    });
  })(root);
  return { map: out, order };
}
function flatNodes(root) {
  const out = {};
  (function walk(n, k) { WP.kids(n).forEach(c => { const ck = keyOf(k, c); out[ck] = c; walk(c, ck); }); })(root, '');
  return out;
}
const sig = v => (v ? JSON.stringify([v.en, v.ko, v.desc, v.when, v.inputs, v.outputs, v.steps, v.reinputs || [], v.notes || [], v.order || [], v.links || []]) : '');
const up = k => k.split('/').slice(0, -1).join('/');

async function read(o) {
  const c = await config(o);
  if (c.error) return { error: c.error };
  const local = M.folderStore(fsDir(o.root)), remote = M.confluenceStore(c.env);
  const L = await local.load(), R = await remote.load();
  let B = {};
  try { B = JSON.parse(fs.readFileSync(o.baseFile, 'utf8')).map || {}; } catch (e) { B = {}; }
  return { local, remote, L, R, l: flat(L), r: flat(R), B, title: R.en };
}
function compare(s) {
  const keys = [...new Set([...s.l.order, ...s.r.order, ...Object.keys(s.B)])], changes = [];
  /* 작업 프로세스가 하나뿐이면 길에서 뺀다. */
  const one = new Set(keys.map(k => k.split('/')[0])).size < 2;
  const ko = k => k.split('/').map((_, i, a) => { const kk = a.slice(0, i + 1).join('/'), v = s.l.map[kk] || s.r.map[kk] || s.B[kk]; return v ? v.ko : a[i]; }).slice(one ? 1 : 0).join(' \u203A ') || k;
  keys.forEach(k => {
    const l = s.l.map[k], r = s.r.map[k], b = s.B[k], a = sig(l), c = sig(r), o = sig(b);
    if (a === c) return;
    const dir = b || (!l && !r) ? (a === o ? 'pull' : c === o ? 'push' : 'conflict') : (!l ? 'pull' : !r ? 'push' : 'conflict');
    const from = dir === 'pull' ? r : l, to = dir === 'pull' ? l : r;
    changes.push({ key: k, path: ko(k), kind: (l || r || b).kind, dir, what: dir === 'conflict' ? (!l || !r ? 'delete' : 'update') : !to ? 'create' : !from ? 'delete' : 'update' });
  });
  return changes;
}
async function status(o = HERE) {
  const s = await read(o);
  if (s.error) return { configured: false, error: s.error, changes: [] };
  return { configured: true, remote: s.title, changes: compare(s) };
}
/* 양쪽을 같은 모습으로 만든다. 양쪽이 다 바뀐 것은 choices가 정한다. */
async function apply(choices, message, o = HERE) {
  const s = await read(o);
  if (s.error) return { ok: false, error: s.error, log: [] };
  const changes = compare(s), pick = {};
  for (const c of changes) {
    const side = c.dir === 'pull' ? 'remote' : c.dir === 'push' ? 'local' : (choices || {})[c.key];
    if (side !== 'local' && side !== 'remote') return { ok: false, error: `양쪽이 다 바뀐 것을 선택하지 않았습니다 (${c.path})`, log: [] };
    pick[c.key] = side;
  }
  const merged = {}, order = [...new Set([...s.l.order, ...s.r.order])];
  order.forEach(k => { const v = pick[k] === 'remote' ? s.r.map[k] : pick[k] === 'local' ? s.l.map[k] : s.l.map[k]; if (v && (!up(k) || merged[up(k)])) merged[k] = v; });
  const root = { id: '', kind: 'root', children: [] }, at = { '': root };
  Object.keys(merged).forEach(k => {
    const v = merged[k], n = Object.assign({}, v, { id: k, name: (s.l.map[k] || {}).name || k.split('/').pop().replace(/^~/, ''), children: [] });
    at[k] = n; M.shelve(at[up(k)], n);
  });
  const log = [];
  const run = async (store, data, save, all) => {
    const touched = await M.applyPlan(data, store, M.planTree(data, root, { dropAll: true })), ix = WP.index(data);
    for (const n of new Set(all ? [...touched, ...ix.all.filter(M.linkable)] : touched)) await store.save(n, ix);
    return save(ix);
  };
  /* PC에서는 링크의 글도 이름을 따라가도록 작업 항목을 모두 다시 쓴다. 바뀐 것이 없는 파일은 그대로다. */
  await run(s.local, s.L, async ix => { await s.local.artifacts(ix); }, true);
  await run(s.remote, s.R, async ix => { if (s.remote.count(ix)) log.push(...await s.remote.flush(message || 'PC와 동기화', ix)); });
  /* 링크한 파일은 없는 쪽에 채운다. 이름이 같으면 같은 파일로 본다. */
  if (log.every(x => x.ok)) {
    const lf = flatNodes(s.L), rf = flatNodes(s.R);
    for (const k of Object.keys(lf)) {
      const a = lf[k], b = rf[k];
      if (!b || !(M.linkable(a) || a.kind === 'product')) continue;
      for (const name of M.filesOf(a)) {
        try {
          const mine = await s.local.getFile(a, name), theirs = mine ? null : await s.remote.getFile(b, name);
          if (mine) { if (!(await s.remote.getFile(b, name))) { await s.remote.putFile(b, name, mine); log.push({ title: `${a.en} \u203A ${name}`, ok: true }); } }
          else if (theirs) { await s.local.putFile(a, name, theirs); log.push({ title: `${a.en} \u203A ${name}`, ok: true }); }
        } catch (e) { log.push({ title: `${a.en} \u203A ${name}`, ok: false, msg: e.message }); }
      }
    }
  }
  const ok = log.every(x => x.ok);
  if (ok) fs.writeFileSync(o.baseFile, JSON.stringify({ map: merged }, null, 1) + '\n');
  return { ok, log };
}
module.exports = { ROOT, fsDir, status, apply };

if (require.main === module) {
  const args = process.argv.slice(2), opt = name => { const i = args.indexOf(name); return i < 0 ? '' : args[i + 1] || ''; };
  const label = { pull: 'PC로 받습니다', push: 'Confluence로 올립니다', conflict: '양쪽이 다 바뀌었습니다' }, what = { create: '새로', update: '고침', delete: '지움' };
  (async () => {
    const st = await status();
    if (!st.configured) { console.error(st.error); process.exit(1); }
    if (!st.changes.length) return console.log('PC와 Confluence가 같습니다.');
    st.changes.forEach(c => console.log(`${label[c.dir]}: ${c.path} (${what[c.what]})`));
    if (args[0] !== 'apply') return console.log('동기화하려면 node tool/sync.js apply 를 실행하세요. 양쪽이 다 바뀐 것은 --prefer local 이나 --prefer remote 로 정하세요.');
    const prefer = opt('--prefer'), choices = {};
    st.changes.filter(c => c.dir === 'conflict').forEach(c => { choices[c.key] = prefer; });
    const r = await apply(choices, opt('-m'));
    if (r.error) { console.error(r.error); process.exit(1); }
    r.log.filter(x => !x.ok).forEach(x => console.error(`저장하지 못했다: ${x.title} — ${x.msg}`));
    console.log(r.ok ? '동기화했습니다.' : '일부를 동기화하지 못했습니다. 다시 실행하세요.');
    process.exit(r.ok ? 0 : 1);
  })().catch(e => { console.error(e.message); process.exit(1); });
}
