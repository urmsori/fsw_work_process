/* LLM과 주고받는 일. OpenAI 호환 /v1/chat/completions 형식으로 묻고, LLM이 도구를 부르면 그 결과를 돌려주며 답이 나올 때까지 되풀이한다. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.WPAI = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const str = d => ({ type: 'string', description: d }), list = d => ({ type: 'array', items: { type: 'string' }, description: d });
  const fn = (name, description, properties, required) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required: required || [] } } });
  const body = {
    en: str('영문 이름. 예: Code Review'), ko: str('국문 이름. 예: 코드 리뷰'), desc: str('설명. 없어도 되고 여러 줄이어도 된다'),
    when: list('시점. 예: PDR부터, CDR까지. 없으면 빈 목록'), inputs: list('입력의 이름만 적는다. 주소는 적지 않는다. 링크와 설명은 describe로 단다'), reinputs: list('재입력. 뒤에서 돌아와 다시 받는 것의 이름. 없으면 빈 목록'), outputs: list('출력의 이름만 적는다. 주소는 적지 않는다. 링크와 설명은 describe로 단다'), steps: list('작업 스텝. 번호 없이 한 문장씩'),
    order: list('바로 아래에 있는 것의 순서. 영문 이름을 차례로 적는다. 작업 항목에는 없다. 빈 목록이면 도구가 정한다'),
    refer: list('작업 프로세스에만 적는다. 추천을 받을 다른 작업 프로세스의 국문 이름. 비슷한 것을 만들 때 먼저 읽어 볼 것이다'),
  };
  /* 링크는 입출력물에 건다. 작업 항목에만 거는 것은 사용자가 그렇게 말했을 때다. */
  body.link_here = { type: 'boolean', description: '사용자가 이 작업 항목의 입력이나 출력에만 링크를 걸라고 말했을 때만 true. 그때는 [이름](주소)로 적는다. 목록에 적지 않은 링크는 빠진다' };
  const rows = description => ({ type: 'array', description, items: { type: 'object', properties: { row: { type: 'integer', description: '고치거나 뺄 줄의 번호. 1부터 센다' }, item: str('작업 항목의 영문 이름이나 id. 같은 것을 여러 줄에 적어도 된다'), start: str('시작. 2026-03-02나 2026-03-02 09:00. 비우면 날짜를 지운다'), end: str('종료. 날짜만 적으면 그날까지다'), state: { type: 'string', enum: ['', '진행', '완료'], description: '비우면 시작 전이다' }, issue: str('이 줄의 Jira 이슈 번호나 주소. 비우면 연결을 뺀다'),
    outputs: { type: 'array', description: '실제로 만든 산출물의 링크', items: { type: 'object', properties: { name: str('작업 항목의 출력의 이름'), url: str('주소. 비우면 뺀다') }, required: ['name'] } }, remove: { type: 'boolean', description: 'true면 이 줄을 뺀다' } } } });
  const flag = d => ({ type: 'boolean', description: d });
  /* LLM에게 내어 주는 도구. 사용자가 편집기에서 하는 일을 모두 할 수 있어야 한다. */
  const TOOLS = [
    fn('state', '지금 화면을 본다. 사용자가 고른 것, 숨긴 것, 저장하지 않은 것, 최근에 바뀐 것, 쓸 수 있는 명령이 나온다.', {}),
    fn('list', '있는 것의 목록을 본다. id, 종류, 이름이 나온다.', { id: str('이 아래만 본다. 비우면 전부') }),
    fn('read', '고른 것의 내용을 모두 읽는다. 시점, 입력, 출력, 작업 스텝, 앞뒤 작업 항목이 나온다.', { ids: list('읽을 것의 id') }, ['ids']),
    fn('create', '새로 만든다. parent가 저장소이면 작업 프로세스, 작업 프로세스이면 작업 페이즈, 작업 페이즈이면 작업 유형, 작업 유형이면 작업 항목이 된다.',
      Object.assign({ parent: str('만들 곳의 id'), name: str('작업 유형을 만들 때만 적는다. 종류를 나타내는 디렉토리 이름이다. 예: analysis') }, body), ['parent', 'en', 'ko']),
    fn('update', '있는 것을 고친다. 적은 것만 바뀐다. 목록은 통째로 바뀐다.', Object.assign({ id: str('고칠 것의 id'), file: str('작업 항목의 파일 이름이나 나머지의 디렉토리 이름을 바꿀 때만 적는다. .md는 빼고 적는다. 디렉토리 이름을 바꾸면 안에 든 것의 id도 바뀐다') }, body), ['id']),
    fn('move', '작업 항목을 다른 작업 유형으로 옮긴다.', { id: str('작업 항목의 id'), type: str('옮길 작업 유형의 id') }, ['id', 'type']),
    fn('delete', '지운다. 안에 든 것도 함께 지워진다. 편집기가 사용자에게 확인을 받는다. 여럿이면 한 번에 부른다.', { ids: list('지울 것의 id') }, ['ids']),
    fn('connect', 'from의 출력을 to의 입력으로 적어 둘을 연결한다.', { from: str('주는 것의 id'), to: str('받는 것의 id'), output: str('넘기는 출력의 이름. from에 없는 이름이면 from의 출력에 새로 적는다. 출력이 하나뿐이면 비운다'), reinput: flag('to가 from보다 앞이라 재입력으로 연결할 때만 true') }, ['from', 'to']),
    fn('disconnect', 'to의 입력과 재입력에서 from의 출력을 뺀다. 받는 곳을 바꾸려면 disconnect 뒤에 connect를 부른다.', { from: str('주는 것의 id'), to: str('받는 것의 id') }, ['from', 'to']),
    fn('rename_output', '출력의 이름을 바꾼다. 그것을 받는 쪽의 입력도 함께 바뀐다. 이름만 바꿀 때는 update 대신 이것을 쓴다.', { id: str('출력이 있는 것의 id'), from: str('지금 이름'), to: str('새 이름') }, ['id', 'from', 'to']),
    fn('describe', '입출력물(입력이나 출력에 적은 것)에 설명이나 링크를 단다. 사용자가 입력물이나 출력물에 링크를 걸어 달라고 하면 이것을 쓴다. 같은 작업 프로세스에서 이름이 같은 입력과 출력이 함께 쓴다. 적은 것만 바뀐다.', {
      of: str('입출력물의 id, 또는 그것을 입력이나 출력으로 가진 것의 id'), name: str('입출력물의 이름. of가 입출력물이면 비운다'), en: str('설명 문서가 아직 없을 때 적는 영문 이름. 예: Code Review Report'), desc: str('설명. 링크만 걸 때는 비운다'),
      links: { type: 'array', description: '더할 링크. 있던 링크는 남는다', items: { type: 'object', properties: { url: str('주소'), name: str('링크의 이름. 없어도 된다. 사용자가 말하지 않았으면 비운다') }, required: ['url'] } },
      remove_links: list('뺄 링크의 주소') }, ['of']),
    fn('duplicate', '복제한다. 작업 항목은 여럿도 되고, 작업 프로세스는 하나를 통째로 복제한다.', { ids: list('복제할 것의 id'), type: str('작업 항목을 넣을 작업 유형의 id. 비우면 있던 곳에 넣는다'), en: str('작업 프로세스의 새 영문 이름'), ko: str('작업 프로세스의 새 국문 이름') }, ['ids']),
    fn('schedule', '작업 일정을 새로 만든다. 작업 프로세스대로 일을 한 번 할 때마다 하나씩 만든다. 화면에 간트로 나온다. rows를 비우면 작업 항목을 모두 넣고, start가 있으면 하나에 하루씩 잡는다.', { process: str('작업 프로세스의 id'), en: str('영문 이름. 예: Bar 1.0'), ko: str('국문 이름. 예: Bar 1.0판'), desc: str('설명. 없어도 된다'), start: str('시작하는 날. 예: 2026-03-02'), rows: rows('넣을 줄. 비우면 작업 항목을 모두 넣는다') }, ['process', 'en', 'ko']),
    fn('schedule_rows', '작업 일정의 줄을 더하거나 고치거나 뺀다. read로 줄의 번호를 먼저 본다. row가 있으면 그 줄에서 적은 것만 바뀌고, 없으면 새 줄이다.', { id: str('작업 일정의 id'), rows: rows('더하거나 고치거나 뺄 줄') }, ['id', 'rows']),
    fn('read_md', '문서 원본인 md를 읽는다. 자유롭게 적은 다른 제목까지 나온다.', { id: str('읽을 것의 id') }, ['id']),
    fn('write_md', '문서를 md로 통째로 고친다. 자유롭게 적는 제목을 더하거나 고치거나 지울 때 쓴다. read_md로 먼저 읽는다.', { id: str('고칠 것의 id'), md: str('md 전체. 첫 줄은 # 영문 이름, 둘째 줄은 국문 이름이다'), link_here: body.link_here }, ['id', 'md']),
    fn('read_file', '입력이나 출력에 달린 파일의 글을 읽는다.', { id: str('파일이 달린 것의 id'), file: str('파일 이름') }, ['id', 'file']),
    fn('write_file', '글을 파일로 만들어 입력이나 출력에 단다.', { id: str('파일을 달 것의 id'), name: str('파일을 달 입력이나 출력의 이름'), file: str('파일 이름. 예: checklist.md'), text: str('파일에 적을 글') }, ['id', 'name', 'file', 'text']),
    fn('view', '사용자의 화면을 바꾼다. 문서는 바뀌지 않는다. 적은 것만 한다.', { select: list('고를 것의 id. 화면이 그곳으로 간다'), hide: list('그림에서 숨길 것의 id'), show: list('다시 보일 것의 id'), only: list('이것만 보일 것의 id'), expand: list('펼칠 것의 id'), collapse: list('접을 것의 id'), filter: str('트리를 이 이름으로 거른다. 빈 글이면 푼다'), save_view: str('지금 숨긴 것을 이 이름의 보기로 저장한다'), load_view: str('저장한 보기를 연다'), drop_view: str('저장한 보기를 지운다') }),
    fn('run', '편집기의 명령을 실행한다.', { command: { type: 'string', enum: [], description: '' }, ids: list('먼저 고를 것의 id. 고른 것에 하는 명령에만 적는다'), example: str('example에서 열 예시의 디렉토리 이름') }, ['command']),
    fn('changes', '마지막으로 저장한 때와 달라진 것을 본다. 문서마다 뺀 줄은 -, 더한 줄은 +로 나온다.', {}),
    fn('revert', '문서를 마지막으로 저장한 때로 되돌린다. 되돌리기 전에 changes로 무엇이 달라졌는지 본다. 사용자가 직접 고친 것은 사용자가 시킬 때만 되돌린다.', { ids: list('되돌릴 것의 id. changes에 나온 것'), field: str('한 칸만 되돌릴 때 그 칸의 이름. 예: 설명') }, ['ids']),
    fn('check', '형식과 순서의 문제를 확인한다. 고친 뒤에 부른다.', {}),
    fn('read_url', '주소의 글을 읽는다. 사용자가 주소를 주면 부른다.', { url: str('읽을 주소'), offset: { type: 'number', description: '이어 읽을 때 시작할 글자 위치' } }, ['url']),
  ];
  const DEFAULTS = { url: '', model: '', key: '', reasoning: '', extra: '', headers: '', steps: 30, remember: false };
  const REASONING = ['', 'none', 'minimal', 'low', 'medium', 'high'];
  const obj = (text, what) => {
    if (!String(text || '').trim()) return {};
    let v;
    try { v = JSON.parse(text); } catch (e) { throw new Error(`${what}이 JSON이 아닙니다. ${e.message}`); }
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${what}은 { }로 적어야 합니다.`);
    return v;
  };
  /* 보낼 것을 만든다. 추론은 고른 때만 넣는다. 더 보낼 것은 맨 뒤에 덮어쓴다. */
  function request(s, messages) {
    let url = String(s.url || '').trim().replace(/\/+$/, '');
    if (!url) throw new Error('LLM 주소를 적어야 합니다.');
    if (!/\/chat\/completions$/.test(url)) url += '/chat/completions';
    const headers = Object.assign({ 'content-type': 'application/json' }, s.key ? { authorization: 'Bearer ' + s.key } : {}, obj(s.headers, '추가 헤더'));
    const b = Object.assign({ messages, tools: TOOLS }, s.model ? { model: s.model } : {}, s.reasoning ? { reasoning_effort: s.reasoning } : {}, obj(s.extra, '추가 본문'));
    return { url, headers, body: b };
  }
  /* 대화가 길어지면 지난 물음의 도구 결과부터 줄인다. 말은 줄이지 않는다. 지금 물음의 것도 줄이지 않는다. */
  const LIMIT = 80000, CUT = '(오래되어 줄였다. 필요하면 다시 읽는다)';
  function compact(messages, limit = LIMIT) {
    const size = m => String(m.content || '').length + (m.tool_calls || []).reduce((a, c) => a + String(c.function.arguments || '').length, 0), last = messages.map(m => m.role === 'user' && !m.aside).lastIndexOf(true);
    let total = messages.reduce((a, m) => a + size(m), 0);
    return messages.map((m, i) => {
      const { aside, ...out } = m;
      if (total > limit && i < last && m.role === 'tool' && size(m) > 200) { total -= size(m) - CUT.length; out.content = CUT; }
      return out;
    });
  }
  /* 도중에 끊긴 대화를 다시 보낼 수 있게 맞춘다. 답이 없는 도구에는 끊겼다고 적는다. */
  function mend(messages) {
    const out = [];
    messages.forEach((m, i) => {
      out.push(m);
      if (!m.tool_calls) return;
      const got = new Set();
      for (let k = i + 1; k < messages.length && messages[k].role === 'tool'; k++) got.add(messages[k].tool_call_id);
      if (m.tool_calls.some(c => !got.has(c.id))) m.tool_calls = m.tool_calls.filter(c => got.has(c.id));
      if (!m.tool_calls.length) { delete m.tool_calls; if (!m.content) out.pop(); }
    });
    return out;
  }
  /* 답이 나올 때까지 주고받는다. o.inbox는 그 사이에 사용자가 한 말과 한 일을 돌려준다. o.send가 보내고, o.call이 도구를 실행한다. o.messages에 주고받은 것이 쌓인다. */
  async function run(o) {
    const max = Math.max(1, Number(o.settings.steps) || DEFAULTS.steps), say = o.onEvent || (() => {}), stopped = () => !!(o.signal && o.signal.aborted);
    for (let step = 0; step < max; step++) {
      if (stopped()) throw new Error('멈췄습니다.');
      if (step) (o.inbox ? o.inbox() : []).forEach(m => o.messages.push(m));
      const res = await o.send(request(o.settings, compact(o.messages)), o.signal);
      const choice = res && res.choices && res.choices[0], m = choice && choice.message;
      if (!m) throw new Error('LLM의 답을 읽지 못했습니다. ' + JSON.stringify(res && res.error ? res.error : res).slice(0, 300));
      const calls = Array.isArray(m.tool_calls) ? m.tool_calls.filter(c => c && c.function && c.function.name) : [];
      const text = typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map(p => (p && p.text) || '').join('') : '';
      calls.forEach((c, i) => { if (!c.id) c.id = `call_${o.messages.length}_${i}`; if (!c.type) c.type = 'function'; });
      o.messages.push(Object.assign({ role: 'assistant', content: text }, calls.length ? { tool_calls: calls } : {}));
      if (text) say({ type: 'text', text });
      if (!calls.length) { if (choice.finish_reason === 'length') say({ type: 'note', text: 'LLM의 답이 길이 제한에 잘렸습니다.' }); if (o.waiting && o.waiting()) continue; return text; }
      for (const c of calls) {
        let args = {}, out;
        if (stopped()) out = { error: '사용자가 멈췄습니다.' };
        else {
          try { args = typeof c.function.arguments === 'string' ? (c.function.arguments.trim() ? JSON.parse(c.function.arguments) : {}) : c.function.arguments || {}; } catch (e) { out = { error: '인자가 JSON이 아닙니다. ' + e.message }; }
          if (!out) { try { out = await o.call(c.function.name, args); } catch (e) { out = { error: e.message }; } }
          if (out === undefined) out = { ok: true };
        }
        say({ type: 'tool', name: c.function.name, args, out });
        o.messages.push({ role: 'tool', tool_call_id: c.id, content: typeof out === 'string' ? out : JSON.stringify(out) });
      }
    }
    say({ type: 'note', text: `${max}번 주고받고 멈췄습니다. 이어서 하려면 다시 보내세요.` });
    return '';
  }
  return { TOOLS, DEFAULTS, REASONING, request, run, compact, mend };
});
