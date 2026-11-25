# ODDSCOPE — 작업 지침

수학적 베팅 전략·위험 분석 플랫폼. 승패 예측 도구가 아니라 전략의 위험을 확률·통계로 투명하게 분석하는 도구다.
최상위 기준: [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md). 구조: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). 진행: [docs/ROADMAP.md](docs/ROADMAP.md).

## 절대 원칙
- 계산 결과를 임의로 만들지 않는다. 확인되지 않은 규칙·배당은 정확값처럼 표시하지 않는다(`DataConfidence`).
- 과거 결과로 미래 승패를 예측하는 기능, 수익 보장·필승 표현 금지.
- 모든 확률·평균은 표본 수와 불확실성(신뢰구간)과 함께 보고한다.
- 구현하지 않은 기능을 완료로 보고하지 않는다.
- PHASE가 끝나면 보고서를 제출하고 사용자 승인을 기다린다. 승인 없이 다음 PHASE 진입, GitHub 업로드, 외부 배포, 유료 서비스 연결 금지.
- 사용자 승인 없이 핵심 기능을 삭제하거나 범위를 바꾸지 않는다.

## 명령
- `pnpm check` — 타입 검사 + 린트 + 테스트 + 웹 빌드 (변경 후 반드시 통과)
- `pnpm verify` — 수학 검증 보고서 재생성 (엔진 변경 시)
- `pnpm e2e` — 웹 빌드 + Playwright 브라우저 검증 (UI 변경 시. 브라우저 검증 없이 UI 완료로 보고하지 않는다). Firefox·WebKit은 데스크톱 엔진이며 실기기 검증이 아니다
- `pnpm e2e:perf` — 세션 수별 성능 측정 (측정하지 않은 수치는 보고하지 않는다)
- `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm bench`

## 코드 규칙
- 금액은 정수 최소 단위. 비율 지급은 `mulDiv`/`settle`(내림)만 사용. 부동소수점으로 잔액을 계산하지 않는다.
- 게임 루프 정의는 `simulation/src/session.ts` 하나. DP·Worker도 같은 `resolveStake`/`settleMain`/stop rule을 쓴다.
- 새 전략은 `getState/setState`를 지원해야 한다(정확 DP·재생). 행동과 무관한 카운터가 있으면 `stateKey()`로 정준 키를 제공한다(DP 압축). 새 게임은 출처(`SourceRef`)와 신뢰도를 기록한다.
- 새 기능마다 독립 테스트를 추가하고, 가능하면 해석해/DP와 몬테카를로를 교차 검증한다.
- TypeScript는 6.x 고정 (typescript-eslint가 TS 7 미지원).
- 새 게임·변형은 `games/src/registry.ts`의 `GAME_RULE_REGISTRY`에 출처·확인일·검증 상태와 함께 기록한다(공식 출처 우선, 읽지 못한 페이지는 `UNREACHED_SOURCES`). RTP만 있고 분포가 없으면 분산·꼬리를 계산하지 않는다.
- 새 게임은 `games/src/models.ts`의 `ModelSpec`·`MODEL_PRESETS`에 등록하고, 공개 기준값을 `games/test`와 `validation/src/cli2.ts`에 추가한다. 출처끼리 다르면 `paytable.status = 'conflicting-sources'`.
- 차트는 `web/src/charts/builders.ts`에서 엔진 출력만으로 만든다(더미 데이터 금지). 표 보기와 정확값/추정값 배지를 붙인다.
- 무거운 계산(요약·재생·민감도·학습 실험)은 Worker에서 한다(`runPoolSummarized`, `runCompute`). 화면 스레드에서 요약을 계산하지 않는다.
- 비교·민감도 화면에서 "최적"·"추천" 값이나 종합 점수를 만들지 않는다.
- 사용자 데이터는 IndexedDB에만 저장. 외부 요청·AI API·분석 도구를 추가하지 않는다(사용자 승인 전).
