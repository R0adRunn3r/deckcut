/**
 * The relay as Cloudflare runs it, on plain Node, with rules handed to it and a
 * made-up source behind it: every request it makes is counted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RelayRule } from '../shared/relay/types';
import { callerOf, countingLimit, makeRelay, pictureType, type Kept, type RelayPlace } from '../shared/relay/relay';
import { makeWorker, type Env } from './cloudflare';
import { memoryBucket, memoryCache } from './memory';
import { lanternIndex } from '../client/src/games/invented/description.testutil';

const PICTURE = 'https://pictures.lantern-tide.example/cards/HB1-001.webp';
const MIRROR = 'https://mirror.lantern-tide.example/HB1-001.webp';
const DATA = 'https://data.lantern-tide.example/cards.json';
const DECK = 'https://decks.lantern-tide.example/api/decks/7';
const PAGE = 'https://pages.lantern-tide.example/deck/lights-7';
const APP = 'https://app.example';

const rules: readonly RelayRule[] = [
  ...lanternIndex.relay!,
  { host: 'decks.lantern-tide.example', path: '^/api/decks/[0-9]{1,9}$', gives: 'json', keep: { minutes: 10 }, maxBytes: 200_000 },
  { host: 'pages.lantern-tide.example', path: '^/deck/[a-z0-9-]+-\\d+$', gives: 'text', keep: { minutes: 60 }, maxBytes: 200_000, extract: { main: "var maindeckjs = '([^']*)'", side: "var sidedeckjs = '([^']*)'" } },
  { host: 'stamped.lantern-tide.example', path: '^/a\\.jpg$', query: { '': '^\\d{9,11}$' }, gives: 'picture', keep: { days: 30 }, maxBytes: 1000 },
  { host: 'pages.lantern-tide.example', path: '^/bare$', gives: 'text', keep: { minutes: 60 }, maxBytes: 200_000 },
  // Two values, and an expression that is only half anchored
  { host: 'anybody.lantern-tide.example', path: '^/d/([A-Za-z0-9_-]{5})=(?:s0|w300)$', gives: 'picture', keep: 'once', maxBytes: 1000, listed: 'lanterntide', only: ['Lamp1', 'lamp2'] },
  { host: 'unlisted.lantern-tide.example', path: '^/d/([A-Za-z0-9_-]{5})=(?:s0|w300)$', gives: 'picture', keep: 'once', maxBytes: 1000, listed: 'lanterntide' },
  { host: 'sized.lantern-tide.example', path: '^/a\\.png$|^/b\\.png', query: { w: '^\\d{2,4}$', fm: '^(webp|png)$' }, gives: 'picture', keep: { days: 1 }, maxBytes: 1000 },
];

const bytes = (...start: (number | string)[]) => {
  const all = new Uint8Array(200);
  all.set(start.flatMap((part) => (typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : [part])));
  return all;
};
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0);
const PNG = bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a);
const WEBP = bytes('RIFF', 1, 2, 3, 4, 'WEBP');
const AVIF = bytes(0, 0, 0, 0x1c, 'ftypavif', 0, 0, 0, 0, 'mif1miafMA1B');

const picture = (body: BodyInit = WEBP, headers: Record<string, string> = {}, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'image/webp', ...headers } });
const redirect = (to: string, status = 302) => new Response(null, { status, headers: { Location: to } });
/** A body in parts, without a length */
const parts = (...all: (Uint8Array | string)[]) => new ReadableStream<Uint8Array>({
  start(controller) {
    for (const part of all) controller.enqueue(typeof part === 'string' ? new TextEncoder().encode(part) : part);
    controller.close();
  },
});

type Upstream = (address: string, init: RequestInit) => Response | Promise<Response>;

