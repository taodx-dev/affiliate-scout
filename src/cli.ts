#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import {
  accesstradeLink,
  accesstradeProducts,
  applyTemplate,
  inspectPage,
  loadPage,
  pageProducts,
  parseProductFeed,
  politeLoader,
  type Product,
  shopeeLink,
  shopeeProducts,
  tiktokShopLink,
  tiktokShopProducts,
  trends,
} from './index.js';

const HELP = `affiliate-scout

Products
  affiliate-scout products shopee --keyword "tai nghe"
  affiliate-scout products tiktok --keyword "tai nghe"
  affiliate-scout products accesstrade --domain lazada.vn [--keyword "chuột"]
  affiliate-scout products feed <file or URL>
  affiliate-scout products page <product or category URL>

Affiliate links
  affiliate-scout link <URL> --via shopee|tiktok
  affiliate-scout link <URL> --via accesstrade --campaign <id>

Backlinks
  affiliate-scout backlinks --site example.com [--brand "Example"] <URL...>
  affiliate-scout backlinks --site example.com --from urls.txt --dead-links

Search demand
  affiliate-scout trends [--country VN]

Options
  --limit <n>        how many products (default 20)
  --template <url>   build affiliate links, {url} is replaced by the product link
  --json, --csv      output format (default is a table)

Keys come from the environment:
  ACCESSTRADE_TOKEN, SHOPEE_APP_ID, SHOPEE_APP_SECRET, SHOPEE_COUNTRY`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    keyword: { type: 'string' },
    domain: { type: 'string' },
    campaign: { type: 'string' },
    via: { type: 'string' },
    limit: { type: 'string', default: '20' },
    template: { type: 'string' },
    site: { type: 'string' },
    brand: { type: 'string' },
    from: { type: 'string' },
    country: { type: 'string', default: 'VN' },
    'dead-links': { type: 'boolean' },
    json: { type: 'boolean' },
    csv: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});

function need(value: string | undefined, name: string): string {
  if (!value) throw new Error(`Missing ${name}. Run with --help for examples.`);
  return value;
}
const token = () => need(process.env.ACCESSTRADE_TOKEN, 'ACCESSTRADE_TOKEN');
const shopee = () => ({
  appId: need(process.env.SHOPEE_APP_ID, 'SHOPEE_APP_ID'),
  secret: need(process.env.SHOPEE_APP_SECRET, 'SHOPEE_APP_SECRET'),
  country: process.env.SHOPEE_COUNTRY,
});

type Cells = Record<string, string | number | boolean | null>;

function print(rows: Cells[], full: unknown = rows) {
  if (values.json) return console.log(JSON.stringify(full, null, 2));
  if (values.csv) {
    const names = Object.keys(rows[0] ?? {});
    const cell = (value: unknown) => {
      let text = String(value ?? '');
      // Keeps spreadsheets from running a cell as a formula.
      if (/^[=+\-@]/.test(text)) text = `'${text}`;
      return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    };
    const lines = rows.map((row) => names.map((n) => cell(row[n])).join(','));
    return console.log([names.join(','), ...lines].join('\n'));
  }
  if (rows.length === 0) return console.log('Nothing found.');
  console.table(rows);
}

async function findProducts(source: string, target: string | undefined) {
  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1)
    throw new Error('--limit must be a whole number above 0');
  const { keyword, domain, campaign } = values;
  switch (source) {
    case 'shopee':
      return shopeeProducts({
        ...shopee(),
        keyword: need(keyword, '--keyword'),
        limit,
      });
    case 'tiktok':
      return tiktokShopProducts({
        token: token(),
        keyword: need(keyword, '--keyword'),
        limit,
      });
    case 'accesstrade':
      return accesstradeProducts({
        token: token(),
        domain,
        campaign,
        keyword,
        limit,
      });
    case 'feed': {
      const place = need(target, 'the feed file or URL');
      const body = /^https?:/.test(place)
        ? (await loadPage(place)).body
        : await readFile(place, 'utf8');
      return parseProductFeed(body).slice(0, limit);
    }
    case 'page':
      return pageProducts({
        url: need(target, 'the page URL'),
        load: politeLoader(),
        limit,
      });
    default:
      throw new Error('Choose shopee, tiktok, accesstrade, feed or page');
  }
}

const withTemplate = (product: Product): Product =>
  product.affiliateUrl || !values.template
    ? product
    : {
        ...product,
        affiliateUrl: applyTemplate(values.template, product.url),
      };

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

async function run() {
  const [command, first, second] = positionals;
  if (values.help || !command) return console.log(HELP);
  if (command === 'products') {
    const found = await findProducts(first ?? '', second);
    const products = found.map(withTemplate);
    const name = (text: string) => (values.csv ? text : cut(text, 60));
    return print(
      products.map((p) => ({
        name: name(p.name),
        price: p.price,
        merchant: p.merchant,
        sold: p.sold,
        commission: p.commissionRate,
        link: p.affiliateUrl ?? p.url,
      })),
      products,
    );
  }
  if (command === 'link') {
    const url = need(first, 'the URL');
    if (values.via === 'shopee')
      return console.log(await shopeeLink(shopee(), url));
    if (values.via === 'tiktok')
      return console.log(await tiktokShopLink(token(), url));
    if (values.via === 'accesstrade')
      return console.log(
        await accesstradeLink(
          token(),
          need(values.campaign, '--campaign'),
          url,
        ),
      );
    throw new Error('Choose --via shopee, tiktok or accesstrade');
  }
  if (command === 'trends') {
    const found = await trends(values.country);
    return print(
      found.map((t) => ({
        term: t.term,
        searches: t.searches,
        since: t.startedAt.toISOString().slice(0, 16),
      })),
    );
  }
  if (command === 'backlinks') {
    const listed = values.from
      ? (await readFile(values.from, 'utf8')).split(/\s+/)
      : [];
    const urls = [...positionals.slice(1), ...listed].filter(Boolean);
    if (urls.length === 0) throw new Error('Give at least one page URL');
    const load = politeLoader();
    const site = need(values.site, '--site');
    const reports = await Promise.all(
      urls.map(async (url) => {
        try {
          return {
            error: null,
            ...(await inspectPage(url, {
              site,
              brand: values.brand,
              load,
              checkDeadLinks: values['dead-links'],
            })),
          };
        } catch (error) {
          return { url, error: messageOf(error) };
        }
      }),
    );
    return print(
      reports.map((r) =>
        'backlinks' in r
          ? {
              page: r.url,
              links: r.backlinks.length,
              follow: r.backlinks.filter((l) => l.isFollow).length,
              anchor: cut(r.backlinks[0]?.text ?? '', 40),
              unlinkedMention: r.isUnlinkedMention,
              deadLinks: r.deadLinks.length,
              contact: r.contactUrl,
              error: '',
            }
          : {
              page: r.url,
              links: null,
              follow: null,
              anchor: '',
              unlinkedMention: null,
              deadLinks: null,
              contact: null,
              error: r.error,
            },
      ),
      reports,
    );
  }
  throw new Error(`Unknown command "${command}". Run with --help.`);
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

run().catch((error: unknown) => {
  console.error(messageOf(error));
  process.exitCode = 1;
});
