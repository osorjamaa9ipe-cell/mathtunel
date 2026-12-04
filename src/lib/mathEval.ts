type Token =
  | {type: 'num'; value: number}
  | {type: 'var'; name: string}
  | {type: 'op'; value: '+' | '-' | '*' | '/' | '^'}
  | {type: 'lparen'}
  | {type: 'rparen'};

type ExprNode =
  | {kind: 'num'; value: number}
  | {kind: 'var'; name: string}
  | {kind: 'unary'; op: '-'; arg: ExprNode}
  | {kind: 'bin'; op: '+' | '-' | '*' | '/' | '^'; left: ExprNode; right: ExprNode};

function normalizeInput(raw: string): string {
  return raw
    .trim()
    .replaceAll('−', '-')
    .replaceAll('–', '-')
    .replaceAll('·', '*')
    .replaceAll('×', '*')
    .replaceAll('²', '^2')
    .replaceAll('³', '^3')
    .replaceAll('⁴', '^4')
    .replaceAll('⁵', '^5')
    .replace(/\s+/g, '');
}

function tokenize(expr: string): Token[] {
  const s = normalizeInput(expr);
  if (!s) {
    throw new Error('Илэрхийлэл хоосон байна.');
  }

  const tokens: Token[] = [];
  let i = 0;

  while (i < s.length) {
    const ch = s[i];
    if (ch >= '0' && ch <= '9') {
      let j = i;
      let dots = 0;
      while (j < s.length && ((s[j] >= '0' && s[j] <= '9') || s[j] === '.')) {
        if (s[j] === '.') dots++;
        j++;
      }
      if (dots > 1) throw new Error('Тооны бичиглэл буруу байна.');
      const val = Number(s.slice(i, j));
      if (!Number.isFinite(val)) throw new Error('Тооны утга буруу байна.');
      tokens.push({type: 'num', value: val});
      i = j;
      continue;
    }

    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      tokens.push({type: 'var', name: ch.toLowerCase()});
      i++;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({type: 'op', value: ch});
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({type: 'lparen'});
      i++;
      continue;
    }

    if (ch === ')') {
      tokens.push({type: 'rparen'});
      i++;
      continue;
    }

    throw new Error(`Зөвшөөрөгдөхгүй тэмдэгт: "${ch}"`);
  }

  // Insert implicit multiplication tokens:
  // num -> var | lparen
  // var -> var | lparen | num
  // rparen -> var | num | lparen
  const withImplicit: Token[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const cur = tokens[k];
    withImplicit.push(cur);
    const next = tokens[k + 1];
    if (!next) continue;

    const leftCanMul = cur.type === 'num' || cur.type === 'var' || cur.type === 'rparen';
    const rightCanMul = next.type === 'var' || next.type === 'lparen' || (cur.type !== 'num' && next.type === 'num');
    if (leftCanMul && rightCanMul) {
      withImplicit.push({type: 'op', value: '*'});
    }
  }

  return withImplicit;
}

class Parser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    return this.tokens[this.pos++];
  }

  parse(): ExprNode {
    const node = this.parseAddSub();
    if (this.pos < this.tokens.length) {
      throw new Error('Илэрхийллийн бүтэц буруу байна.');
    }
    return node;
  }

  private parseAddSub(): ExprNode {
    let left = this.parseMulDiv();
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        this.consume();
        const right = this.parseMulDiv();
        left = {kind: 'bin', op: tok.value, left, right};
      } else {
        break;
      }
    }
    return left;
  }

  private parseMulDiv(): ExprNode {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        this.consume();
        const right = this.parseUnary();
        left = {kind: 'bin', op: tok.value, left, right};
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): ExprNode {
    const tok = this.peek();
    if (tok?.type === 'op' && tok.value === '+') {
      this.consume();
      return this.parseUnary();
    }
    if (tok?.type === 'op' && tok.value === '-') {
      this.consume();
      return {kind: 'unary', op: '-', arg: this.parseUnary()};
    }
    return this.parsePower();
  }

  private parsePower(): ExprNode {
    const base = this.parsePrimary();
    const tok = this.peek();
    if (tok?.type === 'op' && tok.value === '^') {
      this.consume();
      const exp = this.parseUnary();
      return {kind: 'bin', op: '^', left: base, right: exp};
    }
    return base;
  }

  private parsePrimary(): ExprNode {
    const tok = this.peek();
    if (!tok) {
      throw new Error('Илэрхийлэл дутуу байна.');
    }
    if (tok.type === 'num') {
      this.consume();
      return {kind: 'num', value: tok.value};
    }
    if (tok.type === 'var') {
      this.consume();
      return {kind: 'var', name: tok.name};
    }
    if (tok.type === 'lparen') {
      this.consume();
      const inner = this.parseAddSub();
      const close = this.peek();
      if (close?.type !== 'rparen') {
        throw new Error('Хаалт хаагдаагүй байна.');
      }
      this.consume();
      return inner;
    }
    throw new Error('Илэрхийллийн дараалал буруу байна.');
  }
}

function collectVars(node: ExprNode, out: Set<string>): void {
  if (node.kind === 'var') {
    out.add(node.name);
    return;
  }
  if (node.kind === 'unary') {
    collectVars(node.arg, out);
    return;
  }
  if (node.kind === 'bin') {
    collectVars(node.left, out);
    collectVars(node.right, out);
  }
}

