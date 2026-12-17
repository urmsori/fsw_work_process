# FSW Work 프로세스

FSW Work 프로세스의 정의를 형상관리한다.

- 규칙을 만드는 원칙: [rule.md](rule.md)
- 용어: [glossary.md](glossary.md)

## 디렉토리 규칙

1. 경로는 용어집의 정의 구조다: `{process}/{model}/{level}/{activity}/`. 없는 깊이는 건너뛴다.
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
{process}/
  {process}.md
  {model}/
    {model}_{process}.md
    {level}/
      {level}_{model}_{process}.md
      {activity}/
        {activity}_{level}_{model}_{process}.md
project/
  {project}/
    {project}_project.md
    {process}/...
```

예: V 모델의 코드 설계, 레벨이 없는 유지보수, 과제 `sat_a`.

```
development/
  development.md
  v_model/
    v_model_development.md
    code/
      code_v_model_development.md
      design/
        design_code_v_model_development.md
maintenance/
  maintenance.md
  problem_analysis/
    problem_analysis_maintenance.md
project/
  sat_a/
    sat_a_project.md
    development/
      v_model/
        code/
          design/
            design_code_v_model_development_sat_a_project.md
```

`sat_a_project.md`의 예: V 모델 전체를 하고, 유지보수는 두 활동만 한다.

```
- development/v_model
- maintenance/problem_analysis
- maintenance/change
```

과제 `sat_a`의 프로세스를 보려면 `project/sat_a/`와, 거기 적힌 경로의 정의 문서만 읽는다.
