# Tool
도구

문서를 읽어 BPMN과 편집기를 만드는 도구를 둔다.

## 만들기

```
node tool/build.js
```

- 작업 프로세스마다 `.bpmn`과 `.svg`를 만든다.
- PC에서 여는 편집기 `work_process_editor.html`을 만든다.
- Confluence에 첨부하는 `work_process_editor.js`와 HTML Macro에 넣는 `confluence_macro.html`을 만든다.
- 다른 곳의 편집기가 가져올 수 있는 `work_process.json`을 만든다.
- 형식이 어긋났거나 입력, 출력이 빠진 작업 항목을 오류로 알린다. 영문 이름이 겹치거나 순서가 돌아도 알린다.

push하면 GitHub Actions가 대신 실행하고 결과를 커밋한다.

## 받기

편집기의 버전이 바뀌면 GitHub Actions가 Release를 만든다. Release에는 파일이 따로 올라가므로 저장소를 통째로 받지 않아도 된다.

- `work_process_editor.js`는 편집기다. Confluence에서 편집기를 새 버전으로 바꿀 때는 이 파일 하나만 옮긴다.
- `confluence_macro.html`은 HTML Macro에 넣는 로더다. 처음 한 번만 쓴다.
- `work_process_editor.html`은 PC에서 여는 편집기다.
- `example_work_process.json`은 예시 작업 프로세스를 모은 것이다. 편집기의 `가져오기`로 넣는다.

GitHub Actions는 편집기를 GitHub Pages에도 올린다. 주소는 `https://urmsori.github.io/fsw_work_process/`이다. 저장소의 Settings > Pages > Source를 GitHub Actions로 한 번 정해야 한다.

## 파일

- `core.js`는 문서를 읽고 BPMN을 만든다.
- `model.js`는 폴더와 Confluence를 읽고 쓴다.
- `ai.js`는 LLM과 주고받는다.
- `serve.js`는 PC에서 편집기를 띄운다.
- `sync.js`는 PC와 Confluence를 맞춘다.
- `app.js`, `app.css`, `page.html`은 편집기다.
- `vendor/`에는 BPMN을 그리는 라이브러리를 둔다.

## PC에서 고치기

```
node tool/serve.js
```

브라우저로 `http://localhost:8770/`을 열면 편집기가 저장소의 문서를 읽는다. 고친 것은 `저장`을 눌러야 파일에 쓴다. VSCode에서는 `편집기 열기` 작업으로 띄우고 `Simple Browser: Show`로 같은 주소를 연다. 커밋과 push는 git으로 한다.

Node.js가 없으면 Chrome이나 Edge로 `work_process_editor.html`을 열고 `폴더 열기`로 저장소의 맨 위 폴더를 고른다.

`work_process_editor.html` 하나만 있어도 새로 시작할 수 있다. 빈 폴더를 고르면 편집기가 `work_process/`와 형식을 적은 `README.md`를 만든다. 이어서 예시를 고르거나 `새 작업 프로세스 만들기`를 고른다. `저장`을 누르면 문서와 `.bpmn`, `.svg`가 그 폴더에 쓰인다. 저장하지 않고 닫으면 고친 것이 사라진다.

편집기는 처음에 비어 있다. 폴더를 열지 않아도 예시는 읽기 전용으로 볼 수 있다. 예시는 `work_process/`에 있는 작업 프로세스다. 명령 창의 `예시 불러오기`로도 고른다.

## Confluence에서 고치기

1. 페이지를 만들고 `work_process_editor.js`를 그 페이지에 첨부한다.
2. 페이지에 HTML Macro를 넣고 `confluence_macro.html`의 내용을 본문에 그대로 붙여 넣는다. 첨부 파일을 불러오는 몇 줄이다.
3. 페이지를 열어 `가져오기`로 `work_process.json`을 고르고 `저장`을 누른다. 하위 페이지가 생긴다. 빈 채로 시작해 직접 만들어도 된다.
4. 고친 뒤에는 `저장`을 누르고 변경 설명을 적는다. 변경 설명은 페이지 버전에 남는다.

- 하위 페이지의 깊이가 종류를 정한다. 차례로 작업 프로세스, 작업 페이즈, 작업 유형, 작업 항목이다.
- 페이지 제목은 영문 이름이다. 맨 위 페이지 제목이 `[ABC]`로 시작하면 하위 페이지 제목에도 `[ABC]`를 붙인다.
- 저장할 때 페이지를 다시 읽는다. 읽은 뒤에 다른 사람이 고친 페이지는 저장하지 않고 알린다.
- 본문에 페이지 ID를 적지 않는다. 그래서 페이지 트리를 복사한 곳에서도 그대로 쓸 수 있다. 복사할 때 첨부 파일도 함께 복사한다.
- 편집기를 새 버전으로 바꾸려면 `편집기 업데이트`를 누르고 PC에 있는 새 `work_process_editor.js`를 고른다. 첨부 파일이 새 버전으로 올라간다.
- 다른 페이지에 이미 새 편집기가 있으면 `편집기 업데이트`에 그 페이지를 적어도 된다. 그 페이지의 첨부 파일과 HTML Macro를 가져온다.
- `X00`이 보이면 HTML Macro가 스크립트를 실행하지 않은 것이다. `X0A`가 보이면 붙여 넣은 로더가 바뀐 것이다. `X01`이 보이면 첨부 파일이 없는 것이다.

