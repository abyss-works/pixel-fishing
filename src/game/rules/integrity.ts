// 서버 전용 추첨 가중치 조정 계통의 순수 규칙.
// 이 파일에는 구조만 둔다. 임계·구간·배수의 실제 값은 런타임 설정으로 주입하고 저장소에 두지 않는다.
// 상대경로 import에는 .js 확장자를 쓴다 — Node 순수 ESM 서버가 이 체인을 직접 불러온다.

export interface IntegrityConfig {
  /** 연속 입력 위치의 최대 총폭(max-min). 이보다 좁은 창만 판정으로 본다 */
  spanMax: number;
  /** 한 창을 이루는 연속 입력 수 */
  runLength: number;
  /** 같은 연속으로 인정하는 입력 간격 상한(ms) */
  sessionGapMs: number;
  /** 창 판정 한 번의 압력 증가량 */
  pressureStep: number;
  /** 판정 없는 유효 입력 한 번의 압력 감소량 */
  pressureLeak: number;
  /** 중간 구간 진입 압력 */
  midPressure: number;
  /** 높은 구간 진입 압력 */
  highPressure: number;
  /** 중간 구간 배수 */
  midModifier: number;
  /** 높은 구간 배수 */
  highModifier: number;
  /** 존 추적 배치 표본 기간(일). 아래 세 값과 모두 있어야 배치가 켜진다 */
  zoneWindowDays?: number;
  /** 배치 판정에 필요한 최소 perfect 표본 수 */
  zoneMinSamples?: number;
  /** 편차 표준편차 상한. 이보다 좁으면 존 추적 자동화 신호다 */
  zoneStdMax?: number;
  /** 배치 판정 한 번의 압력 증가량 */
  zonePressureStep?: number;
}

/** 완전한 존 추적 배치 설정. 네 값이 모두 유효할 때만 만들어진다 */
export interface ZoneDispersionConfig {
  zoneWindowDays: number;
  zoneMinSamples: number;
  zoneStdMax: number;
  zonePressureStep: number;
}

/** 존 추적 배치가 남기는 판정 근거 수치. 계정을 식별하지 않는다 */
export interface ZoneDispersionSignal {
  n: number;
  std: number;
  mean: number;
  windowDays: number;
  /** 판정에 쓴 표본의 마지막 캐치 시각(ISO). 적용 시점에 관리자 해제가 끼어들었는지 판정한다 */
  lastSampleAt: string;
}

export interface IntegritySample {
  pos: number;
  at: number;
}

export interface IntegrityState {
  pressure: number;
  samples: IntegritySample[];
}

export type IntegrityInput =
  | { kind: 'sample'; pos: number; at: number }
  | { kind: 'catch-break'; at: number }
  | { kind: 'action-break'; at: number }
  | { kind: 'manual-missing-pos'; at: number };

export interface IntegritySignal {
  detector: 'window-a' | 'no-pos';
  runLength: number;
  span: number;
  startedAt: number;
  endedAt: number;
  positions: number[];
}

export interface IntegrityEvaluation {
  stateBefore: IntegrityState;
  state: IntegrityState;
  stateChanged: boolean;
  triggered: boolean;
  signal: IntegritySignal | null;
  pressureBefore: number;
  pressureAfter: number;
  stageBefore: number;
  stageAfter: number;
  modifier: number;
  inputAt: number;
}

export const emptyIntegrityState = (): IntegrityState => ({ pressure: 0, samples: [] });

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** 저장 표에서 읽은 값을 순수 상태로 위생 처리한다. 모르는 값은 빈 상태로 둔다 */
export function sanitizeIntegrityState(raw: unknown): IntegrityState {
  if (typeof raw !== 'object' || raw === null) return emptyIntegrityState();
  const value = raw as { pressure?: unknown; samples?: unknown };
  const pressure = finite(value.pressure) && value.pressure > 0 ? value.pressure : 0;
  const samples = Array.isArray(value.samples)
    ? value.samples.flatMap(sample => {
      if (typeof sample !== 'object' || sample === null) return [];
      const s = sample as { pos?: unknown; at?: unknown };
      return finite(s.pos) && finite(s.at) ? [{ pos: s.pos, at: s.at }] : [];
    })
    : [];
  return { pressure, samples };
}

