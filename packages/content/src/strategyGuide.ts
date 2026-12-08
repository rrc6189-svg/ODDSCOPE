/**
 * Strategy encyclopedia — educational, not promotional. Long-form text is Korean; English long-form text is
 * deferred (names and summaries are bilingual in the strategy registry).
 *
 * The one fact every entry repeats in its own terms: changing bet sizes cannot turn a negative-expectation
 * bet into a positive one. Expected loss = house edge × total amount wagered, whatever the sizing rule.
 */

export type StrategyCategory = 'bet-sizing' | 'stop-rule' | 'constraint' | 'composite' | 'reference';

export interface StrategyGuide {
  id: string;
  category: StrategyCategory;
  /** 역사와 개념 */
  history: string;
  /** 실제 작동 규칙 */
  mechanism: string;
  /** 베팅 금액 변경 방식 */
  sizing: string;
  /** 적합한 게임 및 베팅 유형 */
  suitableBets: string;
  /** 수학적 원리 */
  math: string;
  /** 기대손익 */
  expectedValue: string;
  /** 목표 달성 확률과 기대값의 차이 */
  targetVsEv: string;
  /** 손실 발생 구조 */
  lossStructure: string;
  /** 최대 손실 위험 */
  maxLoss: string;
  /** 한계와 가정 */
  limitations: string;
  /** 다른 전략과의 비교 */
  comparison: string;
}

const EV_SAME =
  '실효 하우스 엣지가 일정하면 E[손익] = −HE × E[누적 베팅액]입니다. 정산 내림이나 혼합 베팅으로 엣지가 달라지면 회차별 조건부 기대손익을 평균 내어 더합니다. 유한한 회차 한도에서 베팅마다 조건부 실효 엣지가 양수이면, 이 전략도 음의 기대값을 양수로 만들 수 없습니다.';

