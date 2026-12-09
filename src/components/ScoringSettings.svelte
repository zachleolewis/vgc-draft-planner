<script lang="ts">
  import { legal } from '../../shared/scoring.ts';
  import { SvelteSet } from 'svelte/reactivity';
  import type { ComputedMetrics, DraftWeights, PublicCompetitiveRefresh } from '../../shared/types.ts';
  import { store } from '../lib/state.svelte.ts';
  import { defaultWeights } from '../lib/migrate.ts';
  import { publicProfile } from '../lib/profile.ts';
  import EvidenceControls from './EvidenceControls.svelte';
  import SpriteIcon from './SpriteIcon.svelte';

  const defs: {key:keyof DraftWeights;label:string;help:string}[]=[
    {key:'meta',label:'Popularity',help:'Favor higher tournament presence and ladder placement.'},
    {key:'performance',label:'Tournament results',help:'Favor registered teams with better results. Small samples stay closer to 50.'},
    {key:'role',label:'Catalog utility',help:'Favor the archived catalog’s role estimate.'},
    {key:'absolute',label:'Strength vs points',help:'Left favors cheaper picks. Right ranks on battle evidence without considering cost.'},
  ];
  const defaults=$derived(defaultWeights(store.configMeta));
  const weights=$derived(store.draftState.weights);
  const feed=$derived(store.configMeta?.competitiveRefresh as PublicCompetitiveRefresh|undefined);
  const tournament=$derived(store.evidencePeriod==='archive'?feed?.archiveTournament:feed?.tournament);
  const ladder=$derived(store.publicEvidenceView?.ladder);
  const usesTour=$derived(store.evidenceLens!=='smogon');
  const usesRanked=$derived(store.evidenceLens==='smogon'||store.evidenceLens==='combined');
  const rankedOnly=$derived(publicProfile&&store.evidenceLens==='smogon');
  const canUsePerformance=$derived(!publicProfile||usesTour&&Boolean(tournament));
  const relevant=$derived(defs.filter(d=>!publicProfile||d.key!=='role'));
  const effectiveTotal=$derived(weights.meta+(canUsePerformance?weights.performance:0)+(!publicProfile?weights.role:0));
  const estimatedShare=(key:keyof DraftWeights)=>key==='absolute'?weights.absolute:
    effectiveTotal>0?Math.round(100*weights[key]/effectiveTotal):0;
  function order(m:Map<string,ComputedMetrics>){
    return store.data.flatMap(row=>{
      const score=m.get(row.id)?.balanced;
      return legal(row)&&score!=null&&Number.isFinite(score)?[{row,score}]:[];
    }).sort((a,b)=>b.score-a.score||a.row.n.localeCompare(b.row.n));
  }
  const baseline=$derived(new Map(order(store.scoresForWeights(defaults)).map(({row},i)=>[row.id,i+1])));
  const ranks=$derived(order(store.computed));
  const eligible=$derived(store.data.filter(legal).length);
  const groups=$derived.by(()=>{
    const n=ranks.length;
    const positions=[['Top',[0,1]],['Middle',[.25,.5,.75].map(p=>Math.round((n-1)*p))],['Bottom',[n-2,n-1]]] as const;
    const seen=new SvelteSet<number>();
    return positions.map(([label,idx])=>({label,entries:idx.flatMap(i=>{
      if(i<0||i>=n||seen.has(i))return [];
      seen.add(i);
      const entry=ranks[i], old=baseline.get(entry.row.id);
      return [{...entry,position:i+1,delta:old!=null?old-(i+1):null}];
    })}));
  });
</script>

