# Tool
도구

문서를 읽어 다른 파일을 만드는 도구를 둔다.

## bpmn.py

작업 항목의 시점, 입력, 출력을 읽어 작업 프로세스마다 `.bpmn`과 `.svg`를 만든다.

```
python3 tool/bpmn.py
```

## explorer.py

같은 문서를 읽어 작업 프로세스 탐색기 `work_process_explorer.html`을 만든다. 탐색기의 틀은 `explorer.html`이다.

```
python3 tool/explorer.py
```

push하면 GitHub Actions가 두 도구를 대신 실행하고 결과를 커밋한다.
