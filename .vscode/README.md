# VSCode
VSCode

이 저장소를 VSCode로 열었을 때 쓰는 설정을 둔다.

Node.js가 없으면 VSCode 확장 `fsw_work_process.vsix`를 쓴다. 확장에 아래의 것이 모두 들어 있다.

저장소를 받지 않았으면 Release의 `work_process_vscode.zip`을 작업 프로세스를 둔 폴더에 푼다. 이 설정과 설정이 부르는 도구가 들어 있다. 그 폴더에 이미 `.vscode`가 있으면 덮어쓰지 말고 필요한 것만 옮긴다.

## 고치기

1. 저장소 폴더를 VSCode로 열고 권장 확장 `BPMN Editor`를 설치한다.
2. 작업 유형 디렉토리에 `{item}.md` 파일을 만들고 `workitem`을 입력해 틀을 불러온다.
3. 입력에는 앞 작업 항목의 출력과 같은 이름을 적는다. 그 이름이 순서를 정한다.
4. 파일 이름을 바꾸거나 파일을 옮기면 VSCode가 그 파일을 가리키는 링크를 고친다.
5. `Ctrl+Shift+B`를 누르면 BPMN과 편집기를 다시 만든다. 오류는 문제 패널에 나온다. Node.js가 있어야 한다.
6. `.bpmn` 파일을 열어 그림을 확인한다. `.bpmn`은 도구가 만드는 파일이므로 직접 고치지 않는다.
7. 소스 제어 패널에서 커밋하고 push한다.

## 그림으로 고치기

1. `Ctrl+Shift+P`에서 `Tasks: Run Task`를 고르고 `편집기 열기`를 실행한다.
2. `Ctrl+Shift+P`에서 `Simple Browser: Show`를 고르고 `http://localhost:8770/`을 연다.
3. 편집기에서 고치고 `저장`을 누르면 문서 파일이 바뀐다. 소스 제어 패널에서 바뀐 것을 확인하고 커밋한다.
4. 편집기의 `Confluence 동기화`를 누르면 Confluence와 동기화한다. [도구](../tool/README.md)에 준비할 것이 있다.

## 둘러보기

- 링크를 `Ctrl`을 누른 채 클릭하면 그 작업 항목으로 간다.
- 출력 이름을 `Ctrl+Shift+F`로 찾으면 그것을 입력으로 받는 작업 항목이 나온다.
- 깨진 링크는 문제 패널에 나온다.
