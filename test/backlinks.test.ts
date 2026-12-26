import { expect, test } from 'vitest';
import {
  inspectPage,
  isAllowedByRobots,
  parseTrends,
  politeLoader,
  RequestError,
} from '../src/index.js';

const html = (body: string) => async (url: string) => ({
  url,
  body: `<html><body>${body}</body></html>`,
});

test('tells follow and nofollow backlinks apart', async () => {
  const report = await inspectPage('https://blog.vn/bai', {
    site: 'https://www.example.com/',
    load: html(`<a href="https://example.com/a">Xem  thêm</a>
      <a rel="sponsored" href="https://shop.example.com">Mua</a>
      <a href="https://notexample.com">Khác</a>`),
  });
  expect(report.backlinks).toEqual([
    {
      href: 'https://example.com/a',
      text: 'Xem thêm',
      rel: '',
      isFollow: true,
    },
    {
      href: 'https://shop.example.com/',
      text: 'Mua',
      rel: 'sponsored',
      isFollow: false,
    },
  ]);
  expect(report.isUnlinkedMention).toBe(false);
});

test('finds mentions, dead links and the contact page', async () => {
  const report = await inspectPage('https://blog.vn/bai', {
    site: 'example.com',
    brand: 'Ví Dụ',
    checkDeadLinks: true,
    statusOf: async (url) => (url.includes('dead') ? 404 : null),
    load: html(`<p>Theo ví dụ thì...</p><a href="https://a.vn/dead">Cũ</a>
      <a href="https://a.vn/ok">Tốt</a><a href="/lien-he">Liên hệ</a>
      <a href="/quang-cao">Hợp tác quảng cáo</a>`),
  });
  expect(report).toMatchObject({
    isUnlinkedMention: true,
    deadLinks: [{ href: 'https://a.vn/dead', text: 'Cũ', status: 404 }],
    contactUrl: 'https://blog.vn/quang-cao',
  });
});

test('robots.txt: longest rule wins, other robots are ignored', () => {
  const robots = `User-agent: Bad\nDisallow: /\n\nUser-agent: *\nDisallow: /cart\nAllow: /cart/help\nDisallow: /*.pdf$`;
  expect(isAllowedByRobots(robots, 'https://a.vn/')).toBe(true);
  expect(isAllowedByRobots(robots, 'https://a.vn/cart/1')).toBe(false);
  expect(isAllowedByRobots(robots, 'https://a.vn/cart/help')).toBe(true);
  expect(isAllowedByRobots(robots, 'https://a.vn/x.pdf')).toBe(false);
  expect(isAllowedByRobots(robots, 'https://a.vn/x.pdf?a=1')).toBe(true);
});

test('polite loader: refuses forbidden pages, keeps going without robots.txt', async () => {
  const load = politeLoader(0, async (url) => {
    if (url === 'https://a.vn/robots.txt')
      return { url, body: 'User-agent: *\nDisallow: /private' };
    if (url.endsWith('/robots.txt')) throw new RequestError('none', 404);
    return { url, body: 'ok' };
  });
  await expect(load('https://a.vn/private/1')).rejects.toThrow('robots.txt');
  expect((await load('https://a.vn/1')).body).toBe('ok');
  expect((await load('https://b.vn/1')).body).toBe('ok');
});

test('Google Trends feed', () => {
  expect(
    parseTrends(`<rss><channel><item><title>galaxy s27</title>
      <ht:approx_traffic>2000+</ht:approx_traffic>
      <description/><pubDate>Fri, 25 Dec 2026 10:00:00 +0700</pubDate></item></channel></rss>`),
  ).toEqual([
    {
      term: 'galaxy s27',
      searches: 2000,
      startedAt: new Date('2026-12-25T03:00:00Z'),
    },
  ]);
});
