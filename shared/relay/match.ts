/** Rule matching, shared by the app and the relay so both accept the same addresses. */
import type { RelayRule } from './types.js';

/** The parsed address; null unless it is https without port, credentials or fragment. */
export function relayable(address: string): URL | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const plain = url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash;
  return plain ? url : null;
}

/** Wraps the expression, because its own anchors may not cover the whole text ("^a|b$"). */
function matchesWhole(expression: string, text: string): RegExpExecArray | null {
  return new RegExp(`^(?:${expression})$`).exec(text);
}

export function ruleAccepts(rule: RelayRule, address: string): boolean {
  const url = relayable(address);
  if (!url || url.hostname !== rule.host) return false;

  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return false;
  }
  if (path.includes('..') || path.includes('//') || path.includes('\\')) return false;
  const match = matchesWhole(rule.path, path);
  if (!match || (rule.only && !rule.only.includes(match[1]))) return false;

  const search = url.search.slice(1);
  if (!search) return true;
  const allowed = rule.query ?? {};
  const has = (key: string) => Object.prototype.hasOwnProperty.call(allowed, key);
  if (!search.includes('=')) return has('') && !!matchesWhole(allowed[''], search);
  for (const [key, value] of url.searchParams) {
    if (!key || !has(key) || !matchesWhole(allowed[key], value)) return false;
  }
  return true;
}
