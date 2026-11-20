package dev.ritmo.tasks.domain;

import java.math.BigInteger;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Title expression (REQ-TAR-008a, Q200), mirrored by app/src/features/tasks/domain/expression.ts:
 * first "=" to the next "=" or the end, restricted recursive-descent parser over + - * / ( ),
 * "." or "," as single decimal separator, exact rationals, no eval. Invalid input gives empty.
 * Result in pt-BR: integer without decimals, otherwise 2 decimals half away from zero, no thousands separator (Q225).
 */
public final class TaskExpression {
    private TaskExpression() {}
    public static final int MAX=500;
    private static final Pattern NUMBER=Pattern.compile("([0-9]+)(?:[.,]([0-9]+))?");
    private static final Pattern SPACE=Pattern.compile("\\p{IsWhite_Space}");

    public record Result(String expression,String result) {}
    private record Rational(BigInteger n,BigInteger d) {
        static Rational of(BigInteger n,BigInteger d) {
            if(d.signum()==0) throw new Invalid();
            if(d.signum()<0) { n=n.negate(); d=d.negate(); }
            BigInteger g=n.gcd(d);
            return g.compareTo(BigInteger.ONE)>0?new Rational(n.divide(g),d.divide(g)):new Rational(n,d);
        }
    }
    private static final class Invalid extends RuntimeException {
        Invalid() { super(null,null,false,false); }
    }

    public static Optional<Result> evaluate(String title) {
        int start=title.indexOf('=');
        if(start<0) return Optional.empty();
        int end=title.indexOf('=',start+1);
        String expression=title.substring(start+1,end<0?title.length():end);
        if(expression.length()>MAX) return Optional.empty();
        try { return Optional.of(new Result(expression,format(new Parser(expression).parse()))); }
        catch(RuntimeException | StackOverflowError e) { return Optional.empty(); }
    }

    private static String format(Rational value) {
        if(value.d().equals(BigInteger.ONE)) return value.n().toString();
        boolean negative=value.n().signum()<0;
        BigInteger two=BigInteger.TWO;
        BigInteger cents=value.n().abs().multiply(BigInteger.valueOf(200)).add(value.d()).divide(two.multiply(value.d()));
        String digits=String.format("%3s",cents.toString()).replace(' ','0');
        String text=digits.substring(0,digits.length()-2)+","+digits.substring(digits.length()-2);
        return negative&&cents.signum()!=0?"-"+text:text;
    }

    private static final class Parser {
        private final String source;
        private int index;
        Parser(String source) { this.source=source; }

        Rational parse() {
            Rational value=expression();
            skip();
            if(index!=source.length()) throw new Invalid();
            return value;
        }
        private void skip() { while(index<source.length()&&SPACE.matcher(source.substring(index,index+1)).matches()) index++; }
        private int peek() { skip(); return index<source.length()?source.charAt(index):-1; }
        private Rational expression() {
            Rational value=term();
            for(int op=peek();op=='+'||op=='-';op=peek()) {
                index++;
                Rational right=term();
                BigInteger left=value.n().multiply(right.d()),other=right.n().multiply(value.d());
                value=Rational.of(op=='+'?left.add(other):left.subtract(other),value.d().multiply(right.d()));
            }
            return value;
        }
        private Rational term() {
            Rational value=factor();
            for(int op=peek();op=='*'||op=='/';op=peek()) {
                index++;
                Rational right=factor();
                value=op=='*'?Rational.of(value.n().multiply(right.n()),value.d().multiply(right.d()))
                        :Rational.of(value.n().multiply(right.d()),value.d().multiply(right.n()));
            }
            return value;
        }
        private Rational factor() {
            int next=peek();
            if(next=='+'||next=='-') {
                index++;
                Rational value=factor();
                return next=='-'?new Rational(value.n().negate(),value.d()):value;
            }
            if(next=='(') {
                index++;
                Rational value=expression();
                if(peek()!=')') throw new Invalid();
                index++;
                return value;
            }
            return number();
        }
        private Rational number() {
            Matcher match=NUMBER.matcher(source).region(index,source.length());
            if(!match.lookingAt()) throw new Invalid();
            index=match.end();
            String fraction=match.group(2)==null?"":match.group(2);
            return Rational.of(new BigInteger(match.group(1)+fraction),BigInteger.TEN.pow(fraction.length()));
        }
    }
}
