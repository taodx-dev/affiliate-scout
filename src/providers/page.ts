import { parseHTML } from 'linkedom';
import type { Load, Product } from '../types.js';
import { toNumber, toPrice, toText, toUrl } from '../values.js';

type Node = Record<string, unknown>;

const isNode = (value: unknown): value is Node =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const list = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === undefined ? [] : [value];
const hasType = (node: Node, ...names: string[]) =>
  list(node['@type']).some((type) => names.includes(String(type)));

/** Structured data that shops add for Google. */
function structuredData(document: Document): Node[] {
  const nodes: Node[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(visit);
    if (!isNode(value)) return;
    nodes.push(value);
    visit(value['@graph']);
    visit(value.mainEntity);
  };
  for (const script of document.querySelectorAll(
    'script[type="application/ld+json"]',
  ))
    try {
      visit(JSON.parse(script.textContent ?? ''));
    } catch {
      // Broken structured data is common, the next block may be fine.
    }
  return nodes;
}

const firstImage = (value: unknown, base: string): string | null => {
  const image = list(value)[0];
  return toUrl(isNode(image) ? (image.url ?? image.contentUrl) : image, base);
};

function fromStructuredData(node: Node, pageUrl: string): Product | null {
  const name = toText(node.name);
  if (!name) return null;
  const offer = list(node.offers).find(isNode) ?? {};
  const url = toUrl(node.url ?? offer.url, pageUrl) ?? pageUrl;
  const price = toPrice(offer.price ?? offer.lowPrice);
  const brand = isNode(node.brand) ? node.brand.name : node.brand;
  const rating = isNode(node.aggregateRating)
    ? toNumber(node.aggregateRating.ratingValue)
    : null;
  return {
    id: toText(node.sku ?? node.productID) ?? url,
    name,
    url,
    affiliateUrl: null,
    imageUrl: firstImage(node.image, pageUrl),
    price,
    originalPrice: price,
    currency: toText(offer.priceCurrency) ?? 'VND',
    merchant: new URL(pageUrl).hostname.replace(/^www\./, ''),
    category: toText(node.category) ?? toText(brand),
    description: toText(node.description)?.slice(0, 500) ?? null,
    rating: rating && rating > 0 && rating <= 5 ? rating : null,
    sold: null,
    commissionRate: null,
  };
}

/** The product of one product page, or null when the page does not say. */
export function parseProductPage(html: string, url: string): Product | null {
  const { document } = parseHTML(html);
  const node = structuredData(document).find((n) =>
    hasType(n, 'Product', 'ProductGroup'),
  );
  // A category page may describe itself as a product with a price range.
  const offers = list(node?.offers).filter(isNode);
  const isRange = offers.some(
    (offer) => hasType(offer, 'AggregateOffer') && !offer.offerCount,
  );
  if (node && !isRange) {
    const product = fromStructuredData(node, url);
    if (product?.price) return product;
  }
  const meta = (property: string) =>
    document
      .querySelector(`meta[property="${property}"], meta[name="${property}"]`)
      ?.getAttribute('content');
  const price = toPrice(
    meta('product:price:amount') ?? meta('og:price:amount'),
  );
  const name = toText(meta('og:title'));
  if (!price || !name) return null;
  return fromStructuredData(
    {
      name,
      image: meta('og:image'),
      description: meta('og:description'),
      offers: {
        price,
        priceCurrency:
          meta('product:price:currency') ?? meta('og:price:currency'),
      },
    },
    url,
  );
}

const PRODUCT_PATH = /\/(products?|san-pham|p|dp|item)\//;
/** A product card usually shows its price inside the link. */
const PRICE_TAG = /\d{1,3}([.,]\d{3})+\s*(₫|đ|vnd)/i;

/** Links to products listed on a category page. */
export function findProductLinks(html: string, url: string): string[] {
  const { document } = parseHTML(html);
  const links = structuredData(document)
    .filter((node) => hasType(node, 'ItemList'))
    .flatMap((node) => list(node.itemListElement))
    .filter(isNode)
    .map((entry) =>
      toUrl(entry.url ?? (isNode(entry.item) ? entry.item.url : null), url),
    );
  const host = new URL(url).hostname;
  const anchors = Array.from(document.querySelectorAll('a[href]'), (a) => {
    const link = toUrl(a.getAttribute('href'), url);
    const isProduct =
      !!link &&
      (PRODUCT_PATH.test(new URL(link).pathname) ||
        PRICE_TAG.test(a.textContent ?? ''));
    return isProduct ? link : null;
  });
  const found = links.some(Boolean) ? links : anchors;
  return [
    ...new Set(
      found.flatMap((link) => {
        if (!link || new URL(link).hostname !== host) return [];
        const clean = new URL(link);
        clean.hash = '';
        clean.search = '';
        return clean.href === url ? [] : [clean.href];
      }),
    ),
  ];
}

export interface PageOptions {
  url: string;
  load: Load;
  /** How many product pages to open. */
  limit?: number;
  /** Return false to skip a link, for example one already imported. */
  accept?: (url: string) => boolean;
}

/** One product page, or the products listed on a category page. */
export async function pageProducts({
  url,
  load,
  limit = 20,
  accept = () => true,
}: PageOptions): Promise<Product[]> {
  const page = await load(url);
  const single = parseProductPage(page.body, page.url);
  if (single) return [single];
  const products: Product[] = [];
  // One at a time, so a small shop is not flooded with requests.
  for (const link of findProductLinks(page.body, page.url)
    .filter(accept)
    .slice(0, limit)) {
    try {
      const { body, url: finalUrl } = await load(link);
      const product = parseProductPage(body, finalUrl);
      if (product) products.push(product);
    } catch {
      // One dead product must not stop the rest.
    }
  }
  return products;
}
