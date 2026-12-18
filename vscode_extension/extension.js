/* VSCode 확장. VSCode에 든 Node로 도구를 돌리므로 Node.js를 따로 설치하지 않아도 된다.
   편집기 서버, 검사, BPMN 만들기, Confluence 맞추기는 tool/의 것을 그대로 쓴다. */
const vscode = require('vscode'), fs = require('fs'), path = require('path');
const WP = require('./tool/core.js'), M = require('./tool/model.js'), sync = require('./tool/sync.js'), { start } = require('./tool/serve.js');

const TOKEN = 'workProcess.confluenceToken';
let ctx = null, problems = null;
const servers = {};

/* work_process가 있는 폴더를 고른다. 없으면 첫 폴더다. */
function rootOf() {
  const all = (vscode.workspace.workspaceFolders || []).map(f => f.uri.fsPath);
  return all.find(d => fs.existsSync(path.join(d, 'work_process'))) || all[0] || '';
}
/* 처음 여는 폴더에는 형식을 적은 work_process/README.md를 만든다. */
async function ready() {
  const root = rootOf();
  if (!root) { vscode.window.showErrorMessage('폴더를 먼저 여세요.'); return ''; }
  const guide = path.join(root, 'work_process', 'README.md');
  if (fs.existsSync(guide)) return root;
  const yes = '만들기';
  if (await vscode.window.showInformationMessage('이 폴더에는 작업 프로세스가 없습니다. work_process 폴더와 형식을 적은 README.md를 만들까요?', { modal: true }, yes) !== yes) return '';
  fs.mkdirSync(path.dirname(guide), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'work_process', 'README.md'), guide);
  return root;
}
/* 마지막으로 맞춘 모습은 저장소가 아니라 VSCode의 작업 영역 저장소에 둔다. 토큰은 VSCode의 비밀 저장소에 둔다. */
function syncOf(root) {
  const dir = (ctx.storageUri || ctx.globalStorageUri).fsPath;
  fs.mkdirSync(dir, { recursive: true });
  return {
    root, baseFile: path.join(dir, 'confluence_base.json'), configFile: path.join(root, 'tool', 'confluence.json'),
    conf: () => { const c = vscode.workspace.getConfiguration('workProcess.confluence'), base = c.get('base'), pageId = c.get('pageId'); return base && pageId ? { base, pageId } : null; },
    token: () => ctx.secrets.get(TOKEN),
    needConf: '설정의 workProcess.confluence.base와 workProcess.confluence.pageId에 Confluence 주소와 맨 위 페이지 ID를 적어야 합니다.',
    needToken: 'VSCode의 명령 `작업 프로세스: Confluence 토큰 넣기`로 개인 액세스 토큰을 넣어야 합니다.',
  };
}
async function urlOf(root) {
  if (!servers[root]) servers[root] = await start({ root, port: 0, page: path.join(__dirname, 'work_process_editor.html'), sync: syncOf(root) });
  return `http://localhost:${servers[root].address().port}/`;
}
async function open(outside) {
  const root = await ready();
  if (!root) return;
  const url = await urlOf(root);
  if (outside) await vscode.env.openExternal(vscode.Uri.parse(url));
  else await vscode.commands.executeCommand('simpleBrowser.show', url);
}
/* 문서를 읽어 문제를 문제 패널에 올린다. make이면 BPMN과 SVG도 만든다. */
async function check(make) {
  const root = rootOf();
  if (!root || !fs.existsSync(path.join(root, 'work_process', 'README.md'))) return null;
  const store = M.folderStore(sync.fsDir(root)), ix = WP.index(await store.load()), found = WP.issues(ix), by = {};
  found.forEach(i => { const f = path.join(root, ix.byId[i.id].path); (by[f] = by[f] || []).push(new vscode.Diagnostic(new vscode.Range(0, 0, 0, 0), i.msg, vscode.DiagnosticSeverity.Error)); });
  problems.clear();
  Object.keys(by).forEach(f => problems.set(vscode.Uri.file(f), by[f]));
  if (make) await store.artifacts(ix);
  return { found: found.length, items: ix.items.length };
}
const quiet = fn => fn().catch(e => { vscode.window.showErrorMessage('작업 프로세스: ' + e.message); });

function activate(context) {
  ctx = context;
  problems = vscode.languages.createDiagnosticCollection('work_process');
  const cmd = (id, fn) => context.subscriptions.push(vscode.commands.registerCommand(id, () => quiet(fn)));
  cmd('workProcess.open', () => open(false));
  cmd('workProcess.openExternal', () => open(true));
  cmd('workProcess.build', async () => {
    if (!(await ready())) return;
    const r = await check(true);
    vscode.window.showInformationMessage(r.found ? `BPMN을 만들었습니다. 문제 ${r.found}개가 문제 패널에 있습니다.` : `BPMN을 만들었습니다. 작업 항목 ${r.items}개에 문제가 없습니다.`);
  });
  cmd('workProcess.token', async () => {
    const t = await vscode.window.showInputBox({ password: true, ignoreFocusOut: true, prompt: 'Confluence 개인 액세스 토큰. 비우면 지웁니다. 이 PC의 VSCode에만 남습니다.' });
    if (t === undefined) return;
    if (t) await context.secrets.store(TOKEN, t); else await context.secrets.delete(TOKEN);
    vscode.window.showInformationMessage(t ? '토큰을 넣었습니다.' : '토큰을 지웠습니다.');
  });
  cmd('workProcess.files', async () => {
    const to = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: '여기에 꺼내기' });
    if (!to || !to[0]) return;
    const names = ['work_process_editor.js', 'confluence_macro.html', 'work_process_editor.html'];
    names.forEach(n => fs.copyFileSync(path.join(__dirname, n), path.join(to[0].fsPath, n)));
    vscode.window.showInformationMessage(`${names.join(', ')}을 꺼냈습니다.`);
  });
  /* 문서를 저장하면 다시 검사한다. */
  let timer = null;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => quiet(() => check(false)), 300); };
  const mine = uri => { const root = rootOf(); return !!root && uri.fsPath.startsWith(path.join(root, 'work_process') + path.sep) && uri.fsPath.endsWith('.md'); };
  /* 편집기가 고친 파일도 본다. */
  const watch = vscode.workspace.createFileSystemWatcher('**/work_process/**/*.md');
  [watch.onDidChange, watch.onDidCreate, watch.onDidDelete].forEach(on => on(uri => { if (mine(uri)) later(); }));
  context.subscriptions.push(problems, watch, vscode.workspace.onDidSaveTextDocument(d => { if (mine(d.uri)) later(); }),
    { dispose: () => { clearTimeout(timer); Object.keys(servers).forEach(k => { servers[k].close(); delete servers[k]; }); } });
  later();
}
function deactivate() {}
module.exports = { activate, deactivate };
