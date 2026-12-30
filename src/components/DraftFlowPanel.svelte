<script lang="ts">
  import { roleLabel } from '../lib/roleLabel.ts';
  import { onDestroy, tick } from 'svelte';
  import { typesOf } from '../../shared/scoring.ts';
  import { roleGroup } from '../lib/rolePreview.ts';
  import { store } from '../lib/state.svelte.ts';
  import { flowAvailability, flowAvailabilityFor, flowPathFacts, flowLiveContext, flowOptions, flowRecommendations, makeFlowOption } from '../lib/draftFlow.ts';
  import { draftFlowGraph, startsFlowPath, sameFlowPath } from '../lib/draftFlowLayout.ts';
  import type { DraftFlowTarget } from '../lib/draftFlowGraph.ts';
  import type { CompactRow, DraftFlowFilter, DraftFlowOption } from '../../shared/types.ts';
  import RoleFlowCopy from './RoleFlowCopy.svelte';
  import {mayUndo,describeDestination,type Receipt,type Destination} from '../lib/roleFlowCopy.ts';
  import DraftFlowCanvas from './DraftFlowCanvas.svelte';
  import PokemonSearch from './PokemonSearch.svelte';
  import SpriteIcon from './SpriteIcon.svelte';
  import TypeChip from './TypeChip.svelte';
  import '../styles/draft-flow.css';

  import { draftClaim, rosterClaim } from '../lib/draftOwnership.ts';

  type View = 'plan' | 'rehearsal' | 'live';
  const step = 4;
  const mon = (id: string) => store.dataById.get(id);
  const title = (id: string) => mon(id)?.n ?? id;
  const pathTitle = (path: readonly string[]) => path.map(title).join(' → ');
  const label = (o: DraftFlowOption) => o.kind === 'pick' ? title(o.pokemonId) : (o.filter.role ? roleLabel(o.filter.role) : 'Filtered recommendation');
  const modeLive = $derived(store.draftState.mode === 'live');
  const live = $derived(flowLiveContext(store.draftState, store.formOwnership));
  const plan = $derived(store.draftState.draftFlow ?? {branches: []});
  const cap = $derived(Math.max(1, store.pickCount));
  const roles = $derived(store.defaultRoles);
  const groups = $derived([...new Set(roles.map(roleGroup))]);
  const goals = $derived(Object.keys(store.draftState.roleNeeds).filter(role=>store.draftState.roleNeeds[role]));
  const catalog = $derived(store.data.filter(r=>typeof r.c==='number' && Number.isFinite(r.c)).sort((a,b)=>a.n.localeCompare(b.n)));

  let chosenView = $state<View>('plan');
  let base = $state<string[]>([]);
  let copiedTaken = $state<string[]>([]);
  let copiedSpecies = $state<string[]>([]);
  let tried = $state<string[]>([]);
  let claims = $state<string[]>([]);
  let preview = $state<{path: string[]; round: number} | null>(null);
  let selection = $state<DraftFlowTarget | null>(null);
  let limit = $state(step);
  let density = $state<'compact'|'full'>('compact');
  let candidateLimit = $state(8);
  let showTaken = $state(true);
  let detailsOpen = $state(false);
  let scope = $state<'path'|'shared'>('path');
  let notice = $state('');
  let namedOpen = $state(false);
  let opponentOpen = $state(false);
  let filterEdit = $state<string | null | false>(false);
  let copySession=$state<{key:number;role:string;dest:Destination|null}|null>(null);
  let copyKey=0;
  let copySource='';
  let priorSelection:DraftFlowTarget|null=null;
  let priorScope:'path'|'shared'='path';
  let receipt=$state<Receipt|null>(null);
  let addRolesButton=$state<HTMLButtonElement>();
  let undoCopyButton=$state<HTMLButtonElement>();
  let filterRole = $state('');
  let filterCap = $state<number | undefined>(undefined);
  let filterQuery = $state('');
  let filterShort = $state(false);
  let details: HTMLElement;
  let roundHeading: HTMLHeadingElement;
  let canvas: HTMLElement;
  let filterForm = $state<HTMLFormElement>();
  const view = $derived(chosenView==='live'&&!modeLive?'plan':chosenView);
  const actual = $derived(view==='live'?live.path:view==='rehearsal'?tried:[]);
  const takenIds = $derived(view==='live'?live.takenIds:view==='rehearsal'?[...copiedTaken,...claims]:[]);
  const takenSpecies = $derived(view==='live'?live.takenSpecies:view==='rehearsal'?copiedSpecies:[]);
  const path = $derived(preview?.path ?? actual);
  const activeRound = $derived(preview?.round ?? actual.length + 1);
  const round = $derived(Math.min(activeRound,cap));
  const selectedRound = $derived(selection?.round ?? round);
  const selectedPath = $derived(selection?.path ?? path);
  const editPath = $derived(scope==='shared'?[]:selectedPath);
  const current = $derived(flowOptions(plan,editPath,selectedRound));
  const committed=$derived(modeLive?store.draftState.picks.filter(p=>p.coachId===store.userCoach?.id):[]);
  const remaining = $derived(store.pointCap-flowPathFacts(actual,store.dataById,committed).reduce((a,p)=>a+p.cost,0));
  const exceptions = $derived.by(()=>{
    const groupsByPath = Object.create(null) as Record<string, {path: string[]; rounds: Set<number>}>;
    for (const b of plan.branches) {
      if(!b.path.length||b.round<round+2||!(startsFlowPath(b.path,path)||startsFlowPath(path,b.path))) continue;
      const key=JSON.stringify(b.path), entry=groupsByPath[key]??{path:b.path,rounds:new Set<number>()};
      entry.rounds.add(b.round);groupsByPath[key]=entry;
    }
    return Object.values(groupsByPath).sort((a,b)=>Math.min(...a.rounds)-Math.min(...b.rounds)||pathTitle(a.path).localeCompare(pathTitle(b.path)));
  });

  function context(p: readonly string[]) {
    return {rows:store.data,path:p,takenIds,takenSpecies,committed,formOwnership:store.formOwnership,pointCap:store.pointCap,pickCount:cap,
      roleChains:store.draftState.roleChains,watchlist:store.draftState.watchlist,goals,wikiDex:store.wikiDex};
  }
  function why(id: string,p: readonly string[]) {return flowAvailability(id,context(p)).reason;}
  function suggestions(o: Extract<DraftFlowOption,{kind:'filter'}>, p: readonly string[], options: readonly DraftFlowOption[]) {
    const named=new Set(options.flatMap(item=>item.kind==='pick'?[mon(item.pokemonId)?.s ?? item.pokemonId]:[]));
    return flowRecommendations(o.filter,context(p)).filter(r=>!named.has(r.row.s));
  }
  const graph = $derived.by(()=>{
    const byPath = Object.create(null) as Record<string, ReturnType<typeof flowAvailabilityFor>>;
    return draftFlowGraph({
      plan,path,round,cap,complete:activeRound>cap,remaining,showTaken,isPreview:Boolean(preview),pathLabel:view==='live'?'Live':'Rehearsal',
      exceptions:exceptions.length,limit,step,expanded:density==='full',target:selection,getRow:mon,name:label,matches:suggestions,open:activateNode, continueFrom:view==='live'||copySession?undefined:continueFrom,
      why:(id,p)=>{
        const key=JSON.stringify(p);
        let check=byPath[key];
        if(!check){check=flowAvailabilityFor(context(p));byPath[key]=check;}
        return check(id).reason;
      },
    });
  });
  const origin = $derived(current.sourcePath===null?'No priorities this round':
    !current.sourcePath.length?'Shared defaults':current.isOverride?'Path priorities':'Inherited after '+pathTitle(current.sourcePath));
  const listCtx = $derived(flowAvailabilityFor(context(selectedPath)));
  const canSim = $derived(view==='rehearsal' && startsFlowPath(selectedPath,base) && selectedPath.length+1===selectedRound);
  const canPreview = $derived(selectedRound<cap && selectedRound===selectedPath.length+1);

  function startCopy(role:string,dest:Destination|null){
    if(!copySession){priorSelection=selection;priorScope=scope;}
    copySource=role;
    namedOpen=false;filterEdit=false;detailsOpen=true;receipt=null;notice='';
    copySession={key:++copyKey,role,dest};
  }
  function markDestination(d:Destination){const target=graph.nodes.find(n=>{const t=n.data.target;return t&&t.round===d.round&&sameFlowPath(t.path,d.path)&&(t.kind==='round'||t.kind==='shared');})?.data.target;
    selection=target??{id:'preview-copy',kind:d.path.length?'round':'shared',path:[...d.path],round:d.round};
    scope=d.path.length?'path':'shared';}
  function copyContext(d:Destination){
    let prefix=true;const unpictured=committed.filter((p,i)=>{prefix=prefix&&d.path[i]===p.pokemonId;return !prefix;});
    const ctx=context(d.path);
    return {...ctx,takenIds:[...new Set([...ctx.takenIds,...live.takenIds,...unpictured.map(p=>p.pokemonId)])],
      takenSpecies:[...new Set([...ctx.takenSpecies,...live.takenSpecies])],
      ownUnpictured:unpictured.map(p=>rosterClaim(p.pokemonId,p.species,store.formOwnership))};
  }
  function cancelCopy(){copySession=null;selection=priorSelection;scope=priorScope;notice='Canceled. Plan unchanged.';
    void tick().then(()=>addRolesButton?.focus());}
  function added(r:Receipt){copySession=null;selection={id:'copied',kind:r.path.length?'round':'shared',path:[...r.path],round:r.round};
    scope=r.path.length?'path':'shared';detailsOpen=true;receipt=r;
    preview={path:[...r.path],round:r.round};
    notice='Added '+r.count+' '+(r.count===1?'choice':'choices')+' to '+describeDestination(r,title)+'. No live pick recorded.';
    void tick().then(()=>undoCopyButton?.focus());}
  function undoCopy(){const r=receipt;if(!r)return;
    if(!mayUndo(plan,r)){notice='Branch changed. Later edits kept.';receipt=null;return;}
    if(r.before===null)store.clearDraftFlowOverride(r.path,r.round);else store.setDraftFlowOptions(r.path,r.round,r.before);
    receipt=null;notice='Add undone. '+(r.before===null?'Shared priorities restored.':'Previous priorities restored.');
    void tick().then(()=>addRolesButton?.focus());}
  const narrow = ()=>window.matchMedia('(max-width: 760px)').matches;
  function resetView() {copySession=null;receipt=null;preview=null;selection=null;scope='path';limit=step;candidateLimit=8;filterEdit=false;namedOpen=false;opponentOpen=false;}
  function changeView(next: View) {
    clearNodeClick();
    if(next===view)return;
    if(next==='rehearsal'){
      base=modeLive?[...live.path]:[];
      tried=[...base];copiedTaken=modeLive?[...live.takenIds]:[];copiedSpecies=modeLive?[...live.takenSpecies]:[];claims=[];
    }
    chosenView=next;resetView();
    notice=next==='rehearsal'?'Live picks unchanged.':'';
  }
  let pendingNodeClick: ReturnType<typeof setTimeout> | undefined;
  function clearNodeClick() { clearTimeout(pendingNodeClick); pendingNodeClick = undefined; }
  onDestroy(clearNodeClick);

  function activateNode(node: DraftFlowTarget, waitForDoubleClick = false) {
    clearNodeClick();
    if (!waitForDoubleClick) { void openNode(node); return; }
    // Selecting can re-render the canvas. Let the native double-click finish before moving it.
    pendingNodeClick = setTimeout(() => { pendingNodeClick=undefined; void openNode(node); }, 500);
  }
  async function openNode(node: DraftFlowTarget) {
    if(node.kind==='more'){limit+=step;return;}
    if(copySession){const d={round:node.round,path:node.kind==='shared'?[]:[...node.path]};markDestination(d);startCopy(copySource,d);return;}
    receipt=null;
    selection={...node,path:[...node.path]};scope=node.kind==='shared'?'shared':'path';
    filterEdit=false;candidateLimit=Math.max(8,(node.candidateIndex??0)+1);detailsOpen=true;
    const promptAdd=node.id==='empty'&&view!=='live'&&activeRound<=cap;
    namedOpen=promptAdd;
    if(narrow()||node.candidateId){
      await tick();
      if(narrow()){
        if(!promptAdd)details?.focus({preventScroll:true});
        details?.scrollIntoView({block:'nearest'});
      }
      if(node.candidateId) {
        const candidate=details?.querySelector<HTMLElement>('.df-result-focus');
        candidate?.scrollIntoView({block:'nearest'});
      }
    }
  }
  async function continueFrom(node: DraftFlowTarget) {
    clearNodeClick();
    const id = node.pokemonId;
    if (!id || copySession || view === 'live' || node.round >= cap || node.path.length + 1 !== node.round || node.path.includes(id)) return;
    detailsOpen = true;
    namedOpen = false;
    await openPath([...node.path, id], node.round + 1, false);
    await tick();
    roundHeading?.focus({ preventScroll: true });
    if (narrow()) roundHeading?.scrollIntoView({ block: 'nearest' });
  }
  async function openPath(p: readonly string[], n=Math.min(cap,p.length+1), revealMap=true) {
    copySession=null;receipt=null;preview={path:[...p],round:n};selection=null;scope='path';limit=step;candidateLimit=8;filterEdit=false;
    notice='Previewing '+pathTitle(p)+'. Your roster is unchanged.';
    if(revealMap&&narrow()){await tick();canvas?.scrollIntoView({block:'nearest'});}
  }
  function changeRound(n: number){
    receipt=null;
    if(!Number.isInteger(n)||n<1||n>cap)return;
    selection={id:selection?.id??'empty',kind:selection?.kind==='shared'?'shared':'round',path:[...selectedPath],round:n};
    candidateLimit=8;filterEdit=false;
  }
  function toggleNamed() {
    namedOpen=!namedOpen;
    if(namedOpen)filterEdit=false;
  }
  const savedIds=$derived(new Set(current.options.flatMap(o=>o.kind==='pick'?[o.pokemonId]:[])));
  function namedStatus(row: CompactRow) {
    if(row.c==null||!Number.isFinite(row.c))return {label:'No draft price',disabled:true};
    if(savedIds.has(row.id))return {label:'Already a priority',disabled:true};
    const reason=listCtx(row.id).reason;
    return reason?{label:reason}:{};
  }
  const claimOf = (row: CompactRow) => draftClaim(row.id, row.s, store.formOwnership);
  const sameClaim = (id: string, row: CompactRow) => id === row.id || (mon(id) ? claimOf(mon(id)!) === claimOf(row) : false);
  function claimStatus(row: CompactRow) {
    if(tried.some(id=>sameClaim(id,row)))return {label:'On your rehearsal roster',disabled:true};
    if(copiedSpecies.includes(claimOf(row))||[...copiedTaken,...claims].some(id=>sameClaim(id,row)))return {label:'Already marked taken',disabled:true};
    return {};
  }
  function markTaken(id: string){
    const row=mon(id);if(!row)return;
    if(claimStatus(row).disabled){notice=claimStatus(row).label ?? '';return;}
    claims=[...claims,id];notice=row.n+' marked taken. Path unchanged.';
  }
  function simulate(id: string){
    if(!canSim)return;
    const next=[...selectedPath,id], checked=[...base];
    for(const pick of next.slice(base.length)){
      const error=why(pick,checked);
      if(error){notice=title(pick)+' cannot be picked: '+error;return;}
      checked.push(pick);
    }
    tried=next;resetView();notice='Simulated picking '+title(id)+'. Live picks unchanged.';
  }
  function undo(){
    if(tried.length<=base.length)return;
    tried=tried.slice(0,-1);resetView();notice='Last simulated pick undone.';
  }
  function save(options: DraftFlowOption[]){void store.setDraftFlowOptions([...editPath],selectedRound,options);}
  async function move(i:number,d:number){
    const to=i+d, rows=[...current.options];if(to<0||to>=rows.length)return;
    const item=rows[i];[rows[i],rows[to]]=[rows[to],rows[i]];save(rows);
    notice=label(item)+' moved to priority '+(to+1)+'.';await tick();
    const up=details?.querySelector<HTMLButtonElement>('[data-df-move="'+item.id+'-up"]:not(:disabled)');
    const down=details?.querySelector<HTMLButtonElement>('[data-df-move="'+item.id+'-down"]:not(:disabled)');
    (up??down)?.focus();
  }
  function addNamed(id:string,index=current.options.length){
    const candidate=mon(id);if(!candidate){notice='Choose a Pokémon first.';return;}
    if(current.options.some(o=>o.kind==='pick'&&o.pokemonId===id)){notice=candidate.n+' is already in this priority list.';return;}
    const rows=[...current.options];rows.splice(index,0,makeFlowOption({kind:'pick',pokemonId:id}));save(rows);
    notice=candidate.n+' is priority '+selectedRound+'-'+(index+1)+'.';
  }
  function editFilter(o?: Extract<DraftFlowOption,{kind:'filter'}>){
    namedOpen=false;
    filterEdit=o?.id??null;filterRole=o?.filter.role??'';filterCap=o?.filter.maxCost??undefined;
    filterQuery=o?.filter.query??'';filterShort=o?.filter.shortlistOnly??false;
    void tick().then(()=>filterForm?.querySelector('select')?.focus());
  }
  function applyFilter(){
    if(filterShort&&!filterRole){notice='Choose a role first.';return;}
    if(!filterRole&&!filterQuery.trim()&&filterCap==null){notice='Add a role, query, or point cap.';return;}
    const filter:DraftFlowFilter={role:filterRole||undefined,maxCost:filterCap,shortlistOnly:filterShort,query:filterQuery.trim()||undefined};
    const rows=typeof filterEdit==='string'?current.options.map(o=>o.id===filterEdit?{id:o.id,kind:'filter' as const,filter}:o):
      [...current.options,makeFlowOption({kind:'filter',filter})];save(rows);filterEdit=false;
    notice='Filter saved for this path.';
  }
