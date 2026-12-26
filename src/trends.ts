import { DOMParser } from 'linkedom';
import { loadPage } from './http.js';
import type { Load } from './types.js';

export interface Trend {
  term: string;
  /** Approximate number of Google searches, rounded down by Google. */
  searches: number;
  startedAt: Date;
}

export function parseTrends(xml: string): Trend[] {
  const document = new DOMParser().parseFromString(xml, 'text/xml');
  return Array.from(document.querySelectorAll('item'), (item: Element) => {
    const text = (name: string) =>
      Array.from(item.children as Iterable<Element>)
        .find((child) => child.tagName.toLowerCase() === name.toLowerCase())
        ?.textContent?.trim() ?? '';
    return {
      term: text('title'),
      searches: Number.parseInt(text('ht:approx_traffic').replace(/\D/g, '')),
      startedAt: new Date(text('pubdate')),
    };
  })
    .map((t) => ({ ...t, searches: t.searches || 0 }))
    .filter((t) => t.term && !Number.isNaN(t.startedAt.getTime()));
}

/** What people search for on Google in one country right now. */
export async function trends(
  country = 'VN',
  load: Load = loadPage,
): Promise<Trend[]> {
  const query = new URLSearchParams({ geo: country });
  const page = await load(`https://trends.google.com/trending/rss?${query}`);
  return parseTrends(page.body);
}
