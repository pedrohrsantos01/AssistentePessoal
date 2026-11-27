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

export function StreakSettings({enabled,writable,onChange}:{enabled:boolean;writable:boolean;onChange:(value:boolean)=>void}) {
  const t=useTheme();
  return <View style={{gap:t.space.small}}>
    <Type size="caption" mono medium header tone="secondary" style={{letterSpacing:t.metrics.sectionLetter,marginHorizontal:t.space.micro}}>{pt.gamification}</Type>
    <Card decorated={false} style={{paddingHorizontal:t.space.inputInset,paddingVertical:t.space.tiny}}>
      <PreferenceSwitch label={pt.streaksSetting} description={pt.streaksHelp} checked={enabled} disabled={!writable} onPress={()=>onChange(!enabled)}/>
    </Card>
  </View>;
}
