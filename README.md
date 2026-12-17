# FSW Work 프로세스

FSW Work 프로세스의 정의를 형상관리한다.

- 규칙을 만드는 원칙: [rule.md](rule.md)
- 용어: [glossary.md](glossary.md)

## 디렉토리 규칙

1. 경로는 용어집의 정의 구조다: `{process}/{level}/{activity}/`. 레벨이 없는 프로세스는 `{process}/{activity}/`.
2. 이름은 용어집의 English를 snake_case 단수로 쓴다.
3. 디렉토리마다 정의 문서가 하나 있다: `{depth_n}_{depth_n-1}_..._{depth_1}.md`.
4. 정의 문서에는 모든 과제에 공통인 것만 쓴다.
5. 과제마다 다른 것은 그 디렉토리의 `variant/{project}/`에 쓴다.
6. variant가 공통 문서를 참조한다. 공통 문서는 variant를 참조하지 않는다.
7. 필요해질 때 만든다. 빈 디렉토리와 빈 문서를 미리 만들지 않는다.

## 규칙에서 나오는 구조

```
README.md
rule.md
glossary.md
{process}/
  {process}.md
  {level}/
    {level}_{process}.md
    {activity}/
      {activity}_{level}_{process}.md
      variant/
        {project}/
          {project}_variant_{activity}_{level}_{process}.md
```

예: 코드 설계와, 과제 `sat_a`에서만 다른 부분.

```
development/
  development.md
  code/
    code_development.md
    design/
      design_code_development.md
      variant/
        sat_a/
          sat_a_variant_design_code_development.md
```
