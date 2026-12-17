# FSW 작업 프로세스

FSW 작업 프로세스의 정의를 형상관리한다.

- 규칙을 만드는 원칙: [rule.md](rule.md)
- 용어: [glossary.md](glossary.md)

## 디렉토리 규칙

1. 경로는 용어집의 정의 구조다: `{work_process}/{level}/{activity}/`.
2. 이름은 용어집의 English를 snake_case 단수로 쓴다.
3. 디렉토리마다 정의 문서가 하나 있다: `{depth_n}_{depth_n-1}_..._{depth_1}.md`.
4. 정의 문서는 선택지다. 과제가 고른 것만 그 과제에 적용된다.
5. 과제는 고른 경로를 `project/{project}/{project}_project.md`에 적는다. 디렉토리를 고르면 그 아래를 모두 고른 것이다. 적지 않은 것은 하지 않는다.
6. 고른 것과 다르게 하는 부분은 `project/{project}/` 아래 같은 경로에 쓴다.
7. 과제 문서가 정의 문서를 참조한다. 정의 문서는 과제 문서를 참조하지 않는다.
8. 필요해질 때 만든다. 빈 디렉토리와 빈 문서를 미리 만들지 않는다.

## 규칙에서 나오는 구조

```
README.md
rule.md
glossary.md
{work_process}/
  {work_process}.md
  {level}/
    {level}_{work_process}.md
    {activity}/
      {activity}_{level}_{work_process}.md
project/
  {project}/
    {project}_project.md
    {work_process}/...
```

예: `foo_work_process`의 코드 설계와 문제 분석, 과제 `sat_a`.

```
foo_work_process/
  foo_work_process.md
  code/
    code_foo_work_process.md
    design/
      design_code_foo_work_process.md
  maintenance/
    maintenance_foo_work_process.md
    analysis/
      analysis_maintenance_foo_work_process.md
project/
  sat_a/
    sat_a_project.md
    foo_work_process/
      code/
        design/
          design_code_foo_work_process_sat_a_project.md
```

`sat_a_project.md`의 예: 사양, 인터페이스, 코드 레벨을 모두 하고, 유지보수 레벨은 두 활동만 한다.

```
- foo_work_process/specification
- foo_work_process/interface
- foo_work_process/code
- foo_work_process/maintenance/analysis
- foo_work_process/maintenance/design
```

과제 `sat_a`의 작업 프로세스를 보려면 `project/sat_a/`와, 거기 적힌 경로의 정의 문서만 읽는다.
