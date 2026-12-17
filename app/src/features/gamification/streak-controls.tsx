import {useState,type ReactNode} from 'react';
import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Button,Card,Input,SwitchRow,Touch,Type} from '../../ui/primitives.tsx';
import {ACHIEVEMENTS,type AchievementProgress} from './achievements.ts';

export function GlobalStreak({count}:{count:number}) {
  const t=useTheme();
  return <View style={{borderWidth:t.metrics.border,borderColor:t.border.decorative,borderRadius:t.metrics.pillRadius,
    paddingVertical:t.metrics.xpInset,paddingHorizontal:t.space.controlGap}}>
    <Type size="caption" mono accessibilityLabel={pt.globalStreak(count)}>{pt.globalStreak(count)}</Type>
  </View>;
}

export function StreakProtectionNotice({day,provisional}:{day:string;provisional:boolean}) {
  const t=useTheme();
  const date=day.slice(8,10)+'/'+day.slice(5,7);
  return <Card decorated={false} style={{flexDirection:'row',alignItems:'flex-start',gap:t.space.small,padding:t.space.inputInset}}>
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Type>{pt.streakProtectionIcon}</Type></View>
    <View accessibilityLiveRegion="polite" style={{flex:1}}><Type size="context">{provisional?pt.streakProtectionPending(date):pt.streakProtectionUsed(date)}</Type></View>
  </Card>;
}

export function StreakSettings({enabled,writable,remaining,achievements,reminderTime,onChange,onReminderChange,notice}:{
  enabled:boolean;writable:boolean;remaining:number;achievements:readonly AchievementProgress[];reminderTime:string|null;
  onChange:(value:boolean)=>void;onReminderChange:(time:string|null)=>boolean;notice:ReactNode;
}) {
  const t=useTheme();
  const [expanded,setExpanded]=useState(false);
  const [draft,setDraft]=useState<string|null>(null);
  const time=(draft??reminderTime??'').trim();
  const save=(value:string|null)=>{if(onReminderChange(value)) setDraft(null);};
  return <View style={{gap:t.space.small}}>
    <Type size="caption" mono medium header tone="secondary" style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.gamificationSection}</Type>
    <Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.tiny}}>
      <SwitchRow label={pt.streaksSetting} description={pt.streaksHelp} checked={enabled} disabled={!writable} onPress={()=>onChange(!enabled)}/>
      {enabled&&<>
        <Type size="caption" tone="secondary">{pt.streakProtectionsRemaining(remaining)}</Type>
        <View style={{gap:t.space.small,paddingVertical:t.space.compact}}>
          <Input label={pt.streakReminderTime} caption={pt.streakReminderFormat} value={draft??reminderTime??''}
            onChangeText={setDraft} maxLength={5} editable={writable}/>
          <Button compact secondary label={pt.streakReminderSaved} disabled={!writable||!time||time===reminderTime} onPress={()=>save(time)}/>
          {reminderTime!==null&&<Button compact secondary label={pt.streakReminderOff} disabled={!writable} onPress={()=>save(null)}/>}
          {notice}
        </View>
      </>}
      <Touch onPress={()=>setExpanded(value=>!value)} accessibilityRole="button" accessibilityLabel={pt.achievements}
        accessibilityState={{expanded}} style={{minHeight:t.metrics.preferenceRow,
          justifyContent:'space-between',alignItems:'center',flexDirection:'row',gap:t.space.small}}>
        <Type>{pt.achievements}</Type>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Type tone="secondary">{expanded?pt.minus:pt.plus}</Type></View>
      </Touch>
      {expanded&&(achievements.length?achievements.map(({code,pending})=>{
        const title=pt.achievementTitles[code],status=pending?pt.achievementPending:pt.rewardXp(ACHIEVEMENTS[code]);
        return <View key={code} accessible accessibilityLabel={pt.achievementLabel(title,status)} style={{
          paddingVertical:t.space.small,gap:t.space.tiny,borderTopWidth:t.metrics.border,borderTopColor:t.border.decorative}}>
          <Type size="context">{title}</Type>
          <Type size="caption" tone={pending?'secondary':'accent'}>{status}</Type>
        </View>;
      }):<Type size="caption" tone="secondary" style={{paddingBottom:t.space.small}}>{pt.achievementsEmpty}</Type>)}
    </Card>
  </View>;
}
