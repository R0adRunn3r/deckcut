/**
 * How a remote image URL is loaded. Usable in workers: the caller passes the context.
 * - hosts that allow cross-origin reads (declared by the picture sources): directly, so that canvas and WebGL can read the pixels
 * - sources read through the relay: only there; null without a relay
 * - other hosts: through the server's image proxy, or directly when there is no server
 * - URLs only the server can answer (MPC Google Drive images): null without a server
 * - stored URLs already wrapped in the proxy, or with an old Electron port: unwrapped or rebuilt
 */
import { readablePictureHosts, sourceRelayRules } from "@/games/descriptions";
import { addressesFor, withoutRelay } from "@/games/shared/reach";
import type { RelayRule } from "@/games/types";

export interface ImageUrlContext {
    /** Server base URL ("" means same origin, for the Vite dev proxy). */
    apiBase: string;
    /** Whether the startup check found a Deckcut server. */
    serverAvailable: boolean;
    /** The relay's address up to and including "?url="; null or absent when there is none. */
    relayUrl?: string | null;
}

const PROXY_PATH = "/api/cards/images/proxy";
const MPC_PATH = "/api/cards/images/mpc";

function parse(url: string): URL | null {
    try {
        // A base lets relative server paths ("/api/...") parse too.
        return new URL(url, "http://relative.invalid");
    } catch {
        return null;
    }
}

/** Strips up to 5 nested `/api/cards/images/proxy?url=` wrappers from a stored URL. */
export function unwrapProxiedUrl(url: string): string {
    let current = url;
    for (let i = 0; i < 5; i++) {
        if (!current.includes(PROXY_PATH)) return current;
        const parsed = parse(current);
        const inner = parsed?.pathname.endsWith(PROXY_PATH) ? parsed.searchParams.get("url") : null;
        if (!inner) return current;
        current = inner;
    }
    return current;
}

/** Empty for a host that is not read through the relay. */
function relayedPictures(address: string): readonly RelayRule[] {
    const host = parse(address)?.hostname;
    return sourceRelayRules().filter((rule) => rule.gives === "picture" && rule.host === host);
}

function trimBase(apiBase: string): string {
    return apiBase.replace(/\/+$/, "");
}

/** The URL to fetch an image from; null when it cannot load here and no request should be made. */
export function resolveImageUrl(url: string | undefined | null, ctx: ImageUrlContext): string | null {
    if (!url) return null;
    if (url.startsWith("data:") || url.startsWith("blob:")) return url;

    const base = trimBase(ctx.apiBase);

    // MPC identifiers that were saved as a bare query ("abc&size=large")
    if (url.includes("&size=") && !/^[a-z]+:/i.test(url) && !url.startsWith("/")) {
        return ctx.serverAvailable ? `${base}${MPC_PATH}?id=${url}` : null;
    }

    const relayUrl = ctx.relayUrl ?? null;
    const unwrapped = withoutRelay(unwrapProxiedUrl(url), relayUrl);
    const parsed = parse(unwrapped);
    if (!parsed) return ctx.serverAvailable ? unwrapped : null;

    // Rebuilt on the current server, because the URL may hold an old Electron port
    if (parsed.pathname.endsWith(MPC_PATH)) {
        if (!ctx.serverAvailable) return null;
        return `${base}${MPC_PATH}${parsed.search}`;
    }

    // A static file of the app
    if (parsed.hostname === "relative.invalid") return unwrapped;

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return unwrapped;

    if (readablePictureHosts().includes(parsed.hostname)) return unwrapped;

    const rules = relayedPictures(unwrapped);
    if (rules.length > 0) return addressesFor(unwrapped, rules, relayUrl)[0] ?? null;

    if (typeof location !== "undefined" && parsed.origin === location.origin) return unwrapped;

    if (ctx.serverAvailable) {
        return `${base}${PROXY_PATH}?url=${encodeURIComponent(unwrapped)}`;
    }
    return unwrapped;
}

/**
 * The URL for an <img>. Displaying needs no CORS permission, so the original URL is used, except for
 * sources read through the relay, whose host is never contacted. Null when it cannot load here.
 */
export function shownImageUrl(url: string, ctx: ImageUrlContext): string | null {
    return relayedPictures(url).length > 0 ? resolveImageUrl(url, ctx) : url;
}

/** Cache key for an image URL, independent of proxy wrapping and server port. */
export function imageIdentity(url: string): string {
    const unwrapped = unwrapProxiedUrl(url);
    const parsed = parse(unwrapped);
    if (!parsed) return unwrapped;
    if (parsed.pathname.endsWith(MPC_PATH)) {
        const id = parsed.searchParams.get("id");
        if (id) return `mpc:${id}`;
    }
    if (parsed.hostname.includes("scryfall.io") || parsed.hostname.includes("scryfall.com")) {
        return `scry:${parsed.pathname}`;
    }
    return unwrapped;
}
