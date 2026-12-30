import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

/** The module with a relay's address in the build, or none, over the server's status given. */
async function withSite(relay: string, status: "available" | "unavailable" | "checking") {
    vi.resetModules();
    vi.doMock("@/constants", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/constants")>()), API_BASE: "", apiUrl: (path: string) => path, RELAY_URL: relay }));
    const { setServerStatusForTests } = await import("@/store/serverStatus");
    setServerStatusForTests(status);
    return import("./availability");
}

describe("what this site has", () => {
    afterEach(() => {
        vi.doUnmock("@/constants");
        vi.resetModules();
    });

    it.each([
        ["", "available", { server: true, relay: true }, "/api/relay?url="],
        // Nothing is shown as missing before the server has answered; nothing is asked of it either
        ["", "checking", { server: true, relay: true }, null],
        ["", "unavailable", { server: false, relay: false }, null],
        ["https://relay.example/?url=", "unavailable", { server: false, relay: true }, "https://relay.example/?url="],
        ["https://relay.example/?url=", "available", { server: true, relay: true }, "https://relay.example/?url="],
    ] as const)("a relay at \"%s\", the server %s", async (relay, status, site, address) => {
        const { relayUrlNow, siteReach, useSiteReach } = await withSite(relay, status);
        expect(siteReach()).toEqual(site);
        expect(renderHook(() => useSiteReach()).result.current).toEqual(site);
        expect(relayUrlNow()).toBe(address);
    });
});
