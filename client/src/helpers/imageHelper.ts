import { API_BASE } from "../constants";
import {
  fetchWithRetry as fetchWithRetryBase,
  getBleedInPixels as getBleedInPixelsBase,
} from "./imageProcessing";
import { resolveImageUrl, shownImageUrl } from "./imageUrl";
import type { PictureContext } from "./loadPicture";
import { isServerAvailable, useServerStatusStore, whenServerKnown } from "../store/serverStatus";
import { relayUrlNow } from "../games/availability";

const DPI = 300;

/** Main thread only: workers receive this context in their messages. */
export function imageUrlContext(): PictureContext {
  return { apiBase: API_BASE, serverAvailable: isServerAvailable(), relayUrl: relayUrlNow() };
}

/** The URL to show a picture from: null when it cannot load here, undefined while the server check is still running. */
export function useShownImageUrl(url: string): string | null | undefined {
  const status = useServerStatusStore((state) => state.status);
  return shownImageUrl(url, imageUrlContext()) ?? (status === "checking" ? undefined : null);
}

/** The URL to fetch a remote image from, null when it cannot load here. Waits for the startup server check. */
export async function getLoadableImageUrl(url: string | undefined | null): Promise<string | null> {
  await whenServerKnown();
  return resolveImageUrl(url, imageUrlContext());
}

export function getBleedInPixels(bleedEdgeWidth: number, unit: string): number {
  return getBleedInPixelsBase(bleedEdgeWidth, unit, DPI);
}

export function pngToNormal(pngUrl: string) {
  try {
    const u = new URL(pngUrl);
    if (u.hostname.endsWith("scryfall.io")) {
      u.pathname = u.pathname.replace("/png/", "/normal/").replace(/\.png$/i, ".jpg");
    }
    return u.toString();
  } catch {
    return pngUrl;
  }
}

export async function fetchWithRetry(url: string, retries = 3, baseDelay = 250): Promise<Response> {
  return fetchWithRetryBase(url, retries, baseDelay);
}

/**
 * - Scryfall: the URL without its query ("…/front.jpg?1234" → "…/front.jpg")
 * - MPC/Drive: the "id" parameter ("…?id=abc123" → "abc123")
 * - others: unchanged, also where "id=" is in the path ("https://host/d/abcid=s0")
 */
export function parseImageIdFromUrl(url: string): string {
  if (!url) return url;

  if (url.includes("scryfall")) {
    return url.split("?")[0];
  }

  return url.split(/[?&]id=/)[1] || url;
}

/** Width of a card in the grid in physical pixels; a column is 275 CSS px at zoom 1. */
function getTargetPhysicalWidth(zoomLevel: number): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  return 275 * zoomLevel * dpr;
}

/** Scryfall widths in pixels: small 146, normal 488, large 672, png 745. */
export function getOptimalScryfallResolution(zoomLevel: number): 'small' | 'normal' | 'large' | 'png' {
  const targetWidth = getTargetPhysicalWidth(zoomLevel);
  if (targetWidth <= 146) return 'small';
  if (targetWidth <= 488) return 'normal';
  if (targetWidth <= 672) return 'large';
  return 'png';
}

export function getOptimalMpcResolution(zoomLevel: number): 'small' | 'large' | 'full' {
  const targetWidth = getTargetPhysicalWidth(zoomLevel);
  if (targetWidth <= 300) return 'small';
  if (targetWidth <= 672) return 'large';
  return 'full';
}

export function applyScryfallResolution(url: string, resolution: 'small' | 'normal' | 'large' | 'png'): string {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith('scryfall.io')) {
      // Paths are /{size}/front/1/2/1234.jpg, or the same under /cards/
      const newExt = resolution === 'png' ? '.png' : '.jpg';

      u.pathname = u.pathname
        .replace(/\/(small|normal|large|png|art_crop|border_crop)\//, `/${resolution}/`)
        .replace(/\.(png|jpg|jpeg)$/i, newExt);

      return u.toString();
    }
  } catch {
    // Not a URL: returned as it is
  }
  return url;
}