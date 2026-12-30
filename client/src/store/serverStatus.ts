import { create } from "zustand";
import { apiUrl, SERVER_CONFIGURED } from "@/constants";

/**
 * Whether a Deckcut server is reachable, asked once at startup (GET /api/health).
 * Only MPC Autofill, deck import from a link and project sharing need it.
 */
export type ServerStatus = "checking" | "available" | "unavailable";

interface ServerStatusState {
    status: ServerStatus;
}

const HEALTH_TIMEOUT_MS = 2500;

export const useServerStatusStore = create<ServerStatusState>(() => ({
    status: SERVER_CONFIGURED ? "checking" : "unavailable",
}));

let probe: Promise<boolean> | null = null;

async function probeHealth(): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
    try {
        const res = await fetch(apiUrl("/api/health"), {
            signal: controller.signal,
            cache: "no-store",
            headers: { Accept: "application/json" },
        });
        if (!res.ok) return false;
        // A static host may answer any path with index.html, so the body is checked
        const body: unknown = await res.json();
        return typeof body === "object" && body !== null
            && (body as { ok?: unknown }).ok === true
            && (body as { service?: unknown }).service === "deckcut";
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
}

/** The startup check, run once. Resolves to whether the server answered. */
export function checkServer(): Promise<boolean> {
    if (probe) return probe;
    if (!SERVER_CONFIGURED) {
        useServerStatusStore.setState({ status: "unavailable" });
        probe = Promise.resolve(false);
        return probe;
    }
    probe = probeHealth().then((ok) => {
        useServerStatusStore.setState({ status: ok ? "available" : "unavailable" });
        return ok;
    });
    return probe;
}

let probeAgain: Promise<boolean> | null = null;

/** Asks again when the startup check failed; a server known to be available is not asked. */
export function recheckServer(): Promise<boolean> {
    const { status } = useServerStatusStore.getState();
    if (status !== "unavailable" || !SERVER_CONFIGURED) return whenServerKnown();
    probeAgain ??= probeHealth().then((ok) => {
        probeAgain = null;
        if (ok) {
            probe = Promise.resolve(true);
            useServerStatusStore.setState({ status: "available" });
        }
        return ok;
    });
    return probeAgain;
}

/** Resolves once the startup check is done. Await before any request to /api/. */
export function whenServerKnown(): Promise<boolean> {
    const { status } = useServerStatusStore.getState();
    if (status !== "checking") return Promise.resolve(status === "available");
    return checkServer();
}

/** False while the check is still running. */
export function isServerAvailable(): boolean {
    return useServerStatusStore.getState().status === "available";
}

/**
 * For the UI: true unless the server is known to be missing. Features stay visible during the check, so they
 * do not flash in; requests must still wait for whenServerKnown().
 */
export function useServerFeatures(): boolean {
    return useServerStatusStore((s) => s.status !== "unavailable");
}

export function setServerStatusForTests(status: ServerStatus): void {
    probe = status === "checking" ? null : Promise.resolve(status === "available");
    useServerStatusStore.setState({ status });
}
