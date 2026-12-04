import { MarkerType } from '@xyflow/svelte';
import type { CompactRow, DraftFlowOption, DraftFlowPlan } from '../../shared/types.ts';
import { flowOptions } from './draftFlow.ts';
import type { DraftFlowCardData, DraftFlowCardTone, DraftFlowGraphEdge, DraftFlowGraphNode, DraftFlowTarget } from './draftFlowGraph.ts';

export function sameFlowPath(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && startsFlowPath(a, b);
}
export function startsFlowPath(a: readonly string[], b: readonly string[]) {
  return b.length <= a.length && b.every((id, i) => id === a[i]);
}

export function draftFlowGraph(args: {
  plan: DraftFlowPlan;
  path: string[];
  round: number;
  cap: number;
  complete: boolean;
  remaining: number;
  showTaken: boolean;
  isPreview: boolean;
  pathLabel: string;
  exceptions: number;
  limit: number;
  step: number;
  expanded?: boolean;
  target: DraftFlowTarget | null;
  getRow: (id: string) => CompactRow | undefined;
  why: (id: string, path: string[]) => string | null;
  name: (option: DraftFlowOption) => string;
  matches: (option: Extract<DraftFlowOption, {kind: 'filter'}>, path: string[], options: DraftFlowOption[]) => {row: CompactRow}[];
  open: (target: DraftFlowTarget, waitForDoubleClick?: boolean) => void;
  continueFrom?: (target: DraftFlowTarget) => void;
}) {
  const {plan, path, round, cap, complete, target, limit, step, getRow, name, why, matches} = args;
  const nodes: DraftFlowGraphNode[] = [], edges: DraftFlowGraphEdge[] = [];
  const x = path.length ? 266 : 0, gap = 292, nodeY = (i: number) => 76 + i * 144;
  const tones: readonly DraftFlowCardTone[] = ['control', 'accent', 'warn'];
  const title = (id: string) => getRow(id)?.n ?? id;
  const options = complete ? [] : flowOptions(plan, path, round).options;
  const visible = options.map((option,i)=>({option,i,reason:option.kind==='pick'?why(option.pokemonId,path):null}))
    .filter(item=>args.showTaken||!item.reason);
  const shown = visible.slice(0,limit);
  const hasNext = !complete && round < cap;
  const hasLater = !complete && round + 1 < cap;
  function card(id: string, cardX: number, y: number, data: Omit<DraftFlowCardData,'tone'> & {tone?: DraftFlowCardTone}, payload?: Omit<DraftFlowTarget,'id'>) {
    const onContinue = payload?.pokemonId && payload.round < cap && payload.path.length + 1 === payload.round &&
      !payload.path.includes(payload.pokemonId) ? args.continueFrom : undefined;
    nodes.push({
      id, type:'draft', position:{x:cardX,y}, width:data.kind==='history'?222:data.kind==='candidate'?216:args.expanded?232:244,
      draggable:false, connectable:false, selectable:false, focusable:false,
      data:{...data,tone:data.tone??'muted',active:target?.id===id,...(payload&&{target:{id,...payload},onOpen:args.open,onContinue})},
    });
  }
  function edge(a: string,b: string,tone: DraftFlowCardTone,dash=false,blocked=false) {
    const emphasis=target?.id===a||target?.id===b;
    const color='var(--'+tone+')';
    edges.push({
      id:a+':'+b,source:a,target:b,type:'smoothstep',selectable:false,focusable:false,
      markerEnd:{type:MarkerType.ArrowClosed,width:14,height:14,color},
      style:'stroke:'+color+';stroke-width:'+(emphasis?'3.2':'2.0')+';stroke-opacity:'+(blocked?'0.42':emphasis?'1':'0.75')+(dash||blocked?';stroke-dasharray:6 5':''),
      pathOptions:{offset:22,borderRadius:15},
    });
  }
  if (args.expanded && !complete) return fullGraph();
  if(path.length) {
    const last=path.at(-1)!;
    card('heading-path',0,16,{kind:'heading',kicker:args.isPreview?'HYPOTHETICAL':args.pathLabel.toUpperCase(),title:'Your path'});
    card('history',0,115,{kind:'history',kicker:args.isPreview?'PATH PREVIEW':'LATEST PICK',title:title(last),row:getRow(last),start:true,history:!args.isPreview,
      subtitle:args.isPreview?'Does not change your roster':args.remaining+'p remaining',
      items:path.slice(-4).map((id,i)=>({order:'R'+(Math.max(0,path.length-4)+i+1),name:title(id)})),
    },{kind:'history',path,round});
  }
  card('heading-first',x,16,{kind:'heading',kicker:'ROUND '+round,title:round===1?'Opening choices':'Current choices'});
  if(hasNext) card('heading-next',x+gap,16,{kind:'heading',kicker:'ROUND '+(round+1),title:'Conditional branches'});
  if(hasLater) {
    card('heading-later',x+2*gap,16,{kind:'heading',kicker:'ROUNDS '+(round+2)+'–'+cap,title:'Later rounds'});
    card('later',x+2*gap,140+Math.min(112,Math.max(0,shown.length-1)*22),{
      kind:'bridge',kicker:'SHARED BY DEFAULT',title:'Later rounds',end:true,
      subtitle:args.exceptions?args.exceptions+' custom '+(args.exceptions===1?'path':'paths')+' in these rounds.':'Shared priorities. Override by path.',
      items:Array.from({length:Math.min(cap-round-1,3)},(_,i)=>{
        const n=round+2+i, o=flowOptions(plan,[],n).options[0];
        return {order:'R'+n,name:o?name(o):'Unplanned'};
      }),
      hint:args.exceptions?'View defaults and overrides →':'Edit shared priorities →',
    },{kind:'shared',path:[],round:round+2});
  }
  if(!shown.length) {
    card('empty',x,nodeY(0),{kind:'choice',kicker:'ROUND '+round,title:complete?'Roster complete':options.length?'No choices shown':'Add a priority',
      subtitle:complete?'No open roster slots.':options.length?'Show taken options or add a backup.':'Choose a Pokémon or save a filter.',
      start:!path.length,end:!hasLater,tone:'accent',
    },{kind:'round',path,round});
    if(path.length) edge('history','empty','muted');
    if(hasLater) edge('empty','later','muted',true);
  }
  for(const [j,{option,i,reason}] of shown.entries()) {
    const id='choice-'+option.id, next='branch-'+option.id, y=nodeY(j), tone=tones[j%tones.length];
    const row=option.kind==='pick'?getRow(option.pokemonId):undefined;
    const results=option.kind==='filter'?matches(option,path,options):[];
    card(id,x,y,{kind:'choice',kicker:round+'-'+(i+1),title:name(option),row,tone,
      badge:option.kind==='filter'?'FILTER':row?.c==null?'UNPRICED':row.c+'p',
      subtitle:option.kind==='filter'?results.length+' eligible'+(option.filter.maxCost==null?'':' · up to '+option.filter.maxCost+'p'):reason??'Named choice',
      hint:option.kind==='filter'&&results[0]?'Top match: '+results[0].row.n:'Open details →',
      start:!path.length,end:!hasNext,unavailable:Boolean(reason),
    },{kind:'choice',path,round,optionId:option.id,pokemonId:option.kind==='pick'?option.pokemonId:undefined});
    if(path.length) edge('history',id,tone,false,Boolean(reason));
    if(!hasNext) continue;
    const after=option.kind==='pick'?[...path,option.pokemonId]:path;
    const downstream=flowOptions(plan,after,round+1);
    const inherited=option.kind==='filter'||!downstream.isOverride;
    const items=option.kind==='pick'
      ?downstream.options.map((o,k)=>({order:(round+1)+'-'+(k+1),name:name(o),unavailable:o.kind==='pick'&&Boolean(why(o.pokemonId,after))})).filter(o=>args.showTaken||!o.unavailable)
      :results.map((hit,k)=>({order:'#'+(k+1),name:hit.row.n}));
    card(next,x+gap,y,{kind:'continuation',tone,unavailable:Boolean(reason),end:!hasLater,
      kicker:option.kind==='filter'?'AFTER YOU CHOOSE':inherited?'INHERITED':'CUSTOM PATH',
      title:option.kind==='pick'?'If you pick '+name(option):'If you pick a match',
      subtitle:items.length?undefined:option.kind==='filter'?'No eligible matches.':'No downstream priorities yet.',
      items:items.slice(0,3),hint:items.length>3?'+'+(items.length-3)+' more · open details →':'Open branch details →',
    },option.kind==='pick'?{kind:'round',path:after,round:round+1}:{kind:'choice',path,round,optionId:option.id});
    edge(id,next,tone,inherited,Boolean(reason));
    if(hasLater) edge(next,'later',tone,true,Boolean(reason));
  }
  if(visible.length>shown.length) {
    card('more',x,nodeY(shown.length),{kind:'overflow',kicker:'MORE PRIORITIES',title:'+'+(visible.length-shown.length)+' more choices',subtitle:'Their order is unchanged.',hint:'Show next '+Math.min(step,visible.length-shown.length)+' →',start:true,end:true},
      {kind:'more',path,round});
  }
  const first=shown[0];
  const focusId=target&&nodes.some(node=>node.id===target.id)?target.id:first?'choice-'+first.option.id:'empty';
  return {nodes,edges,focusId,hasLater,more:visible.length>shown.length};
  // Expand the saved plan, not the Cartesian product of every possible roster.
  // Shared priorities remain a single group when an exact path has no override.
  function fullGraph() {
    type Group = { scope: string[]; id: string; picks: Map<string, string> };
    const columns = new Map<number, Group[]>();
    const key = (scope: readonly string[]) => encodeURIComponent(JSON.stringify(scope));
    let firstFocus = 'empty';
    if (path.length) {
      card('history', 0, 76, {
        kind:'history', kicker:args.isPreview?'PATH PREVIEW':'LATEST PICK', title:title(path.at(-1)!),
        row:getRow(path.at(-1)!), start:true, history:!args.isPreview, subtitle:args.remaining+'p remaining',
      }, {kind:'history',path,round});
    }
    for (let n=round; n<=cap; n++) {
      const groups = new Map<string,string[]>();
      const add = (scope: string[]) => groups.set(key(scope),scope);
      const inherited = flowOptions(plan,path,n);
      if (n===round || inherited.sourcePath !== null) add(path);
      if (n===round+1 && path.length===round-1) {
        for (const {option,reason} of visible) {
          if (option.kind!=='pick' || path.includes(option.pokemonId) || (reason && !args.showTaken)) continue;
          const next=[...path,option.pokemonId];
          if (flowOptions(plan,next,n).sourcePath !== null) add(next);
        }
      }
      for (const branch of plan.branches) {
        if (branch.round===n && startsFlowPath(branch.path,path)) add(branch.path);
      }
      if (!groups.size) continue;
      const columnX=x+(n-round)*gap;
      card('full-heading-'+n,columnX,16,{kind:'heading',kicker:'ROUND '+n,title:n===round?'Current choices':'Later choices'});
      let y=76;
      const current: Group[]=[];
      for (const scope of groups.values()) {
        const isRoot=sameFlowPath(scope,path);
        const entry=flowOptions(plan,scope,n);
        const branchId='full-branch-'+n+'-'+key(scope);
        const group: Group={scope,id:branchId,picks:new Map()};
        current.push(group);
        const branchTitle=scope.length?'After '+scope.map(title).join(' → '):'Shared priorities';
        const custom=Boolean(entry.sourcePath?.length && entry.isOverride);
        const tone: DraftFlowCardTone=custom?'control':'muted';
        const items=entry.options.map((option,i)=>({
          option,i,reason:option.kind==='pick'?why(option.pokemonId,scope):null,
        })).filter(item=>args.showTaken||!item.reason);
        const prior=[...columns].reverse();
        let from: string | undefined;
        for (const [previousRound, previous] of prior) {
          const prefix=previous.filter(g=>startsFlowPath(scope,g.scope)).sort((a,b)=>b.scope.length-a.scope.length);
          for (const g of prefix) {
            const pick=scope[previousRound-1];
            if (pick && g.picks.has(pick)) {
              from=g.picks.get(pick);
              break;
            }
            if (previousRound===n-1 && sameFlowPath(g.scope,scope)) { from=g.id; break; }
          }
          if (from) break;
        }
        if (custom || prior[0]?.[0]===n-1) from ??= prior[0]?.[1].find(g=>sameFlowPath(g.scope,path))?.id;
        if (n===round && path.length) from ??= 'history';
        card(branchId,columnX,y,{kind:'branch',title:branchTitle,kicker:custom?'CUSTOM PATH':scope.length?'INHERITED':'SHARED DEFAULTS',
          badge:String(items.length),tone,start:!from,end:n===cap,
        },{kind:'round',path:scope,round:n});
        if (from) edge(from,branchId,tone,!custom);
        y+=58;
        for (const {option,i,reason} of items) {
          const id=n===round&&isRoot?'choice-'+option.id:'full-choice-'+n+'-'+key(scope)+'-'+encodeURIComponent(option.id);
          const row=option.kind==='pick'?getRow(option.pokemonId):undefined;
          const candidates=option.kind==='filter'?matches(option,scope,entry.options):[];
          if (option.kind==='pick') group.picks.set(option.pokemonId,id);
          card(id,columnX,y,{
            kind:'choice',kicker:n+'-'+(i+1),title:name(option),row,tone,
            badge:option.kind==='filter'?'FILTER':row?.c==null?'UNPRICED':row.c+'p',
            subtitle:reason??(option.kind==='filter'?candidates.length+' eligible '+(candidates.length===1?'match':'matches'):undefined),
            unavailable:Boolean(reason),start:true,end:n===cap,
          },{kind:'choice',path:scope,round:n,optionId:option.id,pokemonId:option.kind==='pick'?option.pokemonId:undefined});
          if (n===round && firstFocus==='empty') firstFocus=id;
          y+=88;
          for (const [index,{row: candidate}] of candidates.entries()) {
            const candidateId=id+'-match-'+encodeURIComponent(candidate.id);
            if (!group.picks.has(candidate.id)) group.picks.set(candidate.id,candidateId);
            card(candidateId,columnX+16,y,{kind:'candidate',kicker:'MATCH '+(index+1),title:candidate.n,row:candidate,
              badge:candidate.c+'p',tone:'accent',start:true,end:n===cap,
              subtitle:'Matched '+n+'-'+(i+1)+' '+name(option),
            },{kind:'choice',path:scope,round:n,optionId:option.id,candidateId:candidate.id,candidateIndex:index});
            y+=82;
          }
        }
        if (!items.length) {
          const id=n===round&&isRoot?'empty':branchId+'-empty';
          card(id,columnX,y,{kind:'choice',kicker:'ROUND '+n,title:entry.options.length?'No choices shown':'Add a priority',
            subtitle:entry.options.length?'Enable Show taken to see blocked picks.':'Choose a Pokémon or save a filter.',
            tone:'accent',start:true,end:true,
          },{kind:'round',path:scope,round:n});
          y+=96;
        }
        y+=24;
      }
      columns.set(n,current);
    }
    const connected = new Set(edges.map(link=>link.source));
    for (const node of nodes) node.data.end = !connected.has(node.id);
    return {nodes,edges,focusId:target&&nodes.some(node=>node.id===target.id)?target.id:firstFocus,hasLater:false,more:false};
  }

}
