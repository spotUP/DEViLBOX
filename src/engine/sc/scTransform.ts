/**
 * Reads the value formula of a SuperCollider GUI action, e.g. "((value)*(10000-50))+50". The formula comes out
 * of a song's source text, so it is calculated here and never run as code. Numbers, `value`, + - * / % ** and
 * brackets, with the usual precedence. Anything else gives null.
 */
export function scTransform(source: string): ((value: number) => number) | null {
  if (source.length > 500) return null;
  const tokens = source.match(/\s+|\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|\*\*|[-+*/%()]|value\b|[^]/gi)
    ?.filter((t) => t.trim()) ?? [];
  let at = 0;
  type Fn = (v: number) => number;
  const fail = (): never => { throw new SyntaxError(source); };

  const atom = (): Fn => {
    const t = tokens[at++];
    if (t === '(') {
      const inner = sum();
      return tokens[at++] === ')' ? inner : fail();
    }
    if (t === 'value') return (v) => v;
    if (t === '-') { const x = atom(); return (v) => -x(v); }
    if (t === '+') return atom();
    if (t === undefined || !/^\.?\d/.test(t)) return fail();
    const n = Number(t);
    return () => n;
  };
  const power = (): Fn => {
    const base = atom();
    if (tokens[at] !== '**') return base;
    at++;
    const exponent = power();
    return (v) => base(v) ** exponent(v);
  };
  const product = (): Fn => {
    let left = power();
    while (['*', '/', '%'].includes(tokens[at])) {
      const op = tokens[at++], a = left, b = power();
      left = op === '*' ? (v) => a(v) * b(v) : op === '/' ? (v) => a(v) / b(v) : (v) => a(v) % b(v);
    }
    return left;
  };
  const sum = (): Fn => {
    let left = product();
    while (tokens[at] === '+' || tokens[at] === '-') {
      const op = tokens[at++], a = left, b = product();
      left = op === '+' ? (v) => a(v) + b(v) : (v) => a(v) - b(v);
    }
    return left;
  };

  try {
    const fn = sum();
    return at === tokens.length ? fn : null;
  } catch { return null; }
}
