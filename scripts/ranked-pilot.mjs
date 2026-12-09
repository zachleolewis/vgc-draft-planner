import { parseArgs } from 'node:util';
import { writeFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import snapshot from '../release/planner-snapshot.json' with { type: 'json' };
import { parseSmogonUsage, readPublic, runReplayPilot, smogonTarget } from './ranked-pilot-core.mjs';

async function main(){
  const {values:o}=parseArgs({options:{
    games:{type:'string',default:'40'}, pages:{type:'string',default:'1'}, days:{type:'string',default:'7'},
    month:{type:'string'}, archived:{type:'boolean'}, 'only-monthly':{type:'boolean'}, out:{type:'string'},
  }});
  const now=new Date(), month=o.month??now.toISOString().slice(0,7);
  const checked=[smogonTarget(month)];
  if(o.archived&&month!=='2026-11')checked.push(smogonTarget('2026-11'));
  const monthly=[];
  for(const meta of checked){
    try{monthly.push(parseSmogonUsage(await readPublic(meta.url,{kind:'text'}),meta,snapshot.data));}
    catch(e){monthly.push({...meta,status:e?.status===404?'not_available':'unavailable_or_invalid',rows:[]});}
  }
  const replay=o['only-monthly']?null:await runReplayPilot({rows:snapshot.data,now,pages:Number(o.pages),
    limit:Number(o.games),days:Number(o.days),pause});
  const artifact={schemaVersion:1,checkedAt:now.toISOString(),purpose:'private pilot; do not use as planner score input',
    monthlyUsage:monthly,replays:replay};
  const data=JSON.stringify(artifact,null,2)+'\n';
  if(o.out)await writeFile(o.out,data,{flag:'wx',mode:0o600});
  else process.stdout.write(data);
}
main().catch(e=>{
  console.error(e?.code==='EEXIST'?'Output already exists. Choose a new filename.':e.message);
  process.exitCode=1;
});
