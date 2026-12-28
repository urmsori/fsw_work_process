#!/usr/bin/env node
/* PC에서 편집기를 띄운다. 편집기가 저장소의 문서를 바로 읽고 쓰고, Confluence와 맞춘다. */
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const sync = require('./sync.js'), jira = require('./jira.js');

/* o.root의 work_process를 편집기로 연다. o.port가 0이면 빈 포트를 쓴다. o.sync는 Confluence, o.jira는 Jira 맞추기의 설정이다.
   VSCode 확장도 이 함수로 편집기를 띄운다. */
function start(o) {
const ROOT = o.root, HTML = o.page || path.join(ROOT, 'work_process_editor.html');
/* o.sync가 함수이면 부를 때마다 묻는다. 맞출 페이지가 바뀔 수 있기 때문이다. */
const so = () => (typeof o.sync === 'function' ? o.sync() : o.sync);

/* work_process/ 아래만 읽고 쓴다. */
function resolve(p) {
  const rel = path.posix.normalize('/' + String(p || '')).slice(1);
  if (rel !== '' && rel !== 'work_process' && !rel.startsWith('work_process/')) return null;
  return { rel, abs: path.join(ROOT, rel) };
}
const send = (r, code, body, type) => { r.statusCode = code; r.setHeader('content-type', type || 'text/plain; charset=utf-8'); r.end(body); };
const json = (r, code, d) => send(r, code, JSON.stringify(d), 'application/json; charset=utf-8');
const page = () => fs.readFileSync(HTML, 'utf8')
  .replace('<script>', () => `<script>window.WP_FOLDER_API='/api/fs';window.WP_FOLDER_NAME=${JSON.stringify(path.basename(ROOT))};window.WP_SYNC_API='/api/sync';window.WP_JIRA_API='/api/jira';window.WP_AI_API='/api/ai';</script>\n<script>`);

const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://localhost'), host = String(q.headers.host || '').replace(/:\d+$/, '');
  /* 이 PC의 브라우저가 연 편집기만 받는다. */
  if (!['localhost', '127.0.0.1'].includes(host)) return send(r, 403, '이 PC에서만 씁니다.');
  if (q.method !== 'GET' && q.headers.origin && new URL(q.headers.origin).host !== q.headers.host) return send(r, 403, '다른 사이트의 요청입니다.');
  const parts = [];
  q.on('data', c => { parts.push(c); });
  q.on('end', async () => {
    /* 파일은 글자가 아닐 수 있어 받은 그대로 둔다. */
    const bytes = Buffer.concat(parts), raw = bytes.toString('utf8');
    try {
      if (u.pathname === '/' && q.method === 'GET') return send(r, 200, page(), 'text/html; charset=utf-8');
      if (u.pathname === '/api/sync/status') return json(r, 200, await sync.status(so()));
      if (u.pathname === '/api/sync/apply' && q.method === 'POST') { const b = raw ? JSON.parse(raw) : {}; return json(r, 200, await sync.apply(b.choices, b.message, so(), b.seen)); }
      const jo = () => (typeof o.jira === 'function' ? o.jira() : o.jira);
      if (u.pathname === '/api/jira/status') return json(r, 200, await jira.status(jo(), u.searchParams.get('id')));
      if (u.pathname === '/api/jira/apply' && q.method === 'POST') { const b = JSON.parse(raw); return json(r, 200, await jira.apply(jo(), b.id, b)); }
      /* 브라우저가 다른 사이트를 막을 때 LLM과 주소를 대신 부른다. 키는 지나가기만 하고 남기지 않는다. */
      if (u.pathname === '/api/ai/chat' && q.method === 'POST') {
        const b = JSON.parse(raw), res = await fetch(b.url, { method: 'POST', headers: b.headers, body: JSON.stringify(b.body) });
        return send(r, res.status, await res.text(), res.headers.get('content-type') || 'application/json');
      }
      if (u.pathname === '/api/ai/fetch' && q.method === 'POST') {
        const to = new URL(JSON.parse(raw).url);
        if (!/^https?:$/.test(to.protocol)) return send(r, 400, 'http나 https 주소만 읽습니다.');
        const res = await fetch(to);
        return send(r, res.status, await res.text(), res.headers.get('content-type') || 'text/plain; charset=utf-8');
      }
      const m = /^\/api\/fs\/(list|file|dir|entry)$/.exec(u.pathname), at = m && resolve(u.searchParams.get('path'));
      if (!m) return send(r, 404, '없는 주소입니다.');
      if (!at) return send(r, 403, 'work_process 밖은 쓰지 않습니다.');
      if (m[1] === 'list') {
        if (at.rel === '') return json(r, 200, fs.existsSync(path.join(ROOT, 'work_process')) ? [{ name: 'work_process', kind: 'directory' }] : []);
        if (!fs.existsSync(at.abs)) return send(r, 404, '없는 폴더입니다.');
        return json(r, 200, fs.readdirSync(at.abs, { withFileTypes: true }).map(e => ({ name: e.name, kind: e.isDirectory() ? 'directory' : 'file' })));
      }
      if (at.rel === 'work_process' && m[1] === 'dir' && q.method === 'POST' && !fs.existsSync(at.abs)) { fs.mkdirSync(at.abs); return send(r, 200, 'ok'); }
      if (at.rel === '' || at.rel === 'work_process') return send(r, 403, '맨 위 폴더는 바꾸지 않습니다.');
      if (m[1] === 'file' && q.method === 'GET') return fs.existsSync(at.abs) ? send(r, 200, fs.readFileSync(at.abs)) : send(r, 404, '없는 파일입니다.');
      if (m[1] === 'file' && q.method === 'PUT') { fs.writeFileSync(at.abs, bytes); return send(r, 200, 'ok'); }
      if (m[1] === 'dir' && q.method === 'POST') { fs.mkdirSync(at.abs, { recursive: true }); return send(r, 200, 'ok'); }
      if (m[1] === 'entry' && q.method === 'DELETE') { fs.rmSync(at.abs, { recursive: u.searchParams.get('recursive') === '1' }); return send(r, 200, 'ok'); }
      send(r, 405, '쓸 수 없는 방식입니다.');
    } catch (e) { send(r, 500, e.message); }
  });
});
return new Promise((done, fail) => { server.on('error', fail); server.listen(o.port || 0, '127.0.0.1', () => done(server)); });
}
module.exports = { start };

if (require.main === module) {
  try { execFileSync(process.execPath, [path.join(__dirname, 'build.js')], { stdio: 'ignore' }); } catch (e) { /* 문서에 오류가 있어도 편집기는 띄운다 */ }
  const PORT = Number(process.env.PORT) || 8770;
  start({ root: sync.ROOT, port: PORT }).then(() => console.log(`편집기: http://localhost:${PORT}/`), e => { console.error(e.message); process.exit(1); });
}
