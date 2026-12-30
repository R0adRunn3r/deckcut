/** In-memory stand-ins for Cloudflare's R2 bucket and cache, for local runs and tests. */
import type { Bucket } from './cloudflare.js';

export function memoryBucket(): Bucket & { files: Map<string, { bytes: Uint8Array<ArrayBuffer>; options: Parameters<Bucket['put']>[2] }> } {
  const files = new Map<string, { bytes: Uint8Array<ArrayBuffer>; options: Parameters<Bucket['put']>[2] }>();
  return {
    files,
    async get(key) {
      const file = files.get(key);
      return file ? { ...file.options, body: new Response(file.bytes).body! } : null;
    },
    async put(key, value, options) {
      files.set(key, { bytes: typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value), options });
    },
  };
}

export function memoryCache() {
  const kept = new Map<string, Response>();
  return {
    kept,
    match: async (key: string) => kept.get(key)?.clone(),
    put: async (key: string, response: Response) => void kept.set(key, response),
  };
}
