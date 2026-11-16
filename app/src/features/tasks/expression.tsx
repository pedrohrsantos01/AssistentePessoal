import {View} from 'react-native';
import {pt} from '../../i18n/pt-BR.ts';
import {useTheme} from '../../theme/theme.tsx';
import {Type} from '../../ui/primitives.tsx';
import {evaluateTitleExpression} from './domain/expression.ts';
// REQ-TAR-008a / Q200: the result of the first "=" expression is shown beside the title, which is never replaced.
// An invalid expression shows only the text, without error. Used by the list, the Briefing card and the edit screen.

export function expressionLabel(label:string,title:string):string {
  const expression=evaluateTitleExpression(title);
  return expression?pt.taskExpressionLabel(label,expression.result):label;
}

/** Edit screen: the result of the title being typed, announced politely; nothing when the expression is invalid. */
export function ExpressionResult({title}:{title:string}) {
  const expression=evaluateTitleExpression(title);
  if(!expression) return null;
  return <Type mono semibold tone="accent" accessibilityLabel={pt.taskExpressionResult(expression.result)}>{pt.taskExpression(expression.result)}</Type>;
}

export function TaskTitle({title,struck=false}:{title:string;struck?:boolean}) {
  const t=useTheme(),expression=evaluateTitleExpression(title);
  const text=<Type style={{flexShrink:1,lineHeight:t.typeSize.body*t.line.row,textDecorationLine:struck?'line-through':'none'}}>{title}</Type>;
  if(!expression) return text;
  return <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',columnGap:t.space.small}}>
    {text}<Type mono semibold tone="accent">{pt.taskExpression(expression.result)}</Type>
  </View>;
}
