<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import { tick,untrack } from 'svelte';
  import {typesOf} from '../../shared/scoring.ts';
  import {store} from '../lib/state.svelte.ts';
  import {knownDestinations,describeDestination,destKey,previewCopy,commitCopy,type Destination,type Receipt} from '../lib/roleFlowCopy.ts';
  import {flowOptions,flowRecommendations,type FlowContext} from '../lib/draftFlow.ts';
  import SpriteIcon from './SpriteIcon.svelte';
  import TypeChip from './TypeChip.svelte';
  interface Props {initialRole:string;initialDest:Destination|null;contextFor:(d:Destination)=>FlowContext;onDestination?:(d:Destination)=>void;onSource?:(role:string)=>void;onCancel:()=>void;onDone:(r:Receipt)=>void;}
  let {initialRole,initialDest,contextFor,onDestination,onSource,onCancel,onDone}:Props=$props();
  const plan=$derived(store.draftState.draftFlow??{branches:[]});
  const chains=$derived(store.draftState.roleChains);
  let role=$state(''), dest=$state<Destination|null>(null),query=$state(''),changing=$state(false);
  let buildPath=$state<string[]>([]),buildOpen=$state(false),buildSearch=$state('');
  const buildRound=$derived(buildPath.length+1);
  const siblings=$derived.by(()=>{
    if(!buildOpen||!changing||buildRound>=store.pickCount)return [];
    const d={path:buildPath,round:buildRound}, ctx=contextFor(d);
    const names=flowOptions(plan,buildPath,buildRound).options.flatMap(o=>o.kind==='pick'?[o.pokemonId]:flowRecommendations(o.filter,ctx).map(v=>v.row.id));
    const species=new Set(buildPath.map(id=>store.dataById.get(id)?.s??id));
    return [...new Set(names)].filter(id=>!species.has(store.dataById.get(id)?.s??id)&&name(id).toLowerCase().includes(buildSearch.trim().toLowerCase()));
  });
  let baseline=$state(''), selected=$state<string[]>([]), status=$state('');
  let titleEl:HTMLHeadingElement;let destinationSearch=$state<HTMLInputElement>();
  const name=(id:string)=>store.dataById.get(id)?.n??id;
  const label=(d:Destination)=>describeDestination(d,name);
  const sourceNames=$derived([...new Set([...(role?[role]:[]),...Object.keys(chains).filter(r=>chains[r]?.length)])].sort((a,b)=>a.localeCompare(b)));
  const options=$derived(knownDestinations(plan,store.pickCount,dest).filter(d=>label(d).toLowerCase().includes(query.trim().toLowerCase())));
  const preview=$derived(dest&&role?previewCopy(plan,dest,role,contextFor(dest)):null);
  const stale=$derived(Boolean(preview&&preview.token!==baseline));
  const chosen=$derived(preview?.candidates.filter(c=>!c.reason&&selected.includes(c.id))??[]);
  function refresh() {
    const p=dest&&role?previewCopy(plan,dest,role,contextFor(dest)):null;
    baseline=p?.token??'';selected=p?.candidates.filter(c=>!c.reason).map(c=>c.id)??[];
  }
  $effect(()=>{
    const seed=initialDest, r=initialRole;
    untrack(()=>{role=r||Object.keys(chains).find(n=>chains[n].length)||'';dest=seed;changing=!seed;query='';buildPath=[];buildSearch='';buildOpen=false;status='';refresh();
      void tick().then(()=>{(seed?titleEl:destinationSearch)?.focus({preventScroll:true});titleEl?.scrollIntoView({block:'nearest'});});});
  });
  function choose(d:Destination){onDestination?.(d);dest=d;changing=false;query='';status='';refresh();void tick().then(()=>titleEl.focus());}
  function advance(p?:string){buildPath=p?[...buildPath,p]:buildPath.slice(0,-1);buildSearch='';void tick().then(()=>document.getElementById('flow-walk-path')?.focus());}
  function setRole(r:string){onSource?.(r);role=r;status='';refresh();}
  function submit(){
    if(!dest||!role||changing)return;
    const result=commitCopy(store.draftState.draftFlow??{branches:[]},dest,role,contextFor(dest),baseline,selected);
    if(!result){status='Nothing added. Review the list.';return;}
    store.setDraftFlowOptions(dest.path,dest.round,result.options);
    onDone(result.receipt);
  }
  const labelOpt=(o:NonNullable<typeof preview>['current']['options'][number])=>o.kind==='pick'?name(o.pokemonId):('Filter: '+(o.filter.role ? roleLabel(o.filter.role) : o.filter.query || 'recommendation'));
