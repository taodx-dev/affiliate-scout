import { parseHTML } from 'linkedom';
import { USER_AGENT } from './http.js';
import type { Load } from './types.js';
import { toUrl } from './values.js';

export interface Backlink {
  href: string;
  text: string;
  rel: string;
  /** False for nofollow, sponsored and ugc links. */
  isFollow: boolean;
}

export interface PageReport {
  url: string;
  /** Links from this page to your site. */
  backlinks: Backlink[];
  /** The page names your brand but does not link to you. */
  isUnlinkedMention: boolean;
  /** Dead links to other sites. You may offer your page as a replacement. */
  deadLinks: { href: string; text: string; status: number }[];
  /** Page where the site says how to contribute, advertise or get in touch. */
  contactUrl: string | null;
}

const bareHost = (url: string) =>
  new URL(url).hostname.toLowerCase().replace(/^www\./, '');

const isOnSite = (url: string, site: string) => {
  const host = bareHost(url);
  return host === site || host.endsWith(`.${site}`);
};

const CONTACT = [
  /guest[ -]?post|write for us|contribute|cộng tác viên|gửi bài/i,
  /advertis|partner|hợp tác|quảng cáo/i,
  /contact|liên hệ/i,
];

/** Reads one page that is already loaded. Makes no request. */
export function readPage(html: string, url: string, site: string, brand = '') {
  const { document } = parseHTML(html);
  const links = Array.from(document.querySelectorAll('a[href]'), (a) => {
    const href = toUrl(a.getAttribute('href'), url);
    const rel = (a.getAttribute('rel') ?? '').toLowerCase();
    return {
      href: href ?? '',
      text: (a.textContent ?? '').replace(/\s+/g, ' ').trim(),
      rel,
      isFollow: !/\b(nofollow|sponsored|ugc)\b/.test(rel),
    };
  }).filter((link) => link.href);
  const backlinks = links.filter((link) => isOnSite(link.href, site));
  const text = (document.body?.textContent ?? '').toLowerCase();
  const names = [site, brand].filter(Boolean).map((n) => n.toLowerCase());
  const own = bareHost(url);
  const ownLinks = links.filter((link) => isOnSite(link.href, own));
  return {
    backlinks,
    isUnlinkedMention:
      backlinks.length === 0 && names.some((name) => text.includes(name)),
    outbound: [
      ...new Map(
        links
          .filter((l) => !isOnSite(l.href, own) && !isOnSite(l.href, site))
          .map((link) => [link.href.split('#')[0]!, link]),
      ).values(),
    ],
    contactUrl:
      CONTACT.map((pattern) =>
        ownLinks.find((l) => l.text.length <= 40 && pattern.test(l.text)),
      ).find(Boolean)?.href ?? null,
  };
}

/** Only 404 and 410 count as dead: a 403 usually just blocks robots. */
async function deadStatus(url: string): Promise<number | null> {
  try {
    const response = await fetch(url, {
      method: 'HEAD',
      headers: { 'user-agent': USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
    return response.status === 404 || response.status === 410
      ? response.status
      : null;
  } catch {
    return null;
  }
}

export interface InspectOptions {
  /** Your domain, for example "example.com". */
  site: string;
  brand?: string;
  load: Load;
  /** Also open the outbound links to find dead ones. */
  checkDeadLinks?: boolean;
  statusOf?: (url: string) => Promise<number | null>;
}

const MAX_OUTBOUND = 40;

export async function inspectPage(
  url: string,
  {
    site,
    brand,
    load,
    checkDeadLinks = false,
    statusOf = deadStatus,
  }: InspectOptions,
): Promise<PageReport> {
  const page = await load(url);
  const home = site.toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '');
  const { outbound, ...found } = readPage(
    page.body,
    page.url,
    home.split('/')[0]!,
    brand,
  );
  const checked = checkDeadLinks
    ? await Promise.all(
        outbound.slice(0, MAX_OUTBOUND).map(async ({ href, text }) => ({
          href,
          text,
          status: await statusOf(href),
        })),
      )
    : [];
  return {
    url: page.url,
    ...found,
    deadLinks: checked.flatMap(({ status, ...link }) =>
      status ? [{ ...link, status }] : [],
    ),
  };
}
