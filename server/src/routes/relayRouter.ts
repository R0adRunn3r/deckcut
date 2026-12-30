import express, { type Router } from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import type { RelayRule } from "../../../shared/relay/types.js";
import { callerOf, countingLimit, makeRelay, type RelayPlace, type Shelf } from "../../../shared/relay/relay.js";
import { answerOnNode } from "../../../shared/relay/node.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const RELAY_FOLDER = path.join(__dirname, "..", "..", "data", "relay");

const DAY_MS = 24 * 60 * 60 * 1000;
/** Twice the public relay's limit: this server usually has a single local user */
const REQUESTS_A_MINUTE = 600;

/** First line of a cached file, as JSON; the body follows. */
interface Label {
  key: string;
  status: 200 | 404;
  type: string;
  at: number;
  version: string;
  /** Expiry in epoch ms; null: never */
  until: number | null;
}

/** Stores answers as files in one folder. Files are written under a temporary name and renamed, so none is ever partial. */
export function folderShelf(folder: string): Shelf & { sweep(): Promise<void> } {
  const fileOf = (key: string) => path.join(folder, crypto.createHash("sha256").update(key).digest("hex"));

  function labelled(bytes: Buffer): { label: Label; body: Uint8Array<ArrayBuffer> } | null {
    const end = bytes.indexOf("\n");
    try {
      return { label: JSON.parse(bytes.toString("utf-8", 0, end)) as Label, body: new Uint8Array(bytes.subarray(end + 1)) };
    } catch {
      return null;
    }
  }

  return {
    async get(key) {
      const bytes = await fs.promises.readFile(fileOf(key)).catch(() => null);
      const kept = bytes && labelled(bytes);
      return kept && kept.label.key === key ? { ...kept.label, body: kept.body } : null;
    },
    async put(key, kept, seconds) {
      const label: Label = { key, status: kept.status, type: kept.type, at: kept.at, version: kept.version, until: seconds === null ? null : kept.at + seconds * 1000 };
      const file = fileOf(key);
      const unfinished = `${file}.${crypto.randomUUID()}.part`;
      await fs.promises.mkdir(folder, { recursive: true });
      await fs.promises.writeFile(unfinished, Buffer.concat([Buffer.from(`${JSON.stringify(label)}\n`), kept.body]));
      await fs.promises.rename(unfinished, file);
    },
    /** Removes files a week after they expire: until then they can be served when the source is down */
    async sweep() {
      for (const name of await fs.promises.readdir(folder).catch(() => [])) {
        const file = path.join(folder, name);
        const bytes = await fs.promises.readFile(file).catch(() => null);
        const until = bytes && (name.endsWith(".part") ? 0 : labelled(bytes)?.label.until);
        const old = (await fs.promises.stat(file).catch(() => null))?.mtimeMs ?? Date.now();
        if (typeof until === "number" && Math.max(until, old) < Date.now() - 7 * DAY_MS) await fs.promises.unlink(file).catch(() => undefined);
      }
    },
  };
}

/** Paused hosts, in a file so they survive a restart. */
function pausesIn(file: string): RelayPlace["pauses"] {
  let known: Record<string, number> | null = null;
  const read = (): Record<string, number> => {
    try {
      known ??= JSON.parse(fs.readFileSync(file, "utf-8"));
    } catch {
      known = {};
    }
    return known!;
  };
  return {
    until: async (host) => read()[host] ?? 0,
    set: async (host, until) => {
      read()[host] = until;
      await fs.promises.mkdir(path.dirname(file), { recursive: true }).catch(() => undefined);
      await fs.promises.writeFile(file, JSON.stringify(read())).catch(() => undefined);
    },
  };
}

export interface RelayRouterOptions {
  rules: readonly RelayRule[];
  folder?: string;
  /** Allowed origins; "any" (default) suits a local server */
  origins?: RelayPlace["origins"];
  fetch?: RelayPlace["fetch"];
}

/** Serves the relay (shared/relay) from this server, in place of the public Worker. */
export function relayRouter({ rules, folder = RELAY_FOLDER, origins = "any", fetch: ask = (address, init) => fetch(address, init) }: RelayRouterOptions): Router {
  const forGood = folderShelf(path.join(folder, "once"));
  const forAWhile = folderShelf(path.join(folder, "days"));
  const missing = folderShelf(path.join(folder, "missing"));
  const sweep = () => Promise.all([forAWhile.sweep(), missing.sweep()]);
  void sweep();
  setInterval(sweep, DAY_MS).unref();

  const relay = makeRelay({
    rules,
    origins,
    shelfFor: (keep) => (keep === "once" ? forGood : keep === "missing" ? missing : forAWhile),
    pauses: pausesIn(path.join(folder, "pauses.json")),
    allow: countingLimit(REQUESTS_A_MINUTE, 60),
    fetch: ask,
  });

  const router = express.Router();
  router.use((req, res, next) => {
    if (req.path !== "/") return next();
    const caller = { address: callerOf(req.socket.remoteAddress ?? ""), later: (work: Promise<unknown>) => void work };
    answerOnNode((request) => relay(request, caller), req, res).catch(() => res.destroy());
  });
  return router;
}
