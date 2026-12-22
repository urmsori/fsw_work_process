/* LLM과 주고받는 일. OpenAI 호환 /v1/chat/completions 형식으로 묻고, LLM이 도구를 부르면 그 결과를 돌려주며 답이 나올 때까지 되풀이한다. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.WPAI = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const str = d => ({ type: 'string', description: d }), list = d => ({ type: 'array', items: { type: 'string' }, description: d });
  const fn = (name, description, properties, required) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required: required || [] } } });
  const body = {
    en: str('영문 이름. 예: Code Review'), ko: str('국문 이름. 예: 코드 리뷰'), desc: str('설명. 없어도 되고 여러 줄이어도 된다'),
    when: list('시점. 예: PDR부터, CDR까지. 없으면 빈 목록'), inputs: list('입력의 이름. 링크는 [이름](주소)로 적는다'), reinputs: list('재입력. 뒤에서 돌아와 다시 받는 것의 이름. 없으면 빈 목록'), outputs: list('출력의 이름. 링크는 [이름](주소)로 적는다'), steps: list('작업 스텝. 번호 없이 한 문장씩'),
    order: list('바로 아래에 있는 것의 순서. 영문 이름을 차례로 적는다. 작업 항목에는 없다. 빈 목록이면 도구가 정한다'),
  };
  /* LLM에게 내어 주는 도구. 편집기가 하는 일과 같다. */
  const TOOLS = [
    fn('list', '있는 것의 목록을 본다. id, 종류, 이름이 나온다.', { id: str('이 아래만 본다. 비우면 전부') }),
    fn('read', '고른 것의 내용을 모두 읽는다. 시점, 입력, 출력, 작업 스텝, 앞뒤 작업 항목이 나온다.', { ids: list('읽을 것의 id') }, ['ids']),
    fn('create', '새로 만든다. parent가 저장소이면 작업 프로세스, 작업 프로세스이면 작업 페이즈, 작업 페이즈이면 작업 유형, 작업 유형이면 작업 항목이 된다.',
      Object.assign({ parent: str('만들 곳의 id'), name: str('작업 유형을 만들 때만 적는다. 종류를 나타내는 디렉토리 이름이다. 예: analysis') }, body), ['parent', 'en', 'ko']),
    fn('update', '있는 것을 고친다. 적은 것만 바뀐다. 목록은 통째로 바뀐다.', Object.assign({ id: str('고칠 것의 id') }, body), ['id']),
    fn('move', '작업 항목을 다른 작업 유형으로 옮긴다.', { id: str('작업 항목의 id'), type: str('옮길 작업 유형의 id') }, ['id', 'type']),
    fn('delete', '지운다. 안에 든 것도 함께 지워진다. 사용자에게 먼저 묻는다.', { id: str('지울 것의 id') }, ['id']),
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
  /* 답이 나올 때까지 주고받는다. o.send가 보내고, o.call이 도구를 실행한다. o.messages에 주고받은 것이 쌓인다. */
  async function run(o) {
    const max = Math.max(1, Number(o.settings.steps) || DEFAULTS.steps), say = o.onEvent || (() => {}), stopped = () => !!(o.signal && o.signal.aborted);
    for (let step = 0; step < max; step++) {
      if (stopped()) throw new Error('멈췄습니다.');
      const res = await o.send(request(o.settings, o.messages), o.signal);
      const choice = res && res.choices && res.choices[0], m = choice && choice.message;
      if (!m) throw new Error('LLM의 답을 읽지 못했습니다. ' + JSON.stringify(res && res.error ? res.error : res).slice(0, 300));
      const calls = Array.isArray(m.tool_calls) ? m.tool_calls.filter(c => c && c.function && c.function.name) : [];
      const text = typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map(p => (p && p.text) || '').join('') : '';
      calls.forEach((c, i) => { if (!c.id) c.id = `call_${step}_${i}`; if (!c.type) c.type = 'function'; });
      o.messages.push(Object.assign({ role: 'assistant', content: text }, calls.length ? { tool_calls: calls } : {}));
      if (text) say({ type: 'text', text });
      if (!calls.length) { if (choice.finish_reason === 'length') say({ type: 'note', text: 'LLM의 답이 길이 제한에 잘렸습니다.' }); return text; }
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
  return { TOOLS, DEFAULTS, REASONING, request, run };
});
