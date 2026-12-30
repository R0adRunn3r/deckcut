/**
 * Runs the Worker locally on Node, without a Cloudflare account. The cache is in memory.
 *
 *   npm run relay:local                         the app's rules, on port 5275
 *   npm run relay:local -- --rules rules.json   rules from a file
 *   PORT=5276 npm run relay:local               another port
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import type { RelayRule } from '../shared/relay/types.js';
import { answerOnNode } from '../shared/relay/node.js';
import { RELAY_RULES } from '../shared/relay/rules.generated.js';
import { makeWorker, type Env } from './cloudflare.js';
import { memoryBucket, memoryCache } from './memory.js';

const at = process.argv.indexOf('--rules');
const rules: readonly RelayRule[] = at > 0 ? JSON.parse(readFileSync(process.argv[at + 1], 'utf-8')) : RELAY_RULES;
const port = Number(process.env.PORT || 5275);

const cache = memoryCache();
const worker = makeWorker(rules, () => cache);
const env: Env = { APP_ORIGINS: process.env.APP_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173', KEPT: memoryBucket() };

createServer((req, res) => {
  answerOnNode((request) => worker.fetch(request, env, { waitUntil: (work) => void work }), req, res).catch(() => res.destroy());
}).listen(port, '127.0.0.1', () => {
  console.log(`Relay on http://localhost:${port}/?url= with ${rules.length} rules, for ${[...new Set(rules.map((rule) => rule.host))].join(', ') || 'no host yet'}`);
});
