// Spike REQ-HAB-008b measurement, harness only. Q246: pass only with every action recorded exactly once.
// Q247: delay = delivered instant minus scheduled instant, reported as median and p95, without a gate.
export type SpikeScheduled={habitId:string;scheduledAt:string};
export type SpikeResponse={habitId:string;deliveredAt:string;respondedAt:string;outcome:string};

export function percentile(values:number[],rank:number):number|null {
  if(!values.length) return null;
  const sorted=[...values].sort((a,b)=>a-b);
  return sorted[Math.max(0,Math.ceil(rank/100*sorted.length)-1)]!;
}

export function summarizeSpike(scheduled:SpikeScheduled[],responses:SpikeResponse[],marks:ReadonlyMap<string,number>) {
  const missing=scheduled.filter(item=>(marks.get(item.habitId)??0)<1).map(item=>item.habitId);
  const duplicates=scheduled.reduce((sum,item)=>sum+Math.max(0,(marks.get(item.habitId)??0)-1),0);
  const firstDelivery=new Map<string,number>();
  for(const response of responses) {
    const delivered=Date.parse(response.deliveredAt),known=firstDelivery.get(response.habitId);
    if(known===undefined||delivered<known) firstDelivery.set(response.habitId,delivered);
  }
  const delays=scheduled.flatMap(item=>{
    const delivered=firstDelivery.get(item.habitId);
    return delivered===undefined?[]:[Math.round((delivered-Date.parse(item.scheduledAt))/1000)];
  });
  return {scheduled:scheduled.length,recorded:scheduled.length-missing.length,missing,duplicates,handlerRuns:responses.length,delivered:delays.length,
    delaySeconds:{median:percentile(delays,50),p95:percentile(delays,95)},passed:missing.length===0&&duplicates===0};
}