export const STRATEGY_GUIDE: Record<string, StrategyGuide> = {
  flat: {
    id: 'flat',
    category: 'bet-sizing',
    history: '가장 단순한 자금 관리 방식으로, 모든 베팅 시스템을 평가할 때 기준선으로 쓰입니다. "고정 금액 베팅"과 같은 전략입니다.',
    mechanism: '매 판 같은 금액(기본 단위)을 베팅합니다. 결과와 관계없이 금액이 바뀌지 않습니다.',
    sizing: '변경 없음.',
    suitableBets: '모든 베팅에 적용할 수 있습니다.',
    math: '각 판의 손익은 독립·동일 분포이므로 n판 뒤 손익의 평균은 n × 단위 × EV, 표준편차는 √n × 단위 × σ로 커집니다. 판 수가 늘면 평균 손실은 판 수에 비례해, 변동은 √판 수에 비례해 커지므로 결국 손실 쪽으로 기웁니다(큰 수의 법칙).',
    expectedValue: EV_SAME,
    targetVsEv: '목표 수익이 작고 플레이 횟수가 적으면 목표 도달 확률이 의외로 높을 수 있지만, 기대값은 여전히 음수입니다. 확률이 높은 것과 이익이 기대되는 것은 다른 문제입니다.',
    lossStructure: '손실이 판 수에 비례해 천천히, 고르게 누적됩니다. 한 판에서 큰 손실이 나지 않습니다.',
    maxLoss: '최대 손실 = 단위 × 플레이 판 수(또는 손실 한도·자금 중 작은 값).',
    limitations: '변동성이 낮아 손실도 이익도 천천히 쌓입니다. 하우스 엣지를 줄이지 못합니다.',
    comparison: '실효 엣지가 일정하고 기대 누적 베팅액이 같은 전략은 플랫과 기대손실이 같습니다. 분포의 모양은 달라질 수 있습니다.',
  },
  'fixed-fraction': {
    id: 'fixed-fraction',
    category: 'bet-sizing',
    history: '켈리 기준과 함께 연구된 비율 베팅 방식으로, "잔액 비례 베팅"과 같은 전략입니다.',
    mechanism: '현재 잔액의 일정 비율(예: 2%)을 베팅합니다.',
    sizing: '잔액이 늘면 베팅액이 늘고, 줄면 줄어듭니다. 칩 단위로 내림합니다.',
    suitableBets: '모든 베팅. 비율이 작을수록 변동이 작습니다.',
    math: '로그 잔액의 기대 증가율은 p·ln(1+f·b) + q·ln(1−f) 입니다. 기대값이 음수인 베팅에서는 모든 f > 0에서 이 값이 음수이므로 잔액은 장기적으로 줄어듭니다.',
    expectedValue: EV_SAME,
    targetVsEv: '잔액이 줄면 베팅도 줄어 파산이 늦어지지만, 그만큼 목표에 도달하기도 어려워집니다.',
    lossStructure: '손실이 날수록 베팅이 작아져 손실 속도가 느려집니다. 대신 잔액이 0이 되지 않고 계속 줄어드는 "느린 감소"가 됩니다.',
    maxLoss: '이론상 잔액 전부에 가까워질 수 있지만 한 판 손실은 잔액 × 비율로 제한됩니다. 최소 베팅액보다 작아지면 더 이상 베팅할 수 없습니다(자금 부족 종료).',
    limitations: '최소 베팅액과 칩 단위 때문에 작은 잔액에서는 비율을 정확히 지킬 수 없습니다.',
    comparison: '플랫보다 파산 위험은 낮지만, 손실 후 회복도 느립니다.',
  },
  kelly: {
    id: 'kelly',
    category: 'bet-sizing',
    history: '1956년 J. L. Kelly Jr.가 정보 이론 맥락에서 제시한 기준으로, 유리한 베팅에서 장기 성장률을 최대화합니다.',
    mechanism: '최적 비율 f* = (b·p − q) / b 를 계산해 잔액의 f*만큼 베팅합니다(b = 배당, p = 승률, q = 패배 확률, 무승부 제외).',
    sizing: '잔액에 비례. f* ≤ 0이면 베팅하지 않습니다.',
    suitableBets: '승리 배당이 하나이고 지면 전액을 잃는 이진 베팅에만 정의됩니다.',
    math: '카지노 베팅은 b·p < q 이므로 f* < 0 입니다. 즉 켈리 기준의 답은 "베팅하지 않는다"입니다.',
    expectedValue: '베팅하지 않으므로 기대손익은 0입니다.',
    targetVsEv: '목표 수익에 도달할 수 없지만 손실도 없습니다.',
    lossStructure: '손실 없음.',
    maxLoss: '0.',
    limitations: '실제 확률을 정확히 알아야 하며, 기대값이 양수인 상황에서만 의미가 있습니다.',
    comparison: '"플레이하지 않음" 기준선과 결과가 같습니다. 이 플랫폼에서 켈리가 0을 반환하는 것은 오류가 아니라 수학적 결론입니다.',
  },
  'fractional-kelly': {
    id: 'fractional-kelly',
    category: 'bet-sizing',
    history: '켈리 비율의 일부(예: ½)만 베팅해 변동을 줄이는 실무적 변형입니다.',
    mechanism: 'f = 배수 × f* 를 베팅합니다.',
    sizing: '켈리와 같지만 비율이 작습니다.',
    suitableBets: '이진 베팅.',
    math: 'f* ≤ 0이면 배수와 관계없이 f ≤ 0 이므로 베팅하지 않습니다.',
    expectedValue: '카지노 베팅에서는 0(베팅하지 않음).',
    targetVsEv: '켈리와 같습니다.',
    lossStructure: '손실 없음.',
    maxLoss: '0.',
    limitations: '켈리와 같습니다.',
    comparison: '켈리와 같습니다.',
  },
  martingale: {
    id: 'martingale',
    category: 'bet-sizing',
    history: '18세기 프랑스에서 유래한 가장 유명한 손실 추격 방식입니다. 확률론의 "마틴게일"(공정한 게임)과 이름은 같지만 다른 개념입니다.',
    mechanism: '지면 베팅액을 두 배로, 이기면 기본 단위로 돌아갑니다. 한 번 이기면 그 사이클의 손실을 모두 회복하고 1단위 이익을 얻습니다.',
    sizing: '연패 k번 뒤 베팅액 = 2^k 단위. 10연패면 1,024단위입니다.',
    suitableBets: '1:1에 가까운 이진 베팅(뱅커·플레이어, 레드·블랙 등). 배당이 1보다 작으면(커미션) 한 번의 승리로 손실을 다 회복하지 못할 수 있습니다.',
    math: '독립적인 1:1 승패 베팅에서 첫 승리로 끝내고 최대 k판을 걸 수 있으면 성공 확률은 1 − q^k입니다(q는 한 판 패배 확률). k판을 모두 지면 2^k − 1 단위를 잃습니다.',
    expectedValue: EV_SAME + ' 회차·자금·테이블 한도에 따라 평균 누적 베팅액과 총 기대손실이 달라집니다.',
    targetVsEv: '첫 승리에서 목표에 도달하는 룰렛 빨강 예시에서 베팅이 한 번만 허용되면 목표 도달 확률은 18/37입니다. 여러 번 허용하면 도달 확률과 실패했을 때의 손실이 함께 커질 수 있습니다.',
    lossStructure: '드문 연패 한 번이 그동안의 작은 이익을 모두 없애고 큰 손실을 만듭니다.',
    maxLoss: '자금 전체 또는 손실 한도까지. 테이블 최대 베팅에 걸리면 사이클을 완료할 수 없습니다.',
    limitations: '연패 확률은 생각보다 높습니다(바카라 플레이어 기준 100판 중 7연패 이상이 나올 확률이 상당함). 테이블 한도와 유한한 자금이 전략을 깨뜨립니다.',
    comparison: '플랫과 같은 게임·목표·회차·자금·테이블 한도를 적용해 목표 도달 확률과 최저 손익, 기대손실을 비교합니다.',
  },
  'capped-martingale': {
    id: 'capped-martingale',
    category: 'bet-sizing',
    history: '마틴게일의 폭주를 막기 위해 연패 상한을 둔 변형입니다.',
    mechanism: '마틴게일과 같지만 정해진 연패 수(예: 6)에 도달하면 손실을 확정하고 기본 단위로 돌아가거나 중단합니다.',
    sizing: '최대 2^(상한−1) 단위.',
    suitableBets: '마틴게일과 같습니다.',
    math: '상한 k에서 사이클 실패 확률 q^k, 실패 손실 2^k − 1 단위. 상한이 작을수록 실패가 잦고 실패당 손실은 작습니다.',
    expectedValue: EV_SAME,
    targetVsEv: '상한이 낮으면 목표 도달 확률이 낮아지고, 높으면 마틴게일과 비슷해집니다.',
    lossStructure: '정해진 크기의 손실 확정이 반복될 수 있습니다.',
    maxLoss: '사이클당 2^k − 1 단위, 전체로는 자금 또는 손실 한도.',
    limitations: '상한은 손실의 크기를 나눌 뿐 기대손실을 없애지 않습니다.',
    comparison: '마틴게일보다 꼬리 위험(최악의 손실)이 작고, 플랫보다 크습니다.',
  },
  'grand-martingale': {
    id: 'grand-martingale',
    category: 'bet-sizing',
    history: '마틴게일에 "한 단위 더"를 붙여 사이클 이익을 키우려는 변형입니다.',
    mechanism: '지면 2배 + 1단위, 이기면 기본 단위.',
    sizing: '1, 3, 7, 15, 31 … (2^(k+1) − 1) 단위.',
    suitableBets: '마틴게일과 같습니다.',
    math: '베팅액이 마틴게일보다 빠르게 커져 같은 자금으로 감당할 수 있는 연패 수가 줄어듭니다.',
    expectedValue: EV_SAME,
    targetVsEv: '목표 도달은 빨라질 수 있으나 실패 시 손실이 더 큽니다.',
    lossStructure: '마틴게일보다 더 큰 손실이 더 빨리 옵니다.',
    maxLoss: '자금 전체 또는 손실 한도.',
    limitations: '마틴게일의 모든 한계 + 더 빠른 자금 소진.',
    comparison: '마틴게일보다 위험합니다.',
  },
  dalembert: {
    id: 'dalembert',
    category: 'bet-sizing',
    history: '18세기 수학자 장 르 롱 달랑베르의 이름을 딴 방식으로, "균형" 직관(진 만큼 곧 이길 것)에 기대고 있습니다. 이 직관 자체가 도박사의 오류입니다.',
    mechanism: '지면 한 단위 올리고, 이기면 한 단위 내립니다(최소 1단위).',
    sizing: '선형 증가. 연패 k번 뒤 k+1 단위.',
    suitableBets: '이진 베팅.',
    math: '승패 수가 같으면 이익이 나도록 설계됐지만, 음의 기대값 게임에서는 패배가 조금 더 많아 베팅액이 서서히 올라갑니다.',
    expectedValue: EV_SAME,
    targetVsEv: '마틴게일보다 목표 도달 확률이 낮고 손실 증가가 완만합니다.',
    lossStructure: '오래 지는 흐름에서 베팅액이 계속 올라가며 손실이 누적됩니다.',
    maxLoss: '자금 전체 또는 손실 한도.',
    limitations: '독립 시행에서 "균형"은 일어나지 않습니다. 과거 결과는 다음 판에 영향을 주지 않습니다.',
    comparison: '마틴게일보다 완만하고, 플랫보다 변동이 큽니다.',
  },
  'contra-dalembert': {
    id: 'contra-dalembert',
    category: 'bet-sizing',
    history: '달랑베르의 반대 방향 변형입니다.',
    mechanism: '이기면 한 단위 올리고, 지면 한 단위 내립니다.',
    sizing: '연승 시 선형 증가.',
    suitableBets: '이진 베팅.',
    math: '승리 흐름에서만 베팅이 커지므로 손실 구간의 베팅은 작습니다. 그러나 각 판의 기대값은 그대로입니다.',
    expectedValue: EV_SAME,
    targetVsEv: '연승이 와야 목표에 도달하므로 목표 도달 확률은 낮은 편입니다.',
    lossStructure: '작은 손실이 자주, 큰 이익은 드물게.',
    maxLoss: '자금 전체 또는 손실 한도(천천히).',
    limitations: '"흐름"은 존재하지 않습니다. 연승 후에도 다음 판 확률은 같습니다.',
    comparison: '달랑베르와 분포 모양이 반대입니다.',
  },
  fibonacci: {
    id: 'fibonacci',
    category: 'bet-sizing',
    history: '피보나치 수열(1, 1, 2, 3, 5, 8, …)을 베팅 단위로 쓰는 손실 추격 방식입니다.',
    mechanism: '지면 수열의 다음 항으로, 이기면 두 항 뒤로 갑니다.',
    sizing: '연패 시 약 1.618배씩 증가(마틴게일보다 느림).',
    suitableBets: '이진 베팅.',
    math: '한 번의 승리로 직전 두 번의 손실을 회복하도록 설계됐습니다. 연패가 길면 베팅액이 지수적으로 커집니다.',
    expectedValue: EV_SAME,
    targetVsEv: '마틴게일보다 목표 도달 확률은 낮고 꼬리 위험도 작습니다.',
    lossStructure: '긴 연패에서 손실이 빠르게 커집니다.',
    maxLoss: '자금 전체 또는 손실 한도.',
    limitations: '수열의 수학적 아름다움과 게임의 확률은 관계가 없습니다.',
    comparison: '마틴게일과 달랑베르의 중간.',
  },
  labouchere: {
    id: 'labouchere',
    category: 'bet-sizing',
    history: '19세기 영국 정치인 헨리 라부셰르가 유행시킨 "취소 시스템"입니다.',
    mechanism: '숫자 목록(예: 1-2-3)의 처음 + 끝을 베팅합니다. 이기면 두 숫자를 지우고, 지면 베팅액을 목록 끝에 붙입니다. 목록이 비면 목록 합계만큼 이익입니다.',
    sizing: '연패 시 목록이 길어지고 베팅액이 커집니다.',
    suitableBets: '이진 베팅.',
    math: '승리 1회는 2개, 패배 1회는 1개를 처리하므로 승률이 1/3만 넘으면 목록이 줄어든다는 직관이 있지만, 패배 시 추가되는 숫자가 커져 손실이 비대칭으로 쌓입니다.',
    expectedValue: EV_SAME,
    targetVsEv: '목표 도달 확률은 높게 나올 수 있으나 실패 시 손실이 큽니다(마틴게일과 비슷한 분포).',
    lossStructure: '긴 연패에서 목록이 폭발적으로 길어집니다.',
    maxLoss: '자금 전체 또는 손실 한도. 목록 최대 길이 설정으로 제한할 수 있습니다.',
    limitations: '목록이 길어지면 정확한 상태 계산(DP)의 상태 수가 급격히 늘어 몬테카를로로 전환될 수 있습니다.',
    comparison: '마틴게일과 비슷한 "자주 조금 이기고 가끔 크게 잃는" 분포.',
  },
  'reverse-labouchere': {
    id: 'reverse-labouchere',
    category: 'bet-sizing',
    history: '라부셰르의 반대 방향 변형입니다.',
    mechanism: '이기면 베팅액을 목록 끝에 붙이고, 지면 처음과 끝을 지웁니다.',
    sizing: '연승 시 베팅액이 커집니다.',
    suitableBets: '이진 베팅.',
    math: '작은 손실을 여러 번 감수하고 드문 연승에서 큰 이익을 노리는 구조입니다.',
    expectedValue: EV_SAME,
    targetVsEv: '목표 도달 확률은 낮은 편이고, 도달할 때 이익이 큽니다.',
    lossStructure: '목록이 비면 그 사이클의 손실(목록 합)이 확정되고 다시 시작합니다.',
    maxLoss: '자금 전체 또는 손실 한도.',
    limitations: '연승을 "타는" 것은 불가능합니다. 독립 시행에서는 흐름이 없습니다.',
    comparison: '라부셰르와 분포 모양이 반대입니다.',
  },
  'oscars-grind': {
    id: 'oscars-grind',
    category: 'bet-sizing',
    history: '1965년 앨런 윌슨의 책에서 소개된, 한 사이클에 1단위 이익을 목표로 하는 방식입니다.',
    mechanism: '이기면 한 단위 올리고, 지면 유지합니다. 사이클 이익이 1단위가 되면 사이클을 끝내며, 목표를 넘는 베팅은 하지 않습니다.',
    sizing: '승리 후에만 천천히 증가.',
    suitableBets: '이진 베팅.',
    math: '패배 구간에서는 베팅을 올리지 않아 손실 속도가 완만하지만, 사이클이 오래 끝나지 않을 수 있습니다.',
    expectedValue: EV_SAME,
    targetVsEv: '작은 목표의 도달 확률은 높은 편이지만, 실패하는 경우의 손실이 그 이익을 넘습니다.',
    lossStructure: '사이클이 길게 이어지며 손실이 서서히 쌓입니다.',
    maxLoss: '자금 전체 또는 손실 한도.',
    limitations: '사이클 완료를 기다리는 동안 누적 베팅액이 커집니다.',
    comparison: '마틴게일보다 꼬리 위험이 작고 플랫보다 큽니다.',
  },
  'reverse-martingale': {
    id: 'reverse-martingale',
    category: 'bet-sizing',
    history: '"파롤리"와 같은 계열의 승리 활용 방식입니다.',
    mechanism: '이기면 두 배로, 지면 기본 단위로 돌아갑니다.',
    sizing: '연승 k번 뒤 2^k 단위.',
    suitableBets: '이진 베팅.',
    math: '손실은 항상 1단위 수준으로 작고, 긴 연승에서만 큰 이익이 납니다. 연승을 멈추지 않으면 한 번의 패배로 쌓인 이익을 모두 잃습니다.',
    expectedValue: EV_SAME,
    targetVsEv: '목표 도달 확률은 낮습니다.',
    lossStructure: '작은 손실이 자주 반복됩니다.',
    maxLoss: '자금 전체 또는 손실 한도(천천히).',
    limitations: '연승 후 멈추는 규칙이 없으면 이익을 지킬 수 없습니다(파롤리 참고).',
    comparison: '마틴게일과 분포 모양이 반대입니다.',
  },
  paroli: {
    id: 'paroli',
    category: 'bet-sizing',
    history: '16세기 이탈리아에서 유래한 것으로 알려진 승리 활용 방식입니다. "제한형 파롤리"는 연승 상한 설정과 같습니다.',
    mechanism: '이기면 두 배로 올리고, 3연승(설정 가능)하면 이익을 확정하고 기본 단위로 돌아갑니다. 지면 기본 단위로 돌아갑니다.',
    sizing: '1, 2, 4 단위 후 초기화.',
    suitableBets: '이진 베팅.',
    math: '3연승 확률은 p³로 작지만 그때 7단위 이익을 얻습니다. 각 판의 기대값은 그대로입니다.',
    expectedValue: EV_SAME,
    targetVsEv: '목표 도달 확률은 낮은 편입니다.',
    lossStructure: '1단위 손실이 자주 반복됩니다.',
    maxLoss: '한 판 최대 4단위, 전체로는 자금 또는 손실 한도.',
    limitations: '연승 상한은 이익을 확정할 뿐 기대값을 바꾸지 못합니다.',
    comparison: '리버스 마틴게일보다 꼬리가 짧습니다.',
  },
  progression: {
    id: 'progression',
    category: 'bet-sizing',
    history: '여러 전략을 하나의 규칙 엔진으로 일반화한 것입니다. "단계적 베팅 금액 조절", "손실 비례 증액", "연승 단계 증액", "승리 금액 재투자"를 매개변수로 표현합니다.',
    mechanism: '승리·패배 시 베팅액을 곱하거나(승수형) 더하는(가산형) 규칙, 최소·최대 단위, 연승·연패 상한과 상한 도달 시 동작을 직접 지정합니다.',
    sizing: '사용자 지정.',
    suitableBets: '모든 베팅(배당이 여러 개인 베팅은 승리/패배로만 구분).',
    math: '조건부 실효 엣지가 양수인 베팅을 유한한 한도 안에서 하면 기대손익은 음수입니다. 규칙에 따라 평균 누적 베팅액과 손익 분포가 달라집니다.',
    expectedValue: EV_SAME,
    targetVsEv: '규칙에 따라 다릅니다. 시뮬레이션 결과에서 목표 도달 확률과 기대손익을 함께 확인하세요.',
    lossStructure: '규칙에 따라 다릅니다.',
    maxLoss: '자금 전체 또는 손실 한도.',
    limitations: '규칙이 복잡하면 정확 계산(DP)의 상태가 늘어 몬테카를로로 전환될 수 있습니다.',
    comparison: '마틴게일, 달랑베르, 파롤리 등은 이 엔진의 특수한 경우입니다.',
  },
  'bold-play': {
    id: 'bold-play',
    category: 'reference',
    history: 'Dubins와 Savage(1965)의 불리한 레드 앤드 블랙 모형에서 연구된 비교 기준입니다.',
    mechanism: '목표까지 한 번에 도달하는 금액, 또는 가진 전부 중 작은 값을 베팅합니다.',
    sizing: '목표와 잔액에 따라 결정.',
    suitableBets: '이진 베팅, 목표 수익 필수.',
    math: '1:1 지급과 제한 없는 베팅 단위를 가정한 고전 모형과 달리 이 구현은 칩 단위, 테이블 한도와 회차 한도를 적용합니다.',
    expectedValue: EV_SAME,
    targetVsEv: '목표 도달 확률과 손실 규모는 지급 규칙과 자금·회차·테이블 한도에 따라 달라집니다.',
    lossStructure: '목표나 가용 자금에 가까운 금액을 걸면 한 판의 손실이 클 수 있습니다.',
    maxLoss: '자금 전체(또는 손실 한도).',
    limitations: '테이블 최대 베팅이 낮으면 적용할 수 없습니다.',
    comparison: '같은 게임과 한도에서 목표 도달 확률과 손실 분포를 함께 비교합니다.',
  },
  '1-3-2-6': {
    id: '1-3-2-6',
    category: 'bet-sizing',
    history: '연승의 이익 일부를 보호하도록 설계된 4단계 승리 활용 시스템입니다.',
    mechanism: '1, 3, 2, 6 단위 순서로 베팅합니다. 이기면 다음 단계, 지면 처음으로, 네 번 연속 이기면 처음으로 돌아갑니다.',
    sizing: '1 → 3 → 2 → 6 단위.',
    suitableBets: '1:1 이진 베팅.',
    math: '2단계 이후 지면 손실이 작게 유지되도록 순서를 배치했습니다. 4연승 확률은 p⁴로 작습니다.',
    expectedValue: EV_SAME,
    targetVsEv: '목표 도달 확률은 낮은 편입니다.',
    lossStructure: '첫 판 1단위 또는 2단계 3단위 손실이 자주 반복됩니다.',
    maxLoss: '한 판 최대 6단위, 전체로는 자금 또는 손실 한도.',
    limitations: '단계 순서와 종료 규칙은 평균 누적 베팅액과 기대손실 규모에 영향을 줄 수 있습니다.',
    comparison: '파롤리와 비슷한 분포.',
  },
  sequence: {
    id: 'sequence',
    category: 'bet-sizing',
    history: '"고정 단계 복구 방식", "회차별 베팅액 변경", "사용자 정의 단계별 베팅"을 하나로 표현하는 데이터 구조입니다.',
    mechanism: '단위 배수 목록(예: 1, 2, 4)과 승리·패배 시 이동 규칙(다음/처음/유지/이전), 마지막 단계 이후 동작(처음으로/중단/마지막 유지)을 지정합니다.',
    sizing: '목록에 따름.',
    suitableBets: '모든 베팅.',
    math: '유한한 상태 기계이므로 정확 계산(DP)에 적합합니다.',
    expectedValue: EV_SAME,
    targetVsEv: '규칙에 따라 다릅니다.',
    lossStructure: '목록에 따라 다릅니다.',
    maxLoss: '목록 최댓값 × 단위가 한 판 최대 손실입니다.',
    limitations: '단계 최대 64개, 단계당 최대 1,000,000단위.',
    comparison: '1-3-2-6은 이 구조의 한 예입니다.',
  },
  composite: {
    id: 'composite',
    category: 'composite',
    history: '"복합 베팅 전략"을 구현하는 확장 인터페이스입니다.',
    mechanism: '여러 전략을 단계별로 실행하고, 단계 내 회차 수·세션 손익·연패 수 조건이 되면 다음 전략으로 전환합니다. 전환 시 다음 전략은 처음 상태에서 시작합니다.',
    sizing: '현재 단계 전략에 따름.',
    suitableBets: '구성 전략이 허용하는 베팅.',
    math: '전환과 정지 규칙은 평균 누적 베팅액과 총 기대손익을 바꿀 수 있습니다. 유한한 회차 한도 안에서 양의 조건부 실효 엣지로 베팅하면 기대손익은 음수입니다.',
    expectedValue: EV_SAME,
    targetVsEv: '구성에 따라 다릅니다.',
    lossStructure: '구성에 따라 다릅니다. "손실 후 공격적 전략으로 전환"은 손실 추격과 같은 구조입니다.',
    maxLoss: '자금 전체 또는 손실 한도.',
    limitations: '최대 8단계, 중첩 불가.',
    comparison: '각 구성 전략의 결과와 비교해 보세요.',
  },
  'no-play': {
    id: 'no-play',
    category: 'reference',
    history: '모든 분석의 비교 기준선입니다.',
    mechanism: '베팅하지 않습니다.',
    sizing: '없음.',
    suitableBets: '해당 없음.',
    math: '손익은 항상 정확히 0입니다.',
    expectedValue: '0. 음의 기대값 게임에서 어떤 전략도 기대손익으로 이 기준선을 넘지 못합니다.',
    targetVsEv: '목표에 도달하지 못하지만 손실도 없습니다.',
    lossStructure: '없음.',
    maxLoss: '0.',
    limitations: '없음.',
    comparison: '유한한 회차 한도에서 양의 조건부 실효 엣지가 적용되는 베팅을 할 가능성이 있으면 그 설정의 기대손익은 이 기준선보다 낮습니다.',
  },
};

