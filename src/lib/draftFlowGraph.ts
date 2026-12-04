import type { BuiltInEdge, Node } from '@xyflow/svelte';
import type { CompactRow } from '../../shared/types.ts';

export type DraftFlowCardKind = 'heading' | 'choice' | 'continuation' | 'bridge' | 'history' | 'overflow' | 'branch' | 'candidate';
export type DraftFlowCardTone = 'control' | 'accent' | 'warn' | 'muted';

export interface DraftFlowTarget {
  id: string;
  kind: 'round' | 'choice' | 'shared' | 'history' | 'more';
  path: string[];
  round: number;
  optionId?: string;
  pokemonId?: string;
  candidateId?: string;
  candidateIndex?: number;
}

export type DraftFlowCardData = {
  kind: DraftFlowCardKind;
  title: string;
  kicker: string;
  subtitle?: string;
  badge?: string;
  hint?: string;
  tone: DraftFlowCardTone;
  row?: CompactRow;
  items?: Array<{ order: string; name: string; unavailable?: boolean }>;
  active?: boolean;
  unavailable?: boolean;
  history?: boolean;
  start?: boolean;
  end?: boolean;
  target?: DraftFlowTarget;
  onContinue?: (target: DraftFlowTarget) => void;
  onOpen?: (target: DraftFlowTarget, waitForDoubleClick?: boolean) => void;
};

export type DraftFlowGraphNode = Node<DraftFlowCardData, 'draft'>;
export type DraftFlowGraphEdge = Extract<BuiltInEdge, { type?: 'smoothstep' }>;