## PC와 Confluence 맞추기

1. `tool/confluence.json`에 `{"base": "Confluence 주소", "pageId": "맨 위 페이지 ID"}`를 적는다.
2. 환경 변수 `CONFLUENCE_TOKEN`에 Confluence 개인 액세스 토큰을 넣는다. 토큰은 저장소에 적지 않는다.
3. PC의 편집기에서 맨 아래 띠의 `Confluence 맞추기`를 누른다. 터미널에서는 `node tool/sync.js apply`를 실행한다.

- 한쪽만 바뀐 것은 바뀐 쪽을 따라 맞춘다. 양쪽이 다 바뀐 것은 어느 쪽을 남길지 묻는다.
- 마지막으로 맞춘 모습을 `tool/confluence_base.json`에 적는다. 이 파일도 커밋한다.
- 영문 이름이 같은 것을 같은 것으로 본다. 영문 이름을 바꾸면 지우고 새로 만든 것으로 본다.

PC에서 Confluence에 접속할 수 없으면 파일로 옮긴다. 편집기의 `내보내기`가 `work_process.json`을 내려받고, 다른 쪽 편집기의 `가져오기`가 그 파일에 맞춘다. 이때는 받는 쪽에서 따로 고친 것을 덮어쓴다.

## 보기

시점은 작업 항목 위에 색 딱지로 나온다. 글자가 같은 시점은 색이 같다. 아래 창의 `시점`에는 시점마다 작업 항목이 묶여 나오고, 시점을 누르면 그 작업 항목을 모두 고른다.

`PDR부터`, `PDR까지`처럼 `부터`나 `까지`로 끝나는 시점은 그림에 `PDR` 세로줄로도 나온다. `까지`인 작업 항목은 줄 왼쪽, `부터`인 작업 항목은 줄 오른쪽에 놓인다. `기준점` 단추나 `M`으로 줄을 켜고 끈다.

작업 프로세스를 고르고 `Ctrl+D`를 누르면 통째로 복사한다. 판을 나눠 고쳐 볼 때 쓴다.

트리의 눈 아이콘을 누르면 작업 페이즈, 작업 유형, 작업 항목을 그림에서 숨긴다. 문서는 바뀌지 않는다.

화면이 좁으면 `트리`, `그림`, `속성`, `AI`를 아래 단추로 하나씩 본다. 그림은 손가락 하나로 밀고, 둘로 크기를 바꾼다.

## 고치기

- 트리나 그림에서 오른쪽 클릭하면 그 자리에서 할 수 있는 일이 나온다.
- `Ctrl+P`를 누르면 이름으로 찾아가고, `>`를 먼저 적으면 명령을 찾는다. 단축키는 명령 옆에 나온다.

## AI에게 시키기

위쪽의 `AI`나 `I`로 AI 창을 연다. 할 일을 적으면 LLM이 편집기의 일을 도구로 불러 읽고, 만들고, 고치고, 지운다. 답이 나올 때까지 여러 번 주고받는다. 지울 때는 사용자에게 먼저 묻는다.

`설정`에서 아래를 정한다. 설정은 그 브라우저에만 남는다. 키는 `기억한다`를 고른 때만 남는다. 저장소에는 적히지 않는다.

| 설정 | 뜻 |
| --- | --- |
| LLM 주소 | OpenAI 호환 주소다. `http://llm.example/v1`처럼 적으면 `/chat/completions`를 붙여 보낸다. |
| 모델 | `model`로 보낸다. |
| 키 | `Authorization: Bearer`로 보낸다. 없으면 비운다. |
| 추론 | `none`, `minimal`, `low`, `medium`, `high`를 `reasoning_effort`로 보낸다. `보내지 않는다`를 고르면 아예 넣지 않는다. |
| 한 번에 주고받는 횟수 | 이만큼 주고받으면 멈춘다. |
| 더 보낼 것 | JSON으로 적은 것을 보내는 내용에 덮어쓴다. `temperature`, `max_tokens`처럼 LLM마다 다른 것을 여기에 적는다. |
| 더 보낼 헤더 | JSON으로 적은 것을 헤더에 넣는다. |

LLM이 부르는 도구는 아래와 같다.

| 도구 | 하는 일 |
| --- | --- |
| `list` | 있는 것의 목록을 본다. |
| `read` | 내용을 읽는다. |
| `create` | 새로 만든다. |
| `update` | 고친다. |
| `move` | 작업 항목을 다른 작업 유형으로 옮긴다. |
| `delete` | 지운다. |
| `check` | 형식과 순서의 문제를 확인한다. |
| `read_url` | 주소의 글을 읽는다. |

Confluence에서는 같은 Confluence의 주소만 읽는다. PC에서 브라우저가 LLM이나 주소를 막으면 `node tool/serve.js`로 연다. 그러면 서버가 대신 부른다.
