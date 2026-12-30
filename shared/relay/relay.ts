/**
 * Fetches the pictures and data that browsers cannot read from their own hosts (no CORS).
 * An address that matches none of the given rules is refused before any request is made.
 * Uses only web-standard Request and Response, so it runs both as a Cloudflare Worker (relay/) and in the server (server/).
 */
import type { RelayRule } from './types.js';
import { relayable, ruleAccepts } from './match.js';

/** A cached answer. */
export interface Kept {
  /** 404: the source has nothing at the address */
  status: 200 | 404;
  type: string;
  /** When it was fetched, in epoch ms */
  at: number;
  /** The bare query value it was fetched with ("?1709690747"); "" for none */
  version: string;
  body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>;
}

/** A cache store. `get` may return an expired entry: the relay checks `at`. */
export interface Shelf {
  get(key: string): Promise<Kept | null>;
  /** @param seconds time to live; null: never expires */
  put(key: string, kept: Kept & { body: Uint8Array<ArrayBuffer> }, seconds: number | null): Promise<void>;
}

/** What the relay needs from its host environment. */
export interface RelayPlace {
  rules: readonly RelayRule[];
  /** Origins allowed to use the relay from a browser ("https://example.org"); "any" for a local server */
  origins: 'any' | readonly string[];
  /** The store for a kind of answer, or null. Rules with keep "once" are not served without one. */
  shelfFor(keep: RelayRule['keep'] | 'missing'): Shelf | null;
  /** Hosts that must not be contacted, and until when (epoch ms) */
  pauses: { until(host: string): Promise<number>; set(host: string, until: number): Promise<void> };
  /** Rate limit: false when the caller has used up its requests */
  allow(caller: string): Promise<boolean>;
  fetch(address: string, init: RequestInit): Promise<Response>;
  now?(): number;
  wait?(ms: number): Promise<void>;
}

export interface Caller {
  /** Used for rate limiting only: never stored, never sent to a source */
  address: string;
  /** Keeps work running after the response is returned */
  later(work: Promise<unknown>): void;
}

export type Relay = (request: Request, caller: Caller) => Promise<Response>;

const USER_AGENT = 'DeckcutRelay/1.0';
const LONGEST_ADDRESS = 900;
const MOST_REDIRECTS = 2;
/** Concurrent requests to one host, per relay instance */
const AT_ONCE = 4;
/** Sources can be slow: a data file has taken 48 seconds */
const UPSTREAM_MS = 90_000;
/** How long a request waits in the queue */
const TURN_MS = 30_000;
const PAUSE_MS = 60 * 60 * 1000;
const MISSING_SECONDS = 60 * 60;
/** Minimum age before a request for another version refetches a picture */
const NEW_VERSION_SECONDS = 24 * 60 * 60;
const YEAR_SECONDS = 365 * 24 * 60 * 60;
/** Bytes needed to detect the content type */
const ENOUGH_TO_TELL = 64;

class Refusal extends Error {
  readonly status: number;
  readonly code: string;
  readonly upstream: number | null;
  readonly retryAfter?: number;
  constructor(status: number, code: string, upstream: number | null = null, retryAfter?: number) {
    super(code);
    this.status = status;
    this.code = code;
    this.upstream = upstream;
    this.retryAfter = retryAfter;
  }
}

function secondsOf(keep: RelayRule['keep']): number | null {
  if (keep === 'once') return null;
  return 'days' in keep ? keep.days * 86_400 : keep.minutes * 60;
}

function askedFor(request: Request): string {
  const params = [...new URL(request.url).searchParams];
  if (params.length !== 1 || params[0][0] !== 'url' || !params[0][1]) throw new Refusal(400, 'one-url-expected');
  const address = params[0][1];
  if (address.length > LONGEST_ADDRESS || !relayable(address)) throw new Refusal(400, 'malformed-address');
  return address;
}

/** Characters valid in a path that encodeURIComponent escapes */
const PLAIN_IN_PATH = /%(?:40|3A|2C|2B|3B|3D|26|24)/g;