</script>
<section class="flow-copy" aria-labelledby="flow-copy-title">
  <div class="copy-head"><span class="kicker">ROUND PRIORITIES</span><h3 id="flow-copy-title" bind:this={titleEl} tabindex="-1">Add from Roles</h3></div>
  {#if changing || !dest}
    <label class="stack">Choose a round and path<input type="search" placeholder="Search by round or Pokémon" bind:this={destinationSearch} bind:value={query} /></label>
    <div class="dest-list" aria-label="Matching destinations" role="group">
      {#each options as d (destKey(d))}<button class="btn small match" type="button" onclick={()=>choose(d)}>{label(d)}</button>
      {:else}<p>No matches. Try a round number or choose on the map.</p>{/each}
    </div>
    <details bind:open={buildOpen}><summary>Build a path pick by pick</summary>
      {#if buildOpen}<div class="walk">
        <strong id="flow-walk-path" tabindex="-1">{buildPath.length?'After '+buildPath.map(name).join(' → '):'Opening round'}</strong>
        <div class="copy-actions"><button type="button" class="btn small" onclick={()=>choose({path:[...buildPath],round:buildRound})}>Use this Round {buildRound} path</button>
        {#if buildPath.length}<button type="button" class="btn small" onclick={()=>advance()}>Back one pick</button>{/if}</div>
        {#if buildRound<store.pickCount}<label class="stack">Continue after a Round {buildRound} choice<input type="search" placeholder="Filter this round’s choices" bind:value={buildSearch} /></label>
          <div class="dest-list">{#each siblings as id (id)}<button type="button" class="btn small match" onclick={()=>advance(id)}>{name(id)}</button>{:else}<span class="hint">{buildSearch?'No matching choices.':'No priorities yet. Select this path to add them.'}</span>{/each}</div>
        {/if}
      </div>{/if}
    </details>
    <p class="hint">Paths without overrides use shared priorities. Select a branch on the map to override it.</p>
  {:else}
    <div class="scope-line"><span><small>Add to</small><strong>{label(dest)}</strong></span><button type="button" class="btn small" onclick={()=>{changing=true;void tick().then(()=>destinationSearch?.focus());}}>Change destination</button></div>
  {/if}
  <label class="stack">Role list
    <select aria-label="Role list" value={role} onchange={e=>setRole(e.currentTarget.value)}>
      {#if !sourceNames.length}<option value="">No saved role lists</option>{/if}
      {#each sourceNames as r (r)}<option value={r}>{roleLabel(r)} ({chains[r]?.length??0})</option>{/each}
    </select>
  </label>
  {#if !sourceNames.length}<p class="hint">Save a Pokémon to a role on the Board, or cancel and add a named pick here.</p>{/if}
  {#if dest && !changing && preview}
    <div class="stays"><strong>Stays first</strong>
      {#if !preview.current.options.length}<span class="hint">No priorities yet.</span>{/if}
      {#each preview.current.options as o,i (o.id)}<div><span class="rank">{dest.round}-{i+1}</span> {labelOpt(o)}</div>{/each}
    </div>
    {#if dest.path.length&&!preview.current.isOverride}<p class="scope-note">Sets priorities for this branch only.</p>
    {:else if !dest.path.length&&dest.round>1}<p class="scope-note">Editing shared Round {dest.round} defaults. Custom branches keep their own order.</p>{/if}
    {#if dest.round>dest.path.length+1}<p class="hint">Availability depends on the prior picks shown.</p>{/if}
    <fieldset><legend>Add next, in role-list order</legend>
      {#each preview.candidates as c (c.id)}
        {@const row=store.dataById.get(c.id)}
        {@const place=chosen.findIndex(v=>v.id===c.id)}
        <label class="candidate" class:blocked={Boolean(c.reason)}>
          <input type="checkbox" aria-label={'Include '+name(c.id)} disabled={Boolean(c.reason)||stale} checked={!c.reason&&selected.includes(c.id)}
            onchange={e=>selected=e.currentTarget.checked?[...selected,c.id]:selected.filter(id=>id!==c.id)} />
          {#if row}<SpriteIcon {row} />{/if}
          <span class="identity"><strong>{name(c.id)}</strong>
            {#if row}<span class="chips">{#each typesOf(row) as type (type)}<TypeChip typeName={type}/>{/each}<small>{row.c??'?'}p</small></span>{/if}
            {#if c.reason}<small>{c.reason}</small>{/if}
          </span>
          {#if place>=0}<span class="rank">{dest.round}-{preview.current.options.length+place+1}</span>{/if}
        </label>
      {:else}<p class="hint">Empty list. Choose another role.</p>{/each}
    </fieldset>
    {#if stale}<p class="scope-note">List, branch, or draft changed. Review again before adding.</p><button type="button" class="btn small" onclick={()=>{refresh();status='Preview refreshed.';}}>Refresh preview</button>{/if}
    <span class="scope-label">{label(dest)}</span>
  {/if}
  <div class="copy-actions">
    {#if dest&&!changing&&preview}<button type="button" class="btn small df-action" disabled={stale||!chosen.length||!preview.valid} onclick={submit}>Add {chosen.length} {chosen.length===1?'choice':'choices'} to Round {dest.round}</button>{/if}
    <button type="button" class="btn small" onclick={onCancel}>Cancel</button>
  </div>
  {#if status}<p role="status">{status}</p>{/if}
</section>
<style>
  .walk{display:grid;gap:6px;padding:6px 0}.flow-copy summary{cursor:pointer}
  .flow-copy,.stack,.dest-list,.identity,.stays,.scope-line>span{display:grid;gap:4px;min-width:0}
  .flow-copy{padding:10px;gap:10px;border:1px solid var(--accent);border-radius:var(--radius);background:var(--panel2);overflow-wrap:anywhere;}
  .flow-copy h3,.flow-copy p{margin:0}.kicker,.scope-label,.rank{color:var(--accent);font:inherit;font-size:.85em}
  .scope-line,.copy-actions,.chips{display:flex;align-items:center;gap:5px;flex-wrap:wrap}.scope-line{justify-content:space-between}
  .dest-list{max-height:12rem;overflow:auto}.match{text-align:left;white-space:normal;min-height:32px}
  input[type=search],select{width:100%;min-width:0;max-width:100%}
  .hint,.identity small,.scope-line small{color:var(--muted)} .scope-note,.stays{padding:5px 7px;border-left:2px solid var(--accent);background:var(--panel)}
  fieldset{border:0;padding:0;min-width:0;margin:0}legend{font-weight:700;margin-bottom:3px}
  .candidate{display:flex;gap:6px;align-items:center;min-width:0;border-top:1px solid var(--line2);min-height:42px;padding:4px 0;cursor:pointer}
  .candidate.blocked{cursor:default}.candidate .identity{flex:1}.rank{white-space:nowrap}.chips{gap:3px}.copy-actions button{white-space:normal;min-height:32px}
</style>
