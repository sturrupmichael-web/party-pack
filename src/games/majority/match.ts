/**
 * Does what somebody typed count as one of the answers on the board? People
 * type fast and word things their own way, so this is generous: it ignores
 * filler words, plurals and -ing/-ed endings, forgives small typos, and lets
 * a longer sentence count when it contains an accepted wording.
 */
export interface Answer {
  /** What the TV shows. */
  text: string;
  /** Other wordings that count. */
  also: string[];
}

const FILLER = new Set(
  'a an the my your their his her our its to of in on at for from with and or is are was be been being it that this they them you i we he she someone somebody something people person having have has getting get gets got too very really just so im youre theyre theres'.split(' '),
);

/** Trim common endings so snore, snores, snored and snoring all agree. */
export function stem(w: string): string {
  let s = w;
  if (s.length > 4 && s.endsWith('ies')) s = `${s.slice(0, -3)}y`;
  else if (s.length > 4 && /(ss|x|z|ch|sh)es$/.test(s)) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1);
  if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2);
  if (s.length > 3 && /([bdfgklmnprt])\1$/.test(s)) s = s.slice(0, -1);
  if (s.length > 3 && s.endsWith('e')) s = s.slice(0, -1);
  if (s.length > 3 && s.endsWith('y')) s = `${s.slice(0, -1)}i`;
  return s;
}

export function tokens(text: string): string[] {
  const words = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’.-]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const kept = words.filter((w) => !FILLER.has(w));
  // "Being on it" is all filler: keep it rather than match on nothing.
  return (kept.length ? kept : words).map(stem);
}

/** Edits between two words, counting a swapped pair of letters as one. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** 2 = the same, 1 = close enough to be a typo, 0 = different. */
function same(a: string, b: string): 0 | 1 | 2 {
  if (a === b) return 2;
  const n = Math.min(a.length, b.length);
  if (n < 5 || a[0] !== b[0] || Math.abs(a.length - b.length) > 2) return 0;
  return distance(a, b) <= (n >= 8 ? 2 : 1) ? 1 : 0;
}

/** How well a guess fits one accepted wording. 0 = not at all. */
function score(guess: string[], phrase: string[]): number {
  const whole = same(guess.join(''), phrase.join(''));
  if (whole) return whole === 2 ? 1000 : 500;
  let exact = true;
  for (const p of phrase) {
    const best = Math.max(0, ...guess.map((g) => same(g, p)));
    if (!best) return 0;
    if (best === 1) exact = false;
  }
  // The accepted wording is inside a longer answer: longer wordings are surer.
  return (exact ? 100 : 50) + Math.min(9, phrase.length) * 5;
}

/**
 * The answer this guess counts as, or null. When a guess fits two answers
 * equally well, one that's still hidden wins, then the more popular one.
 */
export function findAnswer(answers: Answer[], text: string, shown: boolean[] = []): number | null {
  const guess = tokens(text);
  if (!guess.length) return null;
  let best: number | null = null;
  let top = 0;
  answers.forEach((a, i) => {
    const s = Math.max(...[a.text, ...a.also].map((w) => score(guess, tokens(w))));
    if (s > top || (s > 0 && s === top && best !== null && shown[best] && !shown[i])) {
      top = s;
      best = i;
    }
  });
  return best;
}

export const sameGuess = (a: string, b: string): boolean => tokens(a).join(' ') === tokens(b).join(' ');
