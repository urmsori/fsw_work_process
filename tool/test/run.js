#!/usr/bin/env node
/* 정의 트리의 정의 문장과 검사를 짝지어 돌린다. */
const fs = require('fs'), path = require('path'), { ROOT } = require('./kit.js');
const TREE = path.join(ROOT, 'definition_tree/work_process_editor/정의_트리.md');
const plain = s => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
const lines = []; let at = '';
fs.readFileSync(TREE, 'utf8').split('\n').forEach(l => { const h = /^#+ (.+)/.exec(l), s = /^- (.+)/.exec(l); if (h) at = h[1].trim(); else if (s) lines.push({ of: at, say: plain(s[1]), n: 0 }); });
const list = []; require('./check.js')((of, says, run) => list.push({ of, says: [].concat(says), run }));
const args = process.argv.slice(2), only = args.find(a => !a.startsWith('-')), lost = [];
/* 정의 문장은 앞부분만 적어도 된다. */
list.forEach(c => c.says.forEach(s => { const hit = lines.filter(l => l.of === c.of && l.say.startsWith(s)); if (hit.length !== 1) lost.push(`${c.of}: ${s} (${hit.length ? '여러 문장에 맞습니다' : '정의 트리에 없습니다'})`); hit.forEach(l => { l.n++; }); }));
(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { console.error('Playwright가 없습니다. npm install playwright로 설치하세요.'); process.exit(2); }
  const browser = await chromium.launch(), todo = list.filter(c => !only || c.of.includes(only)), bad = []; let n = 0;
  const work = async () => { while (todo.length) { const c = todo.shift(), done = []; n++;
    const t = { browser, ok: (what, yes, got) => { if (!yes) bad.push(`${c.of}: ${what}${got === undefined ? '' : ' → ' + String(JSON.stringify(got)).slice(0, 500)}`); }, after: f => done.push(f) };
    try { await Promise.race([c.run(t), new Promise((_, no) => setTimeout(() => no(new Error('60초 안에 끝나지 않았습니다')), 60000).unref())]); } catch (e) { bad.push(`${c.of}: ${c.says[0]} → ${e.message.split('\n')[0]}`); }
    for (const f of done.reverse()) await Promise.resolve().then(f).catch(() => 0); } };
  await Promise.all(Array.from({ length: Math.min(4, require('os').cpus().length) }, work));
  await browser.close();
  lost.forEach(x => console.log('정의와 다른 검사  ' + x)); bad.forEach(x => console.log('어긋남  ' + x));
  const left = lines.filter(l => !l.n);
  if (args.includes('--left')) left.forEach(l => console.log(`검사 없음  ${l.of}: ${l.say}`));
  console.log(`검사 ${n}개 가운데 어긋난 것 ${bad.length}개. 정의 문장 ${lines.length}개 가운데 검사가 있는 것 ${lines.length - left.length}개.`);
  process.exit(bad.length || lost.length ? 1 : 0);
})();
