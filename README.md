# FSW Work 프로세스

FSW Work 프로세스의 정의를 형상관리한다.

- 규칙을 만드는 원칙: [rule.md](rule.md)
- 용어: [glossary.md](glossary.md)

## 디렉토리 규칙

1. 경로는 용어집의 정의 구조다: `{process}/{model}/{level}/{activity}/`. 없는 깊이는 건너뛴다.
2. 이름은 용어집의 English를 snake_case 단수로 쓴다.
3. 디렉토리마다 정의 문서가 하나 있다: `{depth_n}_{depth_n-1}_..._{depth_1}.md`.
4. 정의 문서에는 모든 과제에 공통인 것만 쓴다.
5. 과제마다 다른 것은 `variant/{project}/`에 모아 쓴다. 그 안의 경로는 공통과 같다.
6. 과제가 쓰는 모델은 `{project}_variant.md`에 적는다.
7. variant가 공통 문서를 참조한다. 공통 문서는 variant를 참조하지 않는다.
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
variant/
  {project}/
    {project}_variant.md
    {process}/...
```

예: V 모델의 코드 설계, 레벨이 없는 유지보수, V 모델을 쓰는 과제 `sat_a`.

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
variant/
  sat_a/
    sat_a_variant.md
    development/
      v_model/
        code/
          design/
            design_code_v_model_development_sat_a_variant.md
```

과제 `sat_a`의 프로세스를 보려면 `variant/sat_a/`와, 거기 적힌 모델의 공통 문서만 읽는다.
