# Test
검사

[편집기의 정의 트리](../../definition_tree/work_process_editor/정의_트리.md)와 편집기가 같은지 확인한다.

```
node tool/build.js
node tool/test/run.js
```

- `check.js`의 검사마다 어느 정의의 어느 정의 문장을 확인하는지 적는다.
- 정의 문장이 바뀌면 그 문장을 적은 검사를 알린다. 검사도 함께 고친다.
- 확인하는 검사가 없는 정의 문장의 수를 알린다. `--left`를 붙이면 그 문장을 모두 보여 준다.
- 뒤에 글자를 붙이면 정의 이름에 그 글자가 든 검사만 돌린다. `node tool/test/run.js 간트`처럼 쓴다.
- Playwright와 Chromium이 있어야 한다.
