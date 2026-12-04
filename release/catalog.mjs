// Illustrative league rules and prices are authored for this practice board.
export const practicePool = [
  ['Garchomp', 5, ['Dragon', 'Ground']],
  ['Pelipper', 4, ['Water', 'Flying']],
  ['Gengar', 5, ['Ghost', 'Poison']],
  ['Dragonite', 5, ['Dragon', 'Flying']],
  ['Arcanine', 4, ['Fire']],
  ['Gyarados', 4, ['Water', 'Flying']],
  ['Raichu', 3, ['Electric']],
  ['Scizor', 4, ['Bug', 'Steel']],
  ['Clefable', 3, ['Fairy']],
  ['Gardevoir', 3, ['Psychic', 'Fairy']],
  ['Quagsire', 2, ['Water', 'Ground']],
  ['Umbreon', 2, ['Dark']],
];

export function buildCatalog(observations = []) {
  const data = practicePool.map(([name, price, types]) => {
    const sd = name.toLowerCase();
    const fact = observations.find((item) => item.id === sd);
    return {
      id: name,
      n: name,
      s: name,
      sd,
      sds: [sd],
      l: 1,
      la: 1,
      c: price,
      types,
      cf: 'Unknown',
      roles: '',
      p: null,
      m: null,
      u: null,
      w: null,
      ws: null,
      rp: null,
      ec: null,
      ciw: null,
      r: null,
      sb: '',
      pb: '',
      wsb: '',
      sg: '',
      pu: false,
      patch: null,
      note: fact ? 'Doubles ranked, ' + fact.date + ': ' + fact.move + ' (' + fact.pct + '%).' : null,
      mv: fact ? [{ name: fact.move, pct: fact.pct }] : [],
    };
  });
  return {
    data,
    generated: observations[0]?.date ?? null,
    wikiDex: { pokemon: {}, moves: {}, abilities: {}, items: {} },
    config: { leagueRules: { regulation: 'Practice', pointCap: 20, pickCount: 4, coachCount: 2 } },
  };
}
