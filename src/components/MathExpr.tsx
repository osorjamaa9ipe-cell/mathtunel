import type {ReactNode} from 'react';

interface MathExprProps {
  expr: string;
  className?: string;
}

/**
 * Renders algebraic expressions such as "12x^3", "x^2 - 9", or "2(m + 3)"
 * with proper typographic minus signs and superscript exponents.
 */
export function MathExpr({expr, className = ''}: MathExprProps) {
  const cleaned = expr.trim().replace(/\*/g, '·');
  if (!cleaned) return null;

  const nodes: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (ch === '^') {
      i++;
      if (cleaned[i] === '(') {
        const end = cleaned.indexOf(')', i + 1);
        const exp = end === -1 ? cleaned.slice(i + 1) : cleaned.slice(i + 1, end);
        nodes.push(
          <sup key={key++} className="text-[0.72em] leading-none font-semibold ml-[0.5px]">
            {exp}
          </sup>,
        );
        i = end === -1 ? cleaned.length : end + 1;
      } else {
        let j = i;
        if (cleaned[j] === '-') j++;
        while (j < cleaned.length && cleaned[j] >= '0' && cleaned[j] <= '9') {
          j++;
        }
        const exp = cleaned.slice(i, j);
        nodes.push(
          <sup key={key++} className="text-[0.72em] leading-none font-semibold ml-[0.5px]">
            {exp}
          </sup>,
        );
        i = j;
      }
      continue;
    }

    if (ch === '-') {
      nodes.push(<span key={key++}>−</span>);
      i++;
      continue;
    }

    let j = i;
    while (j < cleaned.length && cleaned[j] !== '^' && cleaned[j] !== '-') {
      j++;
    }
    nodes.push(<span key={key++}>{cleaned.slice(i, j)}</span>);
    i = j;
  }

  return (
    <span className={`font-mono tracking-tight ${className}`}>
      {nodes}
    </span>
  );
}

interface MathFractionProps {
  numerator: string;
  denominator: string;
  size?: 'sm' | 'md' | 'lg';
  hideUnitDenominator?: boolean;
  className?: string;
}

export function MathFraction({
  numerator,
  denominator,
  size = 'md',
  hideUnitDenominator = true,
  className = '',
}: MathFractionProps) {
  const num = numerator.trim();
  const den = denominator.trim() || '1';

  const sizeClass =
    size === 'lg'
      ? 'text-lg sm:text-xl'
      : size === 'sm'
        ? 'text-xs sm:text-sm'
        : 'text-base';

  if (hideUnitDenominator && den === '1') {
    return (
      <span className={`inline-flex items-center font-semibold text-slate-900 ${sizeClass} ${className}`}>
        <MathExpr expr={num} />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex flex-col items-center justify-center align-middle leading-snug text-slate-900 ${sizeClass} ${className}`}
    >
      <span className="px-2 pb-1 border-b-[1.5px] border-slate-800 text-center font-semibold">
        <MathExpr expr={num} />
      </span>
      <span className="px-2 pt-1 text-center font-semibold">
        <MathExpr expr={den} />
      </span>
    </span>
  );
}
