/* 작업 프로세스를 읽고 쓰는 곳. 브라우저의 편집기와 PC의 로컬 서버가 함께 쓴다. */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./core.js') : root.WP);
  if (node) module.exports = api; else root.WPModel = api;
})(this, function (WP) {
const { parse, serialize, setDesc, setList, fromDoc, TYPE_ORDER } = WP;
/* 예전 편집기는 `FSW Work Process Editor`라는 글자가 있는 파일만 새 편집기로 받는다. 이 주석을 지우지 않는다. */
const NAME = 'Work Process Editor';
const slug = s => s.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '');
const linkable = n => n.kind === 'item' || n.kind === 'phase';
/* 입력과 출력과 산출물에 링크한 파일의 이름들 */
const filesOf = n => [...new Set([...(n.links || []), ...(n.inputs || []), ...(n.reinputs || []), ...(n.outputs || [])].map(WP.linkOf).concat((n.rows || []).flatMap(r => WP.outLinks(r.out).map(l => l.url))).map(u => WP.fileOfLink(u)).filter(Boolean))];

/* 내보내기와 가져오기. 폴더와 Confluence가 같은 모양을 주고받는다. */
const IO_KINDS = ['process', 'phase', 'type', 'item'], IO_FORMAT = 'fsw_work_process';
function exportTree(data) {
  const pick = n => ({ id: n.id, kind: n.kind, name: n.name, en: n.en, ko: n.ko, desc: n.desc || '',
    when: (n.when || []).filter(w => w.text).map(w => ({ text: w.text })), inputs: (n.inputs || []).slice(), reinputs: (n.reinputs || []).slice(), outputs: (n.outputs || []).slice(), steps: (n.steps || []).slice(), order: (n.order || []).slice(),
    notes: (n.notes || []).map(x => ({ title: x.title, text: x.text })), links: n.kind === 'product' ? (n.links || []).slice() : undefined, refer: n.kind === 'process' ? (n.refer || []).slice() : undefined,
    rows: n.kind === 'schedule' ? (n.rows || []).map(r => Object.assign({}, r)) : undefined,
    children: (n.children || []).map(pick), products: (n.products || []).length ? n.products.map(pick) : undefined, schedules: (n.schedules || []).length ? n.schedules.map(pick) : undefined });
  return { format: IO_FORMAT, version: 1, root: pick(data) };
}
/* src에 맞추려면 무엇을 만들고 지워야 하는지 찾는다. 이름이 같은 것을 같은 것으로 본다. */
function planTree(data, src, opt) {
  const all = opt && opt.dropAll;
  /* 되돌릴 때는 파일 이름까지 같아야 같은 것이다. 바꾼 파일 이름도 돌아온다. */
  const file1 = (list, c, used) => (opt && opt.files && list.find(x => !used.has(x) && slug(x.en) === slug(c.en))) || null;
  const alike = (x, c, file) => x.name === c.name || (!(file && opt && opt.files) && slug(x.en) === slug(c.en));
  const pairs = [], drop = [];
  (function walk(s, n, depth) {
    const used = new Set();
    (s.children || []).forEach(c => {
      const item = IO_KINDS[depth] === 'item', m = n ? (!item && file1(n.children, c, used)) || n.children.find(x => !used.has(x) && alike(x, c, item)) : null;
      if (m) used.add(m);
      pairs.push({ s: c, n: m || null, up: s, kind: IO_KINDS[depth] });
      if (depth + 1 < IO_KINDS.length) walk(c, m, depth + 1);
    });
    /* 입출력물과 작업 일정 */
    if (s.kind === 'process') Object.entries(WP.HOLDS).forEach(([kind, at]) => {
      (s[at] || []).forEach(c => { const m = n ? (n[at] || []).find(x => !used.has(x) && alike(x, c, true)) : null; if (m) used.add(m); pairs.push({ s: c, n: m || null, up: s, kind }); });
      if (n && all) (n[at] || []).filter(x => !used.has(x)).forEach(x => drop.push(x));
    });
    if (n) n.children.filter(x => !used.has(x) && (all || x.kind === 'item')).forEach(x => drop.push(x));
  })(src, data, 0);
  return { src, pairs, drop, files: !!(opt && opt.files), renamed: [] };
}
/* 만든 것을 위쪽에 넣고 뺀다. 입출력물과 작업 일정은 작업 페이즈와 따로 둔다. */
const shelve = (up, n) => { const at = WP.HOLDS[n.kind]; if (at) { up[at] = [...(up[at] || []), n].sort((a, b) => (a.id < b.id ? -1 : 1)); } else up.children.push(n); };
const unshelve = (up, n) => { const at = WP.HOLDS[n.kind]; if (at) up[at] = (up[at] || []).filter(x => x !== n); else up.children = up.children.filter(x => x !== n); };
/* 디렉토리의 이름을 바꾼다. 안에 든 것의 id도 함께 바뀐다. */
async function renameDir(store, up, n, name) {
  const old = n.id, id = WP.idIn(up, n.kind, name), rank = x => { const i = n.kind === 'type' ? TYPE_ORDER.indexOf(x.name) : -1; return i < 0 ? 99 : i; };
  await store.rename(up, n, name);
  n.name = name;
  (function walk(x) { x.id = id + x.id.slice(old.length); x.path = WP.fileOf(x); WP.kids(x).forEach(walk); })(n);
  up.children.sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : 1));
  return [old, id];
}
/* 계획대로 만들고 고치고 지운다. 고친 것을 돌려준다. 저장은 부르는 쪽이 한다. */
async function applyPlan(data, store, plan) {
  const local = new Map([[plan.src, data]]), map = {}, touched = new Set(), renamed = [], same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /* 디렉토리 이름부터 되돌린다. 그 이름을 쓰고 있는 것은 잠시 다른 이름으로 비켜 둔다. */
  if (plan.files) for (const p of plan.pairs) {
    if (!p.n || WP.isFile(p.n) || p.n.name === p.s.name) continue;
    const up = WP.index(data).byId[p.n.id.split('/').slice(0, -1).join('/')], held = up.children.find(x => x !== p.n && x.name === p.s.name);
    if (held) { let free = held.name + '_'; while (up.children.some(x => x.name === free)) free += '_'; plan.renamed.push(await renameDir(store, up, held, free)); }
    plan.renamed.push(await renameDir(store, up, p.n, p.s.name));
  }
  const pairs = plan.pairs;
  for (const p of pairs) {
    const up = local.get(p.up), c = p.s;
    let n = p.n;
    if (!n) {
      const name = store.titled || !/^[a-z][a-z0-9_]*$/.test(c.name || '') ? slug(c.en) : c.name;
      n = fromDoc(parse(WP.blankDoc(p.kind, c)), { id: WP.idIn(up, p.kind, name), kind: p.kind });
      n.h = await store.create(up, n);
      shelve(up, n); touched.add(n);
    }
    const want = { ko: c.ko, desc: c.desc || '', inputs: c.inputs || [], reinputs: c.reinputs || [], outputs: c.outputs || [], steps: c.steps || [], notes: c.notes || [] };
    if (n.kind === 'product') want.links = c.links || [];
    if (n.kind === 'schedule') want.rows = (c.rows || []).map(r => Object.assign({}, r));
    if (n.kind === 'process' && c.refer) want.refer = c.refer;
    if (!store.titled) want.en = c.en;
    /* 순서를 모르는 예전 파일이면 있던 순서를 그대로 둔다. */
    if (c.order && WP.ordered(n)) want.order = c.order;
    Object.keys(want).forEach(k => {
      if (k === 'rows' ? same(WP.plainRows(n.rows), WP.plainRows(want.rows)) : same(n[k] || (Array.isArray(want[k]) ? [] : ''), want[k])) return;
      n[k] = Array.isArray(want[k]) ? want[k].slice() : want[k]; touched.add(n);
      if (k === 'ko') renamed.push(n);
    });
    local.set(c, n); map[c.id] = n.id;
  }
  for (const p of pairs) {
    const n = local.get(p.s), when = (p.s.when || []).filter(w => w.text).map(w => ({ text: w.text }));
    if (!same(n.when || [], when)) { n.when = when; touched.add(n); }
  }
  const ix = WP.index(data);
  for (const n of plan.drop) {
    await store.remove(n);
    const up = ix.byId[ix.parent[n.id]];
    unshelve(up, n);
  }
  const after = WP.index(data);
  return [...touched].filter(n => after.byId[n.id] === n);
}

