import {reportError} from '../../core/telemetry/error-reports.ts';
import {Component,useEffect,useState,type ReactNode} from 'react';
import type {JourneyState} from '../journey/journey.ts';
import type {BriefingLayout} from '../../core/sync/protocol.ts';
import {Banner,Card,Link,Type} from '../../ui/primitives.tsx';
import {pt} from '../../i18n/pt-BR.ts';
import {BRIEFING_VISIBLE_LIMIT,arrangeCards} from './domain/layout.ts';
export type BriefingContext={state:JourneyState;create:()=>void;toggle:(id:string,done:boolean)=>void;
 timezone:{update:()=>void;keep:()=>void;dismiss:()=>void}};
export type BriefingCardProvider={id:string;module:'habits'|'tasks'|'gamification'|'agenda'|'briefing';
 /** Q361: notices stay on top by priority, outside the order and the hiding chosen by the person. */
 pinned?:boolean;
 priority:(context:BriefingContext)=>number|null;
 load?:(context:BriefingContext)=>Promise<BriefingContext>;render:(data:BriefingContext)=>ReactNode};
class CardBoundary extends Component<{children:ReactNode},{failed:boolean}> {
 state={failed:false};static getDerivedStateFromError() {return {failed:true};}
 componentDidCatch(error:unknown) {reportError(error,'briefing');}
 render() {return this.state.failed?<Banner message={pt.genericError} error/>:this.props.children;}
}
function CardContent({provider,context}:{provider:BriefingCardProvider;context:BriefingContext}) {
 // Committed local projections are already loaded by the session. Render them without a loading swap.
 // Keep this call inside CardBoundary so a synchronous render failure remains isolated.
 return provider.load?<AsyncCardContent provider={provider} context={context} load={provider.load}/>:provider.render(context);
}
function AsyncCardContent({provider,context,load}:{provider:BriefingCardProvider;context:BriefingContext;load:NonNullable<BriefingCardProvider['load']>}) {
 const [loaded,setLoaded]=useState<{state:JourneyState;data:BriefingContext}|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{
  let current=true;
  void load(context).then(data=>{if(current) setLoaded({state:context.state,data});},()=>{if(current) setFailed(true);});
  return ()=>{current=false;};
 },[load,context]);
 if(failed) return <Banner message={pt.genericError} error/>;
 if(loaded?.state!==context.state) return <Card><Type>{pt.loading}</Type></Card>;
 return provider.render(loaded.data);
}
/**
 * REQ-BRF-001/004: pinned notices first, by priority; then the configurable cards in the order of `layout` (Q361), at most
 * {@link BRIEFING_VISIBLE_LIMIT} until "Ver mais" (spec/08 §7 item 6).
 */
export function BriefingCards({providers,context,layout=null,limit=BRIEFING_VISIBLE_LIMIT}:{providers:readonly BriefingCardProvider[];context:BriefingContext;
 layout?:BriefingLayout|null;limit?:number}) {
 const [expanded,setExpanded]=useState(false);
 const scored=providers.map(provider=>({id:provider.id,provider,pinned:provider.pinned===true,priority:provider.priority(context)}));
 const pinned=arrangeCards(scored.filter(item=>item.pinned),null),cards=arrangeCards(scored.filter(item=>!item.pinned),layout);
 const shown=expanded?cards:cards.slice(0,limit),more=cards.length-shown.length;
 return <>{[...pinned,...shown].map(({provider})=><CardBoundary key={provider.id+':'+context.state.key}><CardContent provider={provider} context={context}/></CardBoundary>)}
  {more>0&&<Link center label={pt.briefingSeeMoreLabel(more)} onPress={()=>setExpanded(true)}/>}</>;
}
