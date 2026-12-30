import type { IncomingMessage, ServerResponse } from 'node:http';

/** Adapts a web-standard request handler to Node's http server, streaming the response. */
export async function answerOnNode(
  answer: (request: Request) => Promise<Response>,
  req: IncomingMessage & { originalUrl?: string },
  res: ServerResponse
): Promise<void> {
  // Privacy: only the headers the relay checks are passed on
  const headers = new Headers();
  if (req.headers.origin) headers.set('Origin', req.headers.origin);
  if (req.headers.referer) headers.set('Referer', req.headers.referer);
  // The Request constructor throws on methods such as TRACE; POST is refused by the relay
  const method = ['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? '') ? req.method : 'POST';
  const response = await answer(new Request(new URL(req.originalUrl ?? req.url ?? '/', 'http://localhost'), { method, headers }));

  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  if (!response.body) {
    res.end();
    return;
  }
  if (res.destroyed) {
    await response.body.cancel().catch(() => undefined);
    return;
  }
  const reader = response.body.getReader();
  let goOn = () => {};
  res.on('drain', () => goOn());
  res.on('close', () => {
    void reader.cancel().catch(() => undefined);
    goOn();
  });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(value)) await new Promise<void>((resolve) => { goOn = resolve; });
      if (res.destroyed) return;
    }
    res.end();
  } catch {
    // A truncated body must not look complete
    res.destroy();
  }
}
