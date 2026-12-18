# VSCode Extension
VSCode 확장

VSCode에서 작업 프로세스를 고치는 확장을 둔다. VSCode에 든 Node로 [도구](../tool/README.md)를 돌리므로 Node.js를 따로 설치하지 않아도 된다.

## 설치

1. Release에서 `fsw_work_process.vsix`를 받는다.
2. VSCode의 확장 패널에서 `...`을 누르고 `VSIX에서 설치`를 골라 그 파일을 고른다.
3. 작업 프로세스를 둘 폴더를 VSCode로 연다. 빈 폴더여도 된다.

## 명령

`Ctrl+Shift+P`를 누르고 `작업 프로세스`를 적으면 나온다.

- `편집기 열기`는 VSCode 안에 편집기를 연다. 폴더에 작업 프로세스가 없으면 `work_process` 폴더와 형식을 적은 `README.md`를 만들지 묻는다.
- `브라우저에서 편집기 열기`는 같은 편집기를 브라우저로 연다. 그림이나 파일을 내려받을 때는 이쪽을 쓴다. VSCode 안의 편집기는 내려받지 못한다.
- `검사하고 BPMN 만들기`는 문서를 검사하고 작업 프로세스마다 `.bpmn`과 `.svg`를 만든다.
- `Confluence 토큰 넣기`는 Confluence 개인 액세스 토큰을 VSCode의 비밀 저장소에 넣는다. 토큰은 저장소에 적지 않는다.
- `Confluence에 올릴 편집기 파일 꺼내기`는 `work_process_editor.js`, `confluence_macro.html`, `work_process_editor.html`을 고른 폴더에 꺼낸다.

## 하는 일

- `work_process` 아래의 문서가 바뀌면 다시 검사하고 문제를 문제 패널에 올린다.
- 마크다운 파일에서 `workitem`을 적으면 작업 항목의 틀이 나온다.
- 파일을 옮기면 링크를 고치고, 깨진 링크를 문제 패널에 올린다.
- 편집기가 LLM과 Confluence를 부를 때 확장이 대신 부른다. 브라우저가 다른 사이트를 막아도 된다.

## Confluence 맞추기

1. 설정에서 `workProcess.confluence.base`에 Confluence 주소를, `workProcess.confluence.pageId`에 맨 위 페이지 ID를 적는다.
2. `Confluence 토큰 넣기`로 토큰을 넣는다.
3. 편집기의 맨 아래 띠에서 `Confluence 맞추기`를 누른다.

마지막으로 맞춘 모습은 VSCode의 작업 영역 저장소에 남는다. 저장소에는 남지 않는다.

## 만들기

```bash
node vscode_extension/pack.js
```

`out/`에 확장에 넣을 것을 모은다. GitHub Actions가 그 뒤 `out/`에서 `vsce package`를 실행해 Release에 올린다.

- `extension.js`는 확장이다.
- `package.json`은 명령과 설정을 정의한다. 버전은 편집기의 버전을 따른다.
- `pack.js`는 도구와 편집기를 `out/`에 모은다.
