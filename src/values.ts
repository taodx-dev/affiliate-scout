/** Reads "1.290.000 ₫", "1,290,000", "19.99" or 1290000. */
export function toPrice(value: unknown): number | null {
  if (typeof value === 'number') return value > 0 ? value : null;
  if (typeof value !== 'string') return null;
  let text = value.replace(/[^\d.,]/g, '');
  // A separator followed by exactly three digits groups thousands.
  text = text.replace(/[.,](?=\d{3}(?:\D|$))/g, '').replace(',', '.');
  const price = Number.parseFloat(text);
  return price > 0 ? price : null;
}

export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function toText(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text || null;
}

export function toUrl(value: unknown, base?: string): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  if (!URL.canParse(value.trim(), base)) return null;
  const url = new URL(value.trim(), base);
  return url.protocol === 'https:' || url.protocol === 'http:'
    ? url.href
    : null;
}

/** Puts a product link into "https://network.example/go?url={url}". */
export const applyTemplate = (template: string, url: string) =>
  template.replaceAll('{url}', encodeURIComponent(url));
