import { DOMParser } from 'linkedom';
import type { Product } from '../types.js';
import { toNumber, toPrice, toText, toUrl } from '../values.js';

type Row = Record<string, unknown>;

// Column names used by common feeds, Google Merchant first.
const COLUMNS = {
  id: ['id', 'g:id', 'product_id', 'sku', 'item_id', 'itemid'],
  name: ['title', 'g:title', 'name', 'product_name', 'ten'],
  url: ['link', 'g:link', 'url', 'product_url', 'product_link', 'productlink'],
  affiliateUrl: ['aff_link', 'affiliate_link', 'offer_link', 'offerlink'],
  imageUrl: ['image_link', 'g:image_link', 'image', 'image_url', 'imageurl'],
  sale: ['sale_price', 'g:sale_price', 'discount', 'price_min', 'pricemin'],
  price: ['price', 'g:price', 'original_price', 'gia'],
  merchant: ['merchant', 'domain', 'shop_name', 'shopname', 'store'],
  category: ['product_type', 'g:product_type', 'category', 'cate'],
  description: ['description', 'g:description', 'desc', 'short_desc'],
  rating: ['rating', 'item_rating', 'ratingstar'],
} as const;

const read = (row: Row, names: readonly string[]) => {
  for (const name of names)
    if (row[name] !== undefined && row[name] !== '') return row[name];
  return undefined;
};

/** Reads a CSV, TSV, JSON or Google Merchant XML product feed. */
export function parseProductFeed(body: string, feedUrl?: string): Product[] {
  const text = body.replace(/^\uFEFF/, '').trim();
  const rows = text.startsWith('<')
    ? xmlRows(text)
    : /^[[{]/.test(text)
      ? jsonRows(text)
      : csvRows(text);
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    const product = fromRow(row, feedUrl);
    if (!product || seen.has(product.id)) return [];
    seen.add(product.id);
    return [product];
  });
}

function fromRow(row: Row, base?: string): Product | null {
  const name = toText(read(row, COLUMNS.name));
  const affiliateUrl = toUrl(read(row, COLUMNS.affiliateUrl));
  const url = toUrl(read(row, COLUMNS.url), base) ?? affiliateUrl;
  if (!name || !url) return null;
  const price = read(row, COLUMNS.price);
  const original = toPrice(price);
  const currency = /\b([A-Z]{3})\b/.exec(String(price ?? ''))?.[1];
  const rating = toNumber(read(row, COLUMNS.rating));
  return {
    id: toText(read(row, COLUMNS.id)) ?? url,
    name,
    url,
    affiliateUrl,
    imageUrl: toUrl(read(row, COLUMNS.imageUrl), base),
    price: toPrice(read(row, COLUMNS.sale)) ?? original,
    originalPrice: original,
    currency: currency ?? 'VND',
    merchant:
      toText(read(row, COLUMNS.merchant)) ??
      new URL(url).hostname.replace(/^www\./, ''),
    category: toText(read(row, COLUMNS.category)),
    description: toText(read(row, COLUMNS.description)),
    rating: rating !== null && rating > 0 && rating <= 5 ? rating : null,
    sold: null,
    commissionRate: null,
  };
}

function xmlRows(text: string): Row[] {
  const document = new DOMParser().parseFromString(text, 'text/xml');
  return Array.from(
    document.querySelectorAll('item, entry, product'),
    (item: Element) =>
      Object.fromEntries(
        Array.from(item.children, (child: Element) => [
          child.tagName.toLowerCase(),
          child.getAttribute('href') ?? child.textContent?.trim(),
        ]),
      ),
  );
}

function jsonRows(text: string): Row[] {
  const data: unknown = JSON.parse(text);
  // The list may sit one or two levels down: { data: { products: [] } }.
  const find = (value: unknown, depth = 0): Row[] => {
    if (Array.isArray(value))
      return value.filter(
        (row): row is Row => !!row && typeof row === 'object',
      );
    if (!value || typeof value !== 'object' || depth > 2) return [];
    return Object.values(value)
      .map((child) => find(child, depth + 1))
      .reduce((a, b) => (b.length > a.length ? b : a), []);
  };
  return find(data).map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([k, v]) => [k.toLowerCase(), v]),
    ),
  );
}

function csvRows(text: string): Row[] {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const separator = ['\t', ';', ','].reduce((a, b) =>
    firstLine.split(b).length > firstLine.split(a).length ? b : a,
  );
  const [head, ...lines] = parseCsv(text, separator);
  const names = (head ?? []).map((name) =>
    name.trim().toLowerCase().replace(/\s+/g, '_'),
  );
  return lines.map((cells) =>
    Object.fromEntries(names.map((name, i) => [name, cells[i]?.trim() ?? ''])),
  );
}

/** Handles quoted cells, doubled quotes and line breaks inside quotes. */
function parseCsv(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let isQuoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (isQuoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[++i];
      else isQuoted = false;
    } else if (char === '"' && cell === '') isQuoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      rows.push([...row, cell.replace(/\r$/, '')]);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell || row.length > 0) rows.push([...row, cell]);
  return rows.filter((cells) => cells.some((c) => c.trim()));
}
