import type {ReactNode} from 'react';
import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Banner,Button,Card,Page,SwitchRow,Type} from '../../ui/primitives.tsx';
import type {BriefingLayout} from '../../core/sync/protocol.ts';
import {configurableEntries,moveCard,setCardHidden} from './domain/layout.ts';

/**
 * REQ-BRF-004 (Q146, Q361): "Organizar cards". Up and down buttons and a show/hide switch per card; every change is one
 * local `profile.patch` of the whole list, synced like the other preferences. "Voltar à ordem automática" writes null and
 * only shows while there is a saved order.
 */
export function BriefingLayoutScreen({layout,writable,error,save,back,footer,notice}:{layout:BriefingLayout|null;writable:boolean;error:string|null;
 save:(layout:BriefingLayout|null)=>boolean;back:()=>void;footer:ReactNode;notice?:ReactNode}) {
 const t=useTheme(),entries=configurableEntries(layout);
 return <Page back={back} footer={footer}>{notice}
  <Type size="title" semibold header>{pt.briefingCards}</Type>
  <Type tone="secondary">{pt.briefingCardsIntro}</Type>
  <View accessibilityLiveRegion="polite"><Type size="status" tone="secondary">{layout===null?pt.briefingCardsAutomatic:pt.briefingCardsCustom}</Type></View>
  <Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.tiny,gap:t.space.none}}>
   {entries.map(({card,hidden},index)=>{
    const name=pt.briefingCardNames[card];
    return <View key={card} style={{paddingBottom:t.space.small,borderTopWidth:index?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}>
     <SwitchRow label={name} description={pt.briefingCardDescriptions[card]} checked={!hidden} disabled={!writable}
      onPress={()=>save(setCardHidden(layout,card,!hidden))}/>
     <View style={{flexDirection:'row',gap:t.space.small}}>
      <Button compact secondary label={pt.moveCardUp(name)} displayLabel={pt.moveUp} disabled={!writable||index===0}
       onPress={()=>save(moveCard(layout,card,-1))} style={{flex:1}}/>
      <Button compact secondary label={pt.moveCardDown(name)} displayLabel={pt.moveDown} disabled={!writable||index===entries.length-1}
       onPress={()=>save(moveCard(layout,card,1))} style={{flex:1}}/>
     </View>
    </View>;
   })}
  </Card>
  {error&&<Banner message={error} error/>}
  {layout!==null&&<Button secondary label={pt.briefingCardsReset} disabled={!writable} onPress={()=>save(null)}/>}
 </Page>;
}
