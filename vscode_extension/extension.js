/* VSCode extension. It runs the tools with the Node that ships inside VSCode, so no separate Node.js install is needed.
   The editor server, the check, the BPMN build, the Confluence sync and the Jira sync are the ones in tool/. */
const vscode = require('vscode'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const WP = require('./tool/core.js'), M = require('./tool/model.js'), sync = require('./tool/sync.js'), { start } = require('./tool/serve.js');

let ctx = null, problems = null;
const servers = {};
const say = m => vscode.window.showInformationMessage(m), warn = m => vscode.window.showWarningMessage(m);

/* The folder that holds work_process, or the first folder. */
function rootOf() {
  const all = (vscode.workspace.workspaceFolders || []).map(f => f.uri.fsPath);
  return all.find(d => fs.existsSync(path.join(d, 'work_process'))) || all[0] || '';
}
/* A new folder gets work_process/README.md, which defines the format. */
async function ready() {
  const root = rootOf();
  if (!root) { vscode.window.showErrorMessage('Open a folder first.'); return ''; }
  const guide = path.join(root, 'work_process', 'README.md');
  if (fs.existsSync(guide)) return root;
  const yes = 'Create';
  if (await vscode.window.showInformationMessage('This folder has no work process yet. Create the work_process folder and its README.md, which defines the format?', { modal: true }, yes) !== yes) return '';
  fs.mkdirSync(path.dirname(guide), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'work_process', 'README.md'), guide);
  return root;
}

