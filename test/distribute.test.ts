import { expect, test } from 'vitest';
import { exposure, pickProducts, spreadPositions } from '../src/index.js';

const products = Array.from({ length: 20 }, (_, i) => ({
  id: `p${i}`,
  text: i < 10 ? `Chuột gaming ${i}` : `Nồi cơm điện ${i}`,
}));
const page = (id: string, keywords: string[] = []) => ({ id, keywords });

test('a page keeps its products until the seed changes', () => {
  const pick = (seed: string) =>
    pickProducts(page('a'), products, { count: 3, seed }).map((p) => p.id);
  expect(pick('2026-01-01')).toEqual(pick('2026-01-01'));
  expect(pick('2026-01-01')).not.toEqual(pick('2026-01-02'));
});

test('every product gets a fair share', () => {
  const pages = Array.from({ length: 1000 }, (_, i) => page(`bai-${i}`));
  // 1000 pages × 2 products / 20 = 100 each on average.
  for (const count of exposure(pages, products, { count: 2 }).values()) {
    expect(count).toBeGreaterThan(65);
    expect(count).toBeLessThan(140);
  }
});

test('related products come first, and can be the only ones', () => {
  const related = Array.from({ length: 200 }, (_, i) =>
    pickProducts(page(`${i}`, ['chuột', 'gaming']), products, { count: 1 }),
  ).filter(([p]) => p!.text.startsWith('Chuột'));
  expect(related.length).toBeGreaterThan(160);
  const only = pickProducts(page('a', ['Chuột']), products, {
    count: 20,
    relevantOnly: true,
  });
  expect(only).toHaveLength(10);
});

test('skips products already on the page and those with no weight', () => {
  const picked = pickProducts(
    { ...page('a'), exclude: ['x'] },
    [
      { id: 'x', text: '' },
      { id: 'y', text: '', weight: 0 },
      { id: 'z', text: '' },
    ],
    { count: 5 },
  );
  expect(picked.map((p) => p.id)).toEqual(['z']);
});

test('spreads products along the article', () => {
  expect(spreadPositions(20, 3)).toEqual([4, 9, 14]);
  // Too short for three.
  expect(spreadPositions(7, 3)).toEqual([2, 5]);
  expect(spreadPositions(2, 1)).toEqual([]);
  const headings = new Set([4, 9]);
  const positions = spreadPositions(20, 3, {
    canFollow: (i) => !headings.has(i),
  });
  expect(positions.some((i) => headings.has(i))).toBe(false);
  expect(positions).toHaveLength(3);
});
