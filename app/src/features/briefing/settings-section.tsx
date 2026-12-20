import {useState,type ReactNode} from 'react';
import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Button,Card,Input,SwitchRow,Touch,Type} from '../../ui/primitives.tsx';
import {DEFAULT_BRIEFING_TIME} from './domain/preferences.ts';

/**
 * "Briefing" in Ajustes: the morning briefing, turned off in one tap (REQ-BRF-007), with its time like the streak
 * reminder (REQ-BRF-006, Q148), and the way into "Organizar cards" (REQ-BRF-004).
 */
export function BriefingSettings({time,writable,onTimeChange,openCards,notice}:{time:string|null;writable:boolean;
 onTimeChange:(time:string|null)=>boolean;openCards:()=>void;notice:ReactNode}) {
 const t=useTheme(),[draft,setDraft]=useState<string|null>(null),[lastTime,setLastTime]=useState(time??DEFAULT_BRIEFING_TIME);
 const typed=(draft??time??'').trim();
 const save=(value:string|null)=>{
  if(time!==null) setLastTime(time);
  if(onTimeChange(value)) setDraft(null);
 };
 return <View style={{gap:t.space.small}}>
  <Type size="caption" mono medium header tone="secondary" style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.briefingSection}</Type>
  <Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.tiny,gap:t.space.none}}>
   <SwitchRow label={pt.briefingMorning} description={pt.briefingMorningHelp} checked={time!==null} disabled={!writable}
    onPress={()=>save(time===null?lastTime:null)}/>
   {time!==null&&<View style={{gap:t.space.small,paddingVertical:t.space.compact}}>
    <Input label={pt.briefingTime} caption={pt.briefingTimeFormat} value={draft??time} onChangeText={setDraft} maxLength={5} editable={writable}/>
    <Button compact secondary label={pt.briefingTimeSave} disabled={!writable||!typed||typed===time} onPress={()=>save(typed)}/>
    {notice}
   </View>}
   <Touch accessibilityRole="button" accessibilityLabel={pt.briefingCards} onPress={openCards}
    style={{minHeight:t.metrics.preferenceRow,paddingVertical:t.space.small,flexDirection:'row',alignItems:'center',gap:t.space.medium,
     borderTopWidth:t.metrics.border,borderTopColor:t.border.decorative}}>
    <Type style={{flex:1}}>{pt.briefingCards}</Type>
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Type tone="secondary">{pt.symbols.chevron}</Type></View>
   </Touch>
  </Card>
 </View>;
}
