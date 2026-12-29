---
name: work-process
description: 작업 프로세스(Work Process)를 md로 만들거나 고친다. 작업 페이즈, 작업 유형, 작업 항목, 작업 스텝, 작업 일정을 추가, 수정, 삭제할 때 쓴다. Use when adding, editing or deleting work phases, work types, work items, work steps or work schedules under work_process/.
---

# Work Process
작업 프로세스

1. 작업하는 폴더의 `README.md`와 `work_process/README.md`를 읽고 그대로 따른다. 없으면 이 스킬 폴더에 든 같은 파일을 읽는다.
2. 이름을 바꾸거나 옮기거나 지우면 그것을 가리키는 링크와 입력, 출력, 순서의 이름도 함께 고친다.
3. 고친 뒤 검사하고, 오류가 나오면 고친다. `tool/build.js`가 있으면 `node tool/build.js`를 실행한다. 없으면 VSCode 문제 패널의 오류를 본다. 둘 다 없으면 형식 문서와 직접 맞춰 보고, 도구로 검사하지 못했다고 알린다.
4. 작업하는 폴더가 없는 대화에서는 `work_process/`부터 zip으로 묶어 준다.
