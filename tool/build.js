#!/usr/bin/env node
/* work_process/ 의 README.md를 읽어 BPMN, SVG, 탐색기를 만든다. */
const fs = require('fs'), path = require('path');
const WP = require('./core.js');
const ROOT = path.dirname(__dirname);

function node(id, kind) {
  const file = path.join(ROOT, id, 'README.md');
  return fs.existsSync(file) ? WP.fromDoc(WP.parse(fs.readFileSync(file, 'utf8')), { id, kind }) : null;
}
function dirs(id) {
  const dir = path.join(ROOT, id);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort().map(name => `${id}/${name}`);
}
function load() {
  const rank = t => { const i = WP.TYPE_ORDER.indexOf(t.name); return i < 0 ? 99 : i; };
  const root = node('work_process', 'root');
  const fill = (parent, holder, kind, next) => dirs(holder).forEach(id => {
    const n = node(id, kind);
    if (n) { parent.children.push(n); if (next) next(n); }
  });
  fill(root, 'work_process', 'process', proc => fill(proc, proc.id + '/work_phase', 'phase', phase => {
    fill(phase, phase.id + '/work_type', 'type', type => fill(type, type.id + '/work_item', 'item'));
    phase.children.sort((a, b) => rank(a) - rank(b));
  }));
  return root;
}

const data = load(), ix = WP.index(data), found = WP.issues(ix);
found.forEach(i => console.error(`오류: ${ix.byId[i.id].path}: ${i.msg}`));
ix.all.filter(n => n.kind === 'process').forEach(proc => {
  const g = WP.graph(ix, proc), base = path.join(ROOT, proc.id, proc.name);
  fs.writeFileSync(base + '.bpmn', WP.toBpmn(g));
  fs.writeFileSync(base + '.svg', WP.toSvg(g));
  console.log(`${proc.name}: 작업 항목 ${ix.items.filter(n => ix.processOf(n.id) === proc.id).length}개, 흐름 ${g.flows.length}개`);
});
console.log(`밖에서 받는 입력: ${WP.externals(ix).join(', ')}`);

const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
/* Confluence에는 AMD(define)가 있어서 라이브러리가 전역으로 나오지 않을 수 있다. define을 가린 채로 실행한다. */
const scoped = src => `(function (define, exports, module) {\n${src}\n}).call(window);`;
const guard = (name, src) => {
  if (/<\/script/i.test(src) || src.includes(']]>')) throw new Error(`${name}: HTML Macro를 깨뜨리는 글자가 들어 있다`);
  return src;
};
const version = /const VER = '([^']+)'/.exec(read('app.js'))[1];
const json = JSON.stringify(data, (k, v) => (k === 'doc' ? undefined : v)).replace(/</g, '\\u003c').replace(/\]\]>/g, ']]\\u003e');
const vendor = read('vendor/bpmn-navigated-viewer.production.min.js').replace(/\]\]>/g, ']]\\x3e');
const macro = [
  `<!-- FSW Work Process Explorer v${version}. Confluence HTML Macro 본문에 그대로 붙여 넣는다. -->`,
  `<div id="wp" class="wp auto">X00 FSW Work Process Explorer ${version}: 스크립트가 실행되지 않았다.</div>`,
  `<style data-wp-src>\n${guard('css', read('vendor/diagram-js.css') + read('vendor/bpmn-js.css') + read('app.css'))}</style>`,
  `<script data-wp-src>${guard('bpmn-js', scoped(vendor))}</script>`,
  `<script data-wp-src>${guard('core.js', scoped(read('core.js')))}</script>`,
  `<script data-wp-src>try {\n${guard('app.js', read('app.js').replace('/*DATA*/null', () => json))}\n} catch (e) { document.getElementById('wp').textContent = 'X99 ' + e.message; }</script>`,
].join('\n') + '\n';
fs.writeFileSync(path.join(ROOT, 'work_process_explorer.html'), read('page.html').replace('/*MACRO*/', () => macro));
fs.writeFileSync(path.join(ROOT, 'confluence_macro.html'), macro);
process.exit(found.length ? 1 : 0);
