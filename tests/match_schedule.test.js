'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validMatchDate, localMatchFields, linkedMatchCoach, matchFromInput, matchDateText, nextMatch,
  nextOpenWeek, normalizeSchedule, parseMatchPaste } = require('../src/lib/matchSchedule.ts');
const { defaultState, migrateState, exportFullBackup, importFullBackup } = require('../src/lib/migrate.ts');
const coaches = [{id:'a',name:'Soup'},{id:'b',name:'SpikeShock'}];
const input = {week:1,opponentId:'b',opponentName:'',date:'',time:'',notes:'Watch for rain'};
const build = (change={}, id='m1', schedule=[]) => matchFromInput({...input,...change},id,schedule,coaches,'a');

test('schedule supports a linked coach or manual name and weeks without dates',()=>{
  assert.deepEqual(build(),{id:'m1',week:1,opponentId:'b',opponentName:'SpikeShock',date:null,startsAt:null,
    notes:'Watch for rain',played:false});
  assert.equal(build({opponentId:null,opponentName:'A new coach'}).opponentId,null);
  assert.equal(build({opponentId:null,opponentName:'  SPIKESHOCK  '}).opponentId,'b');
  assert.throws(()=>build({opponentId:'a'}),/other than yourself/);
  assert.throws(()=>build({opponentId:'unknown'}),/current league/);
  assert.throws(()=>build({week:1.5}),/week/);
  assert.throws(()=>build({},'m2',[build()]),/already scheduled/);
  assert.equal(build({week:2},'m2',[build()]).week,2);
  assert.equal(build({opponentId:null,opponentName:'Second team'},'m2',[build()]).week,1);
  assert.equal(linkedMatchCoach({opponentId:'old',opponentName:'SpikeShock'},coaches,'a')?.id,'b');
});
test('date-only rows do not shift across time zones; timed rows round-trip as instants',()=>{
  assert.equal(validMatchDate('2028-02-29'),true);
  assert.equal(validMatchDate('2026-02-29'),false);
  const dated=build({date:'2030-12-12'});
  assert.equal(dated.startsAt,null);
  assert.match(matchDateText(dated),/time TBD/);
  const timed=build({date:'2030-12-12',time:'19:30'});
  assert.ok(timed.startsAt);
  assert.deepEqual(localMatchFields(new Date(timed.startsAt)),{date:'2030-12-12',time:'19:30'});
  assert.throws(()=>build({time:'19:30'}),/Add a date/);
  assert.throws(()=>build({date:'2030-04-31'}),/valid date/);
});
test('a future date is featured before TBD; genuinely past or played matches are not Next up',()=>{
  const old=build({week:1,date:'2030-12-10'},'old');
  const toDecide=build({week:2},'tbd');
  const soon=build({week:3,date:'2030-12-13'},'soon');
  const future=build({week:4,date:'2030-12-14'},'future');
  const now=new Date(2030,11,12,12);
  assert.equal(nextMatch([future,soon,old,toDecide],now)?.id,'soon');
  assert.equal(nextMatch([{...soon,played:true},old,toDecide],now)?.id,'tbd');
  assert.equal(nextMatch([old],now),null);
  assert.equal(nextOpenWeek([old,soon]),2);
});
test('sheet paste accepts a header and date/time, rejecting ambiguous formats',()=>{
  const inputs=parseMatchPaste('Week\tOpponent\tDate\tTime\r\n1\tSpikeShock\t2030-12-12\t20:00\r\n2\tOther');
  assert.equal(inputs.length,2);
  assert.equal(inputs[0].time,'20:00');
  assert.equal(inputs[1].date,'');
  assert.throws(()=>parseMatchPaste('1,SpikeShock'),/separated by tabs/);
  assert.throws(()=>parseMatchPaste('1\tSpikeShock\t12/12/2030'),/YYYY-MM-DD/);
  assert.throws(()=>parseMatchPaste('1\tSpikeShock\t\t20:00'),/HH:MM/);
});
test('played snapshots survive backup and note edits, old backups load empty',()=>{
  const m={...build({date:'2030-12-12',time:'20:00'}),played:true,rosters:{mine:['Heatran'],opponent:['Latios','Mega Heatran']}};
  const state={...defaultState(),schedule:[m],coaches};
  const backup=JSON.parse(JSON.stringify(exportFullBackup(state)));
  assert.deepEqual(importFullBackup(backup).state.schedule,[m]);
  assert.deepEqual(migrateState({picks:[]}).schedule,[]);
  assert.equal(normalizeSchedule([m,m,{id:'no',week:0},null]).length,1);
  const edited=build({notes:'new notes'},'m1',[m]);
  assert.deepEqual(edited.rosters,m.rosters);
  assert.throws(()=>build({opponentId:null,opponentName:'Someone else'},'m1',[m]),/upcoming/);
});

test('Drafteon copied weeks select only the named coach and report missing weeks',()=>{
  const { parseDrafteonSchedulePaste, isDrafteonSchedulePaste }=require('../src/lib/matchSchedule.ts');
  const profile=(name,id) => '['+name+'](https://drafteon.com/users/usr_'+id+'/stats)';
  const a=profile('MyUser','mine'), b=profile('First rival','rival'), c=profile('Second rival','other');
  const raw=['CHAMPIONSVGC Reg. M-DWEEK 1 OF 8Rules','WEEK 1svg','| '+b+' | versus | '+a+' |','| '+b+' | versus | '+c+' |',
    'WEEK 2svg','| '+a+' | versus | '+c+' |','| '+a+' | versus | '+c+' |'].join('\n');
  assert.ok(isDrafteonSchedulePaste(raw));
  const snapshot=parseDrafteonSchedulePaste(raw,'  myuser ');
  assert.deepEqual(snapshot.inputs.map(m=>[m.week,m.opponentName,m.date,m.time]),[[1,'First rival','',''],[2,'Second rival','','']]);
  assert.deepEqual(snapshot.missingWeeks,[3,4,5,6,7,8]);
  const rest=Array.from({length:6},(_,i)=>'WEEK '+(i+3)+'svg\n| '+a+' | versus | '+profile('Coach '+(i+3),'week_'+i)+' |').join('\n');
  const full=parseDrafteonSchedulePaste(raw+'\n'+rest,'MyUser');
  assert.deepEqual(full.inputs.map(row=>row.week),[1,2,3,4,5,6,7,8]);
  assert.deepEqual(full.missingWeeks,[]);

  assert.throws(()=>parseDrafteonSchedulePaste(raw,'Wrong coach'),/No matching/);
});

test('editable review detects existing and batch duplicates, and saves the resolved coach authority',()=>{
  const {reviewMatchBatch}=require('../src/lib/matchSchedule.ts');
  const saved=[build()];
  const check=inputs=>reviewMatchBatch(inputs,saved,coaches,'a',index=>'preview-'+index);
  const alias={...input,opponentName:'Different username',opponentId:'b'};
  assert.match(check([alias])[0].error,/already scheduled/);
  const mapped=check([{...alias,week:2},{...alias,week:2},{...alias,week:3,opponentId:null}]);
  assert.equal(mapped[0].match?.opponentId,'b'); assert.equal(mapped[0].match?.opponentName,'SpikeShock');
  assert.match(mapped[1].error,/already scheduled/);
  assert.equal(mapped[2].match?.opponentId,null);
  assert.equal(saved.length,1);
});