/* 폴더에 쓰기 */
/* 폴더에 쓸 것을 모아 두었다가 한 번에 쓴다. 읽을 때는 모아 둔 것을 먼저 본다. */
function buffer(real) {
  const over = new Map(), ops = [];
  const notFound = () => { const e = new Error('없습니다.'); e.name = 'NotFoundError'; return e; };
  const up = p => p.split('/').slice(0, -1).join('/'), last = p => p.split('/').pop(), join = (a, b) => (a ? a + '/' + b : b);
  /* 위쪽이 지워졌거나 새로 만든 것이면 폴더에 있던 것은 보이지 않는다. */
  const masked = p => { for (let a = up(p); ; a = up(a)) { const s = over.get(a); if (s && (s.kind === 'gone' || s.fresh)) return true; if (!a) return false; } };
  const dirs = new Map();
  const realDir = async (p, create) => {
    if (!create && dirs.has(p)) return dirs.get(p);
    let d = real;
    /* 있는 폴더는 그대로 쓰고, 없는 폴더만 만든다. */
    for (const seg of p ? p.split('/') : []) {
      let next = null;
      try { next = await d.getDirectoryHandle(seg); } catch (e) { if (!create) throw e; }
      d = next || await d.getDirectoryHandle(seg, { create: true });
    }
    dirs.set(p, d);
    return d;
  };
  const inReal = async (p, kind) => { if (masked(p)) return false; try { const d = await realDir(up(p)); if (kind === 'file') await d.getFileHandle(last(p)); else await d.getDirectoryHandle(last(p)); return true; } catch (e) { return false; } };
  const fileAt = p => ({ kind: 'file', name: last(p),
    async getFile() { const s = over.get(p); if (s && s.kind === 'file') return new Blob([s.text]); return (await (await realDir(up(p))).getFileHandle(last(p))).getFile(); },
    async createWritable() { let text = ''; return { write: async t => { text = t instanceof Blob ? t : text + t; }, close: async () => { for (let i = ops.length - 1; i >= 0; i--) if (ops[i].op === 'write' && ops[i].path === p) ops.splice(i, 1); 
      /* 폴더에 있는 것과 같아졌으면 쓸 것이 없다. */
      const cut = ops.findIndex(o => o.op === 'remove' && o.path === p);
      if (!masked(p)) { let had = null; try { had = await (await (await (await realDir(up(p))).getFileHandle(last(p))).getFile()).text(); } catch (e) { had = null; } if (had === text) { if (cut >= 0) ops.splice(cut, 1); over.delete(p); return; } }
      over.set(p, { kind: 'file', text }); ops.push({ op: 'write', path: p, text }); } }; } });
  const dirAt = p => ({ kind: 'directory', name: p ? last(p) : real.name,
    async getDirectoryHandle(name, opt) {
      const q = join(p, name), s = over.get(q);
      if (s && s.kind === 'dir') return dirAt(q);
      if (!s && await inReal(q, 'dir')) return dirAt(q);
      if (!(opt && opt.create)) throw notFound();
      over.set(q, { kind: 'dir', fresh: true }); ops.push({ op: 'mkdir', path: q });
      return dirAt(q);
    },
    async getFileHandle(name, opt) {
      const q = join(p, name), s = over.get(q);
      if ((s && s.kind === 'file') || (!s && await inReal(q, 'file')) || (opt && opt.create)) return fileAt(q);
      throw notFound();
    },
    /* after이면 앞의 것을 모두 쓴 뒤에만 지운다. 옮기다 멈춰도 원래 것이 남는다. */
    async removeEntry(name, opt) {
      const q = join(p, name), was = await inReal(q, 'file') || await inReal(q, 'dir');
      [...over.keys()].forEach(k => { if (k === q || k.startsWith(q + '/')) over.delete(k); });
      let after = !!(opt && opt.after);
      for (let i = ops.length - 1; i >= 0; i--) if (ops[i].path === q || ops[i].path.startsWith(q + '/')) after = !!ops.splice(i, 1)[0].after || after;
      over.set(q, { kind: 'gone' });
      if (was) ops.push({ op: 'remove', path: q, after });
    },
    async* entries() {
      const names = new Map();
      if (!masked(join(p, 'x')) && !(over.get(p) && over.get(p).fresh)) { let d = null; try { d = await realDir(p); } catch (e) { d = null; } if (d) for await (const [n, h] of d.entries()) names.set(n, h.kind); }
      over.forEach((s, k) => { if (up(k) !== p || k === p) return; if (s.kind === 'gone') names.delete(last(k)); else names.set(last(k), s.kind === 'dir' ? 'directory' : 'file'); });
      for (const [n, kind] of names) yield [n, kind === 'directory' ? dirAt(join(p, n)) : fileAt(join(p, n))];
    } });
  /* 쓰고 있는 것. 다 쓰기 전에는 저장한 것으로 세지 않는다. */
  const now = [];
  return { root: dirAt(''), ops, now,
    /* 이름을 바꾸고 아직 쓰지 않은 디렉토리 안인가. */
    move: p => { over.get(p).moved = true; },
    moved: p => { for (let a = p; a; a = up(a)) if ((over.get(a) || {}).moved) return true; return false; },
    discard() { over.clear(); ops.length = 0; dirs.clear(); },
    /* 이 아래에 모아 둔 것을 버리고 폴더에 있는 그대로 둔다. 새로 만든 폴더 안이면 버리지 않는다. */
    restore(p) {
      if (masked(p)) return;
      const under = k => k === p || k.startsWith(p + '/');
      [...over.keys()].filter(under).forEach(k => over.delete(k)); [...dirs.keys()].filter(under).forEach(k => dirs.delete(k));
      for (let i = ops.length - 1; i >= 0; i--) if (under(ops[i].path)) ops.splice(i, 1);
    },
    forget(paths) {
      for (const p of paths) {
        for (let i = ops.length - 1; i >= 0; i--) if (ops[i].path === p || (ops[i].op === 'remove' && p.startsWith(ops[i].path + '/'))) { over.delete(ops[i].path); ops.splice(i, 1); }
      }
    },
    /* 모아 둔 차례대로 쓴다. 쓰지 못한 것은 남긴다. 쓰는 동안 새로 모인 것도 남긴다. */
    async flush() {
      const done = [], left = [], todo = ops.splice(0);
      /* 옮기고 지우는 것은 되도록 뒤로 미룬다. 그 자리에 다시 쓰는 것이 있으면 그 바로 앞까지만 미룬다. */
      todo.filter(o => o.after).forEach(o => { todo.splice(todo.indexOf(o), 1); const at = todo.findIndex(x => x.path === o.path || x.path.startsWith(o.path + '/')); todo.splice(at < 0 ? todo.length : at, 0, o); });
      now.push(...todo);
      for (const o of todo) {
        try {
          const kept = left.find(x => x.op === 'remove' && (o.path === x.path || o.path.startsWith(x.path + '/')));
          if (kept || (o.after && left.length)) throw new Error('앞의 것을 쓰지 못해 미뤘습니다.');
          if (o.op === 'mkdir') await realDir(o.path, true);
          else if (o.op === 'write') { const w = await (await (await realDir(up(o.path), true)).getFileHandle(last(o.path), { create: true })).createWritable(); await w.write(o.text); await w.close(); }
          else { try { await (await realDir(up(o.path))).removeEntry(last(o.path), { recursive: true }); } catch (e) { if (e.name !== 'NotFoundError') throw e; } }
          done.push({ ok: true, title: o.path });
        } catch (e) { left.push(o); done.push({ ok: false, title: o.path, msg: e.message }); }
        now.shift();
      }
      ops.unshift(...left); dirs.clear();
      if (!ops.length) over.clear();
      return done;
    } };
}
/* opt.buffered이면 저장을 부를 때까지 폴더에 쓰지 않는다. */
function folderStore(handle, opt) {
  const real = handle, buf = opt && opt.buffered ? buffer(handle) : null;
  if (buf) handle = buf.root;
  const child = async (dir, name) => { try { return await dir.getDirectoryHandle(name); } catch (e) { return null; } };
  const write = async (dir, name, text) => { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close(); };
  const read = async (dir, name) => { try { return await (await (await dir.getFileHandle(name)).getFile()).text(); } catch (e) { return null; } };
  const fileName = n => (WP.isFile(n) ? n.name + '.md' : 'README.md');
  /* 있는 폴더는 그대로 쓰고, 없는 폴더만 만든다. */
  const filesDir = async (at, create) => {
    let d = buf && buf.moved(at) ? handle : real;
    for (const seg of at.split('/').concat('files')) { let next = null; try { next = await d.getDirectoryHandle(seg); } catch (e) { if (!create) throw e; } d = next || await d.getDirectoryHandle(seg, { create: true }); }
    return d;
  };
  const getFile = async (at, name) => { try { return await (await (await filesDir(at)).getFileHandle(name)).getFile(); } catch (e) { return null; } };
  const putFile = async (at, name, blob) => { const w = await (await (await filesDir(at, true)).getFileHandle(name, { create: true })).createWritable(); await w.write(blob); await w.close(); };
  const text = n => serialize(WP.toDoc(n, n.doc, linkable(n)));
  /* 작업 항목은 작업 유형 디렉토리 안의 파일이다. 나머지는 README.md를 둔 디렉토리다. */
  const fill = async (parent, kind, next) => {
    const found = [];
    for await (const [name, h] of parent.h.dir.entries()) {
      if (kind === 'item' ? h.kind === 'file' && name.endsWith('.md') && name !== 'README.md' : h.kind === 'directory' && (kind !== 'phase' || !Object.values(WP.SHELVES).includes(name))) found.push([name.replace(/\.md$/, ''), h]);
    }
    /* 여럿을 함께 읽는다. 하나씩 읽으면 문서가 많을 때 느리다. 순서는 이름순 그대로다. */
    const got = await Promise.all(found.sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(async ([name, h]) => {
      const dir = kind === 'item' ? parent.h.dir : h, t = await read(dir, kind === 'item' ? name + '.md' : 'README.md');
      if (t === null) return null;
      const n = fromDoc(parse(t), { id: `${parent.id}/${name}`, kind, h: kind === 'item' ? { dir, at: parent.h.at } : { dir, up: parent.h.dir, at: `${parent.h.at}/${name}` } });
      if (next) await next(n);
      return n;
    }));
    parent.children.push(...got.filter(Boolean));
  };
  const api = {
    label: real.name || '폴더',
    deferred: !!buf,
    /* 그림 파일은 따라 바뀌는 것이라 세지 않는다. */
    count: () => (buf ? new Set([...buf.now, ...buf.ops].filter(o => o.op !== 'mkdir').map(o => o.path).filter(p => !/\.(bpmn|svg)$/.test(p))).size : 0),
    flush: () => buf.flush(),
    discard: () => buf && buf.discard(), restore: q => buf && buf.restore(q),
    /* 모아 둔 것을 빼고 지금 폴더에 있는 것을 읽는다. forget은 그 파일에 쓰려던 것을 버린다. */
    peek: buf ? () => folderStore(real).load() : null,
    forget: paths => buf.forget(paths),
    /* 처음 여는 폴더인가. work_process/README.md가 없으면 그렇다. */
    async fresh() { const base = await child(handle, 'work_process'); return !base || (await read(base, 'README.md')) === null; },
    /* 처음 여는 폴더에 정의를 적은 work_process/README.md를 만든다. */
    async init(guide) { await write(await real.getDirectoryHandle('work_process', { create: true }), 'README.md', guide); },
    async load() {
      const base = await child(handle, 'work_process'), t = base && await read(base, 'README.md');
      if (!base) throw new Error('이 폴더에는 work_process 폴더가 없습니다. 저장소의 맨 위 폴더를 선택해야 합니다.');
      if (t === null) throw new Error('work_process/README.md가 없습니다.');
      const root = fromDoc(parse(t), { id: 'work_process', kind: 'root', h: { dir: base, at: 'work_process' } });
      const rank = x => { const i = TYPE_ORDER.indexOf(x.name); return i < 0 ? 99 : i; };
      await fill(root, 'process', async proc => {
        await fill(proc, 'phase', async phase => {
          await fill(phase, 'type', type => fill(type, 'item'));
          phase.children.sort((a, b) => rank(a) - rank(b));
        });
        for (const [kind, shelf] of Object.entries(WP.SHELVES)) {
        const dir = await child(proc.h.dir, shelf), names = [], at = `${proc.h.at}/${shelf}`;
        if (!dir) continue;
        for await (const [name, h] of dir.entries()) if (h.kind === 'file' && name.endsWith('.md') && name !== 'README.md') names.push(name.replace(/\.md$/, ''));
        proc[WP.HOLDS[kind]] = await Promise.all(names.sort().map(async name => fromDoc(parse(await read(dir, name + '.md')), { id: WP.idIn(proc, kind, name), kind, h: { dir, at } })));
        }
      });
      return root;
    },
    save: (n, ix) => write(n.h.dir, fileName(n), text(n, ix)),
    async create(parent, n) {
      if (WP.SHELVES[n.kind]) {
        const shelf = WP.SHELVES[n.kind], dir = await parent.h.dir.getDirectoryHandle(shelf, { create: true });
        await write(dir, n.name + '.md', serialize(n.doc));
        return { dir, at: `${parent.h.at}/${shelf}` };
      }
      if (n.kind !== 'item') {
        const dir = await parent.h.dir.getDirectoryHandle(n.name, { create: true });
        await write(dir, 'README.md', serialize(n.doc));
        return { dir, up: parent.h.dir, at: `${parent.h.at}/${n.name}` };
      }
      await write(parent.h.dir, n.name + '.md', serialize(n.doc));
      return { dir: parent.h.dir, at: parent.h.at };
    },
    /* 작업 항목은 파일을, 나머지는 디렉토리를 통째로 지운다. */
    remove: n => (WP.isFile(n) ? n.h.dir.removeEntry(n.name + '.md') : n.h.up.removeEntry(n.name, { recursive: true })),
    async move(n, type, name) {
      if (WP.SHELVES[n.kind]) { await write(n.h.dir, name + '.md', serialize(n.doc)); await n.h.dir.removeEntry(n.name + '.md'); return n.h; }
      await write(type.h.dir, name + '.md', serialize(n.doc));
      await n.h.dir.removeEntry(n.name + '.md');
      /* 링크한 파일은 옮긴 곳에도 둔다. 다른 작업 항목이 같이 쓸 수 있어 원래 것은 그대로 둔다. */
      if (n.h.at !== type.h.at) for (const f of filesOf(n)) { const b = await getFile(n.h.at, f); if (b) await putFile(type.h.at, f, b); }
      return { dir: type.h.dir, at: type.h.at };
    },
    /* 디렉토리를 통째로 새 이름으로 베끼고 이전 것을 지운다. 그림 파일은 저장할 때 새 이름으로 다시 만든다.
       링크한 파일은 저장하기 전에도 폴더에 바로 쓰므로 폴더에 있는 것도 함께 베낀다. */
    async rename(up, n, name) {
      if (await child(up.h.dir, name)) throw new Error(`${name} 디렉토리가 이미 있습니다.`);
      const pics = n.kind === 'process' ? ['.bpmn', '.svg'].map(x => n.name + x) : [];
      const put = async (dir, x, h) => { const w = await (await dir.getFileHandle(x, { create: true })).createWritable(); await w.write(new Blob([await (await h.getFile()).arrayBuffer()])); await w.close(); };
      const copy = async (from, to, at, top) => {
        const got = new Set();
        for await (const [x, h] of from.entries()) {
          got.add(x);
          if (h.kind === 'directory') await copy(h, await to.getDirectoryHandle(x, { create: true }), `${at}/${x}`);
          else if (!(top && pics.includes(x))) await put(to, x, h);
        }
        if (!buf || got.has('files')) return;
        let up1 = null; try { up1 = await filesDir(at); } catch (e) { return; }
        const into = await to.getDirectoryHandle('files', { create: true });
        for await (const [x, h] of up1.entries()) if (h.kind === 'file') await put(into, x, h);
      };
      const dir = await up.h.dir.getDirectoryHandle(name, { create: true });
      try { await copy(n.h.dir, dir, n.h.at, true); } catch (e) { await up.h.dir.removeEntry(name, { recursive: true }); throw e; }
      await up.h.dir.removeEntry(n.name, { recursive: true, after: true });
      if (buf) buf.move(`${up.h.at}/${name}`);
      const place = async (x, d, over, at) => {
        x.h = { dir: d, up: over, at };
        for (const c of x.children || []) if (c.kind === 'item') c.h = { dir: d, at }; else await place(c, await d.getDirectoryHandle(c.name), d, `${at}/${c.name}`);
        for (const [kind, shelf] of Object.entries(WP.SHELVES)) { const l = x[WP.HOLDS[kind]] || []; if (!l.length) continue; const s = await d.getDirectoryHandle(shelf); l.forEach(c => { c.h = { dir: s, at: `${at}/${shelf}` }; }); }
      };
      await place(n, dir, up.h.dir, `${up.h.at}/${name}`);
    },
    /* 링크한 파일은 그 문서 옆 files 폴더에 둔다. 저장을 기다리지 않고 바로 쓴다. 이름을 바꾸고 저장하지 않은 디렉토리에는 저장할 때 쓴다. */
    getFile: (n, name) => getFile(n.h.at, name),
    putFile: (n, name, blob) => putFile(n.h.at, name, blob),
    /* on은 쓰는 동안 지워지지 않았는지 본다. 지운 디렉토리가 다시 생기지 않게 한다. */
    async artifacts(ix, on = () => true) {
      for (const proc of ix.all.filter(n => n.kind === 'process')) {
        const g = WP.graph(ix, proc);
        if (on(proc)) await write(proc.h.dir, proc.name + '.bpmn', WP.toBpmn(g));
        if (on(proc)) await write(proc.h.dir, proc.name + '.svg', WP.toSvg(g));
      }
    },
  };
  /* 쓰는 일은 한 줄로 세운다. 함께 쓰면 먼저 시작한 옛 내용이 나중에 써질 수 있다. */
  let line = Promise.resolve();
  ['save', 'create', 'remove', 'move', 'rename', 'flush'].forEach(k => { const f = api[k]; api[k] = (...a) => { const r = line.then(() => f(...a)); line = r.catch(() => {}); return r; }; });
  /* 그림 파일은 마지막 것만 있으면 된다. 뒤에 또 쓸 것이 밀려 있으면 건너뛴다. */
  let last = 0;
  const draw = api.artifacts;
  api.artifacts = (ix, on) => { const mine = ++last; const r = line.then(() => (mine === last ? draw(ix, on) : undefined)); line = r.catch(() => {}); return r; };
  /* 밀린 것이 모두 끝날 때까지 기다린다. 끝나면서 새로 맡기는 것도 기다린다. */
  api.idle = async () => { for (let l = null; l !== line;) { l = line; await l; await new Promise(r => setTimeout(r, 0)); } };
  return api;
}

