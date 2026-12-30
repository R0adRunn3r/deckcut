/** Cloudflare Worker entry point. Deployment: DEPLOY.md. */
import { RELAY_RULES } from '../shared/relay/rules.generated.js';
import { makeWorker } from './cloudflare.js';

export default makeWorker(RELAY_RULES, () => (globalThis as { caches?: { default?: never } }).caches?.default);