/** JSON 문자열 또는 객체로 주입된 설정을 검증한다. 하나라도 어긋나면 계통을 비활성화하는 null이다 */
export function parseIntegrityConfig(raw: unknown): IntegrityConfig | null {
  if (raw === undefined || raw === null || raw === '') return null;
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch { return null; }
  }
  if (typeof value !== 'object' || value === null) return null;
  const c = value as Record<keyof IntegrityConfig, unknown>;
  if (!finite(c.spanMax) || c.spanMax <= 0) return null;
  if (!Number.isInteger(c.runLength) || (c.runLength as number) < 2 || (c.runLength as number) > 64) return null;
  if (!finite(c.sessionGapMs) || c.sessionGapMs <= 0) return null;
  if (!finite(c.pressureStep) || c.pressureStep <= 0) return null;
  if (!finite(c.pressureLeak) || c.pressureLeak <= 0) return null;
  if (!finite(c.midPressure) || c.midPressure <= 0) return null;
  if (!finite(c.highPressure) || c.highPressure <= c.midPressure) return null;
  if (!finite(c.midModifier) || c.midModifier <= 0 || c.midModifier > 1) return null;
  if (!finite(c.highModifier) || c.highModifier <= 0 || c.highModifier > c.midModifier) return null;
  const config: IntegrityConfig = {
    spanMax: c.spanMax,
    runLength: c.runLength as number,
    sessionGapMs: c.sessionGapMs,
    pressureStep: c.pressureStep,
    pressureLeak: c.pressureLeak,
    midPressure: c.midPressure,
    highPressure: c.highPressure,
    midModifier: c.midModifier,
    highModifier: c.highModifier,
  };
  // 존 추적 배치는 네 값이 모두 유효할 때만 켠다. 하나라도 빠지거나 잘못되면 기존 계통만 유지한다
  const zone = [c.zoneWindowDays, c.zoneMinSamples, c.zoneStdMax, c.zonePressureStep];
  if (zone.every(v => v === undefined)) return config;
  if (!Number.isInteger(c.zoneWindowDays) || (c.zoneWindowDays as number) <= 0) return config;
  if (!Number.isInteger(c.zoneMinSamples) || (c.zoneMinSamples as number) < 5) return config;
  if (!finite(c.zoneStdMax) || c.zoneStdMax <= 0) return config;
  if (!finite(c.zonePressureStep) || c.zonePressureStep <= 0) return config;
  return {
    ...config,
    zoneWindowDays: c.zoneWindowDays as number,
    zoneMinSamples: c.zoneMinSamples as number,
    zoneStdMax: c.zoneStdMax,
    zonePressureStep: c.zonePressureStep,
  };
}

/** 배치 설정이 완전할 때만 묶어서 돌려준다. 하나라도 없으면 배치를 끈다 */
export function zoneDispersionConfigOf(config: IntegrityConfig): ZoneDispersionConfig | null {
  const { zoneWindowDays, zoneMinSamples, zoneStdMax, zonePressureStep } = config;
  if (zoneWindowDays === undefined || zoneMinSamples === undefined || zoneStdMax === undefined || zonePressureStep === undefined) {
    return null;
  }
  return { zoneWindowDays, zoneMinSamples, zoneStdMax, zonePressureStep };
}

export function integrityStageOf(pressure: number, config: IntegrityConfig): number {
  if (pressure >= config.highPressure) return 2;
  if (pressure >= config.midPressure) return 1;
  return 0;
}

/** 구간을 최종 확률 배수로 매핑한다. 낮은 구간은 항상 중립이다 */
export function integrityModifierOfStage(stage: number, config: IntegrityConfig): number {
  if (stage === 2) return config.highModifier;
  if (stage === 1) return config.midModifier;
  return 1;
}

/** 압력을 최종 확률 배수로 매핑한다. 낮은 구간은 항상 중립이다 */
export function calculateIntegrityModifier(pressure: number, config: IntegrityConfig): number {
  return integrityModifierOfStage(integrityStageOf(pressure, config), config);
}


/** 같은 확정 단위에서 연속 평가된 입력들을 상태 저장용 하나의 평가로 묶는다. 이력은 묶지 않고 개별 평가로 남긴다 */
export function aggregateIntegrityEvaluations(evaluations: readonly IntegrityEvaluation[]): IntegrityEvaluation | null {
  const first = evaluations[0];
  const last = evaluations.at(-1);
  if (!first || !last) return null;
  return {
    stateBefore: first.stateBefore,
    state: last.state,
    stateChanged: evaluations.some(e => e.stateChanged),
    triggered: evaluations.some(e => e.triggered),
    signal: evaluations.find(e => e.signal)?.signal ?? null,
    pressureBefore: first.pressureBefore,
    pressureAfter: last.pressureAfter,
    stageBefore: first.stageBefore,
    stageAfter: last.stageAfter,
    modifier: last.modifier,
    inputAt: last.inputAt,
  };
}

