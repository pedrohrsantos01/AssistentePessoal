import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {anchorFor,dateOf,dueAtFor,formatRRule,nextOccurrence,parseRRule,positionOf,RecurrenceError} from '../src/features/tasks/domain/rrule.ts';

type Expected={position:number;date:string}|null;
type Fixtures={
  parse:({input:string;canonical:string}|{input:string;error:string})[];
  occurrences:{name:string;rule:string;anchor:string;take:number;dates:string[];ends:boolean}[];
  nonMembers:{rule:string;anchor:string;date:string}[];
  seriesErrors:{name:string;rule:string;anchor:string;error:string}[];
  next:{name:string;rule:string;anchor:string;scheduledPosition:number;today:string;expected:Expected}[];
  nextErrors:{name:string;rule:string;anchor:string;scheduledPosition:number;today:string;error:string}[];
  dueAt:{date:string;time:string;timezone:string;instant:string}[];
  dueAtErrors:{date:string;time:string;timezone:string;error:string}[];
  anchorFor:{name:string;dueDate:string|null;dueAt:string|null;timezone:string;today:string;anchor:string}[];
};
const fixtures=JSON.parse(readFileSync(new URL('../../contracts/primeiro-marco/rrule-fixtures.json',import.meta.url),'utf8')) as Fixtures;

function rejects(action:()=>unknown,code:string,label:string) {
  assert.throws(action,(error:unknown)=>error instanceof RecurrenceError&&error.code===code,label);
}

test('parses the Q208 subset into one canonical form and rejects everything else alike',()=>{
  for(const item of fixtures.parse) {
    if('canonical' in item) {
      const canonical=formatRRule(parseRRule(item.input));
      assert.equal(canonical,item.canonical,item.input);
      assert.equal(formatRRule(parseRRule(canonical)),canonical,`${item.input} is stable`);
    } else rejects(()=>parseRRule(item.input),item.error,JSON.stringify(item.input));
  }
});

test('dateOf and positionOf walk the shared calendar fixtures (month end, leap year, WKST=MO, COUNT, UNTIL)',()=>{
  for(const {name,rule,anchor,take,dates,ends} of fixtures.occurrences) {
    const parsed=parseRRule(rule);
    dates.forEach((date,index)=>{
      assert.equal(dateOf(anchor,parsed,index+1),date,`${name} #${index+1}`);
      assert.equal(positionOf(anchor,parsed,date),index+1,`${name} ${date}`);
    });
    if(ends) assert.equal(dateOf(anchor,parsed,dates.length+1),null,`${name} ends`);
    else assert.equal(dates.length,take,`${name} keeps going`);
  }
  for(const {rule,anchor,date} of fixtures.nonMembers) assert.equal(positionOf(anchor,parseRRule(rule),date),null,`${rule} ${date}`);
});

test('a series needs a valid anchor and UNTIL on or after it (Q222: an anchor outside the rule is not an error)',()=>{
  for(const {name,rule,anchor,error} of fixtures.seriesErrors) {
    rejects(()=>dateOf(anchor,parseRRule(rule),1),error,name);
    rejects(()=>nextOccurrence(anchor,parseRRule(rule),1,anchor),error,name);
  }
});

test('next occurrence comes from the scheduled position and skips overdue positions (edge cases 2, 3, 15; REQ-TAR-005a; Q198)',()=>{
  for(const {name,rule,anchor,scheduledPosition,today,expected} of fixtures.next)
    assert.deepEqual(nextOccurrence(anchor,parseRRule(rule),scheduledPosition,today),expected,name);
  for(const {name,rule,anchor,scheduledPosition,today,error} of fixtures.nextErrors)
    rejects(()=>nextOccurrence(anchor,parseRRule(rule),scheduledPosition,today),error,name);
});

test('due time stays the profile local time across DST; a gap moves forward by its length (Q270)',()=>{
  for(const {date,time,timezone,instant} of fixtures.dueAt)
    assert.equal(Date.parse(dueAtFor(date,time,timezone)),Date.parse(instant),`${date} ${time} ${timezone}`);
  for(const {date,time,timezone,error} of fixtures.dueAtErrors)
    rejects(()=>dueAtFor(date,time,timezone),error,`${date} ${time} ${timezone}`);
});

test('anchor is the civil due date, or today when the task had no due date (Q105)',()=>{
  for(const {name,dueDate,dueAt,timezone,today,anchor} of fixtures.anchorFor)
    assert.equal(anchorFor({dueDate,dueAt},timezone,today),anchor,name);
  rejects(()=>anchorFor({dueDate:'2026-11-20',dueAt:'2026-11-16T02:30:00Z'},'America/Sao_Paulo','2026-11-15'),'validation_failed','dueDate XOR dueAt');
});

test('positions round-trip across decades and long absences stay one occurrence',()=>{
  const cases:[string,string][]=[['FREQ=DAILY;INTERVAL=7','2024-01-29'],['FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,SA,SU','2024-01-29'],['FREQ=MONTHLY;BYMONTHDAY=29,30,31','2024-01-29'],['FREQ=MONTHLY;INTERVAL=7','2024-01-31']];
  for(const [rule,anchor] of cases) {
    const parsed=parseRRule(rule);
    let previous='';
    for(let position=1;position<=400;position+=1) {
      const date=dateOf(anchor,parsed,position);
      assert.ok(date!==null&&date>previous,`${rule} #${position} increases`);
      assert.equal(positionOf(anchor,parsed,date),position,`${rule} ${date}`);
      previous=date;
    }
  }
  const daily=parseRRule('FREQ=DAILY'),started=performance.now();
  assert.deepEqual(nextOccurrence('2000-01-01',daily,1,'2026-11-15'),{position:9816,date:'2026-11-15'});
  assert.equal(positionOf('2000-01-01',daily,'2026-11-15'),9816);
  assert.ok(performance.now()-started<500,'skip is bounded');
});
