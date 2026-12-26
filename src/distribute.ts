import { createHash } from 'node:crypto';

export interface Page {
  id: string;
  /** Tags, topics or the title words that describe the page. */
  keywords: string[];
  /** Products already on the page. */
  exclude?: string[];
}

export interface Candidate {
  id: string;
  /** Name, brand and category in one string. */
  text: string;
  /** Extra words that say which pages fit this product. */
  keywords?: string[];
  /** 2 is shown about twice as often as 1. */
  weight?: number;
}

export interface PickOptions {
  count: number;
  /** Change it to reshuffle, for example the date. */
  seed?: string;
  /** Skip products that share no keyword with the page. */
  relevantOnly?: boolean;
}

const plain = (value: string) =>
  ` ${value
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[^a-z0-9\s]/g, (char) => (/\p{M}/u.test(char) ? '' : ' '))
    .replace(/\s+/g, ' ')
    .trim()} `;

/** Pages and products are compared many times, so prepare each one once. */
function once<K extends object, V>(prepare: (key: K) => V): (key: K) => V {
  const done = new WeakMap<K, V>();
  return (key) => {
    let value = done.get(key);
    if (value === undefined) done.set(key, (value = prepare(key)));
    return value;
  };
}

const wordsOf = (keywords: string[] = []) =>
  keywords.map(plain).filter((word) => word.trim().length > 1);
const prepared = once(
  ({ keywords, text }: { keywords?: string[]; text?: string }) => ({
    words: wordsOf(keywords),
    text: plain(text ?? (keywords ?? []).join(' | ')),
  }),
);

/** From 0 to 1: two shared keywords already make a full match. */
export function relevance(page: Page, product: Candidate): number {
  const a = prepared(page);
  const b = prepared(product);
  const shared = new Set([
    ...a.words.filter((word) => b.text.includes(word)),
    ...b.words.filter((word) => a.text.includes(word)),
  ]);
  return Math.min(1, shared.size / 2);
}

/** The same text always gives the same number between 0 and 1. */
function chance(text: string): number {
  const digest = createHash('sha256').update(text).digest();
  return (digest.readUInt32BE(0) + 1) / (2 ** 32 + 2);
}

const RELEVANT_BOOST = 9;

/**
 * Weighted random choice without shared state: every page draws its own
 * products, so exposure evens out over many pages, and one page keeps the same
 * products until the seed changes. Safe to call on every request.
 */
export function pickProducts<T extends Candidate>(
  page: Page,
  products: T[],
  { count, seed = '', relevantOnly = false }: PickOptions,
): T[] {
  return products
    .filter(({ id }) => !page.exclude?.includes(id))
    .flatMap((product) => {
      const match = relevance(page, product);
      const weight = (product.weight ?? 1) * (1 + RELEVANT_BOOST * match);
      if (weight <= 0 || (relevantOnly && match === 0)) return [];
      const draw = chance(`${seed}|${page.id}|${product.id}`);
      return [{ product, key: Math.log(draw) / weight }];
    })
    .sort((a, b) => b.key - a.key)
    .slice(0, count)
    .map(({ product }) => product);
}

/** On how many pages each product appears. */
export function exposure(
  pages: Page[],
  products: Candidate[],
  options: PickOptions,
): Map<string, number> {
  const counts = new Map(products.map(({ id }) => [id, 0]));
  for (const page of pages)
    for (const { id } of pickProducts(page, products, options))
      counts.set(id, counts.get(id)! + 1);
  return counts;
}

export interface SpreadOptions {
  /** Blocks between two products, and before the first one. */
  gap?: number;
  /** Return false where nothing may follow, for example after a heading. */
  canFollow?: (index: number) => boolean;
}

/**
 * Where to insert `count` products among `length` blocks. Returns the index of
 * the block each one follows. Short articles get fewer products.
 */
export function spreadPositions(
  length: number,
  count: number,
  { gap = 3, canFollow = () => true }: SpreadOptions = {},
): number[] {
  const free = Array.from({ length }, (_, i) => i).filter(
    (i) => i + 1 >= gap && canFollow(i),
  );
  const positions: number[] = [];
  for (let n = 1; n <= count; n++) {
    const ideal = (length * n) / (count + 1) - 1;
    const after = (positions.at(-1) ?? -gap) + gap;
    const [best] = free
      .filter((i) => i >= after)
      .sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal) || a - b);
    if (best === undefined) break;
    positions.push(best);
  }
  return positions;
}