// ------------------------------------------------------------------------------------------------
// Stop rules and constraints (not betting systems): what they do and what they cannot do.
// ------------------------------------------------------------------------------------------------

export interface RuleGuide {
  id: string;
  category: 'stop-rule' | 'constraint';
  name: string;
  mechanism: string;
  effect: string;
  cannot: string;
}

export const RULE_GUIDE: RuleGuide[] = [
  { id: 'target', category: 'stop-rule', name: '목표 수익 도달 시 종료', mechanism: '세션 손익이 목표 이상이 되면 라운드 종료 후 멈춥니다.', effect: '목표에 처음 도달한 손익을 확정합니다. 같은 시한과 베팅 경로에서 종료 규칙 자체는 첫 도달 확률을 높이지 않습니다.', cannot: '평균 누적 베팅액과 총 기대손익은 달라질 수 있습니다. 유한한 회차에서 양의 실효 엣지를 가진 베팅을 할 가능성이 있으면 기대손익은 음수입니다.' },
  { id: 'stop-loss-reserve', category: 'stop-rule', name: '손실 한도 — 사전 예약 방식', mechanism: '초기 자금 − 손실 한도를 바닥으로 정하고, 바닥을 넘는 베팅은 줄이거나(남은 금액 베팅) 베팅 전에 종료합니다.', effect: '실현 손실이 한도를 절대 넘지 않습니다.', cannot: '마틴게일처럼 큰 베팅이 필요한 전략은 한도 근처에서 계획한 베팅을 할 수 없게 됩니다.' },
  { id: 'stop-loss-after-round', category: 'stop-rule', name: '손실 한도 — 라운드 후 판정 방식', mechanism: '베팅은 잔액 전체까지 허용하고, 라운드가 끝난 뒤 손실이 한도 이상이면 멈춥니다.', effect: '실제 카지노에서 "한도를 넘으면 그만한다"는 행동에 가깝습니다.', cannot: '마지막 베팅만큼 손실이 한도를 초과할 수 있습니다.' },
  { id: 'trailing-stop', category: 'stop-rule', name: '트레일링 스톱 (수익 일부 보호)', mechanism: '최고 수익이 활성화 수준에 도달한 뒤, 최고 잔액보다 정해진 금액 이상 떨어지면 멈춥니다.', effect: '정지 시점에 손익을 확정해 평균 누적 베팅액과 총 기대손익을 바꿀 수 있습니다.', cannot: '유한한 회차에서 양의 실효 엣지를 가진 베팅을 할 가능성이 있으면 기대손익은 음수입니다.' },
  { id: 'losing-streak', category: 'stop-rule', name: '연속 패배 횟수 제한', mechanism: 'N연패가 되면 멈춥니다.', effect: '손실 추격 전략의 폭주를 끊습니다.', cannot: '연패 후 다음 판 승률은 높아지지 않습니다(도박사의 오류).' },
  { id: 'winning-streak', category: 'stop-rule', name: '연속 승리 횟수 제한', mechanism: 'N연승이 되면 멈춥니다.', effect: '승리 흐름에서 이익을 확정합니다.', cannot: '"흐름"은 존재하지 않습니다.' },
  { id: 'time', category: 'stop-rule', name: '시간 제한', mechanism: '시간당 판 수 가정으로 시간을 회차로 환산해 멈춥니다.', effect: '노출 시간을 제한합니다.', cannot: '시간당 판 수는 가정값입니다.' },
  { id: 'max-rounds', category: 'stop-rule', name: '최대 회차', mechanism: '모든 세션이 반드시 끝나도록 하는 필수 상한입니다.', effect: '계산을 유한하게 만듭니다.', cannot: '-' },
  { id: 'table-limits', category: 'constraint', name: '테이블 최소·최대 베팅, 칩 단위', mechanism: '원하는 베팅을 칩 배수로 맞추고, 최소 미만은 올리거나 종료, 최대 초과는 상한 적용 또는 종료합니다.', effect: '실제 테이블 조건을 반영합니다.', cannot: '최대 베팅 한도는 손실 추격 전략을 깨뜨리는 주요 원인입니다.' },
  { id: 'insufficient-funds', category: 'constraint', name: '자금 부족 처리', mechanism: '필요 베팅액이 남은 자금보다 크면 종료하거나 남은 금액만 베팅합니다.', effect: '전략이 요구하는 베팅을 할 수 없는 상황을 명확히 기록합니다.', cannot: '-' },
];

