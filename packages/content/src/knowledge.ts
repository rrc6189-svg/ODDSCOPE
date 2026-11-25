/**
 * Knowledge base and glossary (Korean long-form; English titles). Each article is short, concrete and uses
 * natural frequencies ("100번 중 약 n번") where possible.
 */

export interface Article {
  id: string;
  title: { ko: string; en: string };
  summary: string;
  body: string[];
  /** A worked example with numbers that the reader can check. */
  example?: string;
}

export const KNOWLEDGE: Article[] = [
  {
    id: 'expected-value',
    title: { ko: '기대값', en: 'Expected value' },
    summary: '같은 베팅을 아주 많이 반복했을 때 한 번당 평균적으로 얻거나 잃는 금액입니다.',
    body: [
      '기대값 = Σ (결과의 확률 × 그 결과의 손익) 입니다.',
      '기대값은 "이번 판에 일어날 일"이 아니라 "많이 반복했을 때의 평균"입니다. 한 판의 결과는 기대값과 크게 다를 수 있습니다.',
      '카지노 게임의 모든 베팅은 기대값이 음수가 되도록 배당이 정해져 있습니다. 이 플랫폼의 모든 게임 모델에서도 그렇습니다.',
    ],
    example: '유럽식 룰렛 레드에 10,000원: 이길 확률 18/37 → +10,000원, 질 확률 19/37 → −10,000원. 기대값 = (18 − 19)/37 × 10,000 ≈ −270원.',
  },
  {
    id: 'house-edge',
    title: { ko: '하우스 엣지', en: 'House edge' },
    summary: '베팅 금액 대비 카지노가 장기적으로 가져가는 비율, 즉 −기대값 ÷ 베팅액입니다.',
    body: [
      '하우스 엣지 1.06%는 "100만 원을 누적으로 베팅하면 평균 약 1만 600원을 잃는다"는 뜻입니다. 이긴 금액을 다시 거는 것도 누적 베팅에 포함됩니다.',
      '그래서 기대손실 = 하우스 엣지 × 누적 베팅액 입니다. 베팅 전략은 누적 베팅액과 분포의 모양을 바꿀 수 있지만, 이 비율은 바꾸지 못합니다.',
      '무승부(push)가 있는 베팅은 "결정된 베팅 기준" 엣지가 따로 계산됩니다. 화면에서는 두 값을 구분해 표시합니다.',
      '노커미션 바카라의 하우스 엣지(1.46%)는 "뱅커가 6으로 이기면 절반 지급" 규칙에서의 값입니다. 다른 노커미션 규칙은 값이 다릅니다.',
    ],
  },
  {
    id: 'variance',
    title: { ko: '분산과 표준편차', en: 'Variance and standard deviation' },
    summary: '결과가 기대값 주변에 얼마나 넓게 퍼지는지 나타냅니다.',
    body: [
      '같은 하우스 엣지라도 분산이 크면 한동안 크게 이기거나 크게 질 가능성이 커집니다.',
      'n판을 독립적으로 반복하면 평균 손실은 n에 비례하고, 표준편차는 √n에 비례합니다. 판 수가 늘수록 평균 손실이 변동을 압도합니다.',
    ],
  },
  {
    id: 'gamblers-fallacy',
    title: { ko: '도박사의 오류', en: "Gambler's fallacy" },
    summary: '"계속 졌으니 이번엔 이길 차례"라는 생각은 틀렸습니다.',
    body: [
      '룰렛 휠과 주사위에는 기억이 없습니다. 레드가 10번 연속 나와도 다음 판 블랙 확률은 그대로 18/37입니다.',
      '마틴게일, 달랑베르 같은 손실 추격 전략은 이 오류를 수학적으로 포장한 것에 가깝습니다. 연패 뒤 베팅을 키워도 다음 판의 승률은 높아지지 않습니다.',
      '이 플랫폼은 과거 결과로 다음 결과를 예측하는 기능을 제공하지 않습니다.',
    ],
    example: '공정한 동전을 5번 던져 모두 앞면이 나올 확률은 1/32이지만, 4번 앞면이 나온 뒤 5번째가 앞면일 확률은 여전히 1/2입니다.',
  },
  {
    id: 'law-of-large-numbers',
    title: { ko: '큰 수의 법칙', en: 'Law of large numbers' },
    summary: '많이 반복할수록 평균 결과는 기대값에 가까워집니다.',
    body: [
      '짧게 플레이하면 운에 따라 이익을 볼 수 있습니다. 하지만 판 수가 늘수록 실제 손익률은 −하우스 엣지에 가까워집니다.',
      '큰 수의 법칙은 "균형을 맞추려고 결과가 보정된다"는 뜻이 아닙니다. 과거의 편차는 사라지지 않고, 새로운 많은 결과에 희석될 뿐입니다.',
    ],
  },
  {
    id: 'optional-stopping',
    title: { ko: '왜 베팅 시스템은 하우스 엣지를 이기지 못하는가', en: 'Why betting systems cannot beat the edge' },
    summary: '언제 멈출지, 얼마를 걸지 정하는 규칙은 매 판의 기대값을 바꾸지 못합니다(선택적 정지 정리).',
    body: [
      '각 판의 기대손익 = −하우스 엣지 × 그 판의 베팅액입니다. 세션 전체의 기대손익은 이를 모두 더한 값이므로 −하우스 엣지 × 누적 베팅액이 됩니다.',
      '이 식은 베팅액을 이전 결과에 따라 바꾸든, 목표나 손실 한도에서 멈추든 성립합니다. 이 플랫폼은 모든 시뮬레이션에서 이 식이 성립하는지 자동으로 검증합니다(불변식 검사).',
      '전략이 바꿀 수 있는 것은 분포의 모양입니다. 예를 들어 마틴게일은 "자주 조금 이기고 가끔 크게 잃는" 모양을 만듭니다.',
    ],
  },
  {
    id: 'target-vs-ev',
    title: { ko: '목표 달성 확률과 기대값의 차이', en: 'Target probability vs expected value' },
    summary: '목표에 도달할 확률이 높다고 해서 이익이 기대되는 것은 아닙니다.',
    body: [
      '마틴게일로 작은 목표를 정하면 100번 중 70번 이상 목표에 도달할 수 있습니다. 하지만 나머지 30번 미만에서 잃는 금액이 커서 평균은 손실입니다.',
      '화면에서는 목표 도달 확률 옆에 항상 기대손익과 손실 한도 도달 확률을 함께 표시합니다.',
    ],
  },
  {
    id: 'confidence-interval',
    title: { ko: '신뢰구간과 표본 수', en: 'Confidence intervals and sample size' },
    summary: '시뮬레이션 결과는 추정값이며, 신뢰구간은 그 불확실성의 범위입니다.',
    body: [
      '95% 신뢰구간은 같은 방법으로 반복 추정했을 때 약 95%가 실제 값을 포함하는 구간입니다.',
      '확률이 매우 작은 사건(예: 1% 미만)은 세션 수가 적으면 거의 관찰되지 않습니다. 0번 관찰되면 "0%"가 아니라 "< 상한"으로 표시합니다.',
      '정확 계산(DP)이 가능한 설정에서는 추정값이 아닌 정확값을 표시하며, 화면에 "정확값" 또는 "추정값"을 구분해 표시합니다.',
    ],
  },
  {
    id: 'risk-metrics',
    title: { ko: '위험 지표: 분위수, VaR, CVaR, 최대 낙폭', en: 'Risk metrics' },
    summary: '평균만으로는 위험을 알 수 없습니다. 나쁜 경우가 얼마나 나쁜지를 봐야 합니다.',
    body: [
      '하위 5% 분위수: 100번 중 5번은 이보다 나쁜 결과가 나옵니다.',
      'CVaR(5%): 하위 5%에 해당하는 나쁜 결과들의 평균 손익입니다. 분위수보다 꼬리 위험을 더 잘 보여줍니다.',
      '최대 낙폭: 세션 중 최고 잔액에서 가장 크게 떨어진 금액입니다. 최종 손익이 작아도 중간에 크게 잃었을 수 있습니다.',
    ],
  },
  {
    id: 'independence',
    title: { ko: '독립 시행과 이 플랫폼의 가정', en: 'Independence assumption' },
    summary: '각 판의 확률이 같고 서로 영향을 주지 않는다고 가정합니다.',
    body: [
      '룰렛·주사위는 물리적으로 독립에 가깝습니다. 카드 게임은 실제 슈에서 카드가 빠지며 확률이 미세하게 변하지만(카드 제거 효과), 이 플랫폼은 새 슈 기준 고정 확률을 사용합니다.',
      '이 가정은 각 게임 화면의 "가정과 한계"에 명시되어 있습니다.',
    ],
  },
  {
    id: 'responsible',
    title: { ko: '책임 있는 이용', en: 'Responsible use' },
    summary: '이 플랫폼은 가상 시뮬레이션과 교육용 분석 도구입니다.',
    body: [
      '실제 베팅, 카지노 연결, 실시간 결과 추적, 승패 예측 기능을 제공하지 않습니다.',
      '도박 문제로 어려움을 겪고 있다면 한국도박문제예방치유원 상담전화 1336(24시간, 무료)에 연락하세요.',
      '손실을 만회하려고 베팅을 늘리는 것은 가장 흔한 위험 신호입니다.',
    ],
  },
];