function setup({ upstream = (() => picture()) as Upstream, env = {} as Partial<Env>, cache = memoryCache() as ReturnType<typeof memoryCache> | null } = {}) {
  const bucket = memoryBucket();
  const calls: { address: string; init: RequestInit }[] = [];
  const work: Promise<unknown>[] = [];
  const answer = { upstream };
  const fetchUpstream = (async (address: string, init: RequestInit) => {
    calls.push({ address, init });
    return answer.upstream(address, init);
  }) as unknown as typeof fetch;
  const settings: Env = { APP_ORIGINS: `${APP}/, http://localhost:5173`, KEPT: bucket, ...env };
  /** Another running copy of the Worker over the same bucket */
  const copy = () => {
    const worker = makeWorker(rules, () => cache ?? undefined, fetchUpstream);
    return (request: Request) => worker.fetch(request, settings, { waitUntil: (w) => void work.push(w) });
  };
  const send = copy();
  const get = (address: string, headers: Record<string, string> = { Origin: APP }, to = send) =>
    to(new Request(`https://relay.example/?url=${encodeURIComponent(address)}`, { headers }));
  const done = async () => {
    while (work.length) await work.shift();
  };
  /** The answer read whole, and everything kept */
  const read = async (address: string, headers?: Record<string, string>) => {
    const response = await get(address, headers);
    const body = new Uint8Array(await response.arrayBuffer());
    await done();
    return { response, body, status: response.status, how: response.headers.get('X-Relay-Cache'), error: response.ok ? null : JSON.parse(new TextDecoder().decode(body)) };
  };
  return { answer, bucket, cache, calls, copy, done, get, read, send };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-26T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());
const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