// ------------------------------------------------------------------------------------------------
// The 30 strategy candidates of the original brief — where each one lives now.
// ------------------------------------------------------------------------------------------------

export interface TrackedItem {
  no: number;
  name: string;
  classification: 'bet-sizing' | 'money-management' | 'stop-rule' | 'composite';
  implementedAs: string;
  status: 'implemented' | 'merged' | 'parameter';
  note: string;
}

export const ORIGINAL_30: TrackedItem[] = [
  { no: 1, name: '플랫 베팅', classification: 'bet-sizing', implementedAs: 'flat', status: 'implemented', note: '' },
  { no: 2, name: '고정 비율 베팅', classification: 'bet-sizing', implementedAs: 'fixed-fraction', status: 'implemented', note: '' },
  { no: 3, name: '고정 금액 베팅', classification: 'bet-sizing', implementedAs: 'flat', status: 'merged', note: '플랫 베팅과 같은 전략' },
  { no: 4, name: '잔액 비례 베팅', classification: 'bet-sizing', implementedAs: 'fixed-fraction', status: 'merged', note: '고정 비율 베팅과 같은 전략' },
  { no: 5, name: '단계적 베팅 금액 조절', classification: 'bet-sizing', implementedAs: 'progression / sequence', status: 'parameter', note: '일반화 엔진의 매개변수' },
  { no: 6, name: '켈리 기준', classification: 'bet-sizing', implementedAs: 'kelly', status: 'implemented', note: '음의 기대값 → 베팅 0' },
  { no: 7, name: '분수 켈리 기준', classification: 'bet-sizing', implementedAs: 'fractional-kelly', status: 'implemented', note: '' },
  { no: 8, name: '마틴게일', classification: 'bet-sizing', implementedAs: 'martingale', status: 'implemented', note: '' },
  { no: 9, name: '제한형 마틴게일', classification: 'bet-sizing', implementedAs: 'capped-martingale', status: 'implemented', note: '' },
  { no: 10, name: '그랜드 마틴게일', classification: 'bet-sizing', implementedAs: 'grand-martingale', status: 'implemented', note: '' },
  { no: 11, name: '피보나치', classification: 'bet-sizing', implementedAs: 'fibonacci', status: 'implemented', note: '' },
  { no: 12, name: '달랑베르', classification: 'bet-sizing', implementedAs: 'dalembert', status: 'implemented', note: '역달랑베르(contra-dalembert)도 구현' },
  { no: 13, name: '라부셰르', classification: 'bet-sizing', implementedAs: 'labouchere', status: 'implemented', note: '' },
  { no: 14, name: '역라부셰르', classification: 'bet-sizing', implementedAs: 'reverse-labouchere', status: 'implemented', note: '' },
  { no: 15, name: '오스카 그라인드', classification: 'bet-sizing', implementedAs: 'oscars-grind', status: 'implemented', note: '' },
  { no: 16, name: '손실 비례 증액', classification: 'bet-sizing', implementedAs: 'progression (onLoss: add/multiply)', status: 'parameter', note: '' },
  { no: 17, name: '고정 단계 복구 방식', classification: 'bet-sizing', implementedAs: 'sequence (onLoss: next)', status: 'parameter', note: '' },
  { no: 18, name: '리버스 마틴게일', classification: 'bet-sizing', implementedAs: 'reverse-martingale', status: 'implemented', note: '' },
  { no: 19, name: '파롤리', classification: 'bet-sizing', implementedAs: 'paroli', status: 'implemented', note: '' },
  { no: 20, name: '제한형 파롤리', classification: 'bet-sizing', implementedAs: 'paroli (winStreakCap)', status: 'parameter', note: '' },
  { no: 21, name: '연승 단계 증액', classification: 'bet-sizing', implementedAs: 'progression (onWin: add/multiply) / 1-3-2-6', status: 'parameter', note: '1-3-2-6 별도 구현' },
  { no: 22, name: '승리 금액 재투자', classification: 'bet-sizing', implementedAs: 'reverse-martingale / progression', status: 'merged', note: '' },
  { no: 23, name: '수익 일부 보호 전략', classification: 'stop-rule', implementedAs: 'trailingStop', status: 'implemented', note: '트레일링 스톱 종료 조건' },
  { no: 24, name: '목표 수익 도달 시 종료', classification: 'stop-rule', implementedAs: 'stop.targetProfit', status: 'implemented', note: '' },
  { no: 25, name: '손실 한도 도달 시 종료', classification: 'stop-rule', implementedAs: 'stop.stopLoss (+ stopLossMode)', status: 'implemented', note: '사전 예약/라운드 후 판정 두 방식' },
  { no: 26, name: '연속 패배 횟수 제한', classification: 'stop-rule', implementedAs: 'stop.maxLosingStreak', status: 'implemented', note: '' },
  { no: 27, name: '연속 승리 횟수 제한', classification: 'stop-rule', implementedAs: 'stop.maxWinningStreak', status: 'implemented', note: '' },
  { no: 28, name: '회차별 베팅액 변경', classification: 'bet-sizing', implementedAs: 'sequence', status: 'parameter', note: '' },
  { no: 29, name: '사용자 정의 단계별 베팅', classification: 'bet-sizing', implementedAs: 'sequence', status: 'implemented', note: '' },
  { no: 30, name: '복합 베팅 전략', classification: 'composite', implementedAs: 'composite', status: 'implemented', note: '단계 전환 인터페이스' },
];
