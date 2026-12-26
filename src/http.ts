import type { Load } from './types.js';

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'RequestError';
  }
}

export const USER_AGENT = 'affiliate-scout/0.1';
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 20_000_000;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** One retry, only when the server says it is busy. */
export async function request(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      ...init,
      headers: { 'user-agent': USER_AGENT, ...init.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) return response;
    const isBusy = response.status === 429 || response.status >= 500;
    if (!isBusy || attempt > 0)
      throw new RequestError(
        `${new URL(url).hostname} answered ${response.status}`,
        response.status,
      );
    await response.body?.cancel();
    await sleep(2000);
  }
}

export async function requestJson<T>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  const response = await request(url, init);
  return (await response.json()) as T;
}

export const loadPage: Load = async (url) => {
  const response = await request(url);
  if (Number(response.headers.get('content-length')) > MAX_BYTES)
    throw new RequestError('The page is too large');
  return { url: response.url || url, body: await response.text() };
};