</script>

<section class="draft-flow" aria-label="Draft Flow">
  <div class="df-toolbar">
    <div class="df-mode" aria-label="Draft Flow mode" role="group">
      <button class="btn small" type="button" aria-pressed={view==='plan'} onclick={()=>changeView('plan')}>Plan</button>
      <button class="btn small" type="button" aria-pressed={view==='rehearsal'} onclick={()=>changeView('rehearsal')}>Rehearse</button>
      {#if modeLive}<button class="btn small" type="button" aria-pressed={view==='live'} onclick={()=>changeView('live')}>Live board</button>{/if}
    </div>
    <div class="df-budget" aria-label="Planning budget"><strong>{remaining}p</strong> remaining · <strong>{actual.length}/{cap}</strong> picks
    </div>
  </div>
  <p class="df-instructions">{view==='plan'?'Rank picks by round. Open a pick to branch.':view==='rehearsal'?'Rehearse without changing live picks.':'Record picks in Live.'}</p>
  {#if view!=='plan'}
    <div class="df-rehearsal">
      <div class="df-trail"><strong>{view==='live'?'Official path':'Rehearsed path'}</strong><span>{actual.length?pathTitle(actual):'No picks yet'}</span>
        {#if view==='rehearsal'&&tried.length>base.length}<button class="btn small" type="button" onclick={undo}>Undo rehearsal pick</button>{/if}
      </div>
      {#if view==='rehearsal'}
        <div class="df-op-entry">
          <button class="btn small" type="button" aria-expanded={opponentOpen} onclick={()=>opponentOpen=!opponentOpen}>Opponent takes</button>
          {#if opponentOpen}
            <PokemonSearch rows={catalog} label="Find an opponent's pick" resultsLabel="Matching claims" compact status={claimStatus} onpick={markTaken} />
          {/if}
        </div>
      {/if}
    </div>
    {#if view==='rehearsal'&&claims.length}
      <div class="df-taken"><span>Simulated claims</span>{#each claims as id (id)}<button class="btn small" type="button" onclick={()=>{claims=claims.filter(i=>i!==id);notice=title(id)+' restored.';}}>Restore {title(id)}</button>{/each}</div>
    {/if}
  {/if}
  <div class="df-workspace">
    <section class="df-map" aria-label="Decision map" bind:this={canvas}>
      <div class="df-map-head">
        <div><strong>Decision map</strong><span class="df-gesture">Drag to pan · Double-click to branch</span></div>
        <div class="df-map-actions">
          {#if preview}<button type="button" class="btn small" onclick={()=>{resetView();notice='Returned to the main path.';}}>Exit path preview</button>{/if}
          <label><input type="checkbox" bind:checked={showTaken} /> Show taken</label>
          <div class="df-density" role="group" aria-label="Map detail">
            <button type="button" class="btn small" aria-pressed={density==='compact'} onclick={()=>density='compact'} title="Summarize conditional and later rounds">Compact</button>
            <button type="button" class="btn small" aria-pressed={density==='full'} onclick={()=>density='full'} title="Show every saved priority and custom branch">Full</button>
          </div>
          {#if graph.more}<button type="button" class="btn small" onclick={()=>limit+=step}>Show more on map</button>{/if}
          {#if density==='compact'&&limit>step}<button type="button" class="btn small" onclick={()=>limit=step}>Collapse map</button>{/if}
        </div>
      </div>
      <DraftFlowCanvas nodes={graph.nodes} edges={graph.edges} focusId={graph.focusId} resetKey={view+':'+JSON.stringify(path)+':'+round+':'+density} expanded={density==='full'} descendants={graph.hasLater} />
      <div class="df-legend">{#if density==='full'}<span>Paths inherit shared priorities.</span>{/if}<span><i></i> Custom branch</span><span><i class="df-legend-dash"></i> Inherited priorities</span><span><i class="df-legend-taken"></i> Taken or blocked</span></div>
    </section>
    <aside class="df-details" class:df-mobile-expanded={detailsOpen} aria-label="Branch details" bind:this={details} tabindex="-1">
      <header class="df-details-head">
        <div><span class="df-kicker">BRANCH DETAILS</span><h3 tabindex="-1" bind:this={roundHeading}>Round {selectedRound}</h3></div>
        <button class="btn small df-mobile-toggle" type="button" aria-expanded={detailsOpen} onclick={()=>detailsOpen=!detailsOpen}>{detailsOpen?'Minimize':'Open details'}</button>
      </header>
      <div class="df-details-body">
        {#if copySession}
          {#key copySession.key}<RoleFlowCopy initialRole={copySession.role} initialDest={copySession.dest} contextFor={copyContext} onDestination={markDestination} onSource={r=>copySource=r} onCancel={cancelCopy} onDone={added}/>{/key}
        {:else}
        {#if receipt}
          <div class="df-copy-receipt"><strong>{receipt.count} {receipt.count===1?'choice':'choices'} added</strong>
            <button type="button" class="btn small" bind:this={undoCopyButton} onclick={undoCopy}>Undo add</button></div>
        {/if}
        <p class="muted">{selectedPath.length?'After '+pathTitle(selectedPath):'Shared plan · no prior picks'}</p>
        {#if selection?.kind==='round'&&!sameFlowPath(selectedPath,path)}
          <button type="button" class="btn small df-preview" onclick={()=>openPath(selectedPath,selectedRound)}>Open this path on the map →</button>
        {/if}
        {#if selection?.kind==='shared'&&exceptions.length}
          <div class="df-exceptions"><strong>Custom paths</strong>{#each exceptions as e (JSON.stringify(e.path))}
            <button class="btn small" type="button" onclick={()=>openPath(e.path,Math.min(...e.rounds))}>{pathTitle(e.path)} · R{[...e.rounds].sort((a,b)=>a-b).join(', R')}</button>
          {/each}</div>
        {/if}
        <div class="df-scope">
          <label>Round <select aria-label="Round to inspect" value={selectedRound} onchange={event=>changeRound(Number(event.currentTarget.value))}>{#each Array.from({length:cap},(_,i)=>i+1) as n (n)}<option value={n}>R{n}</option>{/each}</select></label>
          {#if selectedPath.length}<label>Scope <select aria-label="Editing scope" bind:value={scope}><option value="path">This path</option><option value="shared">Shared defaults</option></select></label>{/if}
        </div>
        <p class="df-origin">{origin}{#if editPath.length&&!current.isOverride&&view!=='live'} · Edits apply here only{/if}</p>
        {#if editPath.length&&current.isOverride&&view!=='live'}
          <button class="btn small" type="button" onclick={()=>{void store.clearDraftFlowOverride([...editPath],selectedRound);notice='Restored inherited priorities.';}}>Restore inherited</button>
        {/if}
        {#if selectedRound>selectedPath.length+1}<p class="df-form-hint">Availability uses picks shown.</p>{/if}
        {#if view!=='live'}
          <div class="df-entry" aria-label="Add to priorities" role="group">
            <div class="df-entry-actions">
              <button class="btn small df-action" type="button" bind:this={addRolesButton} onclick={()=>startCopy('',{round:selectedRound,path:[...editPath]})}>Add from Roles</button>
              <button class="btn small" type="button" aria-label="+ Pokémon: add named choice" aria-expanded={namedOpen} onclick={toggleNamed}>+ Pokémon</button>
              <button class="btn small" type="button" aria-label="+ Filter: add filtered recommendation" aria-expanded={filterEdit!==false} onclick={()=>filterEdit!==false?filterEdit=false:editFilter()}>+ Filter</button>
            </div>
            {#if namedOpen}
              <PokemonSearch rows={catalog} label="Find a named choice" status={namedStatus} onpick={addNamed} />
            {/if}
            {#if filterEdit!==false}
              <form class="df-filter-form" bind:this={filterForm} onsubmit={event=>{event.preventDefault();applyFilter();}}>
                <label>Role <select bind:value={filterRole} aria-label="Filter role"><option value="">Any role</option>{#each groups as group (group)}<optgroup label={group}>{#each roles.filter(r=>roleGroup(r)===group) as role (role)}<option value={role}>{roleLabel(role)}</option>{/each}</optgroup>{/each}</select></label>
                <label>Maximum cost <input type="number" aria-label="Filter maximum cost" bind:value={filterCap} min="1" max={store.pointCap} placeholder="Any" /></label>
                <label>Power search <input type="search" aria-label="Filter power search" bind:value={filterQuery} placeholder="move:tailwind, speed: &gt;90" /></label>
                <label class="df-check"><input type="checkbox" bind:checked={filterShort} /> Use only this role shortlist</label>
                <div class="df-choice-actions"><button type="submit" class="btn small df-action">Save filter</button><button type="button" class="btn small" onclick={()=>filterEdit=false}>Cancel</button></div>
              </form>
            {/if}
          </div>
        {/if}
        <ol class="df-priority" aria-label={'Round '+selectedRound+' priorities'}>
          {#each current.options as option,i (option.id)}
            {@const row=option.kind==='pick'?mon(option.pokemonId):undefined}
            {@const blocked=option.kind==='pick'?listCtx(option.pokemonId).reason:null}
            {@const order=selectedRound+'-'+(i+1)}
            <li class="df-priority-row" class:df-priority-focus={selection?.optionId===option.id}>
              <div class="df-order"><span>{order}</span>{#if row}<SpriteIcon {row} />{/if}<strong>{label(option)}</strong><small>{option.kind==='filter'?'FILTER':row?.c==null?'UNPRICED':row.c+'p'}</small></div>
              {#if option.kind==='pick'}
                {#if row}<div class="df-type-row df-detail-types">{#each typesOf(row) as type (type)}<TypeChip typeName={type} />{/each}</div>{/if}
                <p class:df-blocked-text={blocked}>{blocked??'Available on this path'}</p>
                <div class="df-choice-actions">
                  {#if canSim&&!blocked}<button type="button" class="btn small df-action" aria-label={'Simulate pick: '+label(option)} onclick={()=>simulate(option.pokemonId)}>Simulate pick</button>{/if}
                  {#if canPreview}<button type="button" class="btn small df-preview" aria-label={'Preview branch after '+label(option)} onclick={()=>openPath([...selectedPath,option.pokemonId])}>Preview branch →</button>{/if}
                </div>
              {:else}
                {@const results=suggestions(option,selectedPath,current.options)}
                <p>{option.filter.maxCost==null?'Any cost':'Up to '+option.filter.maxCost+'p'} · {option.filter.shortlistOnly?'Role shortlist':'Whole board'} · {results.length} eligible</p>
                {#if option.filter.query}<p class="df-query">{option.filter.query}</p>{/if}
                <details open={selection?.optionId===option.id}>
                  <summary>{results.length?'Filtered candidates':'No eligible candidates'}</summary>
                  {#each results.slice(0,candidateLimit) as result (result.row.id)}
                    <div class="df-result" class:df-result-focus={selection?.optionId===option.id&&selection?.candidateId===result.row.id}>
                      <div class="df-result-name"><SpriteIcon row={result.row} /><strong>{result.row.n} · {result.row.c}p</strong></div>
                      <p>{result.reasons.slice(0,3).join(' · ')}</p>
                      <div class="df-choice-actions">
                        {#if canSim}<button type="button" class="btn small df-action" aria-label={'Simulate pick: '+result.row.n} onclick={()=>simulate(result.row.id)}>Simulate pick</button>{/if}
                        {#if canPreview}<button type="button" class="btn small df-preview" aria-label={'Preview branch after '+result.row.n} onclick={()=>openPath([...selectedPath,result.row.id])}>Preview branch →</button>{/if}
                        {#if view!=='live'}<button type="button" class="btn small" aria-label={'Pin '+result.row.n+' as named choice'} onclick={()=>addNamed(result.row.id,i)}>Pin</button>{/if}
                      </div>
                    </div>
                  {/each}
                  {#if results.length>candidateLimit}<button type="button" class="btn small" onclick={()=>candidateLimit+=8}>Show more candidates</button>{/if}
                  {#if !results.length}<p>Broaden filters or add a backup.</p>{/if}
                </details>
              {/if}
              {#if view!=='live'}
                <div class="df-priority-actions">
                  <button type="button" class="btn small df-move-btn" disabled={i===0} data-df-move={option.id+'-up'} aria-label={'Move '+label(option)+' up from '+order} title="Move up" onclick={()=>move(i,-1)}>↑</button>
                  <button type="button" class="btn small df-move-btn" disabled={i===current.options.length-1} data-df-move={option.id+'-down'} aria-label={'Move '+label(option)+' down from '+order} title="Move down" onclick={()=>move(i,1)}>↓</button>
                  {#if option.kind==='filter'}<button type="button" class="btn small" onclick={()=>editFilter(option)}>Edit filter</button>{/if}
                  <button type="button" class="btn small df-remove-btn" aria-label={'Remove '+label(option)+' from '+order} onclick={()=>{save(current.options.filter(o=>o.id!==option.id));notice='Removed '+label(option)+'.';}}>Remove</button>
                </div>
              {/if}
            </li>
          {:else}
            <li class="df-empty">{view==='live'?'No path priorities.':'Add a Pokémon or filter.'}</li>
          {/each}
        </ol>
        {/if}

      </div>
    </aside>
  </div>
  <p class="df-status" role="status">{notice}</p>
</section>




<style>
  .df-copy-receipt{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px;border:1px solid var(--accent);border-radius:var(--radius)}
  .df-entry { display: grid; gap: 6px; margin: 7px 0; padding: 6px; border: 1px solid var(--line2); border-radius: var(--radius); background: var(--panel2); min-width: 0; }
  .df-entry-actions { display: flex; gap: 4px; flex-wrap: wrap; }
  .df-entry-actions .btn { white-space: normal; min-height: 32px; }
  .df-op-entry { display: grid; gap: 4px; min-width: min(210px, 100%); max-width: 100%; }
  .df-op-entry > button { justify-self: end; }
  @media (max-width: 760px) {
    .df-op-entry { width: 100%; }
    .df-op-entry > button { justify-self: start; }
  }
</style>