/** Rebuilds an accepted address from its validated parts. Only this is fetched and used as a cache key, never the received text. */
function rebuilt(rule: RelayRule, address: string): string {
  const url = new URL(address);
  const path = decodeURIComponent(url.pathname)
    .split('/')
    .map((part) => encodeURIComponent(part).replace(PLAIN_IN_PATH, decodeURIComponent))
    .join('/');
  let query = url.search.slice(1);
  if (query.includes('=')) {
    query = Object.keys(rule.query ?? {})
      .filter((key) => key && url.searchParams.has(key))
      .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(url.searchParams.get(key)!)}`)
      .join('&');
  }
  return `https://${rule.host}${path}${query ? `?${query}` : ''}`;
}

/**
 * The cache key of an address, without its bare query value (a version of the same file).
 * Any number is accepted there, so a key per version would let anyone fill the storage with copies of one picture.
 */
function placeOf(address: string): { key: string; version: string } {
  const at = address.indexOf('?');
  if (at < 0 || address.includes('=', at)) return { key: address, version: '' };
  return { key: address.slice(0, at), version: address.slice(at + 1) };
}

/** The matching rule and the address to fetch; throws a Refusal when there is none. */
function allowed(rules: readonly RelayRule[], address: string): { rule: RelayRule; address: string } {
  const url = relayable(address);
  const about = rules.filter((rule) => rule.host === url?.hostname);
  if (!url || about.length === 0) throw new Refusal(403, 'host-not-allowed');
  const rule = about.find((candidate) => ruleAccepts(candidate, address));
  if (!rule) {
    url.search = '';
    throw new Refusal(403, about.some((candidate) => ruleAccepts(candidate, url.href)) ? 'query-not-allowed' : 'path-not-allowed');
  }
  // Repeated keys would give one address many forms
  const keys = [...url.searchParams.keys()];
  if (new Set(keys).size !== keys.length) throw new Refusal(403, 'query-not-allowed');
  if (rule.gives === 'text' && !rule.extract) throw new Refusal(403, 'path-not-allowed');
  // A missing allowlist must not allow everything
  if (rule.listed && !rule.only) throw new Refusal(403, 'path-not-allowed');
  return { rule, address: rebuilt(rule, address) };
}

