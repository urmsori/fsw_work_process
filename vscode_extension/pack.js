#!/usr/bin/env node
/* 확장에 넣을 것을 out/에 모은다. 버전은 편집기의 버전(tool/app.js의 VER)을 따른다. 그 뒤 out/에서 vsce package를 실행한다. */
const fs = require('fs'), path = require('path');
const HERE = __dirname, ROOT = path.dirname(HERE), OUT = path.join(HERE, 'out');
const ver = /^const VER = '([^']+)'/m.exec(fs.readFileSync(path.join(ROOT, 'tool/app.js'), 'utf8'))[1];
const put = (from, to) => { const f = path.join(OUT, to || from); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(path.join(ROOT, from), f); };
fs.rmSync(OUT, { recursive: true, force: true });
['core.js', 'model.js', 'sync.js', 'jira.js', 'serve.js'].forEach(f => put('tool/' + f));
['work_process_editor.html', 'work_process_editor.js', 'confluence_macro.html', 'work_process/README.md'].forEach(f => put(f));
put('.vscode/work_item.code-snippets', 'work_item.code-snippets');
put('vscode_extension/extension.js', 'extension.js');
put('vscode_extension/README.md', 'README.md');
const pkg = JSON.parse(fs.readFileSync(path.join(HERE, 'package.json'), 'utf8'));
pkg.version = ver;
fs.writeFileSync(path.join(OUT, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
console.log(`fsw-work-process ${ver}`);