export interface GlossaryTerm {
  id: string;
  term: string;
  en: string;
  definition: string;
}

export const GLOSSARY: GlossaryTerm[] = [
  { id: 'ev', term: '기대값', en: 'Expected value (EV)', definition: '많이 반복했을 때 한 번당 평균 손익.' },
  { id: 'house-edge', term: '하우스 엣지', en: 'House edge', definition: '−기대값 ÷ 베팅액. 누적 베팅액에 곱하면 기대손실.' },
  { id: 'rtp', term: 'RTP (환수율)', en: 'Return to player', definition: '1 − 하우스 엣지. RTP만으로는 결과의 분포를 알 수 없습니다.' },
  { id: 'push', term: '무승부 (push)', en: 'Push', definition: '베팅액을 그대로 돌려받는 결과.' },
  { id: 'commission', term: '커미션', en: 'Commission', definition: '당첨금에서 떼는 수수료(예: 뱅커 5%).' },
  { id: 'payout', term: '배당 (n:1)', en: 'Payout (n to 1)', definition: '이기면 베팅액의 n배를 이익으로 받고 원금도 돌려받음.' },
  { id: 'variance', term: '분산·표준편차', en: 'Variance / SD', definition: '결과가 평균에서 퍼진 정도.' },
  { id: 'ci', term: '신뢰구간', en: 'Confidence interval', definition: '추정값의 불확실성 범위.' },
  { id: 'quantile', term: '분위수', en: 'Quantile', definition: '결과를 크기순으로 놓았을 때 특정 비율 지점의 값(예: 하위 5%).' },
  { id: 'cvar', term: 'CVaR', en: 'Conditional value at risk', definition: '하위 α% 결과들의 평균.' },
  { id: 'drawdown', term: '최대 낙폭', en: 'Maximum drawdown', definition: '세션 중 최고 잔액 대비 가장 큰 하락폭.' },
  { id: 'monte-carlo', term: '몬테카를로 시뮬레이션', en: 'Monte Carlo', definition: '난수로 많은 세션을 재현해 분포를 추정하는 방법. 결과는 추정값.' },
  { id: 'dp', term: '정확 계산 (동적 계획법)', en: 'Exact DP', definition: '모든 가능한 상태의 확률을 직접 계산하는 방법. 상태 수가 많으면 몬테카를로로 전환.' },
  { id: 'seed', term: '시드', en: 'Seed', definition: '난수의 시작값. 같은 시드와 설정이면 같은 결과가 재현됩니다.' },
  { id: 'stop-loss', term: '손실 한도', en: 'Stop-loss', definition: '허용할 최대 손실. 사전 예약 방식과 라운드 후 판정 방식이 있음.' },
  { id: 'trailing-stop', term: '트레일링 스톱', en: 'Trailing stop', definition: '최고 잔액에서 정한 금액 이상 떨어지면 종료.' },
  { id: 'natural-frequency', term: '자연 빈도', en: 'Natural frequency', definition: '"5%" 대신 "100번 중 약 5번"처럼 표현하는 방식.' },
  { id: 'independence', term: '독립 시행', en: 'Independent trials', definition: '이전 결과가 다음 결과의 확률에 영향을 주지 않음.' },
];
