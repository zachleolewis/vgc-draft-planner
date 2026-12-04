import type { DraftFlowOption, DraftFlowPlan } from '../../shared/types.ts';
import { flowAvailabilityFor, flowOptions, makeFlowOption, type FlowContext } from './draftFlow.ts';

export type Destination = { path:string[]; round:number };
export type Receipt = Destination & { before: DraftFlowOption[] | null; after: string; count:number };
const optionKey=(options:readonly DraftFlowOption[])=>JSON.stringify(options.map(o=>o.kind==='pick'?[o.id,'pick',o.pokemonId]:[o.id,'filter',o.filter.role,o.filter.maxCost,Boolean(o.filter.shortlistOnly),o.filter.query]));
export const destKey=(d:Destination)=>JSON.stringify([d.round,d.path]);
const valid=(d:Destination,cap:number)=>Number.isSafeInteger(d.round)&&d.round>0&&d.round<=cap&&d.path.length<d.round&&new Set(d.path).size===d.path.length&&d.path.every(id=>typeof id==='string'&&id.trim());
export const describeDestination=(d:Destination,name:(id:string)=>string)=>'Round '+d.round+' · '+(d.path.length?'After '+d.path.map(name).join(' → '):d.round===1?'Opening priorities':'Shared defaults');

export function knownDestinations(plan:DraftFlowPlan,cap:number,extra?:Destination | null){
  const dests=new Map<string,Destination>();
  const add=(d:Destination)=>{if(valid(d,cap))dests.set(destKey(d),d);};
  for(let round=1;round<=cap;round++)add({round,path:[]});
  for(const b of plan.branches){
    add({path:b.path,round:b.round});
    for(let i=1;i<=b.path.length;i++)add({path:b.path.slice(0,i),round:i+1});
    if(b.path.length+1===b.round && b.round<cap){
      for(const o of b.options)if(o.kind==='pick')add({path:[...b.path,o.pokemonId],round:b.round+1});
    }
  }
  if(extra)add(extra);
  return [...dests.values()].sort((a,b)=>a.round-b.round||a.path.length-b.path.length||destKey(a).localeCompare(destKey(b)));
}

export function previewCopy(plan:DraftFlowPlan,d:Destination,role:string,ctx:FlowContext) {
  const current=flowOptions(plan,d.path,d.round), check=flowAvailabilityFor(ctx);
  const saved=new Set(current.options.flatMap(o=>o.kind==='pick'?[o.pokemonId]:[]));
  const candidates=[...new Set(ctx.roleChains?.[role]??[])].map(id=>{
    const av=check(id);
    return {id,reason:saved.has(id)?'Already a priority in this round.':av.reason,pointsLeft:av.pointsLeft,reserve:av.reserve};
  });
  const token=JSON.stringify([d,role,ctx.path,ctx.pointCap,ctx.pickCount,current.sourcePath,current.options,candidates,valid(d,ctx.pickCount)]);
  return {current,candidates,token,valid:valid(d,ctx.pickCount)};
}

/** Caller compares a rendered preview against fresh state and performs exactly one synchronous write. */
export function commitCopy(plan:DraftFlowPlan,d:Destination,role:string,ctx:FlowContext,expected:string,selected:readonly string[]) {
  const p=previewCopy(plan,d,role,ctx);
  if(!p.valid||expected!==p.token)return null;
  const wanted=new Set(selected), additions=p.candidates.filter(c=>!c.reason&&wanted.has(c.id));
  if(!additions.length)return null;
  const existing=p.current.options,options=[...existing,...additions.map(c=>makeFlowOption({kind:'pick',pokemonId:c.id}))];
  const receipt:Receipt={...d,path:[...d.path],before:p.current.isOverride?JSON.parse(JSON.stringify(existing)):null,
    after:optionKey(options),count:additions.length};
  return {options,receipt};
}
export function mayUndo(plan:DraftFlowPlan,receipt:Receipt) {
  const exact=flowOptions(plan,receipt.path,receipt.round);
  return exact.isOverride&&optionKey(exact.options)===receipt.after;
}