/* Confluence pages are kept in the workspace settings. Tokens are kept in VSCode secret storage, one per Confluence address. */
const conf = () => vscode.workspace.getConfiguration('workProcess.confluence');
const pages = () => (conf().get('pages') || []).filter(p => p && p.name && p.base && p.pageId);
const savePages = list => conf().update('pages', list, vscode.ConfigurationTarget.Workspace);
const tokenKey = base => 'workProcess.token:' + base;
const current = () => { const all = pages(); return all.find(p => p.name === ctx.workspaceState.get('page')) || all[0] || null; };
const choose = p => ctx.workspaceState.update('page', p.name);
/* A page address gives the Confluence address and, when it has one, the page ID. */
function parsePage(text) {
  let u = null;
  try { u = new URL(String(text).trim()); } catch (e) { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const at = u.pathname.search(/\/(pages|display|spaces|x)\//), id = u.searchParams.get('pageId') || (/\/pages\/(\d+)/.exec(u.pathname) || [])[1] || '';
  return { base: u.origin + (at > 0 ? u.pathname.slice(0, at) : at === 0 ? '' : u.pathname.replace(/\/$/, '')), pageId: id };
}
async function pickPage(title) {
  const all = pages();
  if (!all.length) { const add = 'Add Confluence Page'; if (await warn('No Confluence page is set up yet.', add) === add) return addPage(); return null; }
  if (all.length === 1) return all[0];
  const cur = current(), got = await vscode.window.showQuickPick(all.map(p => ({ label: p.name, description: `${p.base} · page ${p.pageId}${cur && cur.name === p.name ? ' · current' : ''}`, page: p })), { title });
  return got ? got.page : null;
}
async function addPage() {
  const ask = o => vscode.window.showInputBox(Object.assign({ ignoreFocusOut: true }, o));
  const url = await ask({ title: 'Add Confluence Page (1/4)', prompt: 'Address of the top page that holds the work processes. Copy it from the browser.', placeHolder: 'https://confluence.example.com/pages/viewpage.action?pageId=123456', validateInput: v => (parsePage(v) ? '' : 'Enter an http or https address.') });
  if (!url) return null;
  const got = parsePage(url);
  const pageId = await ask({ title: 'Add Confluence Page (2/4)', prompt: 'Page ID of the top page.', value: got.pageId, validateInput: v => (/^\d+$/.test(v.trim()) ? '' : 'The page ID is a number. It is in the address of Page Information.') });
  if (!pageId) return null;
  const base = await ask({ title: 'Add Confluence Page (3/4)', prompt: 'Confluence address, without the page part.', value: got.base, validateInput: v => (/^https?:\/\/\S+$/.test(v.trim()) ? '' : 'Enter an http or https address.') });
  if (!base) return null;
  const name = await ask({ title: 'Add Confluence Page (4/4)', prompt: 'Name to show for this page. An existing name replaces that page.', value: `${new URL(base).host} ${pageId.trim()}` });
  if (!name) return null;
  const page = { name: name.trim(), base: base.trim().replace(/\/$/, ''), pageId: pageId.trim() };
  const had = await ctx.secrets.get(tokenKey(page.base));
  const token = await ask({ title: 'Confluence Token', password: true, prompt: `Personal access token for ${page.base}. It stays in this VSCode only.${had ? ' Leave empty to keep the stored token.' : ''}` });
  if (token === undefined) return null;
  if (token) await ctx.secrets.store(tokenKey(page.base), token);
  await savePages(pages().filter(p => p.name !== page.name).concat(page));
  await choose(page);
  say(`Added Confluence page "${page.name}".${token || had ? '' : ' It has no token yet. Run Add Confluence Page again to enter one.'}`);
  return page;
}
async function removePage() {
  const all = pages();
  if (!all.length) return void say('No Confluence page is set up.');
  const got = await vscode.window.showQuickPick(all.map(p => ({ label: p.name, description: `${p.base} · page ${p.pageId}`, page: p })), { title: 'Remove Confluence Page' });
  if (!got) return;
  const rest = all.filter(p => p.name !== got.page.name);
  await savePages(rest);
  if (!rest.some(p => p.base === got.page.base)) await ctx.secrets.delete(tokenKey(got.page.base));
  say(`Removed Confluence page "${got.page.name}". The page on Confluence is not changed.`);
}
/* What the sync needs for one page. The last synced state stays in VSCode workspace storage, not in the repository. */
function syncOf(root, page) {
  const p = page || current(), dir = (ctx.storageUri || ctx.globalStorageUri).fsPath;
  fs.mkdirSync(dir, { recursive: true });
  const id = p ? crypto.createHash('sha1').update(p.base + '\n' + p.pageId).digest('hex').slice(0, 12) : 'none';
  return {
    root, baseFile: path.join(dir, `confluence_base_${id}.json`), configFile: path.join(dir, 'none.json'),
    conf: () => (p ? { base: p.base, pageId: p.pageId } : null), token: () => (p ? ctx.secrets.get(tokenKey(p.base)) : ''),
    needConf: 'VSCode 명령 `Work Process: Add Confluence Page`로 Confluence 페이지를 추가하세요.',
    needToken: 'VSCode 명령 `Work Process: Add Confluence Page`를 다시 실행해 토큰을 넣으세요.',
  };
}
async function syncNow() {
  const root = await ready();
  if (!root) return;
  const page = await pickPage('Sync with Confluence');
  if (!page) return;
  await choose(page);
  const o = syncOf(root, page), busy = (title, fn) => vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, fn);
  const st = await busy(`Comparing with "${page.name}"…`, () => sync.status(o));
  if (!st.configured) return void vscode.window.showErrorMessage(/토큰/.test(st.error) ? `"${page.name}" has no token. Run Add Confluence Page again to enter one.` : st.error);
  if (!st.changes.length) return void say(`The folder and "${page.name}" are the same.`);
  const dir = { push: 'Upload to Confluence', pull: 'Download to this folder', conflict: 'Changed on both sides' }, what = { create: 'new', update: 'changed', delete: 'deleted', rename: 'renamed', move: 'moved' };
  const n = d => st.changes.filter(c => c.dir === d).length, go = 'Sync';
  const detail = st.changes.slice(0, 30).map(c => `${dir[c.dir]}: ${c.path} (${what[c.what]})`).join('\n') + (st.changes.length > 30 ? `\n… and ${st.changes.length - 30} more` : '');
  if (await vscode.window.showInformationMessage(`Sync with "${page.name}": ${n('push')} to upload, ${n('pull')} to download, ${n('conflict')} changed on both sides.`, { modal: true, detail }, go) !== go) return;
  const choices = {};
  for (const c of st.changes.filter(x => x.dir === 'conflict')) {
    /* Shows both versions side by side behind the question. */
    const at = side => vscode.Uri.parse(`work-process-sync:/${side}/${encodeURIComponent(c.key)}.md?${Date.now()}`), left = at('Confluence'), right = at('Folder');
    versions.set(left.path, asText(c.remote)); versions.set(right.path, asText(c.local));
    await vscode.commands.executeCommand('vscode.diff', left, right, `${c.path}: Confluence \u2194 this folder`, { preview: true });
    const got = await vscode.window.showQuickPick([{ label: 'Keep the version in this folder', side: 'local' }, { label: 'Keep the version on Confluence', side: 'remote' }], { title: `Changed on both sides: ${c.path}`, ignoreFocusOut: true });
    if (!got) return;
    choices[c.key] = got.side;
  }
  const r = await busy(`Syncing with "${page.name}"…`, () => sync.apply(choices, 'Synced from VSCode', o, st.seen));
  await check(false);
  if (r.changed) return void vscode.window.showWarningMessage('Something changed while you were checking. Run the sync again.');
  if (r.error) return void vscode.window.showErrorMessage(r.error);
  const bad = r.log.filter(x => !x.ok);
  if (bad.length) vscode.window.showErrorMessage(`Could not sync ${bad.length} of ${r.log.length}. Run the sync again. ${bad.slice(0, 3).map(x => `${x.title}: ${x.msg}`).join(' / ')}`);
  else say(`Synced with "${page.name}".`);
}

/* Jira is kept in the workspace settings. The token is kept in VSCode secret storage. The sync itself runs in the editor. */
const jiraConf = () => vscode.workspace.getConfiguration('workProcess.jira'), jiraKey = base => 'workProcess.jiraToken:' + base;
const jiraNow = () => Object.fromEntries(['base', 'project', 'issueType', 'start'].map(k => [k, String(jiraConf().get(k) || '').trim()]));
function jiraOf(root) {
  const dir = (ctx.storageUri || ctx.globalStorageUri).fsPath, c = jiraNow();
  c.base = c.base.replace(/\/+$/, '');
  fs.mkdirSync(dir, { recursive: true });
  return {
    root, baseFile: path.join(dir, 'jira_base.json'), conf: () => (c.base ? c : null), token: () => (c.base ? ctx.secrets.get(jiraKey(c.base)) : ''),
    needConf: 'VSCode 명령 `Work Process: Set Up Jira`로 Jira를 설정하세요.', needToken: 'VSCode 명령 `Work Process: Set Up Jira`를 다시 실행해 토큰을 넣으세요.',
  };
}
async function setUpJira() {
  const was = jiraNow(), got = {}, ask = o => vscode.window.showInputBox(Object.assign({ ignoreFocusOut: true }, o));
  const steps = [
    ['base', { prompt: 'Address of the Jira server, without the page part.', placeHolder: 'https://jira.example.com', validateInput: v => (/^https?:\/\/\S+$/i.test(v.trim()) ? '' : 'Enter an http or https address.') }],
    ['project', { prompt: 'Key of the project for new issues. Leave empty if you only link existing issues.', placeHolder: 'BAR' }],
    ['issueType', { prompt: 'Type of new issues, as Jira shows it. Leave empty if you only link existing issues.', placeHolder: 'Task' }],
    ['start', { prompt: 'Name of the Jira date field that holds the start date. Leave empty to not sync start dates.', placeHolder: 'Start date' }],
  ];
  for (let i = 0; i < steps.length; i++) {
    const [k, o] = steps[i], v = await ask(Object.assign({ title: `Set Up Jira (${i + 1}/5)`, value: was[k] }, o));
    if (v === undefined) return;
    got[k] = v.trim().replace(k === 'base' ? /\/+$/ : /$^/, '');
  }
  const had = await ctx.secrets.get(jiraKey(got.base));
  const token = await ask({ title: 'Set Up Jira (5/5)', password: true, prompt: `Personal access token for ${got.base}. It stays in this VSCode only.${had ? ' Leave empty to keep the stored token.' : ''}` });
  if (token === undefined) return;
  if (token.trim()) await ctx.secrets.store(jiraKey(got.base), token.trim());
  for (const k of Object.keys(got)) await jiraConf().update(k, got[k] || undefined, vscode.ConfigurationTarget.Workspace);
  say(`Jira is set up. Open a work schedule in the editor and press Jira.${token.trim() || had ? '' : ' It has no token yet. Run Set Up Jira again to enter one.'}`);
}

async function urlOf(root) {
  if (!servers[root]) servers[root] = await start({ root, port: 0, page: path.join(__dirname, 'work_process_editor.html'), sync: () => syncOf(root), jira: () => jiraOf(root) });
  return `http://localhost:${servers[root].address().port}/`;
}
async function open(outside) {
  const root = await ready();
  if (!root) return;
  const url = await urlOf(root);
  if (outside) await vscode.env.openExternal(vscode.Uri.parse(url));
  else await vscode.commands.executeCommand('simpleBrowser.show', url);
}
/* Reads the documents and puts the problems in the Problems panel. With make, it also writes the BPMN and SVG files. */
async function check(make) {
  const root = rootOf();
  if (!root || !fs.existsSync(path.join(root, 'work_process', 'README.md'))) return null;
  const store = M.folderStore(sync.fsDir(root)), ix = WP.index(await store.load()), found = WP.issues(ix), by = {};
  found.forEach(i => { const f = path.join(root, ix.byId[i.id].path); (by[f] = by[f] || []).push(new vscode.Diagnostic(new vscode.Range(0, 0, 0, 0), i.msg, i.hint ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error)); });
  problems.clear();
  Object.keys(by).forEach(f => problems.set(vscode.Uri.file(f), by[f]));
  if (make) await store.artifacts(ix);
  return { found: found.length, items: ix.items.length };
}
const quiet = fn => fn().catch(e => { vscode.window.showErrorMessage('Work Process: ' + e.message); });

const versions = new Map();
const asText = v => (v ? [`# ${v.en}`, v.ko, ...WP.FIELDS.filter(([k]) => k !== 'en' && k !== 'ko').flatMap(([k, label]) => { const x = WP.linesOf(v, k); return x.length ? ['', `## ${label}`, '', ...x] : []; })].join('\n') + '\n' : '(deleted)\n');

function activate(context) {
  context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('work-process-sync', { provideTextDocumentContent: uri => versions.get(uri.path) || '' }));
  ctx = context;
  problems = vscode.languages.createDiagnosticCollection('work_process');
  const cmd = (id, fn) => context.subscriptions.push(vscode.commands.registerCommand(id, () => quiet(fn)));
  cmd('workProcess.open', () => open(false));
  cmd('workProcess.openExternal', () => open(true));
  cmd('workProcess.build', async () => {
    if (!(await ready())) return;
    const r = await check(true);
    say(r.found ? `Built the BPMN files. ${r.found} problem(s) are in the Problems panel.` : `Built the BPMN files. No problems in ${r.items} work item(s).`);
  });
  cmd('workProcess.addPage', addPage);
  cmd('workProcess.removePage', removePage);
  cmd('workProcess.sync', syncNow);
  cmd('workProcess.setUpJira', setUpJira);
  cmd('workProcess.exportEditor', async () => {
    const to = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Export Here' });
    if (!to || !to[0]) return;
    const names = ['work_process_editor.js', 'confluence_macro.html', 'work_process_editor.html'];
    names.forEach(n => fs.copyFileSync(path.join(__dirname, n), path.join(to[0].fsPath, n)));
    say(`Exported ${names.join(', ')}.`);
  });
  /* Check again when a document changes, whether VSCode or the editor wrote it. */
  let timer = null;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => quiet(() => check(false)), 300); };
  const mine = uri => { const root = rootOf(); return !!root && uri.fsPath.startsWith(path.join(root, 'work_process') + path.sep) && uri.fsPath.endsWith('.md'); };
  const watch = vscode.workspace.createFileSystemWatcher('**/work_process/**/*.md');
  [watch.onDidChange, watch.onDidCreate, watch.onDidDelete].forEach(on => on(uri => { if (mine(uri)) later(); }));
  context.subscriptions.push(problems, watch, vscode.workspace.onDidSaveTextDocument(d => { if (mine(d.uri)) later(); }),
    { dispose: () => { clearTimeout(timer); Object.keys(servers).forEach(k => { servers[k].close(); delete servers[k]; }); } });
  later();
}
function deactivate() {}
module.exports = { activate, deactivate };
