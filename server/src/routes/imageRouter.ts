import express, { type Request, type Response } from "express";
import path from "path";
import fs from "fs";
import axios, { type AxiosRequestConfig, type AxiosResponse } from "axios";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { LRUCache } from "../utils/lruCache.js";
import { isPublicUrl, publicOnly } from "../utils/publicAddress.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const AX = axios.create({
  ...publicOnly,
  timeout: 6000,
  headers: { "User-Agent": "Deckcut/1.0 (+https://deckcut.app)" },
  validateStatus: (s) => s >= 200 && s < 500, // 4xx is handled by the callers
});

const AX_GDRIVE = axios.create({
  timeout: 30000, // Google Drive files can be large
  headers: { "User-Agent": "Deckcut/1.0 (+https://deckcut.app)" },
  validateStatus: (s) => s >= 200 && s < 500,
});

async function getWithRetry(url: string, opts: AxiosRequestConfig = {}, tries = 2): Promise<AxiosResponse> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await AX.get(url, opts);
      if (res.status === 429) {
        const wait = Number(res.headers["retry-after"] || 5);
        console.log(`[429] Rate limited. Waiting ${wait}s before retry...`);
        await new Promise(r => setTimeout(r, wait * 1000));
        continue;
      }
      if (res.status >= 200 && res.status < 300) return res;
      throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      lastErr = e;
      const backoffMs = Math.min(500 * Math.pow(2, i), 2000);
      const jitter = Math.random() * 250;
      await new Promise(r => setTimeout(r, backoffMs + jitter));
    }
  }
  throw lastErr;
}

/** Runs at most `concurrency` tasks at a time. */
function pLimit(concurrency: number) {
  type Task = () => Promise<unknown>;
  type Resolver = (value: unknown) => void;
  type Rejector = (reason?: unknown) => void;

  const q: [Task, Resolver, Rejector][] = [];
  let active = 0;

  const run = async (fn: Task, resolve: Resolver, reject: Rejector) => {
    active++;
    try {
      resolve(await fn());
    }
    catch (e) {
      reject(e);
    }
    finally {
      active--;
      if (q.length) {
        const next = q.shift();
        if (next) {
          const [nextFn, nextRes, nextRej] = next;
          run(nextFn, nextRes, nextRej);
        }
      }
    }
  };
  return <T>(fn: () => Promise<T>) => new Promise<T>((resolve, reject) => {
    const wrappedResolve = resolve as Resolver;
    const wrappedReject = reject as Rejector;
    if (active < concurrency) run(fn, wrappedResolve, wrappedReject);
    else q.push([fn, wrappedResolve, wrappedReject]);
  });
}
const imageFetchLimit = pLimit(10);

const imageRouter = express.Router();

const cacheDir = path.join(__dirname, "..", "..", "data", "cached-images");
if (!fs.existsSync(cacheDir)) {
  fs.mkdirSync(cacheDir, { recursive: true });
}

const MAX_CACHE_SIZE_BYTES = 12 * 1024 * 1024 * 1024; // 12 GB, sized for a server with a 20 GB disk
let lastCacheCleanup = 0;

type DownloadResult = { path: string; contentType: string } | { error: Record<string, unknown> };

// By cache path
const downloads = new Map<string, Promise<DownloadResult>>();

const urlPathCache = new LRUCache<string, string>(5000);

