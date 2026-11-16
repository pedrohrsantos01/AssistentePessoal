import {Text,View} from 'react-native';
import {useTheme} from '../theme/theme.tsx';
import {pt} from '../i18n/pt-BR.ts';
// Q175/Q213: build flag for the internal-test exception. Read as a literal so Expo inlines it at build time.
export function testEnvironmentEnabled():boolean {return process.env.EXPO_PUBLIC_RITMO_TEST_ENVIRONMENT==='1';}
// Fixed, non-dismissible strip; it never captures touches and conveys the warning by icon and text, not only color.
// Plain Text (not primitives' Type) keeps primitives -> banner free of an import cycle.
export function TestEnvironmentBanner({enabled=testEnvironmentEnabled()}:{enabled?:boolean}) {
 const t=useTheme();if(!enabled)return null;
 const text={includeFontPadding:false,fontSize:t.typeSize.label,lineHeight:t.typeSize.label*t.line.body} as const;
 return <View testID="test-environment-banner" pointerEvents="none" accessible accessibilityRole="text" accessibilityLabel={pt.testEnvironment} style={{flexDirection:'row',alignItems:'center',gap:t.space.small,paddingHorizontal:t.space.inputInset,paddingVertical:t.space.compact,backgroundColor:t.bg.warning,borderBottomWidth:t.metrics.border,borderBottomColor:t.status.warning}}>
  <Text style={{...text,fontFamily:t.fonts.body.bold,color:t.status.warning}}>{pt.symbols.warning}</Text>
  <Text style={{...text,flex:1,fontFamily:t.fonts.body.semibold,color:t.text.primary}}>{pt.testEnvironment}</Text>
 </View>;
}