/* Confluence 하위 페이지에 쓰기. 페이지 제목이 영문 이름이고, 깊이가 종류를 정한다. */
function confluenceStore(env) {
  const KINDS = ['process', 'phase', 'type', 'item'], MAX_PAGES = 3000, CONC = 4, SECTIONS = WP.ORDER;
  let prefix = '', space = '', count = 0;
  const dirty = new Set(), removed = [];
  const strip = t => String(t).replace(/^\s*\[[^\]]*\]\s*/, '');
  const key = t => strip(t).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const titleOf = n => (n.h && n.h.title && !n.h.moved ? n.h.title : (prefix ? prefix + ' ' : '') + n.en);
  const url = id => `${env.base}/pages/viewpage.action?pageId=${id}`;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  async function api(method, path, body) {
    const headers = Object.assign({ Accept: 'application/json' }, env.headers || {});
    if (method !== 'GET') headers['X-Atlassian-Token'] = 'no-check';
    if (body) headers['Content-Type'] = 'application/json; charset=utf-8';
    const r = await fetch(env.base + '/rest/api/content' + path, { method, credentials: 'same-origin', headers, body: body ? JSON.stringify(body) : undefined });
    const raw = await r.text();
    let d = null;
    try { d = raw ? JSON.parse(raw) : null; } catch (e) { d = null; }
    if (!r.ok) throw new Error(`${r.status} ${(d && d.message) || (r.status === 401 || r.status === 403 ? '권한이 없습니다' : '요청이 실패했습니다')}`);
    return d;
  }
  async function children(id) {
    const all = [], lim = 100;
    /* 서버가 달라는 수보다 적게 줄 수 있다. 받은 만큼만 나아간다. */
    for (let start = 0; ; ) {
      const d = await api('GET', `/${id}/child/page?limit=${lim}&start=${start}`), r = (d && d.results) || [];
      all.push(...r); start += r.length;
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
  const decode = html => {
    if (typeof document !== 'undefined') { const t = document.createElement('textarea'); t.innerHTML = html; return t.value; }
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
    return String(html).replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, c) => (c[0] === '#' ? String.fromCodePoint(c[1].toLowerCase() === 'x' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10)) : named[c] !== undefined ? named[c] : m));
  };
  const plain = html => decode(String(html).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, c) => esc(c)).replace(/<[^>]*>/g, '')).replace(/[\u00a0\u200b\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  function readBody(s) {
    const els = top(s), firstHead = els.findIndex(e => /^h[1-6]$/.test(e.name));
    const ps = els.slice(0, firstHead < 0 ? els.length : firstHead).filter(e => e.name === 'p' && plain(s.slice(e.inner, e.innerEnd)));
    /* 국문 이름 다음의 문단이 모두 설명이다. 문단은 빈 줄로, 문단 안의 줄바꿈은 줄바꿈으로 읽는다. */
    const descEls = ps.slice(1), par = e => s.slice(e.inner, e.innerEnd).split(/<br\s*\/?>/i).map(plain).filter(Boolean).join('\n');
    const out = { koEl: ps[0], descEls, ko: ps[0] ? plain(s.slice(ps[0].inner, ps[0].innerEnd)) : '', desc: descEls.map(par).filter(Boolean).join('\n\n'), sec: {}, notes: [] };
    /* 다른 제목은 설명이다. 다음 제목 앞까지를 글로 읽는다. 문단은 빈 줄로, 목록은 `- `나 번호로 읽는다. */
    const block = e => (e.name === 'p' ? par(e) : /^[uo]l$/.test(e.name) ? (s.slice(e.inner, e.innerEnd).match(/<li\b[^>]*>[\s\S]*?<\/li>/g) || []).map((li, k) => (e.name === 'ol' ? `${k + 1}. ` : '- ') + plain(li)).join('\n') : plain(s.slice(e.start, e.end)));
    els.forEach((e, i) => {
      if (!/^h[1-6]$/.test(e.name)) return;
      const title = plain(s.slice(e.inner, e.innerEnd)).replace(/^[\d.]+\s*/, '');
      if (!SECTIONS.includes(title)) {
        if (!title) return;
        let j = i + 1; while (j < els.length && !/^h[1-6]$/.test(els[j].name)) j++;
        const body = els.slice(i + 1, j);
        out.notes.push({ title, text: body.map(block).filter(Boolean).join('\n\n'), start: e.start, end: body.length ? body[body.length - 1].end : e.end });
        return;
      }
      if (out.sec[title]) return;
      const ul = els[i + 1] && /^[uo]l$/.test(els[i + 1].name) ? els[i + 1] : null, list = [];
      if (ul) s.slice(ul.inner, ul.innerEnd).replace(/<li\b[^>]*>([\s\S]*?)<\/li>/g, (_, li) => {
        const m = /ri:content-title="([^"]*)"/.exec(li), text = title === '입력' || title === '재입력' || title === '출력' ? lineOf(li) : plain(li);
        if (m) list.push({ title: decode(m[1]), text }); else if (text) list.push({ text });
      });
      out.sec[title] = { h: e, ul, list };
    });
    return out;
  }
  /* 목록 한 줄을 읽는다. 링크는 `[이름](주소)`로 읽는다. */
  function lineOf(li) {
    const keep = [], hold = md => { keep.push(md); return `\u0001${keep.length - 1}\u0001`; }, clean = x => plain(x).replace(/[\[\]]/g, '');
    const html = li.replace(/<ac:link\b[^>]*>([\s\S]*?)<\/ac:link>/g, (all, inner) => {
      const f = /<ri:attachment\b[^>]*ri:filename="([^"]*)"/.exec(inner);
      if (!f) return all;
      const file = decode(f[1]), body = /<ac:(?:plain-text-)?link-body>([\s\S]*?)<\/ac:(?:plain-text-)?link-body>/.exec(inner);
      return hold(`[${(body && clean(body[1])) || file}](${WP.fileLink(file)})`);
    }).replace(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (all, href, inner) => (clean(inner) ? hold(`[${clean(inner)}](${decode(href).replace(/[\s()]/g, encodeURIComponent)})`) : all));
    return plain(html).replace(/\u0001(\d+)\u0001/g, (_, i) => keep[i]);
  }
  const cdata = t => '<![CDATA[' + String(t).replace(/\]\]>/g, ']]]]\x3e<![CDATA[>') + ']]\x3e';

  /* 페이지 본문은 그 문서의 md다. Numbered Headings 매크로로 감싼 Markdown 매크로에 넣는다.
     이미 감싼 페이지를 읽으면 그 매크로를 본으로 삼는다. 매크로 이름이나 설정이 달라도 새 페이지가 그대로 따른다. */
  const OPEN = '<ac:plain-text-body>', CLOSE = '</ac:plain-text-body>';
  let wrap = { head: '<ac:structured-macro ac:name="numberedheadings"><ac:rich-text-body><ac:structured-macro ac:name="markdown">' + OPEN, tail: CLOSE + '</ac:structured-macro></ac:rich-text-body></ac:structured-macro>', learned: false };
  function mdAt(s) {
    let from = 0;
    for (;;) {
      const a = s.indexOf(OPEN, from), b = a < 0 ? -1 : s.indexOf(CLOSE, a);
      if (b < 0) return null;
      const start = a + OPEN.length, text = s.slice(start, b).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, c) => c);
      if (/^\s*# \S/.test(text)) return { start, end: b, text: text.replace(/^\s+/, '') };
      from = b + CLOSE.length;
    }
  }
  function learn(s, at) {
    if (wrap.learned) return;
    const el = top(s).find(e => e.start <= at.start && e.end >= at.end);
    if (!el) return;
    const clean = t => t.replace(/\s+ac:macro-id="[^"]*"/g, '');
    wrap = { head: clean(s.slice(el.start, at.start)), tail: clean(s.slice(at.end, el.end)), learned: true };
  }
  /* `files/파일 이름`은 그 페이지의 첨부 파일 주소로 적고, 읽을 때 되돌린다. 주소에는 호스트를 적지 않는다. */
  const mdOf = (n, id) => {
    const md = serialize(WP.toDoc(n, n.doc || (n.doc = parse('# ' + n.en + '\n' + n.ko + '\n')), linkable(n)));
    return id ? md.replace(/\]\((files\/[^)\s]+)\)/g, (all, u) => `](${fileUrl(id, WP.fileOfLink(u)).replace(/^https?:\/\/[^/]+/, '').replace(/[()]/g, c => '%' + c.charCodeAt(0).toString(16))})`) : md;
  };
  const mdIn = (text, id) => text.replace(new RegExp('\\]\\([^()\\s]*/download/attachments/' + id + '/([^()\\s?#]+)[^()\\s]*\\)', 'g'), (all, name) => { try { return `](${WP.fileLink(decodeURIComponent(name))})`; } catch (e) { return all; } });
  function writeBody(s, n, id) {
    const md = cdata(mdOf(n, id)), at = mdAt(s);
    return at ? s.slice(0, at.start) + md + s.slice(at.end) : wrap.head + md + wrap.tail;
  }

  function nodeOf(page, parent, kind) {
    const en = strip(page.title), body = (page.body && page.body.storage && page.body.storage.value) || '', at = mdAt(body);
    if (at) {
      learn(body, at);
      const n = fromDoc(parse(mdIn(at.text, page.id)), { id: parent.id + '/' + slug(en), kind, children: [] });
      n.en = en; n.ko = n.ko || en; n.path = page.title; n.url = url(page.id); n.h = { id: String(page.id), base: body, title: page.title };
      return n;
    }
    /* 예전 모습의 페이지다. 읽기만 하고, 저장하면 새 모습으로 바꾼다. */
    const b = readBody(body), n = legacyOf(page, parent, kind, en, body, b);
    dirty.add(n);
    return n;
  }
  function legacyOf(page, parent, kind, en, body, b) {
    const list = t => ((b.sec[t] || {}).list || []);
    return { id: parent.id + '/' + slug(en), kind, name: slug(en), en, ko: b.ko || en, desc: b.desc, children: [], path: page.title, url: url(page.id),
      when: list('시점').map(x => (x.title ? { title: x.title } : { text: x.text })), inputs: list('입력').map(x => x.text), reinputs: list('재입력').map(x => x.text), outputs: list('출력').map(x => x.text), steps: list('작업 스텝').map(x => x.text), notes: b.notes.map(x => ({ title: x.title, text: x.text })),
      h: { id: String(page.id), base: body, title: page.title } };
  }
  async function fill(parent, depth) {
    if (depth >= KINDS.length) return;
    const kids = await children(parent.h.id);
    count += kids.length;
    if (count > MAX_PAGES) throw new Error(`페이지가 ${MAX_PAGES}개를 넘습니다.`);
    parent.children = await pool(kids, async k => nodeOf(await fresh(k.id), parent, KINDS[depth]));
    /* 작업 프로세스 아래의 페이지에 `## 링크`가 있고 입력과 출력이 없으면 입출력물이다. `## 일정`에 작업 항목 칸이 있는 표가 있으면 작업 일정이다. */
    if (KINDS[depth] === 'phase') {
      const has = (n, t) => !!n.doc && n.doc.sections.some(x => x.title === t), io = n => has(n, '입력') || has(n, '출력');
      const kindOf = n => (!n.doc || io(n) ? '' : has(n, WP.LINKS) ? 'product' : WP.isPlan(n.doc) ? 'schedule' : '');
      const all = parent.children.map(n => [n, kindOf(n)]);
      Object.entries(WP.HOLDS).forEach(([kind, at]) => {
        const shelf = all.filter(x => x[1] === kind).map(([n]) => Object.assign(fromDoc(n.doc, { id: WP.idIn(parent, kind, slug(n.en)), kind, h: n.h }), { en: n.en, ko: n.ko, path: n.path, url: n.url }));
        if (shelf.length) parent[at] = shelf.sort((a, b) => (a.id < b.id ? -1 : 1));
      });
      parent.children = all.filter(x => !x[1]).map(x => x[0]);
    }
    if (KINDS[depth] === 'type') {
      const rank = t => { const i = TYPE_ORDER.findIndex(x => t.name === x || t.name.endsWith('_' + x)); return i < 0 ? 99 : i; };
      parent.children = parent.children.map((c, i) => [c, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]);
    }
    await pool(parent.children, c => fill(c, depth + 1));
  }
  const depthOf = (n, ix) => ix.ancestors(n.id).length;
  /* 링크한 파일은 그 페이지의 첨부 파일이다. */
  const fileUrl = (id, name) => `${env.base}/download/attachments/${id}/${encodeURIComponent(name)}`;
  async function upload(id, name, blob) {
    const list = await api('GET', `/${id}/child/attachment?filename=${encodeURIComponent(name)}`), old = ((list && list.results) || [])[0];
    const form = new FormData();
    form.append('file', blob, name); form.append('minorEdit', 'true');
    const up = await fetch(`${env.base}/rest/api/content/${id}/child/attachment${old ? `/${old.id}/data` : ''}`, { method: 'POST', credentials: 'same-origin', headers: Object.assign({ 'X-Atlassian-Token': 'nocheck' }, env.headers || {}), body: form });
    if (!up.ok) throw new Error(`${up.status} 첨부 파일을 올리지 못했습니다 (${name}).`);
  }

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
      (function walk(n) { byTitle[key(n.path)] = n.id; WP.kids(n).forEach(walk); })(root);
      (function walk(n) { /* 예전에 시점에 건 링크는 버린다. 순서는 입력이 정한다. */ n.when = n.when.filter(w => !w.title); n.children.forEach(walk); })(root);
      return root;
    },
    save(n) { if (n.h && !n.h.isNew && !n.h.root) dirty.add(n); },
    create: (parent, n) => { n.path = (prefix ? prefix + ' ' : '') + n.en; return { isNew: true }; },
    /* 하위 페이지부터 지운다. */
    remove(n) {
      (function walk(x) { WP.kids(x).forEach(walk); dirty.delete(x); if (x.h && !x.h.isNew) removed.push({ id: x.h.id, title: x.h.title }); })(n);
    },
    move(n) { if (!n.h.isNew) { n.h.moved = true; dirty.add(n); } return n.h; },
    /* 있는 페이지에는 바로 올린다. 새 작업 항목은 페이지가 없으므로 저장할 때 올린다. */
    async getFile(n, name) {
      if (n.h.isNew) return (n.h.files || {})[name] || null;
      const r = await fetch(fileUrl(n.h.id, name), { credentials: 'same-origin', cache: 'no-cache', headers: env.headers || {} });
      return r.ok ? r.blob() : null;
    },
    async putFile(n, name, blob) { if (n.h.isNew) (n.h.files = n.h.files || {})[name] = blob; else await upload(n.h.id, name, blob); },
    /* 저장. 페이지마다 다시 읽어 읽은 뒤 바뀌지 않았는지 확인하고, 버전을 하나 올려 쓴다. */
    async flush(message, ix) {
      const log = [], renamed = new Set();
      const version = d => { const v = { number: d.version.number + 1 }; if (message) v.message = message; return v; };
      /* Confluence는 한 스페이스에 같은 제목을 둘 수 없다. 다른 작업 프로세스와 제목이 겹치면 대괄호에 작업 프로세스 이름을 넣는다. 읽을 때는 대괄호를 뗀다. */
      const wide = n => { const proc = ix.byId[ix.processOf(n.id)], inner = [prefix.replace(/^\[|\]$/g, ''), proc ? proc.en.replace(/\s*Work Process$/i, '') : ''].filter(Boolean).join(' '); return `[${inner}] ${n.en}`; };
      const titled = async (n, send) => {
        try { return await send(titleOf(n)); } catch (e) { if (!/^400 /.test(e.message) || n.kind === 'process' || wide(n) === titleOf(n)) throw e; return send(wide(n)); }
      };
      const put = async n => {
        const d = await fresh(n.h.id), now = d.body.storage.value;
        const ours = n.when.some(w => renamed.has(w.ref));
        if (now !== n.h.base && !ours) throw new Error('읽은 뒤에 페이지가 바뀌었습니다. 다시 읽어야 합니다.');
        const body = { id: n.h.id, type: d.type || 'page', title: d.title, version: version(d), body: { storage: { value: writeBody(now, n, n.h.id), representation: 'storage' } } };
        if (n.h.moved) body.ancestors = [{ id: ix.byId[ix.parent[n.id]].h.id }];
        if (n.h.moved) await titled(n, title => api('PUT', `/${n.h.id}`, Object.assign({}, body, { title }))); else await api('PUT', `/${n.h.id}`, body);
        const after = await fresh(n.h.id);
        if (n.h.moved) renamed.add(n.id);
        n.h = { id: n.h.id, base: after.body.storage.value, title: after.title };
        n.path = after.title; n.url = url(n.h.id);
      };
      const post = async n => {
        const parent = ix.byId[ix.parent[n.id]];
        if (!parent.h.id) throw new Error('상위 페이지가 만들어지지 않았습니다.');
        const d = await titled(n, title => api('POST', '', { type: 'page', title, space: { key: space }, ancestors: [{ id: parent.h.id }], body: { storage: { value: writeBody('', n, ''), representation: 'storage' } } }));
        let after = await fresh(d.id);
        const held = n.h.files || {}, id = String(d.id);
        for (const name of Object.keys(held)) await upload(id, name, held[name]);
        /* 첨부 파일 주소는 페이지가 생겨야 정해진다. 링크한 파일이 있으면 한 번 더 쓴다. */
        if (filesOf(n).length) {
          await api('PUT', `/${id}`, { id, type: after.type || 'page', title: after.title, version: version(after), body: { storage: { value: writeBody(after.body.storage.value, n, id), representation: 'storage' } } });
          after = await fresh(id);
        }
        n.h = { id, base: after.body.storage.value, title: after.title };
        n.path = after.title; n.url = url(n.h.id);
      };
      const run = async (title, fn, done) => {
        try { await fn(); if (done) done(); log.push({ title, ok: true }); } catch (e) { log.push({ title, ok: false, msg: e.message }); }
      };
      const olds = [...dirty].filter(n => ix.byId[n.id] === n);
      for (const n of olds.filter(n => n.h.moved)) await run(titleOf(n), () => put(n), () => dirty.delete(n));
      for (const n of ix.all.filter(n => n.h && n.h.isNew).sort((a, b) => depthOf(a, ix) - depthOf(b, ix))) await run(titleOf(n), () => post(n));
      for (const n of olds.filter(n => dirty.has(n))) await run(titleOf(n), () => put(n), () => dirty.delete(n));
      for (const r of removed.slice()) await run(r.title + ' 삭제', () => api('DELETE', `/${r.id}`), () => removed.splice(removed.indexOf(r), 1));
      return log;
    },
    /* 이 편집기를 새 것으로 바꾼다. source가 파일이면 첨부 파일을 그 파일로 바꾼다.
       source가 페이지면 그 페이지의 첨부 파일과 HTML Macro를 가져온다. 나머지 본문은 그대로 둔다. */
    async update(source) {
      const FILE = 'work_process_editor.js', MARK = NAME + ' loader', end = '</ac:structured-macro>';
      const get = id => fetch(`${env.base}/download/attachments/${id}/${FILE}`, { credentials: 'same-origin', cache: 'no-cache', headers: env.headers || {} });
      const verOf = text => (/const VER = '(\d[^']*)'/.exec(text) || [])[1] || '';
      const attach = async (blob, text, note) => {
        const ours = await get(env.id);
        if (ours.ok && (await ours.text()) === text) return false;
        const list = await api('GET', `/${env.id}/child/attachment?filename=${encodeURIComponent(FILE)}`), old = ((list && list.results) || [])[0];
        const form = new FormData();
        form.append('file', blob, FILE); form.append('minorEdit', 'true'); form.append('comment', note);
        const up = await fetch(`${env.base}/rest/api/content/${env.id}/child/attachment${old ? `/${old.id}/data` : ''}`, { method: 'POST', credentials: 'same-origin', headers: Object.assign({ 'X-Atlassian-Token': 'nocheck' }, env.headers || {}), body: form });
        if (!up.ok) throw new Error(`${up.status} 첨부 파일을 올리지 못했습니다.`);
        return true;
      };
      if (typeof source !== 'string') {
        const text = await source.text(), ver = verOf(text);
        if (!ver || !text.includes(NAME)) throw new Error(`${FILE}이 아닙니다.`);
        return (await attach(source, text, `${NAME} ${ver}`)) ? `${ver}로 바꿨습니다 (첨부 파일). 페이지를 새로 고치면 적용됩니다.` : '이미 같은 편집기입니다.';
      }
      const find = body => {
        const i = body.indexOf(MARK);
        if (i < 0) return null;
        const a = body.lastIndexOf('<ac:structured-macro', i), b = body.indexOf(end, i);
        return a < 0 || b < 0 ? null : { a, b: b + end.length };
      };
      const m = /^\d+$/.test(source) ? [0, source] : /[?&]pageId=(\d+)/.exec(source) || /\/pages\/(\d+)/.exec(source);
      if (!m) throw new Error('페이지 ID나 페이지 주소를 적어야 합니다.');
      if (m[1] === String(env.id)) throw new Error('이 페이지 자신입니다.');
      const theirs = await get(m[1]);
      if (!theirs.ok) throw new Error(`그 페이지에는 첨부 파일 ${FILE}이 없습니다.`);
      const blob = await theirs.blob(), text = await blob.text(), ver = verOf(text), note = `${NAME} ${ver} (page ${m[1]})`;
      const src = (await fresh(m[1])).body.storage.value, from = find(src);
      if (!from) throw new Error('그 페이지에는 편집기의 HTML Macro가 없습니다.');
      const done = [];
      if (await attach(blob, text, note)) done.push('첨부 파일');
      const d = await fresh(env.id), now = d.body.storage.value, to = find(now);
      if (!to) throw new Error('이 페이지에서 편집기의 HTML Macro를 찾지 못했습니다.');
      const out = now.slice(0, to.a) + src.slice(from.a, from.b).replace(/\sac:macro-id="[^"]*"/, '') + now.slice(to.b);
      if (out !== now) {
        await api('PUT', `/${env.id}`, { id: String(env.id), type: d.type || 'page', title: d.title, version: { number: d.version.number + 1, message: note }, body: { storage: { value: out, representation: 'storage' } } });
        done.push('HTML Macro');
      }
      return done.length ? `${ver}로 바꿨습니다 (${done.join(', ')}). 페이지를 새로 고치면 적용됩니다.` : '이미 같은 편집기입니다.';
    },
  };
}
/* 로컬 서버의 파일을 폴더 핸들처럼 쓴다. folderStore가 그대로 읽고 쓴다. */
/* 폴더 목록은 잠깐 기억한다. 파일마다 목록을 다시 묻지 않으려는 것이다. 쓰면 잊는다. */
function httpDir(api, path, name, seen) {
  path = path || ''; seen = seen || new Map();
  const url = (op, p, extra) => `${api}/${op}?path=${encodeURIComponent(p)}${extra || ''}`, join = n => (path ? path + '/' + n : n);
  const call = async (method, u, body) => { if (method !== 'GET') seen.clear(); const r = await fetch(u, { method, body }); if (!r.ok) throw new Error(`${r.status} ${await r.text()}`); return r; };
  const file = n => ({
    kind: 'file', name: n,
    getFile: async () => (await call('GET', url('file', join(n)))).blob(),
    createWritable: async () => { const parts = []; return { write: async t => { parts.push(t); }, close: () => call('PUT', url('file', join(n)), new Blob(parts)) }; },
  });
  const list = () => {
    const hit = seen.get(path);
    if (hit && Date.now() - hit.at < 2000) return hit.got;
    const got = call('GET', url('list', path)).then(r => r.json());
    seen.set(path, { at: Date.now(), got }); got.catch(() => seen.delete(path));
    return got;
  };
  return {
    kind: 'directory', name: name || path.split('/').pop() || '폴더',
    async* entries() { for (const e of await list()) yield [e.name, e.kind === 'directory' ? httpDir(api, join(e.name), e.name, seen) : file(e.name)]; },
    async getDirectoryHandle(n, o) {
      if (o && o.create) await call('POST', url('dir', join(n)));
      else if (!(await list()).some(e => e.name === n && e.kind === 'directory')) throw new Error('없는 폴더입니다.');
      return httpDir(api, join(n), n, seen);
    },
    async getFileHandle(n, o) {
      if (!(o && o.create) && !(await list()).some(e => e.name === n && e.kind === 'file')) throw new Error('없는 파일입니다.');
      return file(n);
    },
    removeEntry: (n, o) => call('DELETE', url('entry', join(n), o && o.recursive ? '&recursive=1' : '')),
  };
}
return { shelve, unshelve, NAME, slug, linkable, filesOf, IO_FORMAT, exportTree, planTree, applyPlan, renameDir, folderStore, confluenceStore, httpDir };
});