describe('what is refused before anyone is asked', () => {
  const refusals: [what: string, address: string, status: number, code: string][] = [
    ['a host no rule names', 'https://example.org/cards/HB1-001.webp', 403, 'host-not-allowed'],
    ['a host below one that is named', 'https://x.pictures.lantern-tide.example/cards/HB1-001.webp', 403, 'host-not-allowed'],
    ['a host that only starts like one', 'https://pictures.lantern-tide.example.evil.example/cards/HB1-001.webp', 403, 'host-not-allowed'],
    ['a host with a dot at its end', 'https://pictures.lantern-tide.example./cards/HB1-001.webp', 403, 'host-not-allowed'],
    ['this computer', 'https://127.0.0.1/cards/HB1-001.webp', 403, 'host-not-allowed'],
    ['another path', 'https://pictures.lantern-tide.example/admin', 403, 'path-not-allowed'],
    ['a path that goes on', `${PICTURE}/more`, 403, 'path-not-allowed'],
    ['a path that climbs', 'https://pictures.lantern-tide.example/cards/..%2f..%2fHB1-001.webp', 403, 'path-not-allowed'],
    ['a path packed twice', 'https://pictures.lantern-tide.example/cards/HB1%252D001.webp', 403, 'path-not-allowed'],
    ['a path with a broken escape', 'https://pictures.lantern-tide.example/cards/%E0%A4%A.webp', 403, 'path-not-allowed'],
    ['more after a half anchored expression', 'https://sized.lantern-tide.example/b.png/secret', 403, 'path-not-allowed'],
    ['a query where none is allowed', `${MIRROR}?1`, 403, 'query-not-allowed'],
    ['a bare value of another form', `${PICTURE}?abc`, 403, 'query-not-allowed'],
    ['a key that is not allowed', 'https://sized.lantern-tide.example/a.png?w=100&x=1', 403, 'query-not-allowed'],
    ['a value of another form', 'https://sized.lantern-tide.example/a.png?w=100000', 403, 'query-not-allowed'],
    ['one key twice', 'https://sized.lantern-tide.example/a.png?w=100&w=200', 403, 'query-not-allowed'],
    ['a file of somebody else, where only some are allowed', 'https://anybody.lantern-tide.example/d/other=s0', 403, 'path-not-allowed'],
    ['one spelled in other letters', 'https://anybody.lantern-tide.example/d/lamp1=s0', 403, 'path-not-allowed'],
    ['any file, by a rule whose list was left out', 'https://unlisted.lantern-tide.example/d/Lamp1=s0', 403, 'path-not-allowed'],
    ['a page nothing is taken from', 'https://pages.lantern-tide.example/bare', 403, 'path-not-allowed'],
    ['http', PICTURE.replace('https', 'http'), 400, 'malformed-address'],
    ['another port', PICTURE.replace('.example/', '.example:8443/'), 400, 'malformed-address'],
    ['a user', PICTURE.replace('https://', 'https://me:secret@'), 400, 'malformed-address'],
    ['a fragment', `${PICTURE}#x`, 400, 'malformed-address'],
    ['a file', 'file:///etc/passwd', 400, 'malformed-address'],
    ['a relative address', '/api/health', 400, 'malformed-address'],
    ['a very long address', `${PICTURE}?${'1'.repeat(1000)}`, 400, 'malformed-address'],
  ];
  it.each(refusals)('%s', async (_, address, status, code) => {
    const { read, calls } = setup();
    const got = await read(address);
    expect([got.status, got.error]).toEqual([status, { error: code, status: null }]);
    expect(got.response.headers.get('Cache-Control')).toBe('no-store');
    expect(calls).toEqual([]);
  });

  it.each(['', '?url=', '?other=1', `?url=${encodeURIComponent(PICTURE)}&x=1`, `?url=${encodeURIComponent(PICTURE)}&url=${encodeURIComponent(PICTURE)}`])('a request that is not one address: "%s"', async (query) => {
    const { send, calls } = setup();
    expect((await send(new Request(`https://relay.example/${query}`))).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it.each(['POST', 'PUT', 'DELETE', 'HEAD', 'PATCH'])('%s', async (method) => {
    const { send, calls } = setup();
    const response = await send(new Request(`https://relay.example/?url=${encodeURIComponent(PICTURE)}`, { method }));
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET, OPTIONS');
    expect(calls).toEqual([]);
  });

  it('any other page of the Worker', async () => {
    const { send, calls } = setup();
    expect((await send(new Request(`https://relay.example/proxy?url=${encodeURIComponent(PICTURE)}`))).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it('a page of another site, whether it reads the picture or only shows it; also when it is kept already', async () => {
    const { read, calls } = setup();
    for (let round = 0; round < 2; round++) {
      for (const headers of <Record<string, string>[]>[{ Origin: 'https://other.example' }, { Origin: 'null' }, { Origin: `${APP}.evil.example` }, { Referer: 'https://other.example/' }, { Referer: 'nonsense' }]) {
        const got = await read(PICTURE, headers);
        expect([got.status, got.error.error]).toEqual([403, 'site-not-allowed']);
        expect(got.response.headers.get('Access-Control-Allow-Origin')).toBeNull();
      }
      if (round === 0) {
        expect(calls).toEqual([]);
        await read(PICTURE);
      }
    }
    expect(calls).toHaveLength(1);
  });

  it('too many requests from one address, by what Cloudflare counts or by its own count', async () => {
    const asked: string[] = [];
    const counted = setup({ env: { LIMIT: { limit: async ({ key }) => ({ success: asked.push(key) < 2 }) } } });
    const from = { Origin: APP, 'CF-Connecting-IP': '2001:db8:1:2:3:4:5:6' };
    expect((await counted.read(PICTURE, from)).status).toBe(200);
    const second = await counted.read(MIRROR, from);
    expect([second.status, second.error.error, second.response.headers.get('Retry-After')]).toEqual([429, 'too-many-requests', '60']);
    expect(asked).toEqual(['2001:db8:1:2', '2001:db8:1:2']);
    expect(counted.calls).toHaveLength(1);

    const own = setup();
    for (let i = 0; i < 300; i++) expect((await own.get(PICTURE, { 'CF-Connecting-IP': '192.0.2.1' })).status).toBe(200);
    expect((await own.get(PICTURE, { 'CF-Connecting-IP': '192.0.2.1' })).status).toBe(429);
    expect((await own.get(PICTURE, { 'CF-Connecting-IP': '192.0.2.2' })).status).toBe(200);
    later(60);
    expect((await own.get(PICTURE, { 'CF-Connecting-IP': '192.0.2.1' })).status).toBe(200);
  });
});

describe('what is asked of the source', () => {
  it('says nothing of the person: no origin, no page, no cookie, no address', async () => {
    const { get, calls } = setup();
    await get(PICTURE, { Origin: APP, Referer: `${APP}/mine`, Cookie: 'a=b', Authorization: 'secret', 'CF-Connecting-IP': '192.0.2.1', 'X-Forwarded-For': '192.0.2.1', 'User-Agent': 'Mine', 'Accept-Language': 'it' });
    expect(calls[0].init.headers).toEqual({ 'User-Agent': 'DeckcutRelay/1.0', Accept: 'image/avif,image/webp,image/*' });
    expect(calls[0].init).toMatchObject({ method: 'GET', redirect: 'manual' });
    expect(calls[0].init.body).toBeUndefined();
  });

  it('is an address put together from the checked parts, one for every way of writing it', async () => {
    const { read, calls, bucket } = setup();
    await read('HTTPS://PICTURES.lantern-tide.EXAMPLE:443/cards/x/../HB1%2D001.webp?17');
    expect((await read(`${PICTURE}?17`)).how).toBe('HIT');
    await read('https://sized.lantern-tide.example/a.png?fm=webp&w=100');
    expect((await read('https://sized.lantern-tide.example/a.png?w=1%300&fm=webp')).how).toBe('HIT');
    expect(calls.map((call) => call.address)).toEqual([`${PICTURE}?17`, 'https://sized.lantern-tide.example/a.png?w=100&fm=webp']);
    expect([...bucket.files.keys()]).toEqual(['files/pictures.lantern-tide.example/cards/HB1-001.webp', 'files/sized.lantern-tide.example/a.png?w=100&fm=webp']);
  });

  it('follows a redirect only to an address the rules allow, at most twice', async () => {
    const { read, calls, answer } = setup();
    answer.upstream = (address) => (address === PICTURE ? redirect(MIRROR) : picture());
    expect((await read(PICTURE)).status).toBe(200);
    expect(calls.map((call) => call.address)).toEqual([PICTURE, MIRROR]);

    const refusedTo = async (to: string) => {
      const one = setup({ upstream: (address) => (address === PICTURE ? redirect(to, 301) : picture()) });
      const got = await one.read(PICTURE);
      expect(one.calls).toHaveLength(1);
      return [got.status, got.error];
    };
    for (const to of ['https://evil.example/x.webp', 'http://mirror.lantern-tide.example/HB1-001.webp', 'https://169.254.169.254/latest', '/admin', DATA, 'https://', `${MIRROR}?x=1`]) {
      expect(await refusedTo(to), to).toEqual([502, { error: 'redirect-refused', status: 301 }]);
    }

    const round = setup({ upstream: (address) => redirect(address === PICTURE ? MIRROR : PICTURE) });
    expect((await round.read(PICTURE)).error.error).toBe('too-many-redirects');
    expect(round.calls).toHaveLength(3);
  });

  it('fetches the files of a list, in each of their sizes, and follows no redirect to another', async () => {
    const at = (file: string) => `https://anybody.lantern-tide.example/d/${file}`;
    const { read, calls, answer } = setup();
    for (const file of ['Lamp1=s0', 'Lamp1=w300', 'lamp2=s0']) expect((await read(at(file))).status, file).toBe(200);
    expect(calls.map((call) => call.address)).toEqual([at('Lamp1=s0'), at('Lamp1=w300'), at('lamp2=s0')]);
    answer.upstream = () => redirect(at('other=s0'));
    expect((await read(at('lamp2=w300'))).error).toEqual({ error: 'redirect-refused', status: 302 });
    expect(calls).toHaveLength(4);
  });

  it('one more try when the source stumbles, and no third', async () => {
    let tries = 0;
    const once = setup({ upstream: () => (tries++ === 0 ? picture('', {}, 503) : picture()) });
    expect((await once.read(PICTURE)).status).toBe(200);
    const never = setup({ upstream: () => { throw new TypeError('no connection'); } });
    const got = await never.read(PICTURE);
    expect([got.status, got.error]).toEqual([502, { error: 'source-failed', status: null }]);
    expect(got.response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(never.calls).toHaveLength(2);
  });

  it('one request for one address, however many people ask at the same moment', async () => {
    let answerNow = (_: Response) => {};
    const { get, calls, done } = setup({ upstream: () => new Promise<Response>((resolve) => { answerNow = resolve; }) });
    const all = [get(PICTURE), get(PICTURE), get(PICTURE)];
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    answerNow(picture());
    const first = await all[0];
    await first.arrayBuffer();
    await done();
    expect((await Promise.all(all)).map((response) => response.headers.get('X-Relay-Cache'))).toEqual(['MISS', 'HIT', 'HIT']);
    expect(calls).toHaveLength(1);
  });

  it('at most four requests to one host at a time', async () => {
    let atOnce = 0;
    let most = 0;
    const { read } = setup({ upstream: async () => {
      most = Math.max(most, ++atOnce);
      await new Promise((resolve) => setTimeout(resolve, 20));
      atOnce--;
      return picture();
    } });
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => read(`https://pictures.lantern-tide.example/cards/HB1-${100 + i}.webp`)));
    expect(all.every((got) => got.status === 200)).toBe(true);
    expect(most).toBe(4);
  });
});

describe('what is passed on', () => {
  it.each([['image/jpeg', JPEG], ['image/png', PNG], ['image/webp', WEBP], ['image/avif', AVIF]])('%s, called what its bytes say whatever it is labelled', async (type, body) => {
    const { read } = setup({ upstream: () => picture(body, { 'Content-Type': 'application/octet-stream', 'Set-Cookie': 'a=b', 'Content-Disposition': 'attachment' }) });
    for (const how of ['MISS', 'HIT']) {
      const got = await read(PICTURE);
      expect([got.how, got.response.headers.get('Content-Type')]).toEqual([how, type]);
      expect(got.body).toEqual(body);
      expect(Object.fromEntries(got.response.headers)).toEqual({
        'access-control-allow-origin': '*', 'cache-control': 'public, max-age=31536000, immutable', 'content-type': type, 'x-content-type-options': 'nosniff', 'x-relay-cache': how,
      });
    }
  });

  it('tells a picture from the brands of its file, also when the main one is another', () => {
    expect(pictureType(bytes(0, 0, 0, 0x18, 'ftypmif1', 0, 0, 0, 0, 'miafavif'))).toBe('image/avif');
    expect(pictureType(bytes(0, 0, 0, 0x14, 'ftypmp42', 0, 0, 0, 0, 'isom', 'avif'))).toBeNull();
    expect(pictureType(bytes('GIF89a'))).toBeNull();
    expect(pictureType(new Uint8Array())).toBeNull();
  });

  it('never a page or anything else in the place of a picture', async () => {
    const cases: [body: BodyInit, label: string, status: number, code: string][] = [
      ['<!DOCTYPE html><title>Not here</title>', 'text/html', 404, 'not-found'],
      ['  <html><body>x', 'image/jpeg', 404, 'not-found'],
      ['<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script></svg>', 'image/svg+xml', 415, 'not-a-picture'],
      ['{"error":"no"}', 'application/json', 415, 'not-a-picture'],
      ['', 'image/jpeg', 502, 'empty'],
    ];
    for (const [body, label, status, code] of cases) {
      const { read, bucket } = setup({ upstream: () => picture(body, { 'Content-Type': label }) });
      const got = await read(PICTURE);
      expect([got.status, got.error], label).toEqual([status, { error: code, status: 200 }]);
      expect(bucket.files.size).toBe(0);
    }
  });

  it('nothing too large: refused when it says so, cut off when it does not, and not kept', async () => {
    const said = setup({ upstream: () => picture(WEBP, { 'Content-Length': '4000001' }) });
    const got = await said.read(PICTURE);
    expect([got.status, got.error.error]).toEqual([413, 'too-large']);

    const large = new Uint8Array(3_000_000);
    large.set(WEBP);
    const unsaid = setup({ upstream: () => picture(parts(large, large)) });
    const response = await unsaid.get(PICTURE);
    await expect(response.arrayBuffer()).rejects.toThrow('too-large');
    await unsaid.done();
    expect(unsaid.bucket.files.size).toBe(0);
    // And the next one is not kept waiting
    unsaid.answer.upstream = () => picture();
    expect((await unsaid.read(PICTURE)).how).toBe('MISS');
  });

  it('nothing cut short is kept', async () => {
    const { get, done, bucket } = setup({ upstream: () => picture(parts(WEBP), { 'Content-Length': '500' }) });
    await expect((await get(PICTURE)).arrayBuffer()).rejects.toThrow('cut-short');
    await done();
    expect(bucket.files.size).toBe(0);
  });

  it('data as it comes, before its end is there', async () => {
    let more: ReadableStreamDefaultController<Uint8Array>;
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({ start: (controller) => { more = controller; } });
    const { get, done, bucket } = setup({ upstream: () => new Response(body, { headers: { 'Content-Type': 'application/json' } }) });
    const asked = get(DATA);
    more!.enqueue(encoder.encode(`[{"name":"${'x'.repeat(80)}"}`));
    const response = await asked;
    const reader = response.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toMatch(/^\[\{"name"/);
    more!.enqueue(encoder.encode(', not even JSON]'));
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(', not even JSON]');
    more!.close();
    expect((await reader.read()).done).toBe(true);
    await done();
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(bucket.files.size).toBe(1);
  });

  it('data only when it is labelled so or starts so', async () => {
    const as = async (body: string, label: string) => (await setup({ upstream: () => new Response(body, { headers: { 'Content-Type': label } }) }).read(DATA)).status;
    expect(await as('\uFEFF {"a":1}', 'text/plain')).toBe(200);
    expect(await as('7', 'application/json')).toBe(200);
    expect(await as('hello', 'text/plain')).toBe(415);
    expect(await as('<html>', 'application/json')).toBe(415);
  });

  it('of a page only what the rule takes from it', async () => {
    const page = "<!DOCTYPE html><script>var maindeckjs = '[\"1\",\"2\"]'; var secret = 'x'</script>";
    const { read, answer } = setup({ upstream: () => new Response(page, { headers: { 'Content-Type': 'text/html' } }) });
    const got = await read(PAGE);
    expect(got.response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(JSON.parse(new TextDecoder().decode(got.body))).toEqual({ main: '["1","2"]' });
    answer.upstream = () => new Response('<!DOCTYPE html>nothing', { headers: { 'Content-Type': 'text/html' } });
    expect((await read(PAGE.replace('-7', '-8'))).status).toBe(404);
  });
});

describe('what is kept', () => {
  it('"once": asked a single time, ever', async () => {
    const { read, calls, copy, get } = setup();
    await read(PICTURE);
    later(20 * 365 * 86_400);
    expect((await read(PICTURE)).how).toBe('HIT');
    expect((await get(PICTURE, undefined, copy())).headers.get('X-Relay-Cache')).toBe('HIT');
    expect(calls).toHaveLength(1);
  });

  it('"once" is not served at all where there is nowhere to keep it', async () => {
    const { read, calls } = setup({ env: { KEPT: undefined } });
    const got = await read(PICTURE);
    expect([got.status, got.error.error]).toEqual([503, 'nowhere-to-keep']);
    expect(calls).toEqual([]);
    // Others are, from the cache
    expect((await read(MIRROR)).how).toBe('MISS');
    expect((await read(MIRROR)).how).toBe('HIT');
  });

  it('days and minutes: as long as the rule says, and the browser no longer than what is left', async () => {
    const { read, calls } = setup({ upstream: () => Response.json({ a: 1 }) });
    expect((await read(DATA)).response.headers.get('Cache-Control')).toBe('public, max-age=86400');
    later(80_000);
    const kept = await read(DATA);
    expect([kept.how, kept.response.headers.get('Cache-Control')]).toEqual(['HIT', 'public, max-age=6400']);
    later(6_400);
    expect((await read(DATA)).how).toBe('MISS');
    await read(DECK);
    later(599);
    expect((await read(DECK)).how).toBe('HIT');
    later(1);
    expect((await read(DECK)).how).toBe('MISS');
    expect(calls).toHaveLength(4);
  });

  it('one copy of a picture, whatever version is asked for: a new version is fetched once the copy is a day old', async () => {
    const { read, calls, bucket } = setup();
    const at = (version: string) => `https://stamped.lantern-tide.example/a.jpg${version}`;
    expect((await read(at('?1709690747'))).response.headers.get('Cache-Control')).toBe('public, max-age=2592000');
    for (const version of ['?999999999', '?1709690748', '']) {
      const got = await read(at(version));
      // Not for long in the browser: it may be the version before
      expect([got.how, got.response.headers.get('Cache-Control')]).toEqual(['HIT', 'public, max-age=300']);
    }
    expect(calls).toHaveLength(1);
    later(86_400);
    expect((await read(at('?1709690747'))).how).toBe('HIT');
    expect((await read(at('?1709690748'))).how).toBe('MISS');
    expect(calls.map((call) => call.address)).toEqual([at('?1709690747'), at('?1709690748')]);
    expect([...bucket.files.keys()]).toEqual(['files/stamped.lantern-tide.example/a.jpg']);
  });

  it('minutes are never written to the bucket', async () => {
    const { read, bucket } = setup({ upstream: () => Response.json({ a: 1 }) });
    await read(DECK);
    expect(bucket.files.size).toBe(0);
  });

  it('works without a cache too, as on a workers.dev address', async () => {
    const { read } = setup({ cache: null, upstream: (address) => (address === DECK ? Response.json({ a: 1 }) : picture()) });
    expect([(await read(DECK)).how, (await read(DECK)).how]).toEqual(['MISS', 'MISS']);
    expect([(await read(PICTURE)).how, (await read(PICTURE)).how]).toEqual(['MISS', 'HIT']);
  });

  it('that a source has no such picture, for an hour', async () => {
    const { read, calls } = setup({ upstream: () => new Response('no', { status: 404 }) });
    for (let i = 0; i < 2; i++) {
      const got = await read(PICTURE);
      expect([got.status, got.error.error, got.response.headers.get('Cache-Control')]).toEqual([404, 'not-found', 'public, max-age=3600']);
    }
    expect(calls).toHaveLength(1);
    later(3600);
    await read(PICTURE);
    expect(calls).toHaveLength(2);
  });

  it('an older copy stands in for a source that is down', async () => {
    const { read, answer } = setup({ upstream: () => Response.json({ a: 1 }) });
    await read(DATA);
    later(2 * 86_400);
    answer.upstream = () => new Response('', { status: 500 });
    const got = await read(DATA);
    expect([got.status, got.how, got.response.headers.get('Cache-Control')]).toEqual([200, 'STALE', 'public, max-age=300']);
    expect(new TextDecoder().decode(got.body)).toBe('{"a":1}');
  });
});

describe('a host that has had enough', () => {
  it.each([403, 429])('is left alone for an hour after %s, by every copy of the relay; what is kept is still given', async (status) => {
    const { read, get, copy, calls, answer } = setup();
    await read(PICTURE);
    answer.upstream = () => new Response('', { status, headers: { 'Retry-After': '1' } });
    const other = PICTURE.replace('001', '002');
    const first = await read(other);
    expect([first.status, first.error, first.response.headers.get('Retry-After')]).toEqual([503, { error: 'paused', status }, '3600']);
    expect(calls).toHaveLength(2);

    answer.upstream = () => picture();
    later(3599);
    const second = await read(other);
    expect([second.status, second.error.error, second.response.headers.get('Retry-After')]).toEqual([503, 'paused', '1']);
    expect((await get(other, undefined, copy())).status).toBe(503);
    expect((await read(PICTURE)).how).toBe('HIT');
    expect(calls).toHaveLength(2);
    // Another host goes on
    expect((await read(MIRROR)).status).toBe(200);
    later(1);
    expect((await read(other)).status).toBe(200);
  });
});

describe('the rest', () => {
  it('a preflight is answered without asking anyone, and yes only to the app', async () => {
    const { send, calls } = setup();
    const ask = (Origin: string) => send(new Request(`https://relay.example/?url=${encodeURIComponent(PICTURE)}`, { method: 'OPTIONS', headers: { Origin } }));
    const yes = await ask(APP);
    expect([yes.status, yes.headers.get('Access-Control-Allow-Origin'), yes.headers.get('Access-Control-Allow-Methods')]).toEqual([204, '*', 'GET']);
    expect((await ask('https://other.example')).headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('a relay whose own parts fail says so without details', async () => {
    const place: RelayPlace = {
      rules, origins: 'any', shelfFor: () => ({ get: async (): Promise<Kept | null> => { throw new Error('secret'); }, put: async () => {} }),
      pauses: { until: async () => 0, set: async () => {} }, allow: async () => true, fetch: async () => picture(),
    };
    const response = await makeRelay(place)(new Request(`https://relay.example/?url=${encodeURIComponent(PICTURE)}`), { address: '', later: () => {} });
    expect(await response.text()).not.toContain('secret');
    expect(response.ok).toBe(false);
  });

  it('counts a person by the network they are in', () => {
    expect(callerOf('192.0.2.1')).toBe('192.0.2.1');
    expect(callerOf('::ffff:192.0.2.1')).toBe('192.0.2.1');
    expect(callerOf('2001:db8::1')).toBe('2001:db8:0:0');
    expect(callerOf('2001:0DB8:0:0:ffff::')).toBe('2001:db8:0:0');
    expect(callerOf('::1')).toBe('0:0:0:0');
    expect(callerOf('')).toBe('');
  });

  it('counts anew in each stretch of time', async () => {
    let now = 0;
    const allow = countingLimit(2, 10, () => now);
    expect([await allow('a'), await allow('a'), await allow('a'), await allow('b')]).toEqual([true, true, false, true]);
    now = 10_000;
    expect(await allow('a')).toBe(true);
  });
});
