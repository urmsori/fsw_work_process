/* check(정의 이름, 확인하는 정의 문장, 검사). 정의 문장은 앞부분만 적어도 된다. */
const fs = require('fs'), path = require('path'), { ROOT, P, WP, FILES, folder, editor, confluence, jira } = require('./kit.js'), sync = require('../sync.js'), J = require('../jira.js');
const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8'), S = 'work_schedule/first', PLAN = 'build/design/plan', MAKE = 'build/authoring/make', CHECK = 'test/verification/check';
module.exports = check => {
  const open = async (t, o) => { const E = await editor(t.browser, o); t.after(E.close); t.after(() => t.ok('화면의 오류가 없다', !E.errors.length, E.errors)); return E; };
  /* 문서 */
  check('문서 읽고 쓰기', ['고친 것이 없는 문서는 글자까지 그대로 유지', '편집기가 모르는 `##` 제목', '작업 일정의 표에서 편집기가 모르는 열', '편집기가 md를 읽어 칸으로'], async t => {
    const E = await open(t); await E.go(MAKE); await E.ai('update', { id: `${P}/${MAKE}`, desc: '새 설명이다.' }); await E.ai('schedule_rows', { id: `${P}/${S}`, rows: [{ row: 2, state: '완료' }] }); await E.save();
    t.ok('고친 문서의 모르는 제목', E.dir.read(MAKE + '.md').includes('새 설명이다.') && E.dir.read(MAKE + '.md').endsWith('\n## 메모\n\n도구가 모르는   글이다.\n'), E.dir.read(MAKE + '.md'));
    t.ok('담당 열', /\| Make \| 2026-03-03 \| 2026-03-06 \| 완료 \|\s*\| 나 \|/.test(E.dir.read(S + '.md')), E.dir.read(S + '.md'));
    Object.keys(FILES).filter(f => f !== MAKE + '.md' && f !== S + '.md').forEach(f => t.ok(f + ' 그대로', E.dir.read(f) === FILES[f], E.dir.read(f)));
  });
  check('문서 이어짐', ['같은 작업 프로세스 안에서 출력의 이름과', '출력을 적은 작업 항목이 주는 쪽', '입력을 적은 작업 항목이 받는 쪽', '재입력으로 받은 사이는', '주는 쪽이 없는 입력은 외부 입력', '편집기가 출력의 이름을 바꿀 때'], async t => {
    const E = await open(t), g = await E.p.evaluate(P => { const { ix } = WPApp.state(), n = x => ix.byId[P + '/' + x]; return { plan: ix.refs(n('build/design/plan')), make: ix.refs(n('build/authoring/make')), check: ix.succs[P + '/build/authoring/make'], issues: WP.issues(ix).map(i => i.msg) }; }, P);
    t.ok('앞뒤', !g.plan.length && g.make.join() === `${P}/${PLAN}` && g.check.join() === `${P}/${CHECK}`, g); t.ok('재입력은 순서가 돌지 않는다', !g.issues.length, g.issues);
    await E.go(PLAN); await E.p.click('[data-id=panel] button:has-text("외부 입력")').catch(() => 0); t.ok('외부 입력에 요청', (await E.p.locator('[data-id=panel]').innerText()).includes('요청'));
    const r = await E.ai('rename_output', { id: `${P}/${PLAN}`, from: '계획', to: '계획서' }); const m = await E.node(MAKE), s = await E.node(S);
    t.ok('받는 쪽과 산출물의 이름', m.inputs.join() === '계획서' && s.rows[0].out === '[계획서](https://example.com/plan)', [r, m.inputs, s.rows[0]]);
  });
  check('문서 문제', ['형식 문서가 정한 모양에', '영문 이름의 겹침', '입력과 출력 가운데 하나라도', '입력을 따라가면', '작업 일정에 적힌 없는 작업 항목', '작업 일정에 적힌 읽을 수 없는 날짜', '작업 일정에 적힌 시작보다 앞선 종료', '문제가 있어도 저장은 가능'], async t => {
    const bad = Object.assign({}, FILES, { 'build/authoring/twin.md': '# Plan\n쌍둥이\n\n## 입력\n\n- 요청\n\n## 출력\n\n- 쌍둥이 것\n', 'build/authoring/bare.md': '# Bare\n빈 것\n', [PLAN + '.md']: FILES[PLAN + '.md'].replace('## 재입력', '## 입력 둘').replace('- 요청\n', '- 요청\n- 결과\n이상한 줄\n'), [S + '.md']: FILES[S + '.md'].replace('| Make | 2026-03-03', '| Nothing | 2026-13-03').replace('2026-03-09 12:00', '2026-03-08 12:00') });
    const E = await open(t, { files: bad }), m = await E.p.evaluate(() => WP.issues(WPApp.state().ix).map(i => i.msg));
    [/영문 이름이 겹/, /입력이 없/, /출력이 없/, /돌아/, /Nothing`가/, /날짜를 읽을 수 없/, /종료가 시작보다 앞/, /시작하지 않는 줄/].forEach(x => t.ok('문제 ' + x, m.some(s => x.test(s)), m));
    await E.ai('update', { id: `${P}/${CHECK}`, desc: '고쳤다.' }); await E.save(); t.ok('저장', E.dir.read(CHECK + '.md').includes('고쳤다.'));
  });
  check('BPMN 그림', ['작업 페이즈와 작업 유형은 줄', '작업 항목은 상자', '편집기가 저장할 때 작업 프로세스마다'], async t => {
    const E = await open(t); await E.ai('update', { id: `${P}/${CHECK}`, ko: '다시 확인하기' }); await E.save();
    const x = E.dir.read('bar_work_process.bpmn'); t.ok('bpmn', ['다시 확인하기', '만들기 설계', '시험'].every(s => x.includes(s)) && (x.match(/<bpmn:lane /g) || []).length >= 5, x.slice(0, 300)); t.ok('svg', E.dir.read('bar_work_process.svg').includes('<svg'));
  });
  /* 화면 */
  check('편집기 화면', ['화면이 왼쪽부터', '화면이 편집기 가운데의 아래에', '화면이 맨 아래에', '화면이 너비 820px', '화면이 브라우저의 밝은 색'], async t => {
    const E = await open(t); await E.go(PLAN); const at = s => E.p.locator(`[data-id=${s}]`).boundingBox(), [side, stage, props, panel, status] = await Promise.all(['side', 'stage', 'props', 'panel', 'status'].map(at));
    t.ok('차례', side.x < stage.x && stage.x < props.x && panel.y > stage.y && status.y > panel.y && Math.round(status.y + status.height) === 900, { side, stage, props, panel, status });
    const E2 = await open(t, { context: { viewport: { width: 390, height: 800 }, colorScheme: 'dark' } }), see = () => E2.p.evaluate(() => ['tree', 'stage', 'props', 'chat'].filter(i => { const e = document.querySelector(`[data-id=${i}]`), r = e && e.getBoundingClientRect(), at = r && r.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!at && e.contains(at); }));
    for (const [b, id] of [['트리', 'tree'], ['그림', 'stage'], ['속성', 'props'], ['AI', 'chat']]) { await E2.p.click(`[data-id=mnav] button:has-text("${b}")`); await E2.wait(); const v = await see(); t.ok(`좁은 화면의 ${b}`, v.join() === id, v); }
    const c = await E2.p.evaluate(() => getComputedStyle(document.querySelector('.wp')).backgroundColor.match(/\d+/g).map(Number)); t.ok('어두운 색', c[0] < 80, c);
  });
  check('편집기 모드', ['처음 여는 편집기는 보기 모드', '보기 모드에서는 고치는', '편집기가 고른 모드를', '작업 프로세스가 없는 폴더는'], async t => {
    const E = await open(t, { edit: false }); await E.go(PLAN); t.ok('처음은 보기', await E.p.locator('[data-id=mode] .on').innerText() === '보기'); await E.p.keyboard.press('Delete'); await E.wait(); t.ok('막힌다', !!(await E.node(PLAN)) && !(await E.p.locator('dialog[open]').count()));
    t.ok('고치는 칸이 없다', await E.p.locator('[data-id=props] input:visible, [data-id=props] textarea:visible').count() === 0); await E.p.click('[data-id=mode] button:has-text("수정")'); await E.p.reload(); await E.ready(); t.ok('기록', await E.p.locator('[data-id=mode] .on').innerText() === '수정');
    const E2 = await open(t, { edit: false, files: {}, wait: false }); await E2.wait(1200); t.ok('빈 폴더는 수정', await E2.p.locator('[data-id=mode] .on').innerText() === '수정');
  });
  check('편집기 고른 것', ['편집기 트리, 편집기 가운데, 편집기 속성이', '사용자가 지우면 편집기가 다음 것을', '사용자가 실행 취소로 되돌리면'], async t => {
    const E = await open(t); await E.go(MAKE); t.ok('세 창', /제품 만들기/.test(await E.p.locator('[data-id=tree] .sel, [data-id=tree] [aria-selected=true]').first().innerText()) && await E.p.locator('[data-id=props]').innerText().then(s => s.includes('제품 만들기') || s.includes('Make')));
    await E.ai('view', { select: [`${P}/${MAKE}`] }); await E.p.locator('[data-id=tree]').focus(); await E.p.keyboard.press('Delete'); await E.wait(600); if (await E.p.locator('dialog[open] .primary, dialog[open] .danger').count()) { await E.p.locator('dialog[open] .primary, dialog[open] .danger').first().click(); await E.wait(600); }
    const sel = () => E.p.evaluate(() => WPApp.state().sel); t.ok('다음 것', !(await E.node(MAKE)) && !!(await sel()) && await E.p.evaluate(() => !!WPApp.state().ix.byId[WPApp.state().sel]), await sel()); await E.p.keyboard.press('Control+z'); await E.wait(900); t.ok('돌아온 것', !!(await E.node(MAKE)) && await sel() === `${P}/${MAKE}`, await sel());
  });
  check('편집기 트리', ['작업 프로세스마다', '고친 문서 옆에', '사용자가 이름으로 걸러'], async t => {
    const E = await open(t); await E.ai('update', { id: `${P}/${PLAN}`, desc: '고친 것' }); await E.ai('create', { parent: `${P}/build/design`, en: 'Fresh', ko: '새것', inputs: ['계획'], outputs: ['새 출력'] }); await E.ai('move', { id: `${P}/${CHECK}`, type: `${P}/build/design` }); await E.p.locator('[data-id=tree]').focus(); await E.p.keyboard.press('3'); await E.wait();
    const row = s => E.p.locator('[data-id=tree] .row', { hasText: s }).first().innerText(); t.ok('M U R', /M/.test(await row('계획 세우기')) && /U/.test(await row('새것')) && /R/.test(await row('확인하기')), [await row('계획 세우기'), await row('새것'), await row('확인하기')]);
    const all = (await E.p.locator('[data-id=tree]').innerText()); t.ok('차례', all.indexOf('시험') < all.indexOf('작업 일정') && all.indexOf('작업 일정') < all.indexOf('입출력물'), all);
    await E.p.fill('[data-id=sidetools] input', '제품'); await E.wait(500); t.ok('거르기', !(await E.p.locator('[data-id=tree]').innerText()).includes('새것'));
  });
  check('편집기 가운데', ['작업 일정을 고르면 편집기 간트를', '나머지를 고르면 그것이 든'], async t => {
    const E = await open(t); await E.go(S); t.ok('간트', await E.p.locator('[data-id=gantt]').isVisible() && !(await E.p.locator('[data-id=flow]').isVisible())); await E.go(PLAN); t.ok('그림', !(await E.p.locator('[data-id=gantt]').isVisible()) && await E.p.locator('[data-id=flow]').isVisible());
  });
  /* 간트 */
  check('편집기 간트', ['작업 일정의 표 한 줄이', '왼쪽에 작업 항목의 이름', '오른쪽에 시작부터 종료까지', '막대의 색은', '종료가 지났고', '날짜만 적은 종료는', '시작과 종료 가운데 하나만', '간트가 지금 시각에', '토요일과 일요일은', '사용자가 줄을 누르거나'], async t => {
    const E = await open(t, {}); await E.p.clock.setFixedTime(new Date(2026, 2, 6, 15, 0)); await E.go(S); await E.p.evaluate(() => document.querySelector('[data-id=gantt]').scrollTo(0, 0)); const row = i => E.p.locator('.g-row').nth(i); t.ok('다섯 줄', await E.p.locator('.g-row').count() === 5);
    t.ok('왼쪽', /계획 세우기\s*1\/1\s*완료/.test(await row(0).innerText()), await row(0).innerText()); const z = await E.p.evaluate(() => document.querySelector('.gantt').scale.z), w = await row(0).locator('.g-bar').evaluate(e => parseFloat(e.style.width)); t.ok('사흘', Math.abs(w - 3 * z) < 1, [w, z]);
    const color = i => row(i).locator('.g-bar').evaluate(e => getComputedStyle(e).backgroundColor), cs = [await color(0), await color(1), await color(2)]; t.ok('색이 다르다', new Set(cs).size === 3, cs); t.ok('그날은 늦지 않다', !(await row(1).getAttribute('class')).includes('late')); t.ok('한쪽만 적은 줄', (await row(3).locator('.g-bar').getAttribute('class')).includes('open')); t.ok('날짜 없는 줄', await row(4).locator('.g-bar').count() === 0);
    t.ok('지금', await E.p.locator('.g-back .now').count() === 1); t.ok('주말', await E.p.locator('.g-back .off').count() >= 2);
    await E.p.clock.setFixedTime(new Date(2026, 2, 7, 0, 5)); await E.go(PLAN); await E.go(S); t.ok('다음 날은 늦다', (await row(1).getAttribute('class')).includes('late'), await row(1).getAttribute('class'));
    await row(0).locator('.g-name').click(); await E.wait(); await E.p.keyboard.press('ArrowDown'); await E.wait(); t.ok('화살표', (await row(1).getAttribute('class')).includes(' on'));
  });
  check('편집기 간트', '사용자가 배율을 바꾸면', async t => {
    const E = await open(t); await E.go(S); await E.p.locator('.g-row').nth(1).locator('.g-name').click(); await E.wait(); const x = () => E.p.locator('.g-row').nth(1).locator('.g-bar').evaluate(e => { const r = e.getBoundingClientRect(), b = document.querySelector('.gantt').getBoundingClientRect(); return [r.left, r.right, b.left, b.right]; });
    for (let i = 0; i < 6; i++) { await E.p.keyboard.press('+'); await E.wait(150); } const a = await x(); t.ok('막대가 보인다', a[1] > a[2] && a[0] < a[3], a);
  });
  check('간트 진행률', ['완료인 줄의 수를', '소수점 아래는 버림', '늦은 줄의 수를', '줄마다 작업 항목의 출력'], async t => {
    const E = await open(t); await E.go(S); t.ok('20%', /20%\s*5개 가운데 1개 완료/.test(await E.p.locator('[data-id=gsum]').innerText()), await E.p.locator('[data-id=gsum]').innerText()); t.ok('산출물', /산출물 1\/5/.test(await E.p.locator('[data-id=gsum]').innerText()));
    const plan = rows => E.p.evaluate(rows => { const { ix } = WPApp.state(), n = Object.values(ix.byId).find(n => n.kind === 'schedule'); return WP.planOf(ix, Object.assign({}, n, { rows })).rate; }, rows); t.ok('버림', await plan([1, 2, 3].map(i => ({ item: 'Plan', start: '', end: '', out: '', state: i < 3 ? '완료' : '' }))) === 66);
  });
  check('간트 앞뒤 선', ['문서 이어짐에서 주는 쪽', '주는 쪽의 줄이 여럿이면', '위에 없으면', '뒤 줄이 앞 줄의 종료 날짜보다', '같은 날짜에 끝나고'], async t => {
    const E = await open(t), f = rows => E.p.evaluate(rows => { const { ix } = WPApp.state(), n = Object.values(ix.byId).find(n => n.kind === 'schedule'); return WP.planOf(ix, Object.assign({}, n, { rows: rows.map(([item, start, end]) => ({ item, start, end, out: '', state: '' })) })).rows.map(r => [r.prev.join(), r.early.join()]); }, rows);
    let r = await f([['Plan', '2026-03-02', '2026-03-03'], ['Plan', '2026-03-04', '2026-03-05'], ['Make', '2026-03-04', '2026-03-06'], ['Check', '2026-03-06', '2026-03-06']]); t.ok('위로 가장 가까운 줄', r[2][0] === '1', r); t.ok('먼저 시작', r[2][1] === '1', r); t.ok('같은 날은 괜찮다', r[3][0] === '2' && r[3][1] === '', r);
    r = await f([['Make', '', ''], ['Plan', '', ''], ['Plan', '', '']]); t.ok('아래의 첫 줄', r[0][0] === '1', r);
  });
  check('간트 앞뒤 선', ['다른 앞 줄을 거쳐', '고른 줄로 들어오고'], async t => {
    const E = await open(t); await E.go(S); t.ok('빨간 선', await E.p.locator('.g-lines .early').count() === 1, await E.p.locator('.g-lines path').count()); await E.p.locator('.g-row').nth(1).locator('.g-name').click(); await E.wait(); t.ok('고른 줄의 선', await E.p.locator('.g-lines .on').count() >= 1);
  });
  check('간트 끌기', ['사용자가 수정 모드에서', '막대의 가운데를 끌면', '막대의 왼쪽 끝을', '끝을 끌어도 기간은', '날짜가 없는 줄은', '이동 단위는', '끄는 동안 막대와', '끄는 동안 `Esc`를', '날짜가 바뀌지 않은', '끌기 한 번은'], async t => {
    const E = await open(t); await E.go(S); await E.p.evaluate(() => document.querySelector('[data-id=gantt]').scrollTo(0, 0)); const rows = async i => (({ start, end }) => `${start}~${end}`)((await E.node(S)).rows[i]), z = () => E.p.evaluate(() => document.querySelector('.gantt').scale.z);
    const drag = async (i, days, at = 0.5, end = 'up') => { await E.p.locator('.g-row').nth(i).locator('.g-name').click(); await E.wait(200); const b = await E.p.locator('.g-row').nth(i).locator('.g-bar').boundingBox(), x = at === 'a' ? b.x + 2 : at === 'b' ? b.x + b.width - 2 : b.x + b.width / 2, y = b.y + b.height / 2, d = days * await z(); await E.p.mouse.move(x, y); await E.p.mouse.down(); await E.p.mouse.move(x + d / 2, y); await E.p.mouse.move(x + d, y); const say = await E.p.locator('.g-row').nth(i).locator('.g-after').innerText(); if (end === 'esc') await E.p.keyboard.press('Escape'); await E.p.mouse.up(); await E.wait(700); return say; }, undos = () => E.p.evaluate(() => document.querySelector('[data-act=undo]').disabled);
    await drag(0, 0.3); t.ok('안 바뀐 끌기', await rows(0) === '2026-03-02~2026-03-04' && await undos(), await rows(0)); await drag(0, 2, 0.5, 'esc'); t.ok('Esc', await rows(0) === '2026-03-02~2026-03-04' && await undos(), await rows(0));
    const say = await drag(0, 2); t.ok('가운데', await rows(0) === '2026-03-04~2026-03-06', await rows(0)); t.ok('끄는 동안의 날짜', say.includes('2026-03-04 ~ 2026-03-06'), say); await E.p.keyboard.press('Control+z'); await E.wait(800); t.ok('한 걸음', await rows(0) === '2026-03-02~2026-03-04', await rows(0));
    await drag(0, 1, 'a'); t.ok('왼쪽 끝', await rows(0) === '2026-03-03~2026-03-04', await rows(0)); await drag(0, -5, 'b'); t.ok('하루보다 짧지 않다', await rows(0) === '2026-03-03~2026-03-03', await rows(0));
    await drag(3, 2); t.ok('한쪽만 적은 줄은 그 날짜만', await rows(3) === '2026-03-13~', await rows(3)); await drag(3, 2, 'b'); t.ok('없는 날짜는 끝을 끌어 적는다', await rows(3) === '2026-03-13~2026-03-15', await rows(3));
    await drag(2, 1); t.ok('시각이 있는 줄', /^2026-03-1[01] \d\d:(00|15|30|45)~2026-03-1[01] \d\d:(00|15|30|45)$/.test(await rows(2)), await rows(2));
    await E.p.locator('.g-row').nth(4).locator('.g-name').click(); await E.wait(200); const lane = await E.p.locator('.g-row').nth(4).locator('.g-lane').boundingBox(), y = lane.y + lane.height / 2, x = lane.x + 2.5 * await z(); await E.p.mouse.move(x, y); await E.p.mouse.down(); await E.p.mouse.move(x + 1.2 * await z(), y); await E.p.mouse.move(x + 2 * await z(), y); await E.p.mouse.up(); await E.wait(700); const v = await rows(4); t.ok('빈 곳 끌기', /^2026-\d\d-\d\d~2026-\d\d-\d\d$/.test(v) && (Date.parse(v.split('~')[1]) - Date.parse(v.split('~')[0])) / 864e5 === 2, v);
  });
  check('간트 끌기', '끝은 막대의 양쪽', async t => {
    const E = await open(t); await E.go(S); const wide = () => E.p.locator('.g-row').nth(0).locator('.g-bar').evaluate(e => parseFloat(e.style.width)); for (let i = 0; i < 12 && await wide() >= 24; i++) { await E.p.keyboard.press('-'); await E.wait(150); }
    const hit = dx => E.p.locator('.g-row').nth(0).locator('.g-bar').evaluate((e, dx) => { e.scrollIntoView({ block: 'center', inline: 'center' }); const r = e.getBoundingClientRect(), at = document.elementFromPoint(dx < 0 ? r.left + dx : r.right + dx, r.top + r.height / 2); return at && at.dataset.edge || ''; }, dx), w = await wide();
    t.ok('좁은 막대', w < 24, w); t.ok('바깥이 끝', await hit(-3) === 'a' && await hit(3) === 'b', [await hit(-3), await hit(3)]);
  });
  check('간트 끌기', '막대의 가운데를 끌면', async t => { /* 거꾸로 적은 기간도 뒤집거나 고치지 않는다. */
    const E = await open(t, { files: Object.assign({}, FILES, { [S + '.md']: FILES[S + '.md'].replace('2026-03-02 | 2026-03-04', '2026-03-05 | 2026-03-02') }) }); await E.go(S); await E.p.evaluate(() => document.querySelector('[data-id=gantt]').scrollTo(0, 0)); const z = await E.p.evaluate(() => document.querySelector('.gantt').scale.z), b = await E.p.locator('.g-row').nth(0).locator('.g-bar').boundingBox();
    await E.p.evaluate(() => document.querySelectorAll('.g-row')[0].querySelectorAll('[data-edge]').forEach(e => e.remove())); await E.p.mouse.move(b.x + 2, b.y + 5); await E.p.mouse.down(); await E.p.mouse.move(b.x + 2 + z, b.y + 5); await E.p.mouse.move(b.x + 2 + 2 * z, b.y + 5); await E.p.mouse.up(); await E.wait(700); const r = (await E.node(S)).rows[0]; t.ok('같은 만큼', r.start === '2026-03-07' && r.end === '2026-03-04', r);
  });
  /* 속성과 아래 창 */
  check('편집기 속성', ['위에서부터 이름', '입력마다 주는 쪽을', '작업 일정을 고르면 고른 줄의', '사용자가 칸에 들어가면', '사용자가 문서의 md 원본을'], async t => {
    const E = await open(t); await E.go(PLAN); const x = await E.p.locator('[data-id=props]').innerText(), pos = ['시점', '입력', '재입력', '작업 스텝', '출력'].map(s => x.search(new RegExp(`(^|\\n)${s}\\b|(^|\\n)${s}\\s`))); t.ok('차례', pos.every((v, i) => v >= 0 && (!i || v > pos[i - 1])), [pos, x]); t.ok('받는 쪽', x.includes('제품 만들기')); t.ok('md 원본', await E.p.getByRole('button', { name: 'md로 수정' }).count() === 1);
    await E.go(S); await E.p.locator('.g-row').nth(0).locator('.g-name').click(); await E.wait(); t.ok('고른 줄', await E.p.locator('.g-edit input[type=date]').count() === 2 && await E.p.locator('.g-edit select[aria-label=상태]').count() === 1 && await E.p.locator('.g-out').count() === 1);
  });
  check('편집기 속성', '편집기가 여는 링크는', async t => {
    const bad = ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x'], E = await open(t); await E.go(S);
    const out = await E.ai('schedule_rows', { id: `${P}/${S}`, rows: [{ row: 1, links: [{ name: '계획', url: 'javascript:alert(1)' }] }] }), after = (await E.node(S)).rows[0].out; t.ok('산출물에 넣지 못한다', !/javascript/.test(after), [out, after]);
    const r = await E.p.evaluate(l => { window.__o = []; window.open = u => { window.__o.push(String(u)); return null; }; return l.map(u => WP.linkOf ? String(WP.linkOf(`[x](${u})`)) : ''); }, bad); t.ok('읽는 링크', r.length === 4);
  });
  check('편집기 아래 창', ['`문제` 탭은', '`시점` 탭은', '`변경 사항` 탭은', '`실행 취소 내역` 탭은'], async t => {
    const E = await open(t); await E.ai('update', { id: `${P}/${PLAN}`, desc: '달라진 설명' }); await E.wait(); const see = async b => { await E.p.locator('[data-id=panel] button', { hasText: b }).first().click(); await E.wait(); return E.p.locator('[data-id=panel]').innerText(); };
    t.ok('시점', /PDR까지/.test(await see('시점'))); t.ok('변경 사항', /계획 세우기/.test(await see('변경 사항'))); t.ok('실행 취소 내역', /계획 세우기/.test(await see('실행 취소 내역'))); t.ok('문제', /수정할 것이 없습니다/.test(await see('문제')), await see('문제'));
  });
  check('화면 말투', '글에 적는 단추 이름은', async t => {
    const code = ['app.js', 'core.js', 'ai.js', 'model.js', 'sync.js', 'serve.js'].map(f => src('tool/' + f)).join('\n') + src('.vscode/tasks.json'), skip = /^~|^\/download|^보내지 않는다$|^#/; const lost = [];
    src('tool/README.md').split('\n').forEach((l, i) => { l.split('`').filter((s, k) => k % 2 && /[가-힣]/.test(s) && !skip.test(s) && !code.includes(s)).forEach(s => lost.push(`${i + 1}줄 ${s}`)); }); t.ok('tool/README.md', !lost.length, lost);
    const jo = []; src('tool/README.md').split('\n').forEach((l, i) => { const at = l.split('`'); for (let k = 1; k < at.length - 1; k += 2) { const j = /^(을|를|이|가|은|는|와|과|로|으로)(?![가-힣])/.exec(at[k + 1]); if (!j || !/[가-힣]$/.test(at[k])) continue; const m = [`${at[k]} ${j[1]}`, at[k], j[1]], c = (m[1].charCodeAt(m[1].length - 1) - 0xac00) % 28, flat = !c || (c === 8 && /로$/.test(m[2])); if (flat !== /^(를|가|는|와|로)$/.test(m[2])) jo.push(`${i + 1}줄 ${m[0]}`); } }); t.ok('조사', !jo.length, jo);
  });
  /* 명령과 AI */
  check('편집기 명령', ['지금 할 수 없는 명령은', '고치는 명령은 모든 종류의'], async t => {
    const E = await open(t); const why = await E.p.evaluate(() => Object.values(WPApp.ai.CMD).filter(c => c.why && c.why() !== '').map(c => c.why()).every(w => typeof w === 'string' && w.length > 3)); t.ok('까닭', why);
    for (const id of [PLAN, 'test', 'build/design', S]) { const run = E.ai('delete', { ids: [`${P}/${id}`] }); await E.p.locator('dialog[open] button[value=ok]').click(); const r = await run; t.ok(id + ' 삭제', !(await E.node(id)), r); }
  });
  check('편집기 AI', '사용자가 할 수 있는 편집기 명령은', async t => { const E = await open(t), r = await E.p.evaluate(() => { const { AI_RUN, AI_AS, CMD, AI_DO } = WPApp.ai; return { command: Object.keys(CMD).filter(c => !AI_RUN[c] && AI_AS[c] === undefined), tool: WPAI.TOOLS.map(t => t.function.name).filter(n => !AI_DO[n]) }; }); t.ok('빠진 것이 없다', !r.command.length && !r.tool.length, r); });
  check('편집기 AI', ['LLM이 잘못 부른 도구는', '키는 폴더의'], async t => {
    const E = await open(t); for (const [n, a] of [['update', { id: 'nothing', desc: 'x' }], ['schedule_rows', { id: `${P}/${S}`, rows: [{ row: 99, state: '완료' }] }], ['schedule_rows', { id: `${P}/${S}`, rows: [{ row: 1, start: '내일' }] }], ['connect', { from: 'x', to: 'y' }]]) { const r = await E.ai(n, a); t.ok(n + ' 고치는 법', r && typeof r.error === 'string' && r.error.length > 5, r); }
    await E.p.evaluate(() => localStorage.setItem('wp-ai', JSON.stringify({ url: 'http://llm.example/v1', key: 'sk-hidden', remember: true }))); await E.ai('update', { id: `${P}/${PLAN}`, desc: '고친다.' }); await E.save(); const all = fs.readdirSync(E.dir.root, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => path.join(f.parentPath, f.name)).filter(f => fs.readFileSync(f, 'utf8').includes('sk-hidden')); t.ok('키', !all.length, all);
  });
  check('편집기 되돌리기', ['실행 취소는', '변경 사항의 되돌리기는', '두 가지로 되돌린 것도', '실행 취소한 뒤 새로', '저장한 뒤에도'], async t => {
    const E = await open(t), id = `${P}/${PLAN}`, desc = async () => (await E.node(PLAN)).desc, key = async k => { await E.p.locator('[data-id=tree]').focus(); await E.p.keyboard.press(k); await E.wait(500); }; await E.go(PLAN); await E.ai('update', { id, desc: '하나' }); await E.save(); await E.wait(600); await E.ai('update', { id, desc: '둘' }); await E.wait(600);
    await key('Control+z'); t.ok('한 걸음', await desc() === '하나', await desc()); await key('Control+z'); t.ok('저장하기 전으로', await desc() === '', await desc()); await key('Control+y'); await key('Control+y'); t.ok('다시 실행', await desc() === '둘', await desc()); await key('Control+z'); await E.ai('update', { id, desc: '셋' }); await E.wait(); t.ok('다시 실행할 것이 없다', await E.p.locator('[data-act=redo]').isDisabled());
    await E.ai('revert', { ids: [id] }); await E.wait(500); t.ok('저장한 때로', await desc() === '하나', await desc()); await key('Control+z'); t.ok('되돌린 것도 되돌린다', await desc() === '셋', await desc());
  });
  check('편집기 되돌리기', '실행 취소는', async t => { const E = await open(t), id = `${P}/${PLAN}`; await E.go(PLAN); for (let i = 1; i <= 53; i++) { await E.ai('update', { id, desc: '말' + i }); await E.p.waitForTimeout(520); } for (let i = 0; i < 55; i++) { await E.p.evaluate(() => document.querySelector('[data-act=undo]').click()); await E.p.waitForTimeout(120); } const d = (await E.node(PLAN)).desc; t.ok('50걸음', d === '말3', d); });
  /* 보관 장소 */
  check('편집기 보관 장소', ['사용자가 저장을 누를 때', '편집기가 읽은 뒤 다른 곳에서'], async t => {
    const E = await open(t); await E.ai('update', { id: `${P}/${PLAN}`, desc: '내 것' }); await E.wait(); t.ok('저장 전', E.dir.read(PLAN + '.md') === FILES[PLAN + '.md']); E.dir.put(PLAN + '.md', FILES[PLAN + '.md'].replace('계획 세우기\n', '계획 세우기\n\n남의 것\n')); await E.p.keyboard.press('Control+s'); await E.p.waitForSelector('dialog[open]'); t.ok('덮어쓰지 않고 묻는다', E.dir.read(PLAN + '.md').includes('남의 것'));
  });
  check('편집기 폴더', ['편집기가 읽고 쓰는 범위는', '저장하지 않은 변경은'], async t => {
    const E = await open(t); for (const at of ['../x.md', 'work_process/../../x.md', 'other/x.md', '/etc/hostname']) { const r = await fetch(`${E.url}api/fs/file?path=${encodeURIComponent(at)}`, { method: 'PUT', body: 'x' }); t.ok(at, r.status === 403 && !fs.existsSync(path.join(E.dir.root, '..', 'x.md')), r.status); }
    await E.ai('update', { id: `${P}/${PLAN}`, desc: '저장하지 않은 것' }); await E.wait(1500); await E.p.reload(); await E.p.waitForSelector('dialog[open]'); await E.p.locator('dialog[open] .primary').click(); await E.wait(1200); t.ok('이어서', (await E.node(PLAN)).desc === '저장하지 않은 것', await E.node(PLAN));
  });
  check('Confluence 동기화', ['바뀐 것인지는', '한쪽만 바뀐 문서는', '양쪽이 다 바뀐 문서는', '보여 준 것이 확인을', '토큰은 폴더의', '새로 만들고 지우고'], async t => {
    const C = await confluence(), dir = folder(), o = C.options(dir); t.after(C.close); t.after(dir.drop); const go = async c => { const s = await sync.status(o); return sync.apply(c || {}, '검사', o, s.seen); }, dirs = async () => (await sync.status(o)).changes.map(c => `${c.dir} ${c.what} ${c.key.split('/').pop()}`);
    let r = await go(); t.ok('처음', r.ok && !(await dirs()).length && !!C.page('Plan') && !!C.page('First'), [r, await dirs()]);
    C.edit('Plan', '계획 세우기', '계획 짜기'); dir.put(MAKE + '.md', dir.read(MAKE + '.md').replace('제품 만들기', '제품 짓기')); r = await go(); t.ok('바뀐 쪽으로', r.ok && dir.read(PLAN + '.md').includes('계획 짜기') && C.page('Make').body.includes('제품 짓기') && dir.read(MAKE + '.md').includes('도구가 모르는   글이다.'), r); t.ok('작업 일정', dir.read(S + '.md') === FILES[S + '.md']);
    C.edit('Check', '확인하기', '남이 고침'); dir.put(CHECK + '.md', dir.read(CHECK + '.md').replace('확인하기', '내가 고침')); const s = await sync.status(o), key = s.changes[0].key; t.ok('양쪽', s.changes.length === 1 && s.changes[0].dir === 'conflict', s.changes); r = await sync.apply({}, '', o, s.seen); t.ok('고르지 않으면 멈춘다', !r.ok);
    C.edit('Check', '남이 고침', '남이 또 고침'); r = await sync.apply({ [key]: 'local' }, '', o, s.seen); t.ok('그사이 달라지면 멈춘다', r.changed && C.page('Check').body.includes('남이 또 고침') && dir.read(CHECK + '.md').includes('내가 고침'), r);
    const s2 = await sync.status(o); r = await sync.apply({ [key]: 'remote' }, '', o, s2.seen); t.ok('고른 쪽', r.ok && dir.read(CHECK + '.md').includes('남이 또 고침'), r); dir.put('build/authoring/new_one.md', '# New One\n새것\n\n## 입력\n\n- 계획\n\n## 출력\n\n- 새 출력\n'); fs.rmSync(path.join(dir.root, P, CHECK + '.md')); r = await go(); t.ok('만들고 지운 것', r.ok && !!C.page('New One') && !C.page('Check'), [r, await dirs()]);
    t.ok('토큰', !fs.readFileSync(o.baseFile, 'utf8').includes('secret-token'));
  });
  check('Confluence 동기화', ['작업 일정은 표 전체를', '마지막으로 동기화한 모습에 없는', '양쪽이 다 바뀐 문서는'], async t => {
    const C = await confluence(), dir = folder(), o = C.options(dir), at = S + '.md', page = () => C.page('First'), was = FILES[at]; t.after(C.close); t.after(dir.drop); const look = async () => (await sync.status(o)).changes.map(c => `${c.dir} ${c.what} ${c.kind}`).join(), go = async c => sync.apply(c || {}, '검사', o, (await sync.status(o)).seen);
    dir.put(at, was.replace('](https://example.com/plan)', '](files/a.txt)')); dir.put('work_schedule/files/a.txt', '가'); const mine = dir.read(at);
    /* 예전 편집기의 기록에는 작업 일정이 없다. */ await go(); const base = () => JSON.parse(fs.readFileSync(o.baseFile, 'utf8')), old = base(); Object.keys(old.map).filter(k => k.includes('@')).forEach(k => delete old.map[k]); fs.writeFileSync(o.baseFile, JSON.stringify(old)); t.ok('기록이 없어도 같으면 그대로', await look() === '', await look());
    delete C.pages[page().id]; t.ok('한쪽에만 있으면 만든다', await look() === 'push create schedule', await look()); let r = await go(); t.ok('올렸다', r.ok && page().body.includes('| Make | 2026-03-03') && page().files.join() === 'a.txt' && dir.read(at) === mine, [r, page()]); t.ok('작업 프로세스 바로 아래', C.pages[page().parent].title.endsWith('Bar Work Process'));
    const v = page().version; C.edit('First', '| Make | 2026-03-03', '| Make | 2026-03-02'); t.ok('받을 것', await look() === 'pull update schedule', await look()); r = await go(); t.ok('받았다', r.ok && dir.read(at) === mine.replace('| Make | 2026-03-03', '| Make | 2026-03-02') && page().version === v + 1, [r, dir.read(at)]);
    /* 다른 칸의 차례 */ const order = a => WP.plainRows([{ item: 'A', more: a }]); t.ok('차례가 달라도 같다', JSON.stringify(order({ 가: '1', 나: '2' })) === JSON.stringify(order({ 나: '2', 가: '1' })));
    C.edit('First', '2026-03-06', '2026-03-07'); dir.put(at, dir.read(at).replace('2026-03-06', '2026-03-08')); const s = await sync.status(o); t.ok('양쪽', s.changes.length === 1 && s.changes[0].dir === 'conflict' && WP.fieldDiff(s.changes[0].base, s.changes[0].local).some(f => f.key === 'rows'), s.changes); r = await go({ [s.changes[0].key]: 'local' }); t.ok('고른 쪽', r.ok && page().body.includes('2026-03-08'), r);
    delete C.pages[page().id]; t.ok('지운 것도 보여 준다', await look() === 'pull delete schedule', await look()); r = await go(); t.ok('지웠다', r.ok && !dir.has(at), r);
  });
  check('편집기 Confluence 페이지', ['작업 일정은 작업 프로세스 바로 아래의', '페이지의 본문은'], async t => {
    const C = await confluence(), dir = folder(), o = C.options(dir); t.after(C.close); t.after(dir.drop); await sync.apply({}, '', o); const M = require('../model.js'), store = M.confluenceStore({ base: C.base, id: C.top.id, headers: { Authorization: 'Bearer secret-token' } }), ix = WP.index(await store.load()), n = ix.all.find(x => x.kind === 'schedule'), proc = ix.all.find(x => x.kind === 'process');
    t.ok('작업 일정으로 읽는다', n && n.rows.length === 5 && n.rows[0].more.담당 === '가' && proc.children.length === 2 && proc.schedules.length === 1 && !WP.issues(ix).length, [n && n.rows, WP.issues(ix)]); t.ok('매크로 안의 md', /ac:name="markdown"/.test(C.page('First').body) && C.page('First').body.includes('# First\n첫 일정'));
    n.rows = n.rows.map((r, i) => (i === 1 ? Object.assign({}, r, { state: '완료' }) : r)); await store.save(n, ix); const log = await store.flush('', ix); t.ok('고쳐 저장한다', log.length === 1 && log[0].ok && /\| Make \| 2026-03-03 \| 2026-03-06 \| 완료 \|/.test(C.page('First').body), [log, C.page('First').body]);
  });
  check('편집기 Confluence 페이지', '작업 일정은 작업 프로세스 바로 아래의', async t => {
    const C = await confluence(), dir = folder(); t.after(C.close); t.after(dir.drop); await sync.apply({}, '', C.options(dir)); const ctx = await t.browser.newContext({ viewport: { width: 1500, height: 900 } }), p = await ctx.newPage(), errors = [], w = ms => p.waitForTimeout(ms || 400); t.after(() => ctx.close()); p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(String(e)));
    await ctx.addInitScript(() => localStorage.setItem('wp-edit', 'true')); await p.goto(C.base + '/editor'); await p.waitForFunction(() => window.WPApp); await p.evaluate(([base, id]) => WPApp.mount(WPApp.confluenceStore({ base, id, headers: { Authorization: 'Bearer secret-token' } })), [C.base, C.top.id]); await w(800);
    const id = await p.evaluate(() => WPApp.state().ix.all.find(n => n.kind === 'schedule').id), save = async () => { await p.keyboard.press('Control+s'); await p.locator('dialog[open] button[value=ok]').click(); await p.waitForFunction(() => { const s = WPApp.state(); return !s.store.count(s.ix); }); await w(); };
    await p.locator('[data-id=tree] [role=treeitem], [data-id=tree] .row').first().click(); await p.evaluate(id => { location.hash = 'wp=' + encodeURIComponent(id); }, id); await w(700); t.ok('간트', await p.locator('.g-row').count() === 5); t.ok('Jira 단추는 없다', !(await p.locator('[data-id=tools] button', { hasText: /^Jira$/ }).count()));
    await p.locator('.g-row').nth(1).locator('.g-name').click(); await w(); await p.locator('.g-edit select[aria-label=상태]').selectOption('완료'); await w(700); await save(); t.ok('고쳐 저장', /\| Make \| 2026-03-03 \| 2026-03-06 \| 완료 \|/.test(C.page('First').body), C.page('First').body);
    await p.locator('[data-id=tree]').focus(); await p.keyboard.press('s'); await p.waitForSelector('dialog[open]'); await p.fill('dialog[open] input >> nth=0', 'Second'); await p.fill('dialog[open] input >> nth=1', '둘째 일정'); await p.locator('dialog[open] button[value=ok]').click(); await w(800); t.ok('저장 전에는 없다', !C.page('Second')); await save(); t.ok('새 페이지', !!C.page('Second') && C.pages[C.page('Second').parent].title.endsWith('Bar Work Process'), Object.values(C.pages).map(x => x.title));
    await p.keyboard.press('Escape'); await p.locator('[data-id=tree]').focus(); await p.keyboard.press('Delete'); await p.waitForSelector('dialog[open]'); await p.locator('dialog[open] button[value=ok]').click(); await w(600); await save(); t.ok('지운 페이지', !C.page('Second') && !!C.page('First'), Object.values(C.pages).map(x => x.title)); t.ok('화면의 오류가 없다', !errors.length, errors);
  });
  /* Jira. 줄은 Plan 완료, Make 진행, Check 시각 있음, Check 시작만, Make 비어 있음의 다섯이다. */
  const ID = `${P}/${S}`, cell = '이슈', withIssues = (...keys) => Object.assign({}, FILES, { [S + '.md']: FILES[S + '.md'].split('\n').map(l => { if (/^\| 작업 항목/.test(l)) return l + ' 이슈 |'; if (/^\| ---/.test(l)) return l + ' --- |'; if (/^\| /.test(l)) return `${l} ${keys.shift() || ''} |`; return l; }).join('\n') });
  const site = async (t, files, more) => { const Q = await jira(), dir = folder(files), o = Q.options(dir, more); t.after(Q.close); t.after(dir.drop); const rows = () => WP.getRows(WP.parse(dir.read(S + '.md'))); return { Q, dir, o, rows, look: () => J.status(o, ID), go: async p => J.apply(o, ID, Object.assign({ seen: (await J.status(o, ID)).seen }, p)) }; };
  check('Jira 동기화', ['줄 하나에 이슈 하나를', '이미 있는 이슈의 번호를', '번호만 적은', '같게 만드는 것은', '종료 날짜는 이슈의 기한', '시작 날짜는 설정에', '줄에 적은 시각은', '바뀐 것인지는', '한쪽만 바뀐 칸은', '한쪽에서 비운 것도', '처음 동기화하는 이슈에서 한쪽이', '처음 동기화하는 이슈에서 양쪽이', '양쪽이 다르게 바뀐 칸은', '토큰은 폴더의', '줄이나 `이슈` 칸을'], async t => {
    const { Q, dir, o, rows, look, go } = await site(t, withIssues('BAR-1', 'bar-2', 'BAR-3')); Q.add('BAR-1', { status: 4, duedate: '2026-03-04' }); Q.add('BAR-2', { duedate: '2026-03-20' }); Q.add('BAR-3', { duedate: '2026-03-12' });
    let s = await look(); const has = () => s.changes.map(c => `${c.key} ${c.field} ${c.dir}`).join(); t.ok('처음 견준 것', has() === 'BAR-1 start push,BAR-2 state push,BAR-2 start push,BAR-2 end conflict,BAR-3 start push,BAR-3 end conflict', s); t.ok('아무것도 쓰지 않았다', !Q.calls.length && !fs.existsSync(o.baseFile));
    let r = await go(); t.ok('고르지 않으면 멈춘다', !r.ok && /선택하지/.test(r.error) && !Q.calls.length, r); r = await go({ choices: { 'BAR-2 end': 'local', 'BAR-3 end': 'remote' } });
    t.ok('끝난 이슈의 날짜만 못 옮긴다', !r.ok && r.log.filter(x => !x.ok).map(x => x.title).join() === 'BAR-1 시작', r); t.ok('Jira', Q.issues['BAR-2'].status === 2 && Q.issues['BAR-2'].duedate === '2026-03-06' && Q.issues['BAR-2'].customfield_7 === '2026-03-03' && Q.issues['BAR-3'].customfield_7 === '2026-03-09', Q.issues); t.ok('시각을 지킨다', rows()[2].end === '2026-03-12 12:00' && rows()[2].start === '2026-03-09 10:00', rows()[2]);
    t.ok('번호는 링크로', rows()[1].more[cell] === `[BAR-2](${Q.base}/browse/BAR-2)` && rows()[1].more.담당 === '나', rows()[1]); s = await look(); t.ok('못 옮긴 것만 다시 나온다', has() === 'BAR-1 start push', s);
    Q.issues['BAR-2'].status = 5; Q.issues['BAR-3'].duedate = null; dir.put(S + '.md', dir.read(S + '.md').replace('2026-03-03', '2026-03-05')); s = await look(); t.ok('바뀐 쪽', has() === 'BAR-1 start push,BAR-2 state pull,BAR-2 start push,BAR-3 end pull', s); r = await go(); t.ok('받은 것', rows()[1].state === '완료' && rows()[2].end === '', [r, rows()]);
    Q.issues['BAR-3'].customfield_7 = '2026-03-10'; dir.put(S + '.md', dir.read(S + '.md').replace('2026-03-09 10:00', '2026-03-08 10:00')); s = await look(); t.ok('양쪽', has().includes('BAR-3 start conflict'), s);
    dir.put(S + '.md', dir.read(S + '.md').replace(/\| Check \| 2026-03-08.*\n/, '')); r = await go(); t.ok('줄을 빼도 이슈는 남는다', !!Q.issues['BAR-3'] && !Q.calls.some(c => c[0] === 'DELETE') && !fs.readFileSync(o.baseFile, 'utf8').includes('BAR-3'), r);
    t.ok('토큰', !fs.readFileSync(o.baseFile, 'utf8').includes('secret-token') && !dir.read(S + '.md').includes('secret-token'));
  });
  check('Jira 동기화', ['새 이슈의 제목은', '새 이슈의 프로젝트와 유형은', '작업 항목이 문서에 없는 줄의', '옮기지 못한 칸은', '한 칸을 옮기지 못해도'], async t => {
    const { Q, dir, rows, look, go } = await site(t, Object.assign({}, FILES, { [S + '.md']: FILES[S + '.md'] + '| Gone |  |  |  |  |  |\n' })); let s = await look(); t.ok('고를 줄', s.free.map(x => x.i).join() === '0,1,2,3,4' && !s.changes.length, s);
    let r = await go({ create: [1, 5, 99] }), key = Object.keys(Q.issues)[0]; t.ok('하나만 만든다', r.ok && Object.keys(Q.issues).length === 1 && Q.issues[key].summary === '첫 일정 · 제품 만들기' && Q.issues[key].duedate === '2026-03-06' && Q.issues[key].status === 2, [r, Q.issues]); t.ok('줄에 적는다', rows()[1].more[cell].startsWith(`[${key}](`)); s = await look(); t.ok('같다', !s.changes.length && !s.same.length && s.free.length === 4, s);
    r = await go({ create: [0] }); t.ok('전환이 여럿이면 다음에 고른다', !r.ok && /전환이 여럿/.test(r.log.find(x => !x.ok).msg), r); s = await look(); t.ok('다음에 나온다', s.changes.length === 1 && s.changes[0].dir === 'push' && s.changes[0].ways.length === 2, s);
    Q.set.create = false; r = await go({ create: [3], ways: { [s.changes[0].key]: '94' } }); t.ok('날짜 칸이 없으면 날짜 없이 만든다', Object.keys(Q.issues).length === 3 && r.log.some(x => !x.ok && /시작/.test(x.title)) && Q.issues[s.changes[0].key].status === 4, r); s = await look(); t.ok('못 옮긴 날짜는 다시 나온다', s.changes.length === 1 && s.changes[0].field === 'start' && s.changes[0].dir === 'push', s); t.ok('다른 줄은 그대로', /\| Gone \|/.test(dir.read(S + '.md')));
    const { go: go2, Q: Q2 } = await site(t, FILES, { project: '' }); r = await go2({ create: [0] }); t.ok('프로젝트가 없으면 만들지 않는다', !r.ok && !Object.keys(Q2.issues).length, r);
  });
  check('Jira 동기화', ['보여 준 것이 확인을', '찾을 수 없는 이슈, 다른 Jira의', '읽을 수 없는 날짜와', '접속에 쓰는 토큰은'], async t => {
    const { Q, dir, o, look, go, rows } = await site(t, withIssues('BAR-1', 'BAR-1', '[BAR-3](https://else.example.com/browse/BAR-3)', 'BAR-404', '아무 글')); Q.add('BAR-1'); let s = await look(); t.ok('까닭', s.notes.length === 5 && !s.changes.length, s);
    dir.put(S + '.md', withIssues('BAR-1')[S + '.md'].replace('2026-03-04', '3월 4일').replace('완료', '보류')); s = await look(); t.ok('그 칸만 뺀다', s.notes.length === 2 && s.changes.map(c => c.field).join() === 'start', s);
    const seen = s.seen; Q.issues['BAR-1'].customfield_7 = '2026-05-05'; let r = await J.apply(o, ID, { seen }); t.ok('Jira가 달라지면 멈춘다', r.changed && !Q.calls.length, r); s = await look(); dir.put(S + '.md', dir.read(S + '.md').replace('2026-03-06', '2026-03-07')); r = await J.apply(o, ID, { seen: s.seen, choices: { 'BAR-1 start': 'local' } }); t.ok('줄이 달라지면 멈춘다', r.changed && !Q.calls.length, r);
    for (const id of ['work_process/../work_schedule/x', '../x', `${P}/build/design/plan`, 'work_process/.git/work_schedule/x']) t.ok(id, !!(await J.status(o, id)).error); t.ok('토큰이 틀리면', /토큰/.test((await J.status(Object.assign({}, o, { token: 'x' }), ID)).error)); t.ok('토큰이 없으면', !(await J.status(Object.assign({}, o, { token: '' }), ID)).configured);
    t.ok('시각 칸은 받지 않는다', /날짜만 적는 칸/.test((await J.status(Q.options(dir, { start: '시작 시각' }), ID)).error)); const got = []; const other = require('http').createServer((q, r) => { got.push(q.headers); r.end('{}'); }); await new Promise(d => other.listen(0, '127.0.0.1', d)); t.after(() => other.close()); Q.set.away = `http://127.0.0.1:${other.address().port}/login`; t.ok('다른 곳으로 토큰을 보내지 않는다', /다른 주소/.test((await look()).error) && !got.length, got); t.ok('줄', rows()[0].state === '보류');
  });
  check('Jira 상태', ['이슈의 상태가 속한', '시작 전은 줄의', '상태 범주가 같으면', '이슈의 상태를 바꿀 때는', '맞는 전환은 줄의', '맞는 전환이 여럿이면', '맞는 전환이 없으면'], async t => {
    const { Q, dir, look, go } = await site(t, withIssues('BAR-1', 'BAR-2', 'BAR-3'), { start: '' }); Q.add('BAR-1', { status: 2, duedate: '2026-03-04' }); Q.add('BAR-2', { status: 3, duedate: '2026-03-06' }); Q.add('BAR-3', { status: 1, duedate: '2026-03-09' });
    let s = await look(); t.ok('같은 범주는 같다', s.changes.length === 1 && s.changes[0].key === 'BAR-1' && s.changes[0].dir === 'conflict' && s.changes[0].ways.map(w => w.id).join() === '94,95', s); let r = await go({ choices: { 'BAR-1 state': 'local' } }); t.ok('고르지 않으면 바꾸지 않는다', !r.ok && Q.issues['BAR-1'].status === 2, r); r = await go({ choices: { 'BAR-1 state': 'local' }, ways: { 'BAR-1': '95' } }); t.ok('고른 전환', r.ok && Q.issues['BAR-1'].status === 5, r);
    Q.set.ways = [1]; dir.put(S + '.md', dir.read(S + '.md').replace('| 진행 |', '| 완료 |')); s = await look(); t.ok('전환이 없다', !s.changes.length && s.notes.length === 1 && /전환이 없습니다/.test(s.notes[0].msg), s);
  });
  check('Jira 동기화', ['사용자에게 바뀔 것을', '이미 있는 이슈의 번호를'], async t => {
    const Q = await jira(); t.after(Q.close); Q.add('BAR-1', { status: 3, duedate: '2026-03-04' }); let o = null; const E = await open(t, { jira: () => o }); o = Q.options(E.dir); await E.go(S); await E.p.locator('.g-row').nth(0).locator('.g-name').click(); await E.wait();
    const put = async v => { await E.p.fill('[aria-label="Jira 이슈"]', v); await E.p.keyboard.press('Tab'); await E.wait(500); }; await put('글자'); t.ok('이슈가 아니면 막는다', !(await E.node(S)).rows[0].more[cell]); await put(`${Q.base}/browse/BAR-1?x=1`); t.ok('주소를 적는다', (await E.node(S)).rows[0].more[cell] === `[BAR-1](${Q.base}/browse/BAR-1)`, (await E.node(S)).rows[0]);
    const press = () => E.p.locator('[data-id=tools] button', { hasText: /^Jira$/ }).click(); await press(); await E.wait(); t.ok('먼저 저장', !(await E.p.locator('dialog[open]').count())); await E.save(); await press(); await E.p.waitForSelector('dialog.jira[open], dialog[open] form.jira'); const go_ = E.p.locator('dialog[open] button[value=ok]'); t.ok('고르기 전에는 누를 수 없다', await go_.isDisabled());
    await E.p.locator('dialog[open] input[value=local]').click(); t.ok('전환도 고른다', await go_.isDisabled()); await E.p.locator('dialog[open] select').selectOption('94'); await E.p.locator('dialog[open] li', { hasText: '2번째 줄 첫 일정 · 제품 만들기' }).locator('input').check(); t.ok('쓰기 전', !Q.calls.length); await go_.click(); await E.p.waitForFunction(() => WPApp.state().ix.all.some(n => n.rows && n.rows[1].more && n.rows[1].more['이슈']), null, { timeout: 8000 }); await E.wait(500);
    t.ok('옮겨졌다', Q.issues['BAR-1'].status === 4 && Q.issues['BAR-1'].customfield_7 === '2026-03-02' && Object.keys(Q.issues).length === 2, Q.issues); t.ok('그 작업 일정에 머문다', await E.p.evaluate(() => WPApp.state().sel) === ID); await E.p.waitForFunction(() => !document.querySelector('dialog[open]')); await press(); await E.p.waitForSelector('dialog[open]'); t.ok('남은 줄', /이슈가 없는 줄 3/.test(await E.p.locator('dialog[open]').innerText()), await E.p.locator('dialog[open]').innerText());
  });
  /* 배포 */
  check('편집기 배포 묶음', ['편집기 버전은', '브라우저로 여는', 'LLM이 읽는 스킬', '위 파일을 모두 담고', 'VSCode 확장'], async t => {
    const y = src('.github/workflows/release.yml'); ['work_process_editor_all.zip', 'work_process_editor.vsix', 'work_process_skill.zip', 'make_from_definition_skill.zip', 'work_process_editor.js', 'confluence_macro.html', 'work_process_editor.html', 'example_work_process.json'].forEach(f => t.ok(f, y.slice(y.indexOf('gh release create')).includes(f))); const v = /^const VER = '([^']+)'/m.exec(src('tool/app.js'))[1]; t.ok('만든 편집기의 버전', src('work_process_editor.html').includes(`const VER = '${v}'`), v);
    const E = await open(t); t.ok('이름과 버전', await E.p.title() === 'Work Process Editor' && (await E.p.locator('[data-id=status]').innerText()).includes('v' + v));
  });
};
