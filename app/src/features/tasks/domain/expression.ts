// Title expression (REQ-TAR-008a, Q200): from the first "=" to the next "=" or the end; only the
// first one. Restricted recursive-descent parser over + - * / ( ), "." or "," as the single decimal
// separator of a number, exact rational arithmetic (BigInt), never eval. Division by zero and any
// other invalid input give no result and never throw. Result in pt-BR: integer without decimals,
// otherwise 2 decimals rounded half away from zero, no thousands separator (Q225, 16/11/2026).
// The expression is bounded by the title limit (500), which also bounds recursion depth.
export const EXPRESSION_MAX=500;

type Rational={n:bigint;d:bigint};
class Invalid extends Error {}

const gcd=(a:bigint,b:bigint):bigint=>{let x=a<0n?-a:a,y=b;while(y!==0n) [x,y]=[y,x%y];return x;};
function rational(n:bigint,d:bigint):Rational {
  if(d===0n) throw new Invalid();
  if(d<0n) {n=-n;d=-d;}
  const g=gcd(n,d);
  return g>1n?{n:n/g,d:d/g}:{n,d};
}

class Parser {
  private index=0;
  constructor(private readonly source:string) {}
  parse():Rational {
    const value=this.expression();
    this.skip();
    if(this.index!==this.source.length) throw new Invalid();
    return value;
  }
  private skip() {while(this.index<this.source.length&&/\p{White_Space}/u.test(this.source[this.index]!)) this.index++;}
  private peek():string|undefined {this.skip();return this.source[this.index];}
  private expression():Rational {
    let value=this.term();
    for(let op=this.peek();op==='+'||op==='-';op=this.peek()) {
      this.index++;
      const right=this.term();
      value=rational(op==='+'?value.n*right.d+right.n*value.d:value.n*right.d-right.n*value.d,value.d*right.d);
    }
    return value;
  }
  private term():Rational {
    let value=this.factor();
    for(let op=this.peek();op==='*'||op==='/';op=this.peek()) {
      this.index++;
      const right=this.factor();
      value=op==='*'?rational(value.n*right.n,value.d*right.d):rational(value.n*right.d,value.d*right.n);
    }
    return value;
  }
  private factor():Rational {
    const next=this.peek();
    if(next==='+'||next==='-') {
      this.index++;
      const value=this.factor();
      return next==='-'?{n:-value.n,d:value.d}:value;
    }
    if(next==='(') {
      this.index++;
      const value=this.expression();
      if(this.peek()!==')') throw new Invalid();
      this.index++;
      return value;
    }
    return this.number();
  }
  private number():Rational {
    const match=/^([0-9]+)(?:[.,]([0-9]+))?/.exec(this.source.slice(this.index));
    if(!match) throw new Invalid();
    this.index+=match[0].length;
    const fraction=match[2]??'';
    return rational(BigInt(match[1]!+fraction),10n**BigInt(fraction.length));
  }
}

function format({n,d}:Rational):string {
  if(d===1n) return n.toString();
  const negative=n<0n,absolute=negative?-n:n;
  const cents=(absolute*200n+d)/(2n*d); // half away from zero
  const digits=cents.toString().padStart(3,'0');
  const text=digits.slice(0,-2)+','+digits.slice(-2);
  return negative&&cents!==0n?'-'+text:text;
}

export function evaluateTitleExpression(title:string):{expression:string;result:string}|null {
  const start=title.indexOf('=');
  if(start<0) return null;
  const end=title.indexOf('=',start+1);
  const expression=title.slice(start+1,end<0?undefined:end);
  if(expression.length>EXPRESSION_MAX) return null;
  try {
    return {expression,result:format(new Parser(expression).parse())};
  } catch {
    return null; // invalid input of any kind shows the title as it is (REQ-TAR-008a)
  }
}
