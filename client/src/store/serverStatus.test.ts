import { describe, it, expect, beforeEach, vi } from "vitest";

// Each test loads a fresh copy of the module (its startup check runs once per load)
async function loadModule(configured = true) {
    vi.resetModules();
    vi.doMock("@/constants", async (importOriginal) => ({
        ...(await importOriginal<typeof import("@/constants")>()),
        SERVER_CONFIGURED: configured,
    }));
    return import("./serverStatus");
}

const jsonResponse = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("server status", () => {
    beforeEach(() => {
        vi.mocked(fetch).mockReset();
    });

    it("finds a server that answers /api/health", async () => {
        vi.mocked(fetch).mockResolvedValue(jsonResponse({ ok: true, service: "deckcut" }));
        const mod = await loadModule();

        expect(mod.useServerStatusStore.getState().status).toBe("checking");
        await expect(mod.checkServer()).resolves.toBe(true);
        expect(mod.isServerAvailable()).toBe(true);
        expect(mod.useServerStatusStore.getState().status).toBe("available");
        expect(String(vi.mocked(fetch).mock.calls[0][0])).toMatch(/\/api\/health$/);
    });

    it("checks only once", async () => {
        vi.mocked(fetch).mockResolvedValue(jsonResponse({ ok: true, service: "deckcut" }));
        const mod = await loadModule();

        await Promise.all([mod.checkServer(), mod.whenServerKnown(), mod.checkServer()]);

        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("is asked again when it was not there at first, and is there from then on", async () => {
        vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));
        const mod = await loadModule();
        await mod.checkServer();
        await expect(mod.recheckServer()).resolves.toBe(false);
        expect(mod.useServerStatusStore.getState().status).toBe("unavailable");

        vi.mocked(fetch).mockReset();
        vi.mocked(fetch).mockResolvedValue(jsonResponse({ ok: true, service: "deckcut" }));
        // Asked once for however many ask at the same time
        await expect(Promise.all([mod.recheckServer(), mod.recheckServer()])).resolves.toEqual([true, true]);
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(mod.isServerAvailable()).toBe(true);
        await expect(mod.whenServerKnown()).resolves.toBe(true);
        await mod.recheckServer();
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("is never asked for by a site that has none", async () => {
        const mod = await loadModule(false);
        await expect(mod.recheckServer()).resolves.toBe(false);
        expect(fetch).not.toHaveBeenCalled();
    });

    it("does not mistake a static host's index.html for a server", async () => {
        vi.mocked(fetch).mockResolvedValue(new Response("<!doctype html><html></html>", { status: 200, headers: { "Content-Type": "text/html" } }));
        const mod = await loadModule();

        await expect(mod.whenServerKnown()).resolves.toBe(false);
        expect(mod.useServerStatusStore.getState().status).toBe("unavailable");
    });

    it("treats errors and other answers as no server", async () => {
        vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));
        let mod = await loadModule();
        await expect(mod.checkServer()).resolves.toBe(false);

        vi.mocked(fetch).mockResolvedValue(jsonResponse({ ok: true, service: "something-else" }));
        mod = await loadModule();
        await expect(mod.checkServer()).resolves.toBe(false);

        vi.mocked(fetch).mockResolvedValue(jsonResponse({ error: "nope" }, 404));
        mod = await loadModule();
        await expect(mod.checkServer()).resolves.toBe(false);
    });

    it("never asks when the build has no server configured", async () => {
        const mod = await loadModule(false);

        expect(mod.useServerStatusStore.getState().status).toBe("unavailable");
        await expect(mod.whenServerKnown()).resolves.toBe(false);
        await expect(mod.checkServer()).resolves.toBe(false);
        expect(fetch).not.toHaveBeenCalled();
    });

    it("keeps features visible while checking, hides them once known missing", async () => {
        const mod = await loadModule();
        const visible = () => mod.useServerStatusStore.getState().status !== "unavailable";

        expect(visible()).toBe(true);
        mod.setServerStatusForTests("unavailable");
        expect(visible()).toBe(false);
        await expect(mod.whenServerKnown()).resolves.toBe(false);
    });
});
