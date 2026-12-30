/** Whether this site has a Deckcut server and a relay. Reads a store, so not for workers: they are passed the values. */
import { useMemo } from "react";
import { RELAY_URL, apiUrl } from "@/constants";
import { isServerAvailable, useServerFeatures, useServerStatusStore } from "@/store/serverStatus";
import type { SiteReach } from "./shared/reach";

/** The relay's address up to and including "?url=": the configured one, else the server's own when it answers, else null. */
export function relayUrlNow(): string | null {
    return RELAY_URL || (isServerAvailable() ? apiUrl("/api/relay?url=") : null);
}

/** While its status is unknown the server counts as available, so that the interface does not flicker. */
export function siteReach(): SiteReach {
    const server = useServerStatusStore.getState().status !== "unavailable";
    return { server, relay: !!RELAY_URL || server };
}

export function useSiteReach(): SiteReach {
    const server = useServerFeatures();
    return useMemo(() => ({ server, relay: !!RELAY_URL || server }), [server]);
}
