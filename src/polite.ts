import { loadPage, RequestError } from './http.js';
import type { Load } from './types.js';

/** Applies the "User-agent: *" rules of a robots.txt file. */
export function isAllowedByRobots(robots: string, url: string): boolean {
  const { pathname, search } = new URL(url);
  const path = pathname + search;
  let agents: string[] = [];
  let isReadingAgents = false;
  let best = { length: -1, isAllowed: true };
  for (const line of robots.split(/\r?\n/)) {
    const match = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line);
    if (!match) continue;
    const field = match[1]!.toLowerCase();
    const value = match[2]!.trim();
    if (field === 'user-agent') {
      if (!isReadingAgents) agents = [];
      agents.push(value);
      isReadingAgents = true;
      continue;
    }
    isReadingAgents = false;
    if ((field !== 'allow' && field !== 'disallow') || !value) continue;
    if (!agents.includes('*') || !matches(value, path)) continue;
    // The longest rule wins, and "allow" wins a tie.
    const isAllowed = field === 'allow';
    if (
      value.length > best.length ||
      (value.length === best.length && isAllowed)
    )
      best = { length: value.length, isAllowed };
  }
  return best.isAllowed;
}

function matches(rule: string, path: string): boolean {
  const isExact = rule.endsWith('$');
  const pattern = (isExact ? rule.slice(0, -1) : rule)
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*+/g, '.*');
  return new RegExp(`^${pattern}${isExact ? '$' : ''}`).test(path);
}

/** Obeys robots.txt and waits between two requests to the same site. */
export function politeLoader(gapMs = 1000, load: Load = loadPage): Load {
  const robots = new Map<string, Promise<string>>();
  const queue = new Map<string, Promise<unknown>>();

  const readRobots = async (origin: string) => {
    try {
      return (await load(`${origin}/robots.txt`)).body;
    } catch (error) {
      // No robots.txt means no rules. Any other failure means stay away.
      const status = error instanceof RequestError ? error.status : undefined;
      if (status && status >= 400 && status < 500) return '';
      return 'User-agent: *\nDisallow: /';
    }
  };

  return async (url) => {
    const { origin } = new URL(url);
    if (!robots.has(origin)) robots.set(origin, readRobots(origin));
    if (!isAllowedByRobots(await robots.get(origin)!, url))
      throw new RequestError(`robots.txt does not allow ${url}`);
    const turn = (queue.get(origin) ?? Promise.resolve()).then(() => load(url));
    queue.set(
      origin,
      turn
        .catch(() => undefined)
        .then(() => new Promise((done) => setTimeout(done, gapMs))),
    );
    return turn;
  };
}