/** The MIME type told by the first bytes; null when it is not a format the app reads. */
export function pictureType(start: Uint8Array): string | null {
  const is = (at: number, ...bytes: number[]) => bytes.every((byte, i) => start[at + i] === byte);
  const text = (at: number, length: number) => String.fromCharCode(...start.subarray(at, at + length));
  if (is(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (is(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') return 'image/webp';
  if (text(4, 4) === 'ftyp') {
    // ftyp box: major brand at 8, minor version at 12 (skipped), then compatible brands
    const end = Math.min(start.length, (start[0] << 24) | (start[1] << 16) | (start[2] << 8) | start[3]);
    for (let at = 8; at + 4 <= end; at += 4) if (at !== 12 && text(at, 4) === 'avif') return 'image/avif';
  }
  return null;
}

/** The Content-Type to answer with; throws a Refusal when the content is not what the rule expects. */
function typeOf(rule: RelayRule, label: string, start: Uint8Array): string {
  const words = new TextDecoder().decode(start.subarray(0, 512)).replace(/^\uFEFF/, '').trimStart().toLowerCase();
  const isPage = words.startsWith('<!doctype html') || words.startsWith('<html') || (words.startsWith('<') && label.includes('html'));
  if (rule.gives === 'picture') {
    const type = pictureType(start);
    if (type) return type;
    // Some sites answer a missing picture with an HTML page and status 200
    throw isPage ? new Refusal(404, 'not-found', 200) : new Refusal(415, 'not-a-picture', 200);
  }
  if (rule.gives === 'json') {
    if (words.startsWith('{') || words.startsWith('[') || (/\bjson\b/.test(label) && !words.startsWith('<'))) return 'application/json; charset=utf-8';
    throw new Refusal(415, 'not-json', 200);
  }
  if (!label.startsWith('text/') && !isPage) throw new Refusal(415, 'not-text', 200);
  return 'application/json; charset=utf-8';
}

function joined(parts: readonly Uint8Array[], length: number): Uint8Array<ArrayBuffer> {
  const whole = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

async function collected(stream: ReadableStream<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array[] = [];
  let length = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return joined(parts, length);
    parts.push(value);
    length += value.length;
  }
}

/**
 * The first bytes of a body, and the whole body as a stream that errors when it
 * exceeds the limit or ends before the announced length.
 */
async function opened(response: Response, maxBytes: number): Promise<{ start: Uint8Array; body: ReadableStream<Uint8Array> }> {
  // With content-encoding, content-length is the compressed length
  const packed = !!response.headers.get('content-encoding');
  const announced = Number(response.headers.get('content-length') ?? NaN);
  if (announced > maxBytes) {
    await response.body?.cancel();
    throw new Refusal(413, 'too-large', 200);
  }
  if (!response.body) throw new Refusal(502, 'empty', 200);
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  let ended = false;
  const next = async (): Promise<Uint8Array | null> => {
    const { done, value } = await reader.read();
    if (done) {
      ended = true;
      if (!packed && announced >= 0 && length !== announced) throw new Refusal(502, 'cut-short', 200);
      return null;
    }
    length += value.length;
    if (length > maxBytes) {
      await reader.cancel();
      throw new Refusal(413, 'too-large', 200);
    }
    return value;
  };
  while (length < ENOUGH_TO_TELL && !ended) {
    const part = await next();
    if (part) parts.push(part);
  }
  if (length === 0) throw new Refusal(502, 'empty', 200);
  const start = joined(parts, length);
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(start),
    async pull(controller) {
      const part = ended ? null : await next();
      if (part) controller.enqueue(part);
      else controller.close();
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return { start, body };
}

/** What the rule's `extract` expressions capture on a page, as JSON. */
export function extracted(rule: RelayRule, page: string): Uint8Array<ArrayBuffer> {
  const found: Record<string, string> = {};
  for (const [name, expression] of Object.entries(rule.extract ?? {})) {
    const captured = new RegExp(expression).exec(page)?.[1];
    if (captured !== undefined) found[name] = captured;
  }
  if (Object.keys(found).length === 0) throw new Refusal(404, 'not-found', 200);
  return new TextEncoder().encode(JSON.stringify(found));
}

export function makeRelay(place: RelayPlace): Relay {
  const now = () => place.now?.() ?? Date.now();
  const wait = (ms: number) => place.wait?.(ms) ?? new Promise<void>((resolve) => setTimeout(resolve, ms));

  /**
   * Fetches in progress by key; `until` is when an entry stops counting.
   * Waiting requests poll this, because in a Worker one request cannot wake another.
   */
  const onTheWay = new Map<string, { host: string; until: number }>();

  /** Waits until the key is not being fetched and its host has a free slot. */
  async function turn(key: string, host: string): Promise<{ end: () => void; waited: boolean }> {
    const giveUp = now() + TURN_MS;
    for (let waited = false; ; waited = true) {
      for (const [other, entry] of onTheWay) if (entry.until <= now()) onTheWay.delete(other);
      const busy = [...onTheWay.values()].filter((entry) => entry.host === host).length;
      if (!onTheWay.has(key) && busy < AT_ONCE) {
        const entry = { host, until: now() + UPSTREAM_MS + 10_000 };
        onTheWay.set(key, entry);
        return { waited, end: () => { if (onTheWay.get(key) === entry) onTheWay.delete(key); } };
      }
      if (now() >= giveUp) throw new Refusal(503, 'busy', null, 5);
      await wait(100);
    }
  }

  async function notPaused(host: string): Promise<void> {
    const left = (await place.pauses.until(host)) - now();
    if (left > 0) throw new Refusal(503, 'paused', null, Math.ceil(left / 1000));
  }

  /** The source's 200 response. Follows only redirects the rules allow; retries once on a 5xx or no answer. */
  async function asked(rule: RelayRule, address: string): Promise<Response> {
    const signal = AbortSignal.timeout(UPSTREAM_MS);
    // Privacy: nothing of the caller's request is forwarded
    const headers = {
      'User-Agent': USER_AGENT,
      Accept: { picture: 'image/avif,image/webp,image/*', json: 'application/json', text: 'text/html' }[rule.gives],
    };
    let target = address;
    let redirects = 0;
    let triedAgain = false;
    for (;;) {
      const host = new URL(target).hostname;
      await notPaused(host);
      let response: Response | null = null;
      try {
        response = await place.fetch(target, { method: 'GET', headers, redirect: 'manual', signal });
      } catch {
        // Handled below as a null status
      }
      if (response?.status === 200) return response;
      const status = response?.status ?? null;
      const location = response?.headers.get('location');
      await response?.body?.cancel();

      if (status === null || status >= 500) {
        if (triedAgain || signal.aborted) throw new Refusal(502, 'source-failed', status);
        triedAgain = true;
        await wait(500);
      } else if (status === 403 || status === 429) {
        await place.pauses.set(host, now() + PAUSE_MS);
        throw new Refusal(503, 'paused', status, PAUSE_MS / 1000);
      } else if (status === 404 || status === 410) {
        throw new Refusal(404, 'not-found', status);
      } else if (location && [301, 302, 303, 307, 308].includes(status)) {
        if (++redirects > MOST_REDIRECTS) throw new Refusal(502, 'too-many-redirects', status);
        try {
          const next = allowed(place.rules, new URL(location, target).href);
          if (next.rule.gives !== rule.gives) throw new Refusal(403, 'path-not-allowed');
          target = next.address;
        } catch {
          throw new Refusal(502, 'redirect-refused', status);
        }
      } else {
        throw new Refusal(502, 'source-failed', status);
      }
    }
  }

  /** Checks Origin, else Referer (sent for plain <img> use). A request with neither is accepted. */
  function isForUs(request: Request): boolean {
    if (place.origins === 'any') return true;
    const origin = request.headers.get('origin');
    if (origin) return place.origins.includes(origin);
    const from = request.headers.get('referer');
    if (!from) return true;
    try {
      return place.origins.includes(new URL(from).origin);
    } catch {
      return false;
    }
  }

  /** The origin was already checked, so CORS is `*`: one browser-cached copy then serves both <img> and fetch(). */
  function given(kept: Kept, how: 'HIT' | 'MISS' | 'STALE', seconds: number | null, exact = true): Response {
    const left = seconds === null ? YEAR_SECONDS : Math.max(60, Math.floor(seconds - (now() - kept.at) / 1000));
    return new Response(kept.body, {
      status: kept.status,
      headers: {
        'Content-Type': kept.type,
        'Cache-Control': how === 'STALE' || !exact ? 'public, max-age=300' : `public, max-age=${left}${seconds === null ? ', immutable' : ''}`,
        'Access-Control-Allow-Origin': '*',
        'X-Content-Type-Options': 'nosniff',
        'X-Relay-Cache': how,
      },
    });
  }

  function refused(refusal: Refusal, readable: boolean): Response {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': refusal.status === 404 ? `public, max-age=${MISSING_SECONDS}` : 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };
    if (readable) headers['Access-Control-Allow-Origin'] = '*';
    if (refusal.retryAfter) headers['Retry-After'] = String(refusal.retryAfter);
    if (refusal.status === 405) headers.Allow = 'GET, OPTIONS';
    return new Response(JSON.stringify({ error: refusal.code, status: refusal.upstream }), { status: refusal.status, headers });
  }

  async function fetched(rule: RelayRule, address: string, caller: Caller, shelf: Shelf | null, end: () => void): Promise<Response> {
    const seconds = secondsOf(rule.keep);
    const response = await asked(rule, address);
    const { start, body } = await opened(response, rule.maxBytes);
    let type: string;
    try {
      type = typeOf(rule, (response.headers.get('content-type') ?? '').toLowerCase(), start);
    } catch (error) {
      await body.cancel();
      throw error;
    }
    const { key, version } = placeOf(address);
    const kept: Kept = { status: 200, type, at: now(), version, body };
    if (rule.gives === 'text') kept.body = extracted(rule, new TextDecoder().decode(await collected(body)));

    if (!shelf) {
      // Not cached: the turn ends when the caller has received the whole body
      const [forThem, watched] = kept.body instanceof ReadableStream ? kept.body.tee() : [kept.body, null];
      caller.later((watched ? collected(watched) : Promise.resolve()).catch(() => undefined).finally(end));
      return given({ ...kept, body: forThem }, 'MISS', seconds);
    }
    const [forThem, forShelf] = kept.body instanceof ReadableStream ? kept.body.tee() : [kept.body, kept.body];
    caller.later(
      Promise.resolve(forShelf instanceof ReadableStream ? collected(forShelf) : forShelf)
        .then((whole) => shelf.put(key, { ...kept, body: whole }, seconds))
        // Truncated, too large or storage full: refetched on the next request
        .catch(() => undefined)
        .finally(end),
    );
    return given({ ...kept, body: forThem }, 'MISS', seconds);
  }

  async function answered(rule: RelayRule, address: string, caller: Caller): Promise<Response> {
    const shelf = place.shelfFor(rule.keep);
    if (!shelf && rule.keep === 'once') throw new Refusal(503, 'nowhere-to-keep');
    const missing = place.shelfFor('missing');
    const seconds = secondsOf(rule.keep);
    const { key, version } = placeOf(address);
    let old: Kept | null = null;
    /** The cached answer if still fresh; a stale copy goes to `old`, served if the source fails */
    const keptNow = async (): Promise<Response | null> => {
      const kept = await shelf?.get(key);
      const age = kept ? (now() - kept.at) / 1000 : Infinity;
      const exact = kept?.version === version;
      if (kept && (seconds === null || (age < seconds && (exact || age < NEW_VERSION_SECONDS)))) return given(kept, 'HIT', seconds, exact || seconds === null);
      if (old?.body instanceof ReadableStream) await old.body.cancel();
      old = kept ?? null;
      const none = await missing?.get(key);
      if (none && now() - none.at < MISSING_SECONDS * 1000) throw new Refusal(404, 'not-found', 404);
      return null;
    };

    const first = await keptNow();
    if (first) return first;
    let end = () => {};
    try {
      const mine = await turn(key, rule.host);
      end = mine.end;
      const meanwhile = mine.waited ? await keptNow() : null;
      if (meanwhile) {
        end();
        return meanwhile;
      }
      return await fetched(rule, address, caller, shelf, end);
    } catch (error) {
      end();
      const refusal = error instanceof Refusal ? error : new Refusal(502, 'source-failed');
      const spare = old as Kept | null;
      if (spare && refusal.status >= 500) return given(spare, 'STALE', seconds);
      if (spare?.body instanceof ReadableStream) await spare.body.cancel();
      if (refusal.status === 404 && missing) {
        caller.later(missing.put(key, { status: 404, type: 'text/plain', at: now(), version, body: new Uint8Array() }, MISSING_SECONDS).catch(() => undefined));
      }
      throw refusal;
    }
  }

  return async (request, caller) => {
    let readable = true;
    try {
      if (request.method === 'OPTIONS') {
        const headers = { 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' };
        return new Response(null, { status: 204, headers: isForUs(request) ? { ...headers, 'Access-Control-Allow-Origin': '*' } : headers });
      }
      if (request.method !== 'GET') throw new Refusal(405, 'only-get');
      const { rule, address } = allowed(place.rules, askedFor(request));
      readable = isForUs(request);
      if (!readable) throw new Refusal(403, 'site-not-allowed');
      if (!(await place.allow(caller.address))) throw new Refusal(429, 'too-many-requests', null, 60);
      return await answered(rule, address, caller);
    } catch (error) {
      if (error instanceof Refusal) return refused(error, readable);
      return refused(new Refusal(500, 'relay-failed'), readable);
    }
  };
}

/** The rate-limit key of an IP address: IPv4 as is, IPv6 by its /64, since one subscriber holds the whole network. */
export function callerOf(address: string): string {
  if (!address.includes(':')) return address;
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (v4) return v4[1];
  const [head, tail] = address.split('::');
  const before = head ? head.split(':') : [];
  const after = tail ? tail.split(':') : [];
  const groups = tail === undefined ? before : [...before, ...Array<string>(Math.max(0, 8 - before.length - after.length)).fill('0'), ...after];
  return groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':');
}

/** In-memory fixed-window rate limit: `most` requests per caller every `seconds`. */
export function countingLimit(most: number, seconds: number, now: () => number = Date.now): (caller: string) => Promise<boolean> {
  const counts = new Map<string, number>();
  let from = -Infinity;
  return async (caller) => {
    if (now() - from >= seconds * 1000) {
      counts.clear();
      from = now();
    }
    const count = (counts.get(caller) ?? 0) + 1;
    counts.set(caller, count);
    return count <= most;
  };
}
