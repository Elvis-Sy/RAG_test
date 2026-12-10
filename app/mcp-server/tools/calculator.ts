const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  abs: Math.abs,
  round: (x: number, digits = 0) => {
    const factor = 10 ** digits;
    return Math.round(x * factor) / factor;
  },
  min: Math.min,
  max: Math.max,
  sqrt: Math.sqrt,
  log: Math.log,
  exp: Math.exp,
};
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };
const MAX_EXPONENT = 100;
const MAX_LENGTH = 300;

type Token = { kind: "num"; value: number } | { kind: "name"; value: string } | { kind: "op"; value: string };

function tokenize(expression: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /\s*(?:(\d+(?:\.\d*)?|\.\d+)|([A-Za-z_]\w*)|(\*\*|\/\/|[-+*/%(),]))/y;
  let index = 0;
  while (index < expression.length) {
    pattern.lastIndex = index;
    const match = pattern.exec(expression);
    if (!match) {
      if (expression.slice(index).trim() === "") break;
      throw new Error(`Caractère non autorisé à la position ${index} : « ${expression[index]} »`);
    }
    if (match[1] !== undefined) tokens.push({ kind: "num", value: Number(match[1]) });
    else if (match[2] !== undefined) tokens.push({ kind: "name", value: match[2] });
    else if (match[3] !== undefined) tokens.push({ kind: "op", value: match[3] });
    index = pattern.lastIndex;
  }
  return tokens;
}

class Parser {
  private position = 0;
  constructor(private readonly tokens: Token[]) {}

  parse(): number {
    const value = this.expr();
    if (this.position < this.tokens.length) throw new Error("Expression invalide : éléments en trop.");
    return value;
  }

  private peek(): Token | undefined {
    return this.tokens[this.position];
  }

  private acceptOp(...ops: string[]): string | undefined {
    const token = this.peek();
    if (token?.kind === "op" && ops.includes(token.value)) {
      this.position++;
      return token.value;
    }
    return undefined;
  }

  private expectOp(op: string): void {
    if (!this.acceptOp(op)) throw new Error(`Expression invalide : « ${op} » attendu.`);
  }

  private expr(): number {
    let value = this.term();
    for (let op = this.acceptOp("+", "-"); op; op = this.acceptOp("+", "-")) {
      value = op === "+" ? value + this.term() : value - this.term();
    }
    return value;
  }

  private term(): number {
    let value = this.unary();
    for (let op = this.acceptOp("*", "/", "//", "%"); op; op = this.acceptOp("*", "/", "//", "%")) {
      const right = this.unary();
      if (op !== "*" && right === 0) throw new Error("Division par zéro.");
      if (op === "*") value *= right;
      else if (op === "/") value /= right;
      else if (op === "//") value = Math.floor(value / right);
      else value = ((value % right) + right) % right; // Python modulo (sign of the divisor)
    }
    return value;
  }

  private unary(): number {
    const op = this.acceptOp("+", "-");
    if (op) return op === "-" ? -this.unary() : this.unary();
    return this.power();
  }

  private power(): number {
    const base = this.primary();
    if (this.acceptOp("**")) {
      const exponent = this.unary();
      if (Math.abs(exponent) > MAX_EXPONENT) throw new Error(`Exposant trop grand (max ${MAX_EXPONENT}).`);
      return base ** exponent;
    }
    return base;
  }

  private primary(): number {
    const token = this.peek();
    if (!token) throw new Error("Expression invalide : fin inattendue.");
    this.position++;
    if (token.kind === "num") return token.value;
    if (token.kind === "name") {
      if (token.value in CONSTANTS) return CONSTANTS[token.value];
      const fn = FUNCTIONS[token.value];
      if (!fn) throw new Error(`Nom non autorisé : ${token.value}`);
      this.expectOp("(");
      const args = [this.expr()];
      while (this.acceptOp(",")) args.push(this.expr());
      this.expectOp(")");
      return fn(...args);
    }
    if (token.value === "(") {
      const value = this.expr();
      this.expectOp(")");
      return value;
    }
    throw new Error(`Expression invalide près de « ${token.value} ».`);
  }
}

export function calculate(expression: string): { expression: string; result: number } {
  const cleaned = expression.trim();
  if (!cleaned) throw new Error("Expression vide.");
  if (cleaned.length > MAX_LENGTH) throw new Error(`Expression trop longue (max ${MAX_LENGTH} caractères).`);
  const result = new Parser(tokenize(cleaned.replaceAll("^", "**"))).parse();
  if (!Number.isFinite(result)) throw new Error("Résultat non fini (débordement ou opération invalide).");
  return { expression: cleaned, result: Math.round(result * 1e10) / 1e10 };
}

export function computeStats(values: number[]) {
  if (values.length === 0) throw new Error("La liste de valeurs est vide.");
  const sorted = [...values].sort((a, b) => a - b);
  const n = values.length;
  const sum = values.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const variance = n > 1 ? values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1) : 0;
  const r = (x: number) => Math.round(x * 1e4) / 1e4;
  return {
    count: n,
    sum: r(sum),
    mean: r(mean),
    median: r(median),
    min: sorted[0],
    max: sorted[n - 1],
    stdev: r(Math.sqrt(variance)),
  };
}