/** Deletes the least recently used files when the cache is over its limit. Runs at most every 5 minutes. */
async function checkAndCleanCache() {
  const now = Date.now();
  if (now - lastCacheCleanup < 5 * 60 * 1000) return;
  lastCacheCleanup = now;

  try {
    const files = await fs.promises.readdir(cacheDir);
    const fileStats: { path: string; atime: number; size: number }[] = [];
    let totalSize = 0;

    for (const file of files) {
      const filePath = path.join(cacheDir, file);
      try {
        const stats = await fs.promises.stat(filePath);
        if (stats.isFile()) {
          fileStats.push({ path: filePath, atime: stats.atimeMs, size: stats.size });
          totalSize += stats.size;
        }
      } catch {
        // Deleted in the meantime
        continue;
      }
    }

    if (totalSize > MAX_CACHE_SIZE_BYTES) {
      console.log(`[CACHE] Size ${(totalSize / 1024 / 1024 / 1024).toFixed(2)}GB exceeds 12GB limit. Cleaning...`);

      fileStats.sort((a, b) => a.atime - b.atime);

      let removedSize = 0;
      let removedCount = 0;
      const targetSize = 10 * 1024 * 1024 * 1024; // 2 GB below the limit, so cleanups stay rare

      for (const file of fileStats) {
        if (totalSize - removedSize < targetSize) break;
        try {
          await fs.promises.unlink(file.path);
          removedSize += file.size;
          removedCount++;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(`[CACHE] Failed to delete ${file.path}:`, msg);
        }
      }

      console.log(`[CACHE] Removed ${removedCount} files (${(removedSize / 1024 / 1024 / 1024).toFixed(2)}GB)`);
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[CACHE] Cleanup error:", msg);
  }
}

function cachePathFromUrl(originalUrl: string) {
  const hash = crypto.createHash("sha1").update(originalUrl).digest("hex");

  let ext = ".png";
  try {
    const u = new URL(originalUrl);
    const m = u.pathname.match(/\.(png|jpg|jpeg|webp)$/i);
    if (m) ext = m[0].toLowerCase();
  } catch {
    // Not an absolute URL: keep .png
  }
  return path.join(cacheDir, `${hash}${ext}`);
}

/** Requests for a file that is being downloaded share that download. */
function shareDownload(localPath: string, start: () => Promise<DownloadResult>): Promise<DownloadResult> {
  let download = downloads.get(localPath);
  if (!download) {
    download = start().finally(() => downloads.delete(localPath));
    downloads.set(localPath, download);
  }
  return download;
}

/** Writes under a temporary name and renames, so no cached file is ever partial. */
async function writeWhole(localPath: string, data: Buffer) {
  const unfinished = `${localPath}.${crypto.randomUUID()}.part`;
  try {
    await fs.promises.writeFile(unfinished, data);
    await fs.promises.rename(unfinished, localPath);
  } catch (err) {
    await fs.promises.unlink(unfinished).catch(() => { /* never created */ });
    throw err;
  }
}

async function downloadPicture(url: string, localPath: string): Promise<DownloadResult> {
  const response = await imageFetchLimit(() => getWithRetry(url, { responseType: "arraybuffer" }));

  if (response.status >= 400 || !response.data) {
    return { error: { error: "Upstream error", status: response.status } };
  }
  if (response.data.length === 0) {
    return { error: { error: "Upstream is a 0-byte image" } };
  }

  const ct = String(response.headers["content-type"] || "").toLowerCase();
  if (!ct.startsWith("image/")) {
    return { error: { error: "Upstream not image", ct } };
  }

  await writeWhole(localPath, Buffer.from(response.data));
  urlPathCache.set(url, localPath);
  return { path: localPath, contentType: ct };
}

/** Reads the type from the file's first bytes: the names of the /mpc cache have no extension. */
async function readImageType(filePath: string): Promise<string | null> {
  const file = await fs.promises.open(filePath);
  try {
    const { buffer } = await file.read(Buffer.alloc(12), 0, 12, 0);
    const head = buffer.toString("latin1");
    if (head.startsWith("\x89PNG")) return "image/png";
    if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
    if (head.startsWith("RIFF") && head.endsWith("WEBP")) return "image/webp";
    if (head.startsWith("GIF8")) return "image/gif";
    return null;
  } finally {
    await file.close();
  }
}

imageRouter.get("/proxy", async (req: Request, res: Response) => {
  const url = req.query.url;
  if (!url || typeof url !== "string") {
    return res.status(400).json({ error: "Missing or invalid ?url" });
  }

  const originalUrl = (() => {
    try { return decodeURIComponent(url); } catch { return url; }
  })();

  if (!isPublicUrl(originalUrl)) {
    return res.status(400).json({ error: "Only public http and https addresses" });
  }

  const localPath = cachePathFromUrl(originalUrl);

  checkAndCleanCache().catch((err: unknown) => console.error("[CACHE] Cleanup failed:", err));

  try {
    const cachedPath = urlPathCache.get(originalUrl);
    if (cachedPath && fs.existsSync(cachedPath)) {
      const now = new Date();
      fs.promises.utimes(cachedPath, now, now).catch(() => { /* ignore */ });
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      return res.sendFile(cachedPath);
    }

    if (fs.existsSync(localPath)) {
      // The cleanup evicts by access time
      const now = new Date();
      fs.promises.utimes(localPath, now, now).catch(() => { /* ignore */ });
      urlPathCache.set(originalUrl, localPath);
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      return res.sendFile(localPath);
    }

    const result = await shareDownload(localPath, () => downloadPicture(originalUrl, localPath));
    if ("error" in result) return res.status(502).json(result.error);

    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    return res.sendFile(localPath);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("Proxy error:", { message: msg, from: originalUrl });
    return res.status(502).json({ error: "Failed to download image", from: originalUrl });
  }
});

/** Resolves to an error when no candidate address gives a picture. */
async function downloadMpcPicture(id: string, size: string, localPath: string): Promise<DownloadResult> {
  // In order of preference. Google Drive has the full resolution but often fails (access restrictions,
  // rate limits, virus-scan pages for large files); the MPC Autofill CDN is more reliable.
  const candidates: string[] = [];

  if (size === "full") {
    // confirm=t skips the virus-scan page
    candidates.push(`https://drive.google.com/uc?export=download&confirm=t&id=${encodeURIComponent(id)}`);
    candidates.push(`https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`);
    candidates.push(`https://drive.google.com/uc?export=view&id=${encodeURIComponent(id)}`);
    candidates.push(`https://img.mpcautofill.com/${id}-large-google_drive`);
  } else {
    candidates.push(`https://img.mpcautofill.com/${id}-${size}-google_drive`);
  }

  let lastError: string | undefined;
  return imageFetchLimit(async () => {
    for (const url of candidates) {
      try {
        const r = await AX_GDRIVE.get(url, {
          responseType: "arraybuffer",
          maxRedirects: 5,
        });

        const ct = (r.headers["content-type"] || "").toLowerCase();
        if (!ct.startsWith("image/")) {
          lastError = `Non-image response from ${url}: ${ct}`;
          continue; // Usually an HTML interstitial
        }

        // The CDN fallback has a lower resolution: cache it as "large", so "full" is tried again next time
        const target = size === "full" && url.includes("-large-google_drive")
          ? path.join(cacheDir, `gdrive_${id}_large`)
          : localPath;

        await writeWhole(target, Buffer.from(r.data));
        return { path: target, contentType: ct };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastError = `Failed to fetch ${url}: ${msg}`;
      }
    }
    return { error: { id, size, lastError } };
  });
}

imageRouter.get("/mpc", async (req: Request, res: Response) => {
  const id = String(req.query.id || "").trim();
  const size = String(req.query.size || "full").toLowerCase();
  if (!id) return res.status(400).send("Missing id");
  // Both become part of a file name
  if (!/^[\w-]+$/.test(id) || !["small", "large", "full"].includes(size)) {
    return res.status(400).send("Invalid id or size");
  }

  const localPath = path.join(cacheDir, `gdrive_${id}_${size}`);

  try {
    if (fs.existsSync(localPath)) {
      const type = await readImageType(localPath);
      const now = new Date();
      fs.promises.utimes(localPath, now, now).catch(() => { /* ignore */ });
      if (type) res.setHeader("Content-Type", type);
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      return res.sendFile(localPath);
    }
  } catch {
    // Unreadable cache: fetch instead
  }

  const result = await shareDownload(localPath, () => downloadMpcPicture(id, size, localPath));
  if ("error" in result) {
    console.error("MPC image proxy failed:", result.error);
    return res.status(502).send("Could not fetch MPC image");
  }

  res.setHeader("Content-Type", result.contentType);
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  return res.sendFile(result.path);
});

export { imageRouter };
