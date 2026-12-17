import { Pokemon } from '@smogon/calc';
import { champions, findNotebookSpecies, type NotebookSet } from './matchNotebookPrep.ts';

const speedNatures = [
  { label: 'Speed-lowering', nature: 'Brave' },
  { label: 'Speed-neutral', nature: 'Serious' },
  { label: 'Speed-raising', nature: 'Timid' },
] as const;

type OrderContext = {
  ownFirst: boolean;
  trickRoom: boolean;
  ownTailwind: boolean;
  opponentTailwind: boolean;
  opponentScarf: boolean;
  ownMega: boolean;
};

function effectiveSpeed(speed: number, scarf: boolean, tailwind: boolean): number {
  return Math.floor(speed * (scarf ? 1.5 : 1) * (tailwind ? 2 : 1));
}

export function possibleOpponentSpeed(own: NotebookSet, opponent: string, context: OrderContext) {
  const target = findNotebookSpecies(opponent);
  if (!target) return null;
  const ownForm = context.ownMega ? Pokemon.getForme(champions, own.species, own.item) : own.species;
  const ownRaw = new Pokemon(champions, ownForm, { nature: own.nature, evs: own.points }).rawStats.spe;
  const ownSpeed = effectiveSpeed(ownRaw, own.item === 'Choice Scarf', context.ownTailwind);
  const opponentAtLeastOwn = context.ownFirst === context.trickRoom;

  const variants = speedNatures.map(({ label, nature }) => {
    const possible = [];
    for (let points = 0; points <= 32; points++) {
      const raw = new Pokemon(champions, target.name, { nature, evs: { spe: points } }).rawStats.spe;
      const effective = effectiveSpeed(raw, context.opponentScarf, context.opponentTailwind);
      // One observed order could have come from a Speed tie.
      if (opponentAtLeastOwn ? effective >= ownSpeed : effective <= ownSpeed) possible.push({ points, raw });
    }
    return { label, first: possible.at(0), last: possible.at(-1) };
  });
  return { ownSpeed, opponent: target.name, variants };
}
