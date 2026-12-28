---
name: make-from-definition
description: 만들 것을 정의 트리로 정의하고, 만드는 작업 프로세스를 세우고, 산출물을 만들어 검증한 뒤 정의 트리와 작업 프로세스를 다시 고친다. 프로그램, 문서, 규칙처럼 무언가를 새로 만들거나, 이미 있는 것을 정의부터 다시 세워 발전시키자고 할 때 쓴다. Use when making or remaking something from its definition, looping over definition tree, work process, product and verification.
---

# Make From Definition
정의 트리로 만들기

`work_process/make_from_definition_work_process/`의 작업 프로세스를 처음부터 끝까지 읽고 그대로 따른다. 작업하는 폴더에 없으면 이 스킬 폴더에 든 것을 읽는다.

## 따르는 글

- 정의 트리를 적는 법은 이 스킬 폴더의 `definition_tree.md`다. 문답 빌더 스킬이 따로 있어도 이 글을 따른다.
- 작업 프로세스와 작업 일정을 적는 법은 `work_process/README.md`다.

## 두는 곳

- 정의 트리는 `definition_tree/{name}/정의_트리.md`에 둔다.
- 맡은 답변 목록은 그 옆의 `맡은_답변_목록.md`에 둔다.
- 만드는 작업 프로세스는 `work_process/{name}_work_process/`에 둔다. 이미 있으면 그것을 고친다.

## 지킬 것

1. 산출물에서 어긋난 것을 찾으면 산출물보다 정의 트리와 작업 프로세스를 먼저 고친다.
2. 정의 트리에 없는 것을 스스로 정했으면 맡은 답변 목록에 적고 사용자에게 알린다.
3. 한 번 돌 때마다 무엇이 바뀌었는지 사용자에게 알리고, 고칠 것이 없을 때까지 다시 돈다.
