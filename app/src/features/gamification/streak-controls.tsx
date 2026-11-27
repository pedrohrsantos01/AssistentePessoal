import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Card,Type} from '../../ui/primitives.tsx';
import {PreferenceSwitch} from '../preferences/preference-switch.tsx';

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

export function StreakSettings({enabled,writable,remaining,onChange}:{enabled:boolean;writable:boolean;remaining:number;onChange:(value:boolean)=>void}) {
  const t=useTheme();
  return <View style={{gap:t.space.small}}>
    <Type size="caption" mono medium header tone="secondary" style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.gamification}</Type>
    <Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.tiny}}>
      <PreferenceSwitch label={pt.streaksSetting} description={pt.streaksHelp} checked={enabled} disabled={!writable} onPress={()=>onChange(!enabled)}/>
      {enabled&&<Type size="caption" tone="secondary">{pt.streakProtectionsRemaining(remaining)}</Type>}
    </Card>
  </View>;
}
