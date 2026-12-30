/** Binds the relay (shared/relay/relay.ts) to Cloudflare: R2, the edge cache and rate limiting. */
import type { RelayRule } from '../shared/relay/types.js';
import { callerOf, countingLimit, makeRelay, type Relay, type Shelf } from '../shared/relay/relay.js';

/** The part of Cloudflare's R2Bucket used here. */
export interface Bucket {
  get(key: string): Promise<{ body: ReadableStream<Uint8Array>; httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> } | null>;
  put(key: string, value: Uint8Array | string, options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }): Promise<unknown>;
}

export interface Env {
  /** Allowed origins, comma-separated */
  APP_ORIGINS?: string;
  /** R2 bucket for pictures and card data. Without it, sources whose terms allow a single fetch are not served. */
  KEPT?: Bucket;
  /** Rate limiting binding, per caller address */
  LIMIT?: { limit(what: { key: string }): Promise<{ success: boolean }> };
}

export interface Context {
  waitUntil(work: Promise<unknown>): void;
}

interface EdgeCache {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
}

/** Fallback without the LIMIT binding: counted separately by each Worker instance */
const REQUESTS_A_MINUTE = 300;

function bucketShelf(bucket: Bucket): Shelf {
  const name = (key: string) => `files/${key.replace(/^https:\/\//, '')}`;
  return {
    async get(key) {
      const file = await bucket.get(name(key));
      if (!file) return null;
      return { status: 200, type: file.httpMetadata?.contentType ?? 'application/octet-stream', at: Number(file.customMetadata?.at ?? 0), version: file.customMetadata?.version ?? '', body: file.body };
    },
    async put(key, kept) {
      await bucket.put(name(key), kept.body, { httpMetadata: { contentType: kept.type }, customMetadata: { at: String(kept.at), version: kept.version } });
    },
  };
}

/** Cloudflare's cache is local to one data centre and does nothing on a workers.dev address. */
function cacheShelf(cache: EdgeCache, prefix: string): Shelf {
  const name = (key: string) => prefix + encodeURIComponent(key);
  return {
    async get(key) {
      const found = await cache.match(name(key));
      if (!found) return null;
      const kept = { type: found.headers.get('Content-Type') ?? '', at: Number(found.headers.get('X-Kept-At')), version: found.headers.get('X-Kept-Version') ?? '', body: found.body ?? new Uint8Array() };
      return { ...kept, status: found.status === 404 ? 404 : 200 };
    },
    put: (key, kept, seconds) =>
      cache.put(name(key), new Response(kept.body, {
        status: kept.status,
        headers: { 'Content-Type': kept.type, 'X-Kept-At': String(kept.at), 'X-Kept-Version': kept.version, 'Cache-Control': `public, max-age=${seconds ?? 31_536_000}` },
      })),
  };
}

/** Paused hosts, in memory and in the bucket, which shares them with other Worker instances. */
function pausesIn(bucket: Bucket | undefined) {
  const here = new Map<string, number>();
  const name = (host: string) => `pauses/${host}`;
  return {
    async until(host: string) {
      const known = here.get(host) ?? 0;
      if (known > Date.now() || !bucket) return known;
      const file = await bucket.get(name(host));
      if (!file) return 0;
      const until = Number(file.customMetadata?.until ?? 0);
      await file.body.cancel();
      here.set(host, until);
      return until;
    },
    async set(host: string, until: number) {
      here.set(host, until);
      await bucket?.put(name(host), 'paused', { customMetadata: { until: String(until) } }).catch(() => undefined);
    },
  };
}

export function makeWorker(rules: readonly RelayRule[], edgeCache: () => EdgeCache | undefined, fetchUpstream: typeof fetch = (input, init) => fetch(input, init)) {
  let relay: Relay | null = null;

  function relayFor(env: Env, origin: string): Relay {
    const bucket = env.KEPT ? bucketShelf(env.KEPT) : null;
    const cache = edgeCache();
    const edge = cache ? cacheShelf(cache, `${origin}/kept/`) : null;
    const missing = cache ? cacheShelf(cache, `${origin}/missing/`) : null;
    const counted = countingLimit(REQUESTS_A_MINUTE, 60);
    return makeRelay({
      rules,
      origins: (env.APP_ORIGINS ?? '').split(',').map((site) => site.trim().replace(/\/$/, '')).filter(Boolean),
      shelfFor: (keep) => {
        if (keep === 'once') return bucket;
        if (keep === 'missing') return missing;
        if ('minutes' in keep) return edge;
        return bucket ?? edge;
      },
      pauses: pausesIn(env.KEPT),
      allow: async (caller) => (env.LIMIT ? (await env.LIMIT.limit({ key: caller })).success : counted(caller)),
      fetch: (address, init) => fetchUpstream(address, init),
    });
  }

  return {
    async fetch(request: Request, env: Env, context: Context): Promise<Response> {
      const url = new URL(request.url);
      if (url.pathname !== '/') return new Response('Not found', { status: 404 });
      relay ??= relayFor(env, url.origin);
      return relay(request, {
        address: callerOf(request.headers.get('CF-Connecting-IP') ?? ''),
        later: (work) => context.waitUntil(work),
      });
    },
  };
}
