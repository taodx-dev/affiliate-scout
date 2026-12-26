import { createHash } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';
import {
  accesstradeProducts,
  findProductLinks,
  pageProducts,
  parseProductFeed,
  parseProductPage,
  shopeeAuthorization,
  shopeeProducts,
  tiktokShopProducts,
} from '../src/index.js';
import { toPrice } from '../src/values.js';

const reply = (...bodies: unknown[]) => {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Response.json(bodies[Math.min(calls.length, bodies.length) - 1]);
  });
  return calls;
};
afterEach(() => vi.unstubAllGlobals());

test('prices in Vietnamese and English writing', () => {
  expect(toPrice('1.290.000 ₫')).toBe(1290000);
  expect(toPrice('1,290,000 VND')).toBe(1290000);
  expect(toPrice('19.99 USD')).toBe(19.99);
  expect(toPrice('Liên hệ')).toBeNull();
  expect(toPrice(0)).toBeNull();
});

test('AccessTrade: sale price, affiliate link and name filter', async () => {
  const row = {
    product_id: '1',
    name: 'Chuột Logitech G304',
    url: 'https://www.lazada.vn/chuot',
    aff_link: 'https://go.example/1',
    price: 990000,
    discount: 690000,
    domain: 'lazada.vn',
  };
  const calls = reply({
    data: [row, { ...row, product_id: '2', name: 'Áo thun' }, { name: 'x' }],
  });
  const products = await accesstradeProducts({
    token: 'T',
    domain: 'lazada.vn',
    keyword: 'chuột logitech',
  });
  expect(products).toHaveLength(1);
  expect(products[0]).toMatchObject({
    price: 690000,
    originalPrice: 990000,
    affiliateUrl: 'https://go.example/1',
  });
  expect(calls[0]!.url).toContain('domain=lazada.vn');
  expect(calls[0]!.init.headers).toMatchObject({ authorization: 'Token T' });
});

test('TikTok Shop: follows pages and skips sold out products', async () => {
  const row = (id: string, has_inventory = true) => ({
    id,
    title: `Tai nghe ${id}`,
    detail_link: `https://shop.tiktok.com/${id}`,
    has_inventory,
    sales_price: { minimum_amount: '150000', currency: 'VND' },
    commission: { rate: 1500 },
  });
  const calls = reply(
    { data: { products: [row('1'), row('2', false)], next_page_token: 'n' } },
    { data: { products: [row('3')], next_page_token: '' } },
  );
  const products = await tiktokShopProducts({
    token: 'T',
    keyword: 'tai nghe',
  });
  expect(products.map((p) => p.id)).toEqual(['1', '3']);
  expect(products[0]).toMatchObject({ price: 150000, commissionRate: 0.15 });
  expect(calls[1]!.url).toContain('page_token=n');
});

test('Shopee: signs the exact body it sends', async () => {
  expect(shopeeAuthorization({ appId: '1', secret: 's' }, '{}', 100)).toBe(
    `SHA256 Credential=1, Timestamp=100, Signature=${createHash('sha256').update('1100{}s').digest('hex')}`,
  );
  const calls = reply({
    data: {
      productOfferV2: {
        nodes: [
          {
            itemId: 5,
            shopId: 7,
            productName: 'Bàn phím cơ',
            productLink: 'https://shopee.vn/product/7/5',
            offerLink: 'https://s.shopee.vn/abc',
            priceMin: '800000',
            priceDiscountRate: 20,
            commissionRate: '0.08',
            ratingStar: '4.9',
          },
        ],
        pageInfo: { hasNextPage: false },
      },
    },
  });
  const [product] = await shopeeProducts({
    appId: '1',
    secret: 's',
    keyword: 'bàn phím',
  });
  expect(product).toMatchObject({
    id: '7-5',
    price: 800000,
    originalPrice: 1000000,
    rating: 4.9,
    commissionRate: 0.08,
    affiliateUrl: 'https://s.shopee.vn/abc',
  });
  expect(calls[0]!.url).toBe('https://open-api.affiliate.shopee.vn/graphql');
});

test('Shopee: reports the reason of a refusal', async () => {
  reply({ errors: [{ message: 'error [10020]: Invalid Signature' }] });
  await expect(
    shopeeProducts({ appId: '1', secret: 's', keyword: 'a' }),
  ).rejects.toThrow('Invalid Signature');
});

test('CSV feed with quotes, semicolons and duplicates', () => {
  const products = parseProductFeed(
    'id;title;link;price;sale_price\r\n' +
      '1;"Loa ""mini""; đen";https://shop.vn/loa;500.000;400.000\r\n' +
      '1;Trùng;https://shop.vn/2;1;1\r\n;Thiếu link;;1;1\r\n',
  );
  expect(products).toHaveLength(1);
  expect(products[0]).toMatchObject({
    name: 'Loa "mini"; đen',
    price: 400000,
    originalPrice: 500000,
    merchant: 'shop.vn',
  });
});

test('Google Merchant XML and nested JSON feeds', () => {
  const xml = parseProductFeed(
    `<?xml version="1.0"?><rss xmlns:g="http://base.google.com/ns/1.0"><channel><item>
      <g:id>9</g:id><title><![CDATA[Ổ cứng & hộp]]></title><link>https://shop.vn/o-cung</link>
      <g:brand/><g:price>1290000 VND</g:price></item></channel></rss>`,
  );
  expect(xml[0]).toMatchObject({
    id: '9',
    name: 'Ổ cứng & hộp',
    url: 'https://shop.vn/o-cung',
    price: 1290000,
  });
  const json = parseProductFeed(
    JSON.stringify({
      data: { items: [{ name: 'A', url: 'https://shop.vn/a', price: 5 }] },
    }),
  );
  expect(json[0]).toMatchObject({ id: 'https://shop.vn/a', price: 5 });
});

const productPage = (name: string) =>
  `<script type="application/ld+json">{"@graph":[{"@type":"Product","name":"${name}","sku":"${name}",
   "image":["/a.jpg"],"offers":{"@type":"Offer","price":"990000","priceCurrency":"VND"}}]}</script>`;

test('product page: structured data, Open Graph, or nothing', () => {
  const url = 'https://shop.vn/products/chuot';
  expect(parseProductPage(productPage('Chuột'), url)).toMatchObject({
    name: 'Chuột',
    price: 990000,
    imageUrl: 'https://shop.vn/a.jpg',
    url,
  });
  expect(
    parseProductPage(
      `<meta property="og:title" content="Tai nghe"><meta property="product:price:amount" content="250000">`,
      url,
    ),
  ).toMatchObject({ name: 'Tai nghe', price: 250000 });
  expect(parseProductPage('<h1>Tin tức</h1>', url)).toBeNull();
});

test('category page: opens each product, one failure does not stop it', async () => {
  const category = `<script type="application/ld+json">{"@type":"Product","name":"Laptop",
    "offers":{"@type":"AggregateOffer","lowPrice":"1","highPrice":"9"}}</script>
    <a href="/products/a?ref=1">A</a><a href="/products/b">B</a><a href="/products/a">A</a>
    <a href="https://other.vn/products/x">X</a>`;
  const url = 'https://shop.vn/collections/laptop';
  expect(findProductLinks(category, url)).toEqual([
    'https://shop.vn/products/a',
    'https://shop.vn/products/b',
  ]);
  const products = await pageProducts({
    url,
    load: async (link) => {
      if (link === url) return { url, body: category };
      if (link.endsWith('/a')) throw new Error('down');
      return { url: link, body: productPage('B') };
    },
  });
  expect(products.map((p) => p.name)).toEqual(['B']);
});
