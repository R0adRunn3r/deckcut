/** Pure: usable in workers. */
import type { RelayRule } from "../../../../shared/relay/types";
import { relayable, ruleAccepts } from "../../../../shared/relay/match";

/** Whether something a module declares can be used on this site, or what is missing. */
export type Reach = "ok" | "needs-server" | "needs-relay";

export interface SiteReach {
    /** A Deckcut server answers */
    server: boolean;
    /** A relay is available, or the server in its place */
    relay: boolean;
}

export function reachOf(what: { needsServer: boolean; relay?: readonly RelayRule[] }, site: SiteReach): Reach {
    if (what.needsServer && !site.server) return "needs-server";
    if (what.relay && !site.relay) return "needs-relay";
    return "ok";
}

/**
 * The addresses to try, in order. No rule for the host: the address itself. A rule accepts it: through the relay, if
 * there is one, then directly, if the rule has `orDirect`. Empty when the host has rules and none accepts the address, or
 * when it cannot be reached here.
 *
 * @param relayUrl the relay's address up to and including "?url="; null when there is none
 */
export function addressesFor(address: string, rules: readonly RelayRule[], relayUrl: string | null): readonly string[] {
    const host = relayable(address)?.hostname;
    const about = rules.filter((rule) => rule.host === host);
    if (about.length === 0) return [address];
    const rule = about.find((candidate) => ruleAccepts(candidate, address));
    if (!rule) return [];
    return [
        ...(relayUrl ? [relayUrl + encodeURIComponent(address)] : []),
        ...(rule.orDirect ? [address] : []),
    ];
}

/** The original address of one that goes through the relay; any other unchanged. */
export function withoutRelay(address: string, relayUrl: string | null): string {
    if (!relayUrl || !address.startsWith(relayUrl)) return address;
    try {
        return decodeURIComponent(address.slice(relayUrl.length));
    } catch {
        return address;
    }
}