const sameSamples = (a: readonly IntegritySample[], b: readonly IntegritySample[]): boolean =>
  a.length === b.length && a.every((s, i) => s.pos === b[i].pos && s.at === b[i].at);

/**
 * 입력 하나를 압력 버킷에 반영한다.
 * sample은 위치를 가진 유효 수동 입력이다. catch-break는 auto 캐치·선수권 캐치,
 * action-break는 캐치가 아닌 조작이다. 둘 다 연속을 끊지만 누수는 catch-break만 준다.
 * manual-missing-pos는 위치 없는 정규 수동 캐치로, 연속을 끊고 누수 없이 압력을 올린다.
 */
export function processIntegrityInput(
  current: IntegrityState,
  input: IntegrityInput,
  config: IntegrityConfig,
): IntegrityEvaluation {
  const before = sanitizeIntegrityState(current);
  const pressureBefore = before.pressure;
  const stageBefore = integrityStageOf(pressureBefore, config);

  if (input.kind === 'manual-missing-pos') {
    const pressureAfter = pressureBefore + config.pressureStep;
    const stageAfter = integrityStageOf(pressureAfter, config);
    return {
      stateBefore: before,
      state: { pressure: pressureAfter, samples: [] },
      stateChanged: pressureAfter !== pressureBefore || before.samples.length > 0,
      triggered: true,
      signal: {
        detector: 'no-pos',
        runLength: 1,
        span: 0,
        startedAt: input.at,
        endedAt: input.at,
        positions: [],
      },
      pressureBefore,
      pressureAfter,
      stageBefore,
      stageAfter,
      modifier: calculateIntegrityModifier(pressureAfter, config),
      inputAt: input.at,
    };
  }

  if (input.kind !== 'sample') {
    const pressureAfter = input.kind === 'catch-break'
      ? Math.max(0, pressureBefore - config.pressureLeak)
      : pressureBefore;
    const stageAfter = integrityStageOf(pressureAfter, config);
    const state: IntegrityState = { pressure: pressureAfter, samples: [] };
    return {
      stateBefore: before,
      state,
      stateChanged: pressureAfter !== pressureBefore || before.samples.length > 0,
      triggered: false,
      signal: null,
      pressureBefore,
      pressureAfter,
      stageBefore,
      stageAfter,
      modifier: calculateIntegrityModifier(pressureAfter, config),
      inputAt: input.at,
    };
  }

  const prev = before.samples.at(-1);
  const gap = prev ? input.at - prev.at : 0;
  const continuous = prev !== undefined && gap >= 0 && gap <= config.sessionGapMs;
  const nextSamples = [...(continuous ? before.samples : []), { pos: input.pos, at: input.at }]
    .slice(-config.runLength);

  let triggered = false;
  let signal: IntegritySignal | null = null;
  if (nextSamples.length >= config.runLength) {
    const window = nextSamples.slice(-config.runLength);
    const positions = window.map(s => s.pos);
    const span = Math.max(...positions) - Math.min(...positions);
    if (span > 0 && span <= config.spanMax) {
      triggered = true;
      signal = {
        detector: 'window-a',
        runLength: config.runLength,
        span,
        startedAt: window[0].at,
        endedAt: window.at(-1)!.at,
        positions,
      };
    }
  }

  const pressureAfter = triggered
    ? pressureBefore + config.pressureStep
    : Math.max(0, pressureBefore - config.pressureLeak);
  const stageAfter = integrityStageOf(pressureAfter, config);
  const state: IntegrityState = { pressure: pressureAfter, samples: nextSamples };
  return {
    stateBefore: before,
    state,
    stateChanged: pressureAfter !== pressureBefore || !sameSamples(nextSamples, before.samples),
    triggered,
    signal,
    pressureBefore,
    pressureAfter,
    stageBefore,
    stageAfter,
    modifier: calculateIntegrityModifier(pressureAfter, config),
    inputAt: input.at,
  };
}
