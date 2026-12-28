#!/usr/bin/env node
/* work_process/ 의 README.md를 읽어 BPMN, SVG, 편집기를 만든다. */
const fs = require('fs'), path = require('path');
const WP = require('./core.js');
const ROOT = path.dirname(__dirname);

function node(id, kind) {
  const file = path.join(ROOT, WP.fileOf({ id, kind }));
  return fs.existsSync(file) ? WP.fromDoc(WP.parse(fs.readFileSync(file, 'utf8')), { id, kind }) : null;
}
function names(id, files) {
  return fs.readdirSync(path.join(ROOT, id), { withFileTypes: true })
    .filter(e => (files ? e.isFile() && e.name.endsWith('.md') && e.name !== 'README.md' : e.isDirectory()))
    .map(e => e.name.replace(/\.md$/, '')).sort();
}
function load() {
  const rank = t => { const i = WP.TYPE_ORDER.indexOf(t.name); return i < 0 ? 99 : i; };
  const fill = (parent, kind, next) => names(parent.id, kind === 'item').filter(name => kind !== 'phase' || !Object.values(WP.SHELVES).includes(name)).forEach(name => {
    const n = node(`${parent.id}/${name}`, kind);
    if (n) { parent.children.push(n); if (next) next(n); }
  });
  const root = node('work_process', 'root');
  fill(root, 'process', proc => {
    fill(proc, 'phase', phase => {
      fill(phase, 'type', type => fill(type, 'item'));
      phase.children.sort((a, b) => rank(a) - rank(b));
    });
    Object.entries(WP.SHELVES).forEach(([kind, dir]) => {
      const shelf = `${proc.id}/${dir}`;
      if (fs.existsSync(path.join(ROOT, shelf))) proc[WP.HOLDS[kind]] = names(shelf, true).map(name => node(`${shelf}/${name}`, kind));
    });
  });
  return root;
}

const data = load(), ix = WP.index(data), found = WP.issues(ix);
found.forEach(i => console.error(`${i.hint ? '확인' : '오류'}: ${ix.byId[i.id].path}: ${i.msg}`));
ix.all.filter(n => n.kind === 'process').forEach(proc => {
  const g = WP.graph(ix, proc), base = path.join(ROOT, proc.id, proc.name);
  fs.writeFileSync(base + '.bpmn', WP.toBpmn(g));
  fs.writeFileSync(base + '.svg', WP.toSvg(g));
  console.log(`${proc.name}: 작업 항목 ${ix.items.filter(n => ix.processOf(n.id) === proc.id).length}개, 흐름 ${g.flows.length}개, 외부 입력: ${WP.externals(ix, proc.id).join(', ')}`);
});

const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
/* Confluence에는 AMD(define)가 있어서 라이브러리가 전역으로 나오지 않을 수 있다. define을 가린 채로 실행한다. */
const scoped = src => `(function (define, exports, module) {\n${src}\n}).call(window);`;
const json = JSON.stringify(data, (k, v) => (k === 'doc' ? undefined : v)).replace(/</g, '\\u003c');
/* 편집기 본체. Confluence에서는 페이지에 첨부하고, HTML Macro에는 이것을 불러오는 짧은 로더만 넣는다. */
const FILE = 'work_process_editor.js';
const css = read('vendor/diagram-js.css') + read('vendor/bpmn-js.css') + read('app.css');
const bundle = [
  `(function () { var s = document.createElement('style'); s.textContent = ${JSON.stringify(css)}; document.head.appendChild(s); })();`,
  scoped(read('vendor/bpmn-navigated-viewer.production.min.js')), scoped(read('core.js')), scoped(read('model.js')), scoped(read('ai.js')),
  `(function () {\n${read('app.js').replace('/*DATA*/null', () => '(window.WP_DATA || null)')}\n})();`,
].join('\n').replace(/<\/script/gi, '<\\/script') + '\n';
const box = '<div id="wp" class="wp auto">X00 Work Process Editor: script did not run.</div>';
const loader = `(function () {
  var box = document.getElementById('wp'), A = window.AJS, base = '', id = '';
  var meta = function (n) { var e = document.querySelector('meta[name="' + n + '"]'); return e ? e.getAttribute('content') || '' : ''; };
  try { if (A && typeof A.contextPath === 'function') base = A.contextPath() || ''; } catch (e) { base = ''; }
  if (!base) base = meta('ajs-context-path');
  try { if (A && A.params && A.params.pageId) id = String(A.params.pageId); } catch (e) { id = ''; }
  if (!id) id = meta('ajs-page-id');
  if (!id) { var q = /[?&]pageId=(\\d+)/.exec(location.search); if (q) id = q[1]; }
  var url = base + '/download/attachments/' + id + '/${FILE}';
  box.textContent = 'Work Process Editor: loading...';
  fetch(url, { credentials: 'same-origin', cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error('X01 attachment ${FILE} not found (' + r.status + ')'); return r.text(); })
    .then(function (t) { try { new Function(t)(); } catch (e) { throw new Error('X02 ' + e.message); } })
    .catch(function (e) { box.textContent = 'Work Process Editor: ' + e.message; });
})();`;
fs.writeFileSync(path.join(ROOT, FILE), bundle);
/* 다른 곳의 편집기가 가져올 수 있는 작업 프로세스. */
fs.writeFileSync(path.join(ROOT, 'work_process.json'), JSON.stringify(require('./model.js').exportTree(data), null, 1) + '\n');
/* 첫 주석은 예전 편집기가 매크로를 찾는 표시라 이름을 바꾸지 않는다. */
fs.writeFileSync(path.join(ROOT, 'confluence_macro.html'), `<!-- FSW Work Process Editor loader -->\n${box}\n<script data-wp-src>document.getElementById('wp').textContent = 'X0A Work Process Editor: loader did not run.';</script>\n<script data-wp-src>${loader}</script>\n`);
fs.writeFileSync(path.join(ROOT, 'work_process_editor.html'), read('page.html').replace('/*MACRO*/', () => `${box}\n<script>window.WP_DATA = ${json}; window.WP_GUIDE = ${JSON.stringify(fs.readFileSync(path.join(ROOT, 'work_process/README.md'), 'utf8')).replace(/</g, '\\u003c')};</script>\n<script>${bundle}</script>`));
process.exit(found.some(i => !i.hint) ? 1 : 0);
