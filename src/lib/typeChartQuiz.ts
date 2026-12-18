import { COVERAGE_TYPES, typeEffect, type CoverageType } from './typingCoverage.ts';

export const QUIZ_MULTIPLIERS = [0, 0.25, 0.5, 1, 2, 4] as const;
export type QuizMultiplier = (typeof QUIZ_MULTIPLIERS)[number];

export interface TypeQuizQuestion {
  attack: CoverageType;
  defense: readonly [CoverageType, CoverageType];
  answer: QuizMultiplier;
}

export interface SingleTypeSpread {
  type: CoverageType;
  vsAttack: number;
  weak: CoverageType[];
  neutral: CoverageType[];
  resist: CoverageType[];
  immune: CoverageType[];
}

export interface QuizScore {
  correct: number;
  total: number;
  streak: number;
  bestStreak: number;
}

export function formatMultiplier(multiplier: number): string {
  switch (multiplier) {
    case 0:
      return '0×';
    case 0.25:
      return '1/4×';
    case 0.5:
      return '1/2×';
    case 1:
      return '1×';
    case 2:
      return '2×';
    case 4:
      return '4×';
    default:
      return `${multiplier}×`;
  }
}

function pickIndex(length: number, rng: () => number): number {
  const raw = Math.floor(rng() * length);
  return Math.max(0, Math.min(length - 1, raw));
}

function samePair(a: readonly [CoverageType, CoverageType], b: readonly [CoverageType, CoverageType]): boolean {
  return (a[0] === b[0] && a[1] === b[1]) || (a[0] === b[1] && a[1] === b[0]);
}

export function generateQuestion(
  previous?: TypeQuizQuestion | null,
  rng: () => number = Math.random
): TypeQuizQuestion {
  const count = COVERAGE_TYPES.length;
  for (let attempt = 0; attempt < 10; attempt++) {
    const attack = COVERAGE_TYPES[pickIndex(count, rng)];
    const i1 = pickIndex(count, rng);
    let i2 = pickIndex(count - 1, rng);
    if (i2 >= i1) i2 += 1;
    const defense: readonly [CoverageType, CoverageType] = [COVERAGE_TYPES[i1], COVERAGE_TYPES[i2]];
    if (previous && previous.attack === attack && samePair(previous.defense, defense)) continue;
    const answer = typeEffect(attack, defense) as QuizMultiplier;
    return { attack, defense, answer };
  }
  const attack = COVERAGE_TYPES[0];
  const defense: readonly [CoverageType, CoverageType] = [COVERAGE_TYPES[1], COVERAGE_TYPES[2]];
  return { attack, defense, answer: typeEffect(attack, defense) as QuizMultiplier };
}

export function singleTypeSpread(defend: CoverageType, attack?: CoverageType): SingleTypeSpread {
  const weak: CoverageType[] = [];
  const neutral: CoverageType[] = [];
  const resist: CoverageType[] = [];
  const immune: CoverageType[] = [];

  for (const incoming of COVERAGE_TYPES) {
    const mult = typeEffect(incoming, [defend]);
    if (mult === 2) weak.push(incoming);
    else if (mult === 0.5) resist.push(incoming);
    else if (mult === 0) immune.push(incoming);
    else neutral.push(incoming);
  }

  return {
    type: defend,
    vsAttack: attack ? typeEffect(attack, [defend]) : 1,
    weak,
    neutral,
    resist,
    immune,
  };
}

export function emptyScore(): QuizScore {
  return { correct: 0, total: 0, streak: 0, bestStreak: 0 };
}

export function recordQuizAnswer(score: QuizScore, isCorrect: boolean): QuizScore {
  const total = score.total + 1;
  if (isCorrect) {
    const correct = score.correct + 1;
    const streak = score.streak + 1;
    const bestStreak = Math.max(score.bestStreak, streak);
    return { correct, total, streak, bestStreak };
  }
  return {
    correct: score.correct,
    total,
    streak: 0,
    bestStreak: score.bestStreak,
  };
}

function asNonNegInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

export function readQuizScore(raw: string | null): QuizScore {
  if (!raw) return emptyScore();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyScore();
    const record = parsed as Record<string, unknown>;
    const correct = asNonNegInt(record.correct);
    const total = asNonNegInt(record.total);
    const streak = asNonNegInt(record.streak);
    const bestStreak = asNonNegInt(record.bestStreak);
    if (correct === null || total === null || streak === null || bestStreak === null) return emptyScore();
    if (correct > total) return emptyScore();
    return {
      correct,
      total,
      streak,
      bestStreak: Math.max(bestStreak, streak),
    };
  } catch {
    return emptyScore();
  }
}
