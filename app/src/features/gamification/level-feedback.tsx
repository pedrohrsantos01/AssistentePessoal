import {useEffect,type ReactNode} from 'react';
import {AccessibilityInfo,View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Touch,Type} from '../../ui/primitives.tsx';
import {levelProgress} from './domain/level.ts';

export function LevelSummary({totalXp,status}:{totalXp:number;status:ReactNode}) {
  const t=useTheme();
  const {level,earned,target}=levelProgress(totalXp);
  return <>
    <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:t.space.small,marginTop:t.space.micro}}>
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:t.space.small,borderWidth:t.metrics.border,
        borderColor:t.accent.line,borderRadius:t.metrics.pillRadius,paddingVertical:t.metrics.xpInset,paddingHorizontal:t.space.controlGap}}>
        <Type size="caption" mono tone="accent" medium>{pt.xpLevel(level)}</Type>
        <Type size="caption" mono tone="accent">{pt.totalXp(totalXp)}</Type>
      </View>
      {status}
    </View>
    <View accessible accessibilityRole="progressbar" accessibilityLabel={pt.levelProgress(level+1)}
      accessibilityValue={{min:0,max:target,now:earned,text:pt.levelXpRemaining(target-earned)}}
      style={{height:t.space.compact,borderRadius:t.metrics.pillRadius,backgroundColor:t.bg.track,overflow:'hidden'}}>
      <View style={{width:`${earned/target*100}%`,height:t.metrics.full,backgroundColor:t.accent.fill}}/>
    </View>
  </>;
}

export function LevelCelebration({level,dismiss}:{level:number;dismiss:()=>void}) {
  const t=useTheme();
  const insets=useSafeAreaInsets();
  const message=pt.levelReached(level);
  useEffect(()=>{AccessibilityInfo.announceForAccessibility(message);},[message]);

  return <View pointerEvents="box-none" style={{position:'absolute',top:insets.top+t.space.small,
    left:insets.left+t.space.large,right:insets.right+t.space.large,alignItems:'center'}}>
    <Touch accessibilityRole="button" accessibilityLabel={`${message}. ${pt.dismissLevelCelebration}`} onPress={dismiss}
      style={{alignSelf:'center',minHeight:t.metrics.touch,minWidth:t.metrics.touch,justifyContent:'center',
        paddingHorizontal:t.space.inputInset,paddingVertical:t.space.small,borderRadius:t.radius.inner,
        borderWidth:t.metrics.border,borderColor:t.accent.line,backgroundColor:t.bg.elevated}}>
      <Type size="context" semibold tone="accent">{message}</Type>
    </Touch>
  </View>;
}
