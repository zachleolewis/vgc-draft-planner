import ctcl from './ctcl-md-catalog.json' with { type: 'json' };

export function buildCatalog(observations = []) {
  const { pack, forms, revision } = ctcl;
  const entries = new Map(pack.entries.map((entry) => [entry.formId, entry]));
  const data = forms.map((form) => {
    const fact = observations.find((item) => item.id === form.sd);
    const entry = entries.get(form.id);
    return {
      ...form,
      c: entry?.points ?? null,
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
    config: { leagueRules: { regulation: pack.regulation, pointCap: pack.pointCap, pickCount: pack.pickCount,
      coachCount: pack.coachCount, freeAgentLimit: pack.freeAgentLimit, tradeLimitPerPartner: pack.tradeLimitPerPartner },
      catalogRevision: revision, storageScope: 'ctcl-md' },
  };
}
