/**
 * Knowledge base and glossary (Korean long-form; English titles). Each article is short, concrete and uses
 * natural frequencies ("100번 중 약 n번") where possible.
 */
import { CALC_CONFIDENCE_DESCRIPTIONS, CALC_CONFIDENCE_LABELS, type CalcConfidence } from '@oddscope/shared';

const confidenceLevels = Object.keys(CALC_CONFIDENCE_LABELS) as CalcConfidence[];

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
    id: 'calculation-confidence',
    title: { ko: '계산 신뢰도', en: 'Calculation confidence' },
    summary: '계산 방법과 입력 자료의 검증 상태를 함께 확인할 수 있는 다섯 단계입니다.',
    body: confidenceLevels.map((level) => `${level} (${CALC_CONFIDENCE_LABELS[level].ko}) — ${CALC_CONFIDENCE_DESCRIPTIONS[level].ko}`),
  },
  {
    id: 'expected-value',
    title: { ko: '기대값', en: 'Expected value' },
    summary: '같은 베팅을 아주 많이 반복했을 때 한 번당 평균적으로 얻거나 잃는 금액입니다.',
    body: [
      '기대값 = Σ (결과의 확률 × 그 결과의 손익) 입니다.',
      '기대값은 "이번 판에 일어날 일"이 아니라 "많이 반복했을 때의 평균"입니다. 한 판의 결과는 기대값과 크게 다를 수 있습니다.',
      '현재 구현된 게임의 규칙과 정산에서 계산한 모든 베팅의 기대값은 음수입니다.',
    ],
    example: '유럽식 룰렛 레드에 10,000원: 이길 확률 18/37 → +10,000원, 질 확률 19/37 → −10,000원. 기대값 = (18 − 19)/37 × 10,000 ≈ −270원.',
  },
  {
    id: 'house-edge',
    title: { ko: '하우스 엣지', en: 'House edge' },
    summary: '베팅 금액 대비 카지노가 장기적으로 가져가는 비율, 즉 −기대값 ÷ 베팅액입니다.',
    body: [
      '하우스 엣지 1.06%는 "100만 원을 누적으로 베팅하면 평균 약 1만 600원을 잃는다"는 뜻입니다. 이긴 금액을 다시 거는 것도 누적 베팅에 포함됩니다.',
      '모든 베팅의 실효 하우스 엣지가 같을 때 E[손익] = −HE × E[누적 베팅액]입니다. 배당을 내림 정산하면 베팅액에 따라 실효 엣지가 달라질 수 있습니다. 일반형은 매 회차의 조건부 기대손익을 평균 내어 합한 값입니다.',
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
      '같은 베팅을 독립적으로 n판 반복하면 누적 기대손실은 n에, 누적 손익의 표준편차는 √n에 비례합니다.',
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
    summary: '유한한 회차 한도 안에서 정지 규칙은 평균 누적 베팅액과 총 기대손익을 바꿀 수 있습니다.',
    body: [
      '정지 후 회차의 손익을 0으로 두면, 세션의 기대손익은 매 회차를 시작하기 전의 정보와 베팅액에 따른 조건부 기대손익을 평균 내어 합한 값입니다.',
      '실효 엣지가 일정할 때 E[손익] = −HE × E[누적 베팅액]입니다. 혼합 베팅과 정산 내림, 유한 슈의 카드 제거 효과가 있으면 회차별 조건부 기대손익을 적용합니다.',
      '유한한 회차 한도 안에서 매번 실제로 거는 베팅의 조건부 실효 엣지가 양수이고 베팅할 확률이 양수이면 총 기대손익은 음수입니다. 목표나 손실 한도는 그 크기와 분포를 바꿀 수 있습니다.',
    ],
  },
  {
    id: 'target-vs-ev',
    title: { ko: '목표 달성 확률과 기대값의 차이', en: 'Target probability vs expected value' },
    summary: '목표에 도달할 확률이 높다고 해서 이익이 기대되는 것은 아닙니다.',
    body: [
      '리얼리티 랩 D에서 유럽식 룰렛 빨강에 마틴게일을 적용하고 첫 승리에서 끝내면, 베팅이 한 번만 허용될 때 목표 도달 확률은 18/37입니다. 더 많은 베팅을 감당할 수 있는 설정에서는 도달 확률과 실패 손실이 함께 커질 수 있습니다.',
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
      '화면은 정확 DP와 몬테카를로의 계산 방법, 입력 자료의 검증 상태를 함께 표시합니다.',
    ],
  },
  {
    id: 'risk-metrics',
    title: { ko: '위험 지표: 분위수, VaR, CVaR, 최대 낙폭', en: 'Risk metrics' },
    summary: '평균만으로는 위험을 알 수 없습니다. 나쁜 경우가 얼마나 나쁜지를 봐야 합니다.',
    body: [
      '하위 5% 분위수는 손익이 그 값 이하일 확률이 처음으로 5% 이상이 되는 경계입니다. 손익이 경계보다 작은 확률은 5% 미만일 수 있습니다.',
      'CVaR(5%)는 가장 낮은 5% 확률질량의 평균 손익입니다. 경계 동률은 5%를 채우는 데 필요한 만큼 포함합니다.',
      '최대 낙폭: 세션 중 최고 잔액에서 가장 크게 떨어진 금액입니다. 최종 손익이 작아도 중간에 크게 잃었을 수 있습니다.',
    ],
  },
  {
    id: 'independence',
    title: { ko: '독립 시행과 이 플랫폼의 가정', en: 'Independence assumption' },
    summary: '각 판의 확률이 같고 서로 영향을 주지 않는다고 가정합니다.',
    body: [
      '룰렛과 주사위는 고정 확률을 사용합니다. 카드 게임의 기본 독립 모형은 매 판 새 슈 확률을 사용합니다. 바카라와 드래곤 타이거의 유한 슈 연구 모형은 한 슈에서 카드를 비복원 추출하며 번·컷 설정을 적용합니다.',
      '이 가정은 각 게임 화면의 "가정과 한계"에 명시되어 있습니다.',
    ],
  },
  {
    id: 'win-rate-vs-ev',
    title: { ko: '기대값과 승률은 다릅니다', en: 'Win rate is not expected value' },
    summary: '얼마나 자주 이기는지(승률)와 평균적으로 얼마를 얻는지(기대값)는 서로 다른 값입니다.',
    body: [
      '기대값 = 승률 × 이길 때 얻는 금액 − 패율 × 질 때 잃는 금액입니다. 승률만 보면 오른쪽 절반을 놓칩니다.',
      '바카라 뱅커는 결정된 판의 약 50.7%를 이기지만, 이기면 0.95배만 받기 때문에 기대값은 음수(약 −1.06%)입니다.',
      '룰렛 빨강 마틴게일에서 여러 차례 베팅할 수 있고 첫 승리에서 멈추면 이익 세션이 더 많을 수 있습니다. 실패한 세션에는 여러 판의 손실이 누적되므로 기대손익은 음수입니다.',
    ],
    example: '룰렛 스트레이트(35:1)는 37번 중 1번 이기고, 레드(1:1)는 37번 중 18번 이깁니다. 승률은 18배 차이지만 두 베팅의 기대값은 똑같이 −1/37입니다.',
  },
  {
    id: 'high-win-rate',
    title: { ko: '높은 승률이 수익을 뜻하지 않는 이유', en: 'Why a high win rate does not mean profit' },
    summary: '자주 조금 이기고 가끔 크게 잃는 구조는 승률이 높아도 평균은 손실입니다.',
    body: [
      '첫 승리를 작은 목표로 삼는 손실 추격 전략에서 목표 도달 확률은 허용 회차와 자금·테이블 한도에 따라 달라집니다. 여러 번의 손실을 감당하는 설정에서는 한 번의 실패가 여러 성공 세션의 이익을 지울 수 있습니다.',
      'ODDSCOPE는 목표 도달 확률 옆에 항상 기대손익, 손실 한도 도달 확률, 하위 5% 결과를 함께 표시합니다.',
      '마틴게일과 플랫은 게임·자금·테이블 한도·최대 회차·목표를 같은 조건으로 두고 비교합니다. 목표 도달 확률과 총 기대손익은 서로 다른 지표입니다.',
    ],
  },
  {
    id: 'rtp',
    title: { ko: '하우스 엣지와 RTP', en: 'House edge and RTP' },
    summary: 'RTP(환수율) = 1 − 하우스 엣지. 평균은 알려주지만 결과가 얼마나 퍼지는지는 알려주지 않습니다.',
    body: [
      'RTP 97.3%는 "누적 베팅 100만 원당 평균 97만 3천 원이 돌아온다"는 뜻입니다. 한 세션에 97.3%가 돌아온다는 뜻이 아닙니다.',
      'RTP가 같아도 분포는 전혀 다를 수 있습니다. 무작위 배수가 붙은 게임(라이트닝 계열, 게임쇼)은 같은 RTP에서도 대부분 잃고 드물게 크게 따는 분포가 됩니다.',
      '그래서 ODDSCOPE는 배수의 확률분포가 공개되지 않은 게임에 RTP만 표시하고, 분산·꼬리 위험·세션 분포는 계산하지 않습니다(게임 규칙 레지스트리의 INSUFFICIENT_DATA).',
      '출처마다 RTP를 다르게 적는 경우가 많습니다(최대값, 특정 베팅 기준, 수수료 포함 여부). 레지스트리에는 출처별 값과 불일치를 그대로 기록합니다.',
    ],
  },
  {
    id: 'survivorship-bias',
    title: { ko: '생존자 편향', en: 'Survivorship bias' },
    summary: '크게 딴 사람의 이야기만 들리고, 잃고 떠난 많은 사람은 보이지 않습니다.',
    body: [
      '"이 방법으로 계속 땄다"는 후기는 그 방법을 쓴 모든 사람 중 운이 좋았던 일부의 이야기일 수 있습니다.',
      '시뮬레이션에서 1만 세션 중 이익으로 끝난 세션만 모아 보면 어떤 전략도 훌륭해 보입니다. ODDSCOPE는 항상 전체 세션의 분포를 보여줍니다.',
    ],
    example: '이익 세션 비율이 40%인 설정을 1,000명이 한 번씩 하면 약 400명이 "땄다"고 말할 수 있습니다. 그래도 1,000명 전체의 평균은 손실입니다.',
  },
  {
    id: 'selection-bias',
    title: { ko: '선택 편향', en: 'Selection bias' },
    summary: '결과를 본 뒤 유리한 구간·전략·설정만 골라 보면 실제보다 좋아 보입니다.',
    body: [
      '여러 전략을 돌려 본 뒤 가장 좋은 결과만 기억하면, 그 결과는 전략의 실력이 아니라 표본 오차일 가능성이 큽니다.',
      '그래서 ODDSCOPE의 전략 비교는 모든 전략에 같은 시드(공통 난수)를 쓰고, 순위를 매기지 않으며, 신뢰구간을 함께 표시합니다.',
      '과거 결과표에서 "패턴"을 찾아 고른 구간도 같은 문제를 가집니다. 독립 시행에서는 그 패턴이 다음 결과에 아무 정보도 주지 않습니다.',
    ],
  },
  {
    id: 'tail-risk',
    title: { ko: '희귀 사건과 꼬리 위험', en: 'Rare events and tail risk' },
    summary: '드물지만 일어나면 큰 손실을 주는 사건이 위험의 대부분을 차지할 수 있습니다.',
    body: [
      '마틴게일의 긴 연패처럼 확률은 작아도 손실이 매우 큰 사건은 평균과 표준편차에 잘 드러나지 않습니다. 하위 1%·5% 결과와 CVaR이 필요한 이유입니다.',
      '확률이 매우 작은 사건은 세션 수가 적은 시뮬레이션에서 아예 관찰되지 않을 수 있습니다. 0번 관찰되면 "0%"가 아니라 "< 상한"으로 표시합니다.',
      '"한 번도 안 일어났다"는 것은 "일어나지 않는다"는 뜻이 아닙니다.',
    ],
  },
  {
    id: 'simulation-limits',
    title: { ko: '시뮬레이션의 한계', en: 'Limits of simulation' },
    summary: '시뮬레이션은 모델 안에서의 가상 실험이며, 실제 미래를 예측하지 않습니다.',
    body: [
      '결과는 입력한 규칙·배당·확률 모델이 정확하다는 가정 위에 있습니다. 실제 테이블의 규칙이 다르면 결과도 달라집니다.',
      '몬테카를로 결과는 추정값이며 표본 오차가 있습니다. 같은 시드는 같은 결과를 재현할 뿐, 그 결과가 "참"이라는 뜻은 아닙니다.',
      '정확 계산(DP)은 모델 안에서는 오차가 없지만, 모델이 현실을 얼마나 반영하는지는 별개의 문제입니다(예: 바카라 새 슈 가정).',
      '어떤 시뮬레이션도 다음 판의 결과를 알려주지 않습니다.',
    ],
  },
  {
    id: 'sampling-without-replacement',
    title: { ko: '독립 시행과 비복원 추출', en: 'Independent trials vs sampling without replacement' },
    summary: '룰렛·주사위는 매번 같은 확률이지만, 한 덱에서 카드를 뽑아 버리면 남은 카드의 확률이 변합니다.',
    body: [
      '비복원 추출에서는 이미 나온 카드가 다음 확률에 영향을 줍니다. 이것은 도박사의 오류와 다른, 실제로 존재하는 의존성입니다.',
      '기본 바카라와 드래곤 타이거 모형은 매 판 독립 새 슈를 가정합니다. 유한 슈 분석은 무작위로 섞은 슈에서 카드를 이어서 뽑고, 컷 뒤에는 현재 판을 마친 뒤 새 슈로 교체합니다. 슈 위치별 결과는 해당 위치에 도달한 슈에서 집계합니다.',
      '학습 실험실의 "비복원 추출" 실험에서 한 덱 기준으로 이 차이를 직접 확인할 수 있습니다.',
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
  ...confidenceLevels.map((level) => ({
    id: `confidence-${level.toLowerCase()}`, term: CALC_CONFIDENCE_LABELS[level].ko, en: level,
    definition: CALC_CONFIDENCE_DESCRIPTIONS[level].ko,
  })),
  { id: 'ev', term: '기대값', en: 'Expected value (EV)', definition: '많이 반복했을 때 한 번당 평균 손익.' },
  { id: 'house-edge', term: '하우스 엣지', en: 'House edge', definition: '−기대손익 ÷ 베팅액. 실효 엣지가 일정하면 기대 누적 베팅액에 곱해 기대손실을 얻습니다.' },
  { id: 'rtp', term: 'RTP (환수율)', en: 'Return to player', definition: '1 − 하우스 엣지. RTP만으로는 결과의 분포를 알 수 없습니다.' },
  { id: 'push', term: '무승부 (push)', en: 'Push', definition: '베팅액을 그대로 돌려받는 결과.' },
  { id: 'commission', term: '커미션', en: 'Commission', definition: '당첨금에서 떼는 수수료(예: 뱅커 5%).' },
  { id: 'payout', term: '배당 (n:1)', en: 'Payout (n to 1)', definition: '이기면 베팅액의 n배를 이익으로 받고 원금도 돌려받음.' },
  { id: 'variance', term: '분산·표준편차', en: 'Variance / SD', definition: '결과가 평균에서 퍼진 정도.' },
  { id: 'ci', term: '신뢰구간', en: 'Confidence interval', definition: '추정값의 불확실성 범위.' },
  { id: 'quantile', term: '분위수', en: 'Quantile', definition: '결과를 크기순으로 놓았을 때 특정 비율 지점의 값(예: 하위 5%).' },
  { id: 'cvar', term: 'CVaR', en: 'Conditional value at risk', definition: '하위 α 확률질량의 평균 손익. 경계에 같은 손익이 몰리면 α를 채우는 데 필요한 질량만 포함합니다.' },
  { id: 'drawdown', term: '최대 낙폭', en: 'Maximum drawdown', definition: '세션 중 최고 잔액 대비 가장 큰 하락폭.' },
  { id: 'monte-carlo', term: '몬테카를로 시뮬레이션', en: 'Monte Carlo', definition: '난수로 많은 세션을 재현해 분포를 추정하는 방법. 결과는 추정값.' },
  { id: 'dp', term: '정확 계산 (동적 계획법)', en: 'Exact DP', definition: '모든 가능한 상태의 확률을 직접 계산하는 방법. 상태 수가 많으면 몬테카를로로 전환.' },
  { id: 'seed', term: '시드', en: 'Seed', definition: '난수의 시작값. 같은 시드와 설정이면 같은 결과가 재현됩니다.' },
  { id: 'stop-loss', term: '손실 한도', en: 'Stop-loss', definition: '허용할 최대 손실. 사전 예약 방식과 라운드 후 판정 방식이 있음.' },
  { id: 'trailing-stop', term: '트레일링 스톱', en: 'Trailing stop', definition: '최고 잔액에서 정한 금액 이상 떨어지면 종료.' },
  { id: 'natural-frequency', term: '자연 빈도', en: 'Natural frequency', definition: '"5%" 대신 "100번 중 약 5번"처럼 표현하는 방식.' },
  { id: 'var', term: 'VaR', en: 'Value at risk', definition: '95% VaR는 손익 하위 5% 분위수의 부호를 뒤집은 손실 경계 −Q(0.05)입니다. 손실이 경계 이하일 확률은 95% 이상입니다.' },
  { id: 'survival', term: '생존 확률', en: 'Survival probability', definition: '손실 한도·자금 고갈·테이블 한도 이외의 사유로 세션을 끝낸 비율.' },
  { id: 'survivorship-bias', term: '생존자 편향', en: 'Survivorship bias', definition: '성공한 사례만 보이고 실패한 사례는 보이지 않아 생기는 왜곡.' },
  { id: 'selection-bias', term: '선택 편향', en: 'Selection bias', definition: '결과를 본 뒤 유리한 것만 골라 생기는 왜곡.' },
  { id: 'without-replacement', term: '비복원 추출', en: 'Sampling without replacement', definition: '뽑은 것을 되돌려 놓지 않는 추출. 다음 확률이 바뀜.' },
  { id: 'regression-to-mean', term: '평균으로의 회귀', en: 'Regression to the mean', definition: '극단적 결과 뒤에는 평범한 결과가 나오기 쉽다는 통계 현상. 과거 편차를 "보정"한다는 뜻이 아님.' },
  { id: 'tail-risk', term: '꼬리 위험', en: 'Tail risk', definition: '드물지만 큰 손실을 주는 결과의 위험.' },
  { id: 'convergence', term: '수렴', en: 'Convergence', definition: '세션 수가 늘면서 추정값의 변동(신뢰구간 폭)이 줄어드는 정도.' },
  { id: 'independence', term: '독립 시행', en: 'Independent trials', definition: '이전 결과가 다음 결과의 확률에 영향을 주지 않음.' },
];
