import { RequestError, requestJson } from '../http.js';
import type { Product } from '../types.js';
import { toNumber, toPrice, toText, toUrl } from '../values.js';

// Docs: https://developers.accesstrade.vn/api-publisher-vietnamese
const API = 'https://api.accesstrade.vn';

interface FeedRow {
  product_id?: string;
  sku?: string;
  name?: string;
  url?: string;
  aff_link?: string;
  image?: string;
  price?: number;
  discount?: number;
  cate?: string;
  desc?: string | null;
  domain?: string;
}

interface TikTokRow {
  id?: string;
  title?: string;
  detail_link?: string;
  main_image_url?: string;
  original_price?: { minimum_amount?: string };
  sales_price?: { minimum_amount?: string; currency?: string };
  category_chains?: { local_name?: string; is_leaf?: boolean }[];
  commission?: { rate?: number };
  shop?: { name?: string };
  has_inventory?: boolean;
  units_sold?: number;
}

export interface DatafeedOptions {
  token: string;
  /** For example "lazada.vn". */
  domain?: string;
  campaign?: string;
  /** Keeps products whose name has every word. The API cannot search by name. */
  keyword?: string;
  onSaleOnly?: boolean;
  limit?: number;
}

export interface TikTokShopOptions {
  token: string;
  keyword: string;
  sort?:
    | 'RECOMMENDED'
    | 'BEST_SELLERS'
    | 'LOW_PRICE'
    | 'HIGH_PRICE'
    | 'NEWLY_RELEASED';
  limit?: number;
}

const headers = (token: string) => ({
  authorization: `Token ${token}`,
  'content-type': 'application/json',
});

const PAGE_SIZE = 200;
const MAX_PAGES = 5;

const hasWords = (name: string, keyword = '') => {
  const text = name.toLocaleLowerCase('vi');
  return keyword
    .toLocaleLowerCase('vi')
    .split(/\s+/)
    .every((word) => text.includes(word));
};

/** Products of the shops you have joined on AccessTrade: Lazada, Tiki... */
export async function accesstradeProducts({
  token,
  domain,
  campaign,
  keyword,
  onSaleOnly,
  limit = 30,
}: DatafeedOptions): Promise<Product[]> {
  const products: Product[] = [];
  for (let page = 1; page <= MAX_PAGES && products.length < limit; page++) {
    const query = new URLSearchParams({
      page: String(page),
      limit: String(PAGE_SIZE),
      ...(domain && { domain }),
      ...(campaign && { campaign }),
      ...(onSaleOnly && { status_discount: '1' }),
    });
    const { data } = await requestJson<{ data?: FeedRow[] }>(
      `${API}/v1/datafeeds?${query}`,
      { headers: headers(token) },
    );
    const rows = data ?? [];
    for (const row of rows) {
      const product = fromFeedRow(row);
      if (product && hasWords(product.name, keyword)) products.push(product);
    }
    if (rows.length < PAGE_SIZE) break;
  }
  return products.slice(0, limit);
}

function fromFeedRow(row: FeedRow): Product | null {
  const name = toText(row.name);
  const url = toUrl(row.url);
  const id = toText(row.product_id ?? row.sku);
  if (!name || !url || !id) return null;
  const original = toPrice(row.price);
  return {
    id,
    name,
    url,
    affiliateUrl: toUrl(row.aff_link),
    imageUrl: toUrl(row.image),
    price: toPrice(row.discount) ?? original,
    originalPrice: original,
    currency: 'VND',
    merchant: row.domain ?? new URL(url).hostname.replace(/^www\./, ''),
    category: toText(row.cate),
    description: toText(row.desc),
    rating: null,
    sold: null,
    commissionRate: null,
  };
}

/** TikTok Shop products through the AccessTrade campaign. */
export async function tiktokShopProducts({
  token,
  keyword,
  sort = 'RECOMMENDED',
  limit = 20,
}: TikTokShopOptions): Promise<Product[]> {
  const products: Product[] = [];
  let next = '';
  while (products.length < limit) {
    const query = new URLSearchParams({
      sort_field: sort,
      limit: '20',
      title_keywords: keyword,
      ...(next && { page_token: next }),
    });
    const { data } = await requestJson<{
      data?: { products?: TikTokRow[]; next_page_token?: string };
    }>(`${API}/v2/tiktokshop_product_feeds?${query}`, {
      headers: headers(token),
    });
    const rows = data?.products ?? [];
    for (const row of rows) {
      const product = fromTikTokRow(row);
      if (product) products.push(product);
    }
    next = data?.next_page_token ?? '';
    if (!next || rows.length === 0) break;
  }
  return products.slice(0, limit);
}

function fromTikTokRow(row: TikTokRow): Product | null {
  const name = toText(row.title);
  const url = toUrl(row.detail_link);
  if (!name || !url || !row.id || row.has_inventory === false) return null;
  const chain = row.category_chains ?? [];
  const rate = toNumber(row.commission?.rate);
  return {
    id: row.id,
    name,
    url,
    // The search does not return one, ask tiktokShopLink() for it.
    affiliateUrl: null,
    imageUrl: toUrl(row.main_image_url),
    price: toPrice(row.sales_price?.minimum_amount),
    originalPrice: toPrice(row.original_price?.minimum_amount),
    currency: row.sales_price?.currency ?? 'VND',
    merchant: 'TikTok Shop',
    category: toText((chain.find((c) => c.is_leaf) ?? chain[0])?.local_name),
    description: null,
    rating: null,
    sold: toNumber(row.units_sold),
    // The API counts in hundredths of a percent.
    commissionRate: rate === null ? null : rate / 10_000,
  };
}

export async function tiktokShopLink(
  token: string,
  productUrl: string,
): Promise<string> {
  const { data, message } = await requestJson<{
    data?: { aff_short_url?: string; aff_url?: string };
    message?: string;
  }>(`${API}/v2/tiktokshop_product_feeds/create_link`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ product_url: productUrl }),
  });
  const link = toUrl(data?.aff_short_url) ?? toUrl(data?.aff_url);
  if (!link) throw new RequestError(message || 'TikTok Shop gave no link');
  return link;
}

export async function accesstradeLink(
  token: string,
  campaignId: string,
  url: string,
): Promise<string> {
  const { data } = await requestJson<{
    data?: { success_link?: { short_link?: string; aff_link?: string }[] };
  }>(`${API}/v1/product_link/create`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ campaign_id: campaignId, urls: [url] }),
  });
  const made = data?.success_link?.[0];
  const link = toUrl(made?.short_link) ?? toUrl(made?.aff_link);
  if (!link) throw new RequestError('AccessTrade gave no link for this page');
  return link;
}
