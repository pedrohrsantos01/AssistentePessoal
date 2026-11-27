import {View} from 'react-native';
import {useTheme} from '../../theme/theme.tsx';
import {Touch,Type} from '../../ui/primitives.tsx';

export function PreferenceSwitch({label,description,checked,disabled,separated=false,onPress}:{
  label:string;description:string;checked:boolean;disabled:boolean;separated?:boolean;onPress:()=>void;
}) {
  const t=useTheme();
  return <Touch accessibilityRole="switch" accessibilityLabel={label} accessibilityHint={description}
    accessibilityState={{checked,disabled}} disabled={disabled} dimWhenDisabled={false} onPress={onPress}
    style={{minHeight:t.metrics.preferenceRow,paddingVertical:t.space.small,gap:t.space.medium,flexDirection:'row',
      alignItems:'center',borderTopWidth:separated?t.metrics.border:t.space.none,borderTopColor:t.border.decorative}}>
    <View style={{flex:1,gap:t.space.tiny}}>
      <Type>{label}</Type><Type size="status" tone="secondary" style={{lineHeight:t.typeSize.status*t.line.context}}>{description}</Type>
    </View>
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{width:t.metrics.switchWidth,height:t.metrics.switchHeight,
      borderRadius:t.metrics.switchRadius,backgroundColor:checked?t.accent.fill:t.bg.track,borderWidth:t.metrics.border,
      borderColor:checked?t.accent.fill:t.border.switchTrack,opacity:disabled?t.metrics.disabledOpacity:1}}>
      <View style={{position:'absolute',top:t.metrics.switchInset-t.metrics.border,
        left:(checked?t.metrics.switchOnInset:t.metrics.switchInset)-t.metrics.border,width:t.metrics.switchKnob,height:t.metrics.switchKnob,
        borderRadius:t.metrics.switchRadius,backgroundColor:checked?t.text.onAccent:t.switchOffKnob}}/>
    </View>
  </Touch>;
}