function evalNode(node: ExprNode, env: Record<string, number>): number {
  if (node.kind === 'num') return node.value;
  if (node.kind === 'var') return env[node.name] ?? 0;
  if (node.kind === 'unary') return -evalNode(node.arg, env);

  const l = evalNode(node.left, env);
  const r = evalNode(node.right, env);
  switch (node.op) {
    case '+':
      return l + r;
    case '-':
      return l - r;
    case '*':
      return l * r;
    case '/':
      if (Math.abs(r) < 1e-12) throw new Error('Тэгд хуваах боломжгүй.');
      return l / r;
    case '^': {
      if (!Number.isInteger(r) || Math.abs(r) > 12) {
        throw new Error('Зэргийн илтгэгч бүхэл тоо байх ёстой.');
      }
      return Math.pow(l, r);
    }
  }
}

export function parseMathExpression(expr: string): {
  ast: ExprNode;
  vars: Set<string>;
} {
  const tokens = tokenize(expr);
  const ast = new Parser(tokens).parse();
  const vars = new Set<string>();
  collectVars(ast, vars);
  return {ast, vars};
}

const TEST_POINTS_BASE = [7.3, 11.7, 13.1, 17.9, 19.3, 23.7];

export interface FractionCheckResult {
  isValidSyntax: boolean;
  isCorrect: boolean;
  feedback: string;
}

export function checkSimplifiedFractionAnswer(
  rawStudentNum: string,
  rawStudentDen: string,
  expectedNum: string,
  expectedDen: string,
): FractionCheckResult {
  const sNumStr = rawStudentNum.trim();
  const sDenStr = rawStudentDen.trim() || '1';

  if (!sNumStr) {
    return {
      isValidSyntax: false,
      isCorrect: false,
      feedback: 'Хариугаа оруулаагүй байна.',
    };
  }

  let sNumParsed: {ast: ExprNode; vars: Set<string>};
  let sDenParsed: {ast: ExprNode; vars: Set<string>};
  let eNumParsed: {ast: ExprNode; vars: Set<string>};
  let eDenParsed: {ast: ExprNode; vars: Set<string>};

  try {
    sNumParsed = parseMathExpression(sNumStr);
    sDenParsed = parseMathExpression(sDenStr);
    eNumParsed = parseMathExpression(expectedNum);
    eDenParsed = parseMathExpression(expectedDen || '1');
  } catch (err) {
    return {
      isValidSyntax: false,
      isCorrect: false,
      feedback: err instanceof Error ? err.message : 'Бичиглэл буруу байна.',
    };
  }

  // Ensure student didn't introduce foreign variables
  const allowedVars = new Set([...eNumParsed.vars, ...eDenParsed.vars]);
  for (const v of [...sNumParsed.vars, ...sDenParsed.vars]) {
    if (!allowedVars.has(v)) {
      return {
        isValidSyntax: true,
        isCorrect: false,
        feedback: `Буруу хувьсагч (${v}) ашигласан байна.`,
      };
    }
  }

  const allVars = Array.from(allowedVars).sort();
  let validPoints = 0;
  let allEquivalent = true;
  let allReduced = true;

  for (let idx = 0; idx < TEST_POINTS_BASE.length; idx++) {
    const env: Record<string, number> = {};
    allVars.forEach((v, vIdx) => {
      env[v] = TEST_POINTS_BASE[idx] + vIdx * 3.17;
    });

    try {
      const sNumVal = evalNode(sNumParsed.ast, env);
      const sDenVal = evalNode(sDenParsed.ast, env);
      const eNumVal = evalNode(eNumParsed.ast, env);
      const eDenVal = evalNode(eDenParsed.ast, env);

      if (Math.abs(sDenVal) < 1e-9) {
        return {
          isValidSyntax: true,
          isCorrect: false,
          feedback: 'Хуваарь тэгтэй тэнцүү байж болохгүй.',
        };
      }
      if (Math.abs(eDenVal) < 1e-9) continue;

      validPoints++;
      const left = sNumVal * eDenVal;
      const right = eNumVal * sDenVal;
      const tol = 1e-5 * (Math.abs(left) + Math.abs(right) + 1);
      if (Math.abs(left - right) > tol) {
        allEquivalent = false;
        break;
      }

      // Verify fraction is actually simplified (ratio of student numerator to expected numerator is ±1)
      if (Math.abs(eNumVal) > 1e-6) {
        const ratio = sNumVal / eNumVal;
        if (Math.abs(Math.abs(ratio) - 1) > 1e-4) {
          allReduced = false;
        }
      }
    } catch (err) {
      return {
        isValidSyntax: false,
        isCorrect: false,
        feedback: err instanceof Error ? err.message : 'Илэрхийлэл тооцоолоход алдаа гарлаа.',
      };
    }
  }

  if (validPoints < 3 || !allEquivalent) {
    return {
      isValidSyntax: true,
      isCorrect: false,
      feedback: 'Бутархайн утга таарахгүй байна. Бодолтоо дахин нягтлаарай.',
    };
  }

  if (!allReduced) {
    return {
      isValidSyntax: true,
      isCorrect: false,
      feedback: 'Утга нь тэнцүү боловч эцсийн байдлаар бүрэн хураагдаагүй байна.',
    };
  }

  return {
    isValidSyntax: true,
    isCorrect: true,
    feedback: 'Зөв бодлоо!',
  };
}
