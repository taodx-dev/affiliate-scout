import { createHash } from 'node:crypto';
import { RequestError, requestJson } from '../http.js';
import type { Product } from '../types.js';
import { toNumber, toPrice, toText, toUrl } from '../values.js';

const API = (country: string) =>
  `https://open-api.affiliate.shopee.${country}/graphql`;

export interface ShopeeAccount {
  appId: string;
  secret: string;
  /** Domain ending of your market: "vn", "co.id", "com.br"... */
  country?: string;
}

const SORT = {
  relevance: 1,
  sold: 2,
  priceDesc: 3,
  priceAsc: 4,
  commission: 5,
} as const;

export interface ShopeeOptions extends ShopeeAccount {
  keyword: string;
  sort?: keyof typeof SORT;
  limit?: number;
}

interface OfferNode {
  itemId: string | number;
  shopId: string | number;
  productName: string;
  productLink: string;
  offerLink: string;
  imageUrl: string;
  priceMin: string;
  priceMax: string;
  priceDiscountRate: number;
  commissionRate: string;
  sales: number;
  ratingStar: string;
  shopName: string;
}

/** Shopee signs appId + time + body + secret with SHA-256. */
export function shopeeAuthorization(
  { appId, secret }: ShopeeAccount,
  body: string,
  seconds = Math.floor(Date.now() / 1000),
): string {
  const signature = createHash('sha256')
    .update(`${appId}${seconds}${body}${secret}`)
    .digest('hex');
  return `SHA256 Credential=${appId}, Timestamp=${seconds}, Signature=${signature}`;
}

async function call<T>(
  account: ShopeeAccount,
  query: string,
  variables: object,
): Promise<T> {
  const body = JSON.stringify({ query, variables });
  const { data, errors } = await requestJson<{
    data?: T;
    errors?: { message: string }[];
  }>(API(account.country ?? 'vn'), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: shopeeAuthorization(account, body),
    },
    body,
  });
  if (errors?.[0] || !data)
    throw new RequestError(`Shopee: ${errors?.[0]?.message ?? 'no data'}`);
  return data;
}

const PAGE_SIZE = 50;

/** Products that pay a commission, already with your affiliate link. */
export async function shopeeProducts({
  keyword,
  sort = 'relevance',
  limit = 30,
  ...account
}: ShopeeOptions): Promise<Product[]> {
  const products: Product[] = [];
  for (let page = 1; products.length < limit; page++) {
    const { productOfferV2 } = await call<{
      productOfferV2: {
        nodes: OfferNode[];
        pageInfo: { hasNextPage: boolean };
      };
    }>(
      account,
      `query ($keyword: String, $sortType: Int, $page: Int, $limit: Int) {
        productOfferV2(keyword: $keyword, sortType: $sortType, page: $page, limit: $limit) {
          nodes {
            itemId shopId productName productLink offerLink imageUrl priceMin
            priceMax priceDiscountRate commissionRate sales ratingStar shopName
          }
          pageInfo { hasNextPage }
        }
      }`,
      {
        keyword,
        sortType: SORT[sort],
        page,
        limit: Math.min(PAGE_SIZE, limit),
      },
    );
    for (const node of productOfferV2.nodes) {
      const product = fromNode(node);
      if (product) products.push(product);
    }
    if (!productOfferV2.pageInfo.hasNextPage || !productOfferV2.nodes.length)
      break;
  }
  return products.slice(0, limit);
}

function fromNode(node: OfferNode): Product | null {
  const name = toText(node.productName);
  const url = toUrl(node.productLink);
  if (!name || !url) return null;
  const price = toPrice(node.priceMin);
  const off = toNumber(node.priceDiscountRate) ?? 0;
  const rating = toNumber(node.ratingStar);
  return {
    id: `${node.shopId}-${node.itemId}`,
    name,
    url,
    affiliateUrl: toUrl(node.offerLink),
    imageUrl: toUrl(node.imageUrl),
    price,
    originalPrice:
      price && off > 0 && off < 100
        ? Math.round(price / (1 - off / 100))
        : price,
    currency: 'VND',
    merchant: 'Shopee',
    category: null,
    description: null,
    rating: rating && rating > 0 ? Math.min(5, rating) : null,
    sold: toNumber(node.sales),
    commissionRate: toNumber(node.commissionRate),
  };
}

export async function shopeeLink(
  account: ShopeeAccount,
  url: string,
): Promise<string> {
  const { generateShortLink } = await call<{
    generateShortLink: { shortLink: string };
  }>(
    account,
    `mutation ($url: String!) {
      generateShortLink(input: { originUrl: $url }) { shortLink }
    }`,
    { url },
  );
  return generateShortLink.shortLink;
}
