import { legal, mdPending, typesOf } from '../../shared/scoring.ts';
import type { CompactRow } from '../../shared/types.ts';
import snapshot from './champions-coverage-data.json' with { type: 'json' };
import { COVERAGE_TYPES, typeEffect, type CoverageType } from './typingCoverage.ts';

export const QUIZ_MULTIPLIERS = [0, 0.25, 0.5, 1, 2, 4] as const;
export type QuizMultiplier = (typeof QUIZ_MULTIPLIERS)[number];

export interface AttackMoveOption {
  id: string;
  name: string;
  type: CoverageType;
  power: number;
}

export interface QuizTargetPokemon {
  id: string;
  name: string;
  row: CompactRow;
}

export interface TypeQuizQuestion {
  attack: CoverageType;
  move: AttackMoveOption | null;
  defense: readonly CoverageType[];
  pokemon: QuizTargetPokemon | null;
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

const TYPE_BY_LOWER = new Map(COVERAGE_TYPES.map((type) => [type.toLowerCase(), type]));
const EXCLUDED_MOVES = new Set([
  'bide',
  'comeuppance',
  'counter',
  'dragonrage',
  'endeavor',
  'finalgambit',
  'fissure',
  'flyingpress',
  'freezedry',
  'guillotine',
  'hiddenpower',
  'horndrill',
  'judgment',
  'magiccoat',
  'metalburst',
  'mimic',
  'mirrorcoat',
  'naturalgift',
  'naturesmadness',
  'naturepower',
  'nightshade',
  'psywave',
  'revelationdance',
  'ruination',
  'seismictoss',
  'sheercold',
  'sonicboom',
  'struggle',
  'superfang',
  'synchronoise',
  'technoblast',
  'terablast',
  'terastarstorm',
  'terrainpulse',
  'thousandarrows',
  'trumpcard',
  'weatherball',
]);

function buildMovesByType(): Record<CoverageType, AttackMoveOption[]> {
  const grouped = Object.fromEntries(COVERAGE_TYPES.map((type) => [type, [] as AttackMoveOption[]])) as Record<
    CoverageType,
    AttackMoveOption[]
  >;
  const rawMoves = snapshot.moves as Record<string, (string | number)[] | undefined>;
  for (const [id, entry] of Object.entries(rawMoves)) {
    if (!entry || EXCLUDED_MOVES.has(id)) continue;
    const [name, typeLabel, power] = entry;
    if (typeof name !== 'string' || typeof typeLabel !== 'string' || typeof power !== 'number' || power <= 0) {
      continue;
    }
    const type = TYPE_BY_LOWER.get(typeLabel.toLowerCase());
    if (!type) continue;
    grouped[type].push({ id, name, type, power });
  }
  return grouped;
}

export const QUIZ_MOVES_BY_TYPE: Record<CoverageType, readonly AttackMoveOption[]> = buildMovesByType();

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

function sameDefense(a: readonly CoverageType[], b: readonly CoverageType[]): boolean {
  if (a.length !== b.length) return false;
  if (a.length === 1) return a[0] === b[0];
  return (a[0] === b[0] && a[1] === b[1]) || (a[0] === b[1] && a[1] === b[0]);
}

function normalizeRowTypes(row: CompactRow): CoverageType[] {
  const resolved: CoverageType[] = [];
  for (const raw of typesOf(row)) {
    const t = TYPE_BY_LOWER.get(raw.trim().toLowerCase());
    if (t && !resolved.includes(t)) resolved.push(t);
  }
  return resolved.slice(0, 2);
}

export function eligibleQuizPokemon(rows: readonly CompactRow[]): CompactRow[] {
  return rows.filter((row) => (legal(row) || mdPending(row)) && normalizeRowTypes(row).length > 0);
}

export interface GenerateQuestionOptions {
  previous?: TypeQuizQuestion | null;
  pool?: readonly CompactRow[];
  rng?: () => number;
}

export function generateQuestion(options: GenerateQuestionOptions = {}): TypeQuizQuestion {
  const { previous = null, pool = [], rng = Math.random } = options;
  const eligible = eligibleQuizPokemon(pool);
  const typeCount = COVERAGE_TYPES.length;

  for (let attempt = 0; attempt < 12; attempt++) {
    const attack = COVERAGE_TYPES[pickIndex(typeCount, rng)];
    const movePool = QUIZ_MOVES_BY_TYPE[attack];
    const move = movePool.length ? movePool[pickIndex(movePool.length, rng)] : null;

    if (eligible.length) {
      const row = eligible[pickIndex(eligible.length, rng)];
      const defense = normalizeRowTypes(row);
      if (previous && previous.attack === attack && previous.pokemon?.id === row.id) continue;
      return {
        attack,
        move,
        defense,
        pokemon: { id: row.id, name: row.n, row },
        answer: typeEffect(attack, defense) as QuizMultiplier,
      };
    }

    const i1 = pickIndex(typeCount, rng);
    const isDual = rng() >= 0.25;
    let defense: CoverageType[];
    if (isDual) {
      let i2 = pickIndex(typeCount - 1, rng);
      if (i2 >= i1) i2 += 1;
      defense = [COVERAGE_TYPES[i1], COVERAGE_TYPES[i2]];
    } else {
      defense = [COVERAGE_TYPES[i1]];
    }
    if (previous && previous.attack === attack && sameDefense(previous.defense, defense)) continue;
    return {
      attack,
      move,
      defense,
      pokemon: null,
      answer: typeEffect(attack, defense) as QuizMultiplier,
    };
  }

  const attack = COVERAGE_TYPES[0];
  const movePool = QUIZ_MOVES_BY_TYPE[attack];
  const move = movePool.length ? movePool[0] : null;
  if (eligible.length) {
    const row = eligible[0];
    const defense = normalizeRowTypes(row);
    return {
      attack,
      move,
      defense,
      pokemon: { id: row.id, name: row.n, row },
      answer: typeEffect(attack, defense) as QuizMultiplier,
    };
  }
  const defense: CoverageType[] = [COVERAGE_TYPES[1], COVERAGE_TYPES[2]];
  return {
    attack,
    move,
    defense,
    pokemon: null,
    answer: typeEffect(attack, defense) as QuizMultiplier,
  };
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
