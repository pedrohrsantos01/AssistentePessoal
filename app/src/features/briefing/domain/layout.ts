import type {BriefingLayout,BriefingLayoutItem} from '../../../core/sync/protocol.ts';
// Order and hiding of the Briefing cards (REQ-BRF-004, Q146, Q361). Pure: cards and the profile layout in, order out.
// - No layout (null): automatic order, by priority (highest first; ties keep the registration order).
// - With a layout: its order is fixed and the priority only decides whether a card shows now (null = not now). A hidden
//   card never shows. A card missing from the list goes to the end of the visible part, by priority.
// - The first entry of a repeated card wins; an id no provider knows is ignored (and kept when the layout is rewritten).

/** Q361: the cards the person can move and hide. The greeting and the notices stay on top, outside the configuration. */
export const CONFIGURABLE_CARDS=['agenda.today','habits.today','tasks.today','day.closing','day.off'] as const;
export type ConfigurableCard=typeof CONFIGURABLE_CARDS[number];
/** Contract `BriefingLayout`: 1–32 items. */
export const BRIEFING_LAYOUT_LIMIT=32;
/** Spec/08 §7 item 6: at most this many configurable cards before "Ver mais". */
export const BRIEFING_VISIBLE_LIMIT=7;
const CARD_ID=/^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)+$/;

export function isConfigurableCard(card:string):card is ConfigurableCard {return (CONFIGURABLE_CARDS as readonly string[]).includes(card);}

/** The first entry of each card, in order; entries with an id outside the contract are dropped. */
function deduplicated(layout:BriefingLayout):BriefingLayoutItem[] {
  const seen=new Set<string>();
  return layout.filter(item=>{
    if(!CARD_ID.test(item.card)||item.card.length>64||seen.has(item.card)) return false;
    seen.add(item.card);return true;
  });
}

/** Eligible cards in display order. `priority` null means the card does not show now. */
export function arrangeCards<T extends {id:string;priority:number|null}>(cards:readonly T[],layout:BriefingLayout|null):T[] {
  const byPriority=(list:readonly T[])=>list.map((card,index)=>({card,index}))
    .sort((a,b)=>b.card.priority!-a.card.priority!||a.index-b.index).map(item=>item.card);
  const eligible=cards.filter(card=>card.priority!==null);
  if(layout===null) return byPriority(eligible);
  const entries=deduplicated(layout),position=new Map(entries.map((item,index)=>[item.card,index]));
  const hidden=new Set(entries.filter(item=>item.hidden).map(item=>item.card));
  const listed=eligible.filter(card=>position.has(card.id)&&!hidden.has(card.id)).sort((a,b)=>position.get(a.id)!-position.get(b.id)!);
  return [...listed,...byPriority(eligible.filter(card=>!position.has(card.id)))];
}

/** Q361: before any adjustment the settings show the configurable cards in their registration order, all visible. */
export function editableLayout(layout:BriefingLayout|null):BriefingLayoutItem[] {
  const entries=deduplicated(layout??[]);
  const missing=CONFIGURABLE_CARDS.filter(card=>!entries.some(item=>item.card===card)).map(card=>({card,hidden:false}));
  return [...entries,...missing];
}

/** The configurable cards of a layout as the settings list them. */
export function configurableEntries(layout:BriefingLayout|null):{card:ConfigurableCard;hidden:boolean}[] {
  return editableLayout(layout).flatMap(item=>isConfigurableCard(item.card)?[{card:item.card,hidden:item.hidden}]:[]);
}

/** Within the contract limit; unknown ids leave first, from the end, so every configurable card keeps its entry. */
function bounded(entries:BriefingLayoutItem[]):BriefingLayoutItem[] {
  const result=[...entries];
  for(let index=result.length-1;result.length>BRIEFING_LAYOUT_LIMIT&&index>=0;index--) if(!isConfigurableCard(result[index]!.card)) result.splice(index,1);
  return result;
}

/** Moves a configurable card one place among the configurable ones; unknown ids keep their positions. */
export function moveCard(layout:BriefingLayout|null,card:ConfigurableCard,direction:-1|1):BriefingLayoutItem[] {
  const entries=editableLayout(layout),known=entries.flatMap((item,index)=>isConfigurableCard(item.card)?[index]:[]);
  const at=known.findIndex(index=>entries[index]!.card===card),target=known[at+direction];
  if(at<0||target===undefined) return bounded(entries);
  const source=known[at]!;
  [entries[source],entries[target]]=[entries[target]!,entries[source]!];
  return bounded(entries);
}

/** Shows or hides a configurable card, keeping the order. */
export function setCardHidden(layout:BriefingLayout|null,card:ConfigurableCard,hidden:boolean):BriefingLayoutItem[] {
  return bounded(editableLayout(layout).map(item=>item.card===card?{card,hidden}:item));
}

/** A layout the contract accepts: 1–32 items, `modulo.nome` ids of at most 64 characters, no repeated card. */
export function validLayout(layout:BriefingLayout):boolean {
  return layout.length>=1&&layout.length<=BRIEFING_LAYOUT_LIMIT&&deduplicated(layout).length===layout.length;
}