<div class="rank-workbench">
  <section class="settings-card rank-controls" aria-labelledby="rank-controls-title">
    <header><h2 id="rank-controls-title">Ranking weights</h2>
      <button class="btn small" type="button" onclick={()=>store.setWeights(defaults)}>Reset weights</button></header>
    <EvidenceControls prefix="scoring" />
    {#if publicProfile}
      <ul class="source-status">
        {#if usesTour}<li><b>Tournament:</b> {tournament?tournament.teams+' teams · '+tournament.events+' '+(tournament.events===1?'event':'events')+(tournament.held?' · last good':''):'No verified sample'}</li>{/if}
        {#if usesRanked}<li><b>Ranked:</b> {ladder?Object.keys(ladder.positions).length+' matched · '+(ladder.providerUpdatedAt?'source '+ladder.providerUpdatedAt.slice(0,10):'checked '+ladder.checkedAt.slice(0,10))+(ladder.held?' · last good':''):'No verified ladder snapshot'}</li>{/if}
      </ul>
    {/if}
    {#if ranks[0]}
      <p class="mobile-leader"><b>Live leader:</b> {ranks[0].row.n} · {ranks[0].score.toFixed(1)}</p>
    {/if}
    <div id="weightControls">
      {#each relevant as d (d.key)}
        {@const locked=d.key==='performance'&&!canUsePerformance}
        <div class="slider-row">
          <label for={'weight-'+d.key}><span>{d.label}</span>
            <output id={'weight-'+d.key+'-value'}>{locked?'Not used':estimatedShare(d.key)+'%'}</output>
          </label>
          <input id={'weight-'+d.key} data-weight={d.key} type="range" min="0" max="100" step="1"
            value={weights[d.key]} disabled={locked} aria-describedby={'weight-help-'+d.key}
            aria-valuetext={estimatedShare(d.key)+' percent'+(d.key==='absolute'?' strength': ' of enabled evidence')}
            oninput={e=>store.setWeight(d.key,Number(e.currentTarget.value))} />
          <p class="help" id={'weight-help-'+d.key}>{d.help}{#if d.key==='performance'&&rankedOnly} Ranked publishes no win rate.{:else if d.key==='meta'&&rankedOnly} This is the only ranked signal.{/if}</p>
        </div>
      {/each}
    </div>
    <details class="ranking-math">
      <summary>How the score works</summary>
      <p>Popularity uses relative position within each source. Both averages the two popularity scores when both exist. Tournament results are the only win signal. If one signal is missing, the other carries its weight; no enabled evidence means no score.</p>
      <p>Points efficiency uses prices from this league, scaled to its median price. A high score is not a predicted win rate. Roles are shown elsewhere and are not evidence of match results.</p>
    </details>
  </section>
  <section class="settings-card rank-preview" aria-labelledby="rank-preview-title">
    <h2 id="rank-preview-title">Ranking preview</h2>
    <p class="help">{ranks.length}/{eligible} scored · changes versus defaults · active league prices</p>
    {#if !ranks.length}<p class="help">No Pokémon have a score with this combination. Select another source or reset the weights.</p>{/if}
    {#each groups as group (group.label)}
      {#if group.entries.length}
        <h3>{group.label}</h3>
        <ol aria-label={group.label+' ranking examples'}>
          {#each group.entries as e (e.row.id)}
            <li data-ranking-example={e.row.id} title={store.rankingMetric(e.row).evidenceStatus ?? undefined}>
              <span class="rank-position">#{e.position}</span><SpriteIcon row={e.row} compact lazy />
              <span class="preview-name" title={e.row.n}>{e.row.n}</span>
              <span class="preview-points">{e.row.c}p</span>
              <meter min="0" max="100" value={e.score} aria-label={e.row.n+' score'}></meter>
              <strong>{e.score.toFixed(1)}</strong>
              <span class="preview-change" title="Ranks gained or lost versus default weights">{e.delta==null?'New':e.delta>0?'+'+e.delta:e.delta<0?String(e.delta):'·'}</span>
            </li>
          {/each}
        </ol>
      {/if}
    {/each}
  </section>
</div>

<style>
  .rank-workbench { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,24rem),1fr)); gap:var(--sp-3); align-items:start; }
  .rank-controls,.rank-preview { min-width:0; background:var(--panel); padding:var(--sp-3); border:1px solid var(--line); }
  header { display:flex; justify-content:space-between; align-items:baseline; flex-wrap:wrap; gap:.5rem; }
  h2 { margin:0 0 .55rem; font-size:var(--fs-md); color:var(--sel); }
  h3 { margin:.75rem 0 .25rem; font-size:var(--fs-sm); }
  .source-status { margin:.6rem 0; padding-inline-start:1.15em; color:var(--muted); font-size:var(--fs-sm); }
  .slider-row { margin-block:.8rem; min-width:0; }
  label { display:flex; justify-content:space-between; gap:.4rem; }
  output { color:var(--sel); }
  input { inline-size:100%; margin:.32rem 0; accent-color:var(--accent); }
  .help,.ranking-math p { color:var(--muted); font-size:var(--fs-sm); margin:.15rem 0; }
  .ranking-math summary { cursor:pointer; color:var(--accent2); font-size:var(--fs-sm); }
  ol { padding:0; margin:0; list-style:none; }
  li[data-ranking-example] { --scout-icon-size:1.4rem; display:grid; grid-template-columns:4.6ch 1.4rem minmax(0,1fr) 3.5ch minmax(1rem,10%) 4.5ch 4ch;
    gap:.3rem; align-items:center; padding:.24rem 0; border-bottom:1px solid var(--line); font-size:var(--fs-sm); }
  .preview-name { overflow-wrap:anywhere; }
  .preview-points { color:var(--cost); }
  .preview-change,.rank-position { color:var(--muted); }
  meter { width:100%; height:.62rem; }
  .mobile-leader { display:none; }
  @media (max-width:54rem) { .mobile-leader { display:block; margin:.55rem 0; color:var(--accent2); font-size:var(--fs-sm); } }
  @media (max-width:32rem) {
    li[data-ranking-example] { grid-template-columns:4.6ch 1.4rem minmax(0,1fr) 3.5ch 4.5ch 3.5ch; }
    meter { display:none; }
  }
</style>
