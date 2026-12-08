export const REALITY_LEAD = '같은 확률이 짧은 실험과 긴 실험에서 어떤 손익을 만드는지 확인합니다. 모든 실험은 가상이며 입력한 조건과 계산 방법을 결과에서 함께 볼 수 있습니다.';

export const REALITY_CONTENT = {
  a: {
    title: '단기적 행운과 장기적 현실',
    method: '정수로 정산한 1판 손익의 확률질량을 합성곱으로 합칩니다. 연산 한도를 넘은 회차는 같은 분포에서 몬테카를로로 추정합니다.',
    assumption: '매 판 같은 금액을 걸고, 각 판의 확률은 일정하고 서로 독립입니다. 자금이나 목표 때문에 중단하지 않는 모형입니다.',
    read: {
      beginner: '첫 그래프는 이익으로 끝날 가능성을 보여 줍니다. 두 번째 그래프의 띠는 가운데 약 90%의 판당 평균 손익이 놓인 범위입니다.',
      expert: '누적 손익의 부호를 기준으로 P(손익 > 0)을 구합니다. 판당 손익 띠는 누적 손익의 5·95 분위수를 회차로 나눈 값이며, 이 띠의 폭은 표본오차와 별개입니다.',
    },
    message: {
      beginner: (x: { shortRounds: string; short: string; longRounds: string; long: string; ev: string }) =>
        `${x.shortRounds}판의 이익 확률은 ${x.short}, ${x.longRounds}판은 ${x.long}이며 판당 기대손익은 ${x.ev}입니다.`,
      expert: (x: { shortRounds: string; short: string; longRounds: string; long: string; ev: string }) =>
        `P(누적 손익 > 0)은 ${x.shortRounds}판에서 ${x.short}, ${x.longRounds}판에서 ${x.long}이며 판당 평균 손익은 시행이 반복될수록 EV ${x.ev}에 가까워집니다.`,
    },
    zeroObserved: '표본에서 이익 세션이 관측되지 않아도 정확한 P(손익 > 0)은 0보다 클 수 있습니다. 매 판 이기는 경로의 확률이 매우 작으면 표본에서 보이지 않을 수 있습니다.',
  },
  b: {
    title: '생존자 편향',
    method: '기존 세션 엔진으로 독립 세션을 반복한 뒤 양의 손익을 기록한 세션만 다시 집계합니다.',
    assumption: '유럽식 룰렛 빨강에 매 판 같은 금액을 겁니다. 각 세션의 시작 자금은 정해진 회차를 모두 감당할 수 있는 금액입니다.',
    read: {
      beginner: '전체 평균과 이익 세션만 모았을 때의 평균을 비교해 보세요. 손실 세션은 이익 사례만 모은 쪽에서 모두 빠집니다.',
      expert: '전체 세션의 표본평균과 손익 > 0에 조건화한 평균을 대조합니다. 관찰 비율의 분모는 전체 세션 수이며, 손익이 0인 세션도 관찰 집단에서 제외됩니다.',
    },
    message: {
      beginner: (x: { all: string; observed: string; losses: string }) =>
        `전체 평균은 ${x.all}, 이익 세션만 보면 평균은 ${x.observed}이며, 전체의 ${x.losses}에 해당하는 손실 세션이 가려집니다.`,
      expert: (x: { all: string; observed: string; losses: string }) =>
        `전체 표본평균 ${x.all}과 이익 조건부 평균 ${x.observed}의 차이에는 전체의 ${x.losses}를 차지하는 손실 세션의 누락이 반영됩니다.`,
    },
    none: (all: string) => `전체 평균은 ${all}이며 이 표본에서 이익 세션은 관측되지 않았습니다.`,
  },
  c: {
    title: '도박사의 오류',
    method: '연속 결과 뒤 관측 빈도를 독립 시행의 정확 확률과 비교합니다. 유한 슈에서는 같은 위치에 도달한 무작위 슈를 집계하고, 일부 슈에서 남은 구성의 조건부 확률을 조합으로 계산합니다.',
    assumption: '유한 슈 그래프의 범위는 무작위 슈 일부에서 관측한 최솟값과 최댓값입니다. 각 위치의 실제 결과 빈도와 조건부 확률 범위는 서로 다른 통계입니다.',
    read: {
      beginner: '독립 시행에서는 정확선이 수평입니다. 카드가 빠지는 슈에서는 남은 카드 구성이 달라져 같은 위치에서도 확률에 폭이 생깁니다.',
      expert: '연속 조건의 빈도에는 겹치는 관측을 포함한 근사 신뢰구간이 붙습니다. 슈의 조건부 확률 평균은 그 위치에 도달한 무작위 구성 표본에 대한 추정값입니다.',
    },
    message: {
      beginner: (x: { theory: string; round: string; low: string; high: string }) =>
        `독립 시행의 다음 결과 확률은 연속 길이와 관계없이 ${x.theory}이며, 유한 슈의 ${x.round}번째 판에서는 구성에 따라 표본 내 ${x.low}~${x.high}였습니다.`,
      expert: (x: { theory: string; round: string; low: string; high: string }) =>
        `독립 조건부 확률은 항상 ${x.theory}이며, 유한 슈 ${x.round}번째 판의 구성별 조건부 확률 표본 범위는 ${x.low}~${x.high}입니다.`,
    },
    dice: '공정한 6면 주사위의 홀수 연속 뒤 짝수',
    roulette: '유럽식 룰렛의 빨강 연속 뒤 검정',
  },
  d: {
    title: '마틴게일의 착시',
    method: '세션 엔진의 베팅 한도·정산·종료 규칙을 공유하는 정확 동적 계획법(DP)입니다. 예산 초과 시 같은 설정에서 몬테카를로로 전환합니다.',
    assumption: '유럽식 룰렛 빨강입니다. 손실 후 두 배를 걸고 첫 이익 목표를 달성하면 끝냅니다. 다음 금액이 테이블 한도나 가용 자금을 넘으면 그 전에 멈춥니다.',
    read: {
      beginner: '가장 높은 막대는 자주 나오는 결과입니다. 왼쪽의 낮은 막대도 손실 금액이 크면 평균 손익을 크게 낮출 수 있습니다.',
      expert: '손익별 확률질량을 표시합니다. 목표 도달 확률은 종료 사유에서 계산하며, 평균 손익은 모든 종료 결과를 손익 금액으로 가중합니다.',
    },
    message: {
      beginner: (x: { target: string; ev: string; estimated: boolean }) =>
        `이익 목표에 도달할 확률은 ${x.target}이며, ${x.estimated ? '전체 세션에서 추정한 평균 손익은' : '전체 세션의 기대손익은'} ${x.ev}입니다.`,
      expert: (x: { target: string; ev: string; estimated: boolean }) =>
        `목표 도달 확률은 ${x.target}이며 ${x.estimated ? '표본평균 손익은' : '종료 분포에서 계산한 기대손익은'} ${x.ev}입니다.`,
    },
    identity: {
      beginner: '이길 방법을 고르거나 중간에 멈춰도, 실제로 베팅한 각 판에는 같은 하우스 엣지가 적용됩니다. 베팅이 누적될수록 평균 손실도 누적됩니다.',
      expert: '다음 베팅과 정지 여부는 과거에만 의존하고 회차에 유한한 상한이 있습니다. 조건부 기댓값을 각 회차에 적용하면 기대손익은 회차별 기대손익의 합이며, 고정 엣지에서는 기대 누적 베팅액에 −HE를 곱한 값과 같습니다.',
    },
    formula: 'E[손익] = Σ E[회차 손익] = −HE × E[누적 베팅액]',
    goalVsMean: '이 모형에서는 하우스 엣지가 양수이고 실제 베팅이 1회 이상이면 E[손익] = −HE × E[누적 베팅액] < 0입니다. 종료 규칙에 따라 평균 누적 베팅액과 기대손실의 크기가 달라집니다.',
    sampleIdentity: '몬테카를로에서는 두 평균에 표본오차가 있으므로 표의 신뢰구간과 함께 비교합니다.',
  },
  e: {
    title: '잭팟의 착시',
    method: '독립 시행에서 한 번도 적중하지 않을 확률을 전체에서 뺍니다. 적중자 평균은 한 번 이상 적중한 세션의 조건부 적중 횟수로 계산합니다.',
    assumption: '고정 베팅액과 고정 회차를 사용합니다. 새로 독립 추출하는 라운드 모형의 순배당을 적용합니다.',
    read: {
      beginner: '한 번이라도 적중한 사람과 모든 사람의 평균을 비교하세요. 적중하지 않은 사례까지 포함해야 전체 평균을 알 수 있습니다.',
      expert: '적중 확률은 1−(1−p)ⁿ입니다. 조건부 평균은 E[적중 횟수 | 1회 이상] = np / P(1회 이상)을 사용하며, 조건부 세션도 누적 손실로 끝날 수 있습니다.',
    },
    message: {
      beginner: (x: { p: string; oneIn: string; rounds: string; atLeastOne: string; loss: string }) =>
        `한 판 적중률은 ${x.p}(약 ${x.oneIn}판에 1번)이고 ${x.rounds}판 중 한 번 이상 적중할 확률은 ${x.atLeastOne}이며, 같은 기간의 평균 손실은 ${x.loss}입니다.`,
      expert: (x: { p: string; oneIn: string; rounds: string; atLeastOne: string; loss: string }) =>
        `회차당 p = ${x.p}(약 ${x.oneIn}판에 1번), ${x.rounds}판에서 P(적중 ≥ 1) = ${x.atLeastOne}이고 전체 기대손실은 ${x.loss}입니다.`,
    },
    choices: {
      'sicbo-macau': '식보 지정 트리플 · 마카오',
      'sicbo-atlantic-city': '식보 지정 트리플 · 애틀랜틱시티',
      'baccarat-player-pair': '바카라 플레이어 페어',
      'dragontiger-suited-tie': '드래곤 타이거 수티드 타이',
    },
  },
  f: {
    title: '기회비용',
    method: '정산 후 하우스 엣지에 누적 베팅액을 곱해 기대손실을 얻습니다. 손실 분포는 독립 회차의 합성곱과 예산 초과 시 몬테카를로로 계산합니다.',
    assumption: '지출 원금은 회당 금액 × 지출 횟수입니다. 같은 금액으로 회당 여러 번 베팅하면 누적 베팅액이 늘어납니다. 회전 가정은 자금 고갈이나 중도 중단을 반영하지 않으므로 잔여 금액은 음수가 될 수 있습니다.',
    nominal: '보유 금액은 명목 원금입니다. 이자·투자수익·물가 변동을 반영하지 않습니다.',
    read: {
      beginner: '그대로 보유한 금액과 도박으로 지출했을 때 평균 잔여 금액을 비교하세요. 분위수는 실제로 나타날 수 있는 손실의 폭을 보여 줍니다.',
      expert: 'E[잔여 금액]은 명목 원금에서 정산 후 HE × 누적 베팅액을 뺀 값입니다. 손실 분포에서 음의 손실은 순이익입니다.',
    },
    message: {
      beginner: (x: { principal: string; remaining: string; loss: string }) =>
        `그대로 보유하면 ${x.principal}이며, 가정한 베팅을 반복하면 기대손실 ${x.loss}를 반영한 잔여 금액은 평균 ${x.remaining}입니다.`,
      expert: (x: { principal: string; remaining: string; loss: string }) =>
        `명목 원금 ${x.principal}에서 기대손실 ${x.loss}를 차감한 기대 잔여 금액은 ${x.remaining}입니다.`,
    },
  },
} as const;
