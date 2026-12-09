import type { CompactRow, DraftLens, EvidencePeriod, LensMetrics, PublicCompetitiveRefresh, TournamentLenses } from './types.ts';
import { lensMetrics } from './scoring.ts';
import { tournamentEvidence } from './tournamentEvidence.ts';

export function presencePercentiles(entries: Array<{id:string; usage:number}>) {
  const order=entries.slice().sort((a,b)=>a.usage-b.usage), out=new Map<string,number>();
  for(let i=0;i<order.length;){
    let j=i+1;
    while(j<order.length&&order[j].usage===order[i].usage)j++;
    const score=order.length===1?50:100*(i+j-1)/(2*(order.length-1));
    for(let k=i;k<j;k++)out.set(order[k].id,score);
    i=j;
  }
  return out;
}
export function publicRanking(rows: CompactRow[], feed: PublicCompetitiveRefresh|undefined,
  current: TournamentLenses|null, period: EvidencePeriod){
  const reg=period==='archive'?'M-C':'M-D';
  const tournaments=period==='archive'?feed?.archiveLenses??null:current;
  const ladder=feed?.ranked?.[period]??null;
  const bucket=tournaments?.limitless;
  const presence=presencePercentiles(rows.flatMap(row=>{
    const {denominator,observations}=tournamentEvidence(row.id,[bucket],reg);
    const used=observations.reduce((n,{entry})=>n+(entry.count??0),0);
    return denominator>0&&used>0?[{id:row.id,usage:used/denominator}]:[];
  }));
  const tour=(row:CompactRow):LensMetrics=>({...lensMetrics(row,'tournament',tournaments,reg),
    label:'Limitless · '+reg,m:presence.get(row.id)??null});
  const rank=(row:CompactRow):LensMetrics=>{
    const position=ladder&&Object.hasOwn(ladder.positions,row.id)?ladder.positions[row.id]:null;
    return {u:null,w:null,ws:null,ciw:null,tc:0,m:position!=null&&ladder?100*(ladder.total-position)/(ladder.total-1):null,p:null,
      rank:position,rankTotal:ladder?.total??null,label:'In-game Doubles · '+(period==='archive'?'M8':'M9'),
      evidenceStatus:!ladder?'No ladder snapshot':position==null?'No exact-form position':'Rank only',
      evidenceNote:'Placement only. The ladder does not publish species usage or win rates, and does not separate base/Mega families.'};
  };
  return {tournaments,tournamentAvailable:!!bucket?.cohorts?.length,rankedAvailable:!!ladder,ladder,
    sources:(row:CompactRow,lens:DraftLens)=>[
      ...(lens!=='smogon'?[{source:'Tournament',...tour(row)}]:[]),
      ...(lens==='smogon'||lens==='combined'?[{source:'Ranked',...rank(row)}]:[]),
    ],
    metrics:(row:CompactRow,lens:DraftLens):LensMetrics=>{
      if(lens==='smogon')return rank(row);
      const t=tour(row);
      if(lens!=='combined')return t;
      const r=rank(row);
      return {...t,m:t.m!=null&&r.m!=null?(t.m+r.m)/2:t.m??r.m,label:'Both · '+reg,
        evidenceStatus:t.m!=null?(r.m!=null?'Both sources':'Tournament only'):r.m!=null?'Ranked only':t.evidenceStatus};
    },
  };
}
