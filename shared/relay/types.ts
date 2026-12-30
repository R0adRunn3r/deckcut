/**
 * One kind of address the relay may fetch, declared by a game's module.
 * An address that matches no rule is refused before any request is made.
 */
export interface RelayRule {
  /** Exact host, lower case, no wildcard */
  host: string;
  /** Regular expression source, matched against the whole decoded path */
  path: string;
  /** Allowed query keys, each with an expression for its whole value; any other key is refused. "" is a bare value ("?1709690747"). */
  query?: Readonly<Record<string, string>>;
  /** Allowlist for the first capture group of `path`. For hosts where anyone can upload files. */
  only?: readonly string[];
  /**
   * Name of the module whose games/<name>/relayOnly.ts holds the `only` list. The list is kept out of the app
   * and merged into `only` when rules.generated.ts is written. The relay refuses a rule with `listed` but no `only`.
   */
  listed?: string;
  /**
   * Expected content. "picture": detected from the first bytes, ignoring Content-Type.
   * "json": labelled as JSON or starting like it. "text": an HTML or text page, requires `extract`.
   */
  gives: 'picture' | 'json' | 'text';
  /** Cache lifetime. "once": fetched a single time and stored forever, for sources whose terms require it. */
  keep: 'once' | { days: number } | { minutes: number };
  /** Larger answers are refused */
  maxBytes: number;
  /** The host supports CORS: the app reads it directly when there is no relay or the relay fails */
  orDirect?: true;
  /** For "text": named expressions with one capture group each. The answer is a JSON object of the captures, never the page itself. */
  extract?: Readonly<Record<string, string>>;
}
