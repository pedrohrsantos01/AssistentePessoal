import type {Entity,HabitContribution,HabitRule,Operation} from '../../../core/sync/protocol.ts';
import {typeCorrections,type TypeCorrections} from './correction.ts';

export function parseHabitAmount(input:string):string|null {
 const match=/^([0-9]{1,9})(?:[,.]([0-9]{1,3}))?$/.exec(input.trim());
 if(!match) return null;
 const whole=String(Number(match[1])),fraction=(match[2]??'').padEnd(3,'0');
 return whole==='0'&&fraction==='000'?null:whole+'.'+fraction;
}

function thousandths(amount:string):bigint {
 return BigInt(amount.replace('.',''));
}

function decimal(amount:bigint):string {
 const digits=amount.toString().padStart(4,'0');
 return digits.slice(0,-3)+'.'+digits.slice(-3);
}

export function projectQuantities(base:Entity[],pending:Operation[],corrections:TypeCorrections=typeCorrections(base,pending)) {
 const contributions=new Map<string,HabitContribution>(),ruleDays=new Map<string,Map<string,HabitRule>>();
 const initialTargets=new Map<string,string>();
 for(const entity of base) {
  if(entity.kind==='habitContribution') contributions.set(entity.value.contributionId,entity.value);
  if(entity.kind==='habitRule'&&entity.value.targetAmount!==null&&corrections.inForce(entity.value)) {
   const rule=entity.value,dates=ruleDays.get(rule.habitId)??new Map<string,HabitRule>();
   const previous=dates.get(rule.effectiveDayKey);
   if(!previous||BigInt(rule.revision)>BigInt(previous.revision)) dates.set(rule.effectiveDayKey,rule);
   ruleDays.set(rule.habitId,dates);
  }
 }
 for(const {command,occurredAt} of pending) {
  if(command.type==='habit.create'&&command.habitType==='quantitative') initialTargets.set(command.habitId,command.targetAmount);
  if(command.type==='habit.addContribution'&&!contributions.has(command.contributionId)) {
   const {contributionId,habitId,dayKey,amount}=command;
   contributions.set(contributionId,{contributionId,habitId,dayKey,amount,occurredAt,revertedAt:null,revision:'0'});
  }
  if(command.type==='habit.revertContribution') {
   const previous=contributions.get(command.contributionId);
   if(previous?.habitId===command.habitId&&previous.dayKey===command.dayKey)
    contributions.set(command.contributionId,{...previous,revertedAt:occurredAt});
  }
 }
 for(const [habitId,{command}] of corrections.pending) if(command.habitType==='quantitative') initialTargets.set(habitId,command.targetAmount);
 const rules=new Map([...ruleDays].map(([habitId,dates])=>[habitId,[...dates.values()].sort((a,b)=>b.effectiveDayKey.localeCompare(a.effectiveDayKey))]));
 const days=new Map<string,{habitId:string;dayKey:string;amount:bigint;entries:HabitContribution[]}>();
 const latest=new Map<string,HabitContribution>();
 for(const entry of contributions.values()) {
  if(entry.revertedAt!==null) continue;
  const key=entry.habitId+':'+entry.dayKey;
  const day=days.get(key)??{habitId:entry.habitId,dayKey:entry.dayKey,amount:0n,entries:[]};
  day.amount+=thousandths(entry.amount);
  day.entries.push(entry);
  days.set(key,day);
  const previous=latest.get(entry.habitId);
  if(!previous||newest(entry,previous)<0) latest.set(entry.habitId,entry);
 }
 const target=(habitId:string,dayKey:string)=>
  rules.get(habitId)?.find(rule=>rule.effectiveDayKey<=dayKey)?.targetAmount??initialTargets.get(habitId);
 return {
  days,
  done(habitId:string,dayKey:string) {
   const required=target(habitId,dayKey);
   return required!==undefined&&(days.get(habitId+':'+dayKey)?.amount??0n)>=thousandths(required);
  },
  summary(habitId:string,dayKey:string,unit:string) {
   const required=target(habitId,dayKey);
   if(required===undefined) return undefined;
   const day=days.get(habitId+':'+dayKey);
   const next=rules.get(habitId)?.filter(rule=>rule.effectiveDayKey>dayKey).at(-1);
   return {amount:decimal(day?.amount??0n),target:required,unit,lastAmount:latest.get(habitId)?.amount??null,
    contributions:day?[...day.entries].sort(newest):[],
    ...(next?.targetAmount?{nextTarget:{targetAmount:next.targetAmount,effectiveDayKey:next.effectiveDayKey}}:{})};
  },
 };
}

function newest(a:HabitContribution,b:HabitContribution) {
 return Date.parse(b.occurredAt)-Date.parse(a.occurredAt)||b.contributionId.localeCompare(a.contributionId);
}
