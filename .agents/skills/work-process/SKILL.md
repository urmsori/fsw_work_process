---
name: work-process
description: 이 저장소의 작업 프로세스(Work Process)를 만들거나 고친다. 작업 단계, 작업 유형, 작업 항목, 작업 스텝을 추가, 수정, 삭제할 때와 받은 자료로 작업 프로세스를 만들 때 쓴다. Use when adding, editing or deleting work phases, work types, work items or work steps under work_process/.
---

# Work Process
작업 프로세스

작업 프로세스는 `work_process/` 아래의 문서다. 문서가 원본이고, 형식은 README.md들이 정한다. 이 스킬은 그 문서들을 읽고 따르게 한다.

## 먼저 읽기

고치기 전에 아래를 읽는다. 여기 적힌 것과 README.md가 다르면 README.md를 따른다.

1. `README.md`에서 디렉토리와 README.md의 형식을 읽는다.
2. `work_process/README.md`를 읽는다.
3. 고칠 작업 프로세스의 `README.md`를 읽는다. 예를 들면 `work_process/foo_work_process/README.md`다. 작업 단계, 작업 유형, 작업 항목, 작업 스텝의 정의와 파일 형식이 여기 있다.
4. 비슷한 자리에 이미 있는 파일을 하나 읽고 같은 모양으로 쓴다.
5. 글은 `korean_writing.md`를 따른다.

## 추가, 수정, 삭제

- 작업 프로세스는 `work_process/{name}_work_process/` 디렉토리와 그 `README.md`다.
- 작업 단계는 `{phase}/` 디렉토리와 그 `README.md`다.
- 작업 유형은 `{phase}/{type}/` 디렉토리와 그 `README.md`다.
- 작업 항목은 `{phase}/{type}/{item}.md` 파일이다.
- 작업 스텝은 작업 항목 파일 안의 번호 목록이다.

추가는 파일이나 디렉토리를 만드는 것이고, 삭제는 지우는 것이다. 파일과 디렉토리 이름은 영문 이름을 소문자와 `_`로 적은 것이다.

이름을 바꾸거나 옮기거나 지울 때는 딸린 것도 함께 고친다.

1. 그 파일을 가리키는 시점 링크를 저장소 전체에서 찾아 고치거나 지운다.
2. 출력 이름을 바꾸면 그것을 받는 곳의 입력 이름도 똑같이 바꾼다.
3. 출력을 지우면 그것을 입력으로 받던 곳을 어떻게 할지 사용자에게 묻는다.

## 자료로 만들기

1. 받은 자료를 모두 읽는다. URL이나 파일을 읽을 수 없으면 읽지 못했다고 말한다.
2. 작업 단계, 작업 유형, 작업 항목의 목록을 먼저 사용자에게 보여 주고 확인받는다. 작업 항목마다 근거가 된 자료를 함께 적는다.
3. 확인받은 뒤에 파일을 쓴다.
4. 자료에 없는 것은 지어내지 않는다. 시점, 입력, 출력을 자료에서 알 수 없으면 비워 두고 사용자에게 묻는다.
5. 작업 항목을 어디서 나눌지는 작업 프로세스의 `README.md`에 있는 기준을 따른다.

## 확인

1. `node tool/build.js`를 실행한다. 깨진 링크, 겹치는 이름, 형식 오류가 나오면 고치고 다시 실행한다.
2. 출력의 `밖에서 받는 입력`을 본다. 다른 작업 항목의 출력이어야 할 것이 여기 있으면 입력과 출력의 이름이 서로 다른 것이다.
3. 바꾼 파일의 목록을 사용자에게 알린다.

## 하지 않는 것

- `.bpmn`, `.svg`, `work_process_editor.*`, `confluence_macro.html`, `work_process.json`은 도구가 만든다. 직접 고치지 않는다.
- `collaboration_rule.md`와 `korean_writing.md`는 고치지 않는다.
- 사용자가 시키지 않으면 커밋하거나 push하지 않는다.
