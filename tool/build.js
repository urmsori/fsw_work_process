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
  const fill = (parent, kind, next) => names(parent.id, kind === 'item').forEach(name => {
    const n = node(`${parent.id}/${name}`, kind);
    if (n) { parent.children.push(n); if (next) next(n); }
  });
  const root = node('work_process', 'root');
  fill(root, 'process', proc => fill(proc, 'phase', phase => {
    fill(phase, 'type', type => fill(type, 'item'));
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
const version = /const VER = '([^']+)'/.exec(read('app.js'))[1];
const json = JSON.stringify(data, (k, v) => (k === 'doc' ? undefined : v));
/* Confluence가 붙여 넣은 글자를 바꾸지 못하도록 CSS와 스크립트를 base64로 싣고, 짧은 로더가 풀어서 실행한다. */
const payload = Buffer.from(JSON.stringify({
  css: read('vendor/diagram-js.css') + read('vendor/bpmn-js.css') + read('app.css'),
  js: [scoped(read('vendor/bpmn-navigated-viewer.production.min.js')), scoped(read('core.js')), read('app.js').replace('/*DATA*/null', () => json)],
}), 'utf8').toString('base64');
const loader = `(function () {
  var box = document.getElementById('wp'), step = 'X01 base64';
  try {
    var raw = atob('${payload}'), bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    step = 'X02 JSON';
    var p = JSON.parse(new TextDecoder('utf-8').decode(bytes));
    step = 'X03 CSS';
    var style = document.createElement('style'); style.textContent = p.css; document.head.appendChild(style);
    for (var k = 0; k < p.js.length; k++) { step = 'X1' + k + ' script'; new Function(p.js[k])(); }
  } catch (e) { box.textContent = step + ': ' + e.message; }
})();`;
const macro = [
  `<!-- FSW Work Process Editor v${version}. Confluence HTML Macro 본문에 그대로 붙여 넣는다. -->`,
  `<div id="wp" class="wp auto">X00 FSW Work Process Editor ${version}: 스크립트가 실행되지 않았다.</div>`,
  `<script data-wp-src>${loader}</script>`,
].join('\n') + '\n';
fs.writeFileSync(path.join(ROOT, 'work_process_editor.html'), read('page.html').replace('/*MACRO*/', () => macro));
fs.writeFileSync(path.join(ROOT, 'confluence_macro.html'), macro);
process.exit(found.length ? 1 : 0);
