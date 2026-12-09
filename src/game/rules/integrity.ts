// 상대경로 import에는 .js 확장자를 쓴다 — Node 순수 ESM 서버가 이 체인을 직접 불러온다.

export interface IntegrityConfig {
  spanMax: number;
  runLength: number;
  sessionGapMs: number;
  pressureStep: number;
  pressureLeak: number;
  midPressure: number;
  highPressure: number;
  midModifier: number;
  highModifier: number;
  zoneWindowDays?: number;
  zoneMinSamples?: number;
  zoneStdMax?: number;
  zonePressureStep?: number;
}

export interface ZoneDispersionConfig {
  zoneWindowDays: number;
  zoneMinSamples: number;
  zoneStdMax: number;
  zonePressureStep: number;
}

export interface ZoneDispersionSignal {
  n: number;
  std: number;
  mean: number;
  windowDays: number;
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

export function integrityModifierOfStage(stage: number, config: IntegrityConfig): number {
  if (stage === 2) return config.highModifier;
  if (stage === 1) return config.midModifier;
  return 1;
}

export function calculateIntegrityModifier(pressure: number, config: IntegrityConfig): number {
  return integrityModifierOfStage(integrityStageOf(pressure, config), config);
}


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
