import { vi, describe, afterEach, it, expect } from "vitest";
import express from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";
import request from "supertest";

vi.hoisted(() => { process.env.DECKCUT_DB_PATH = ":memory:"; });
// It asks its source as soon as it is loaded
vi.mock("./routes/mpcAutofillRouter.js", async () => ({ mpcAutofillRouter: (await import("express")).default.Router() }));

const { startServer } = await import("./index.js");

describe("startServer", () => {
    let server: Server;

    async function started(env: Record<string, string> = {}) {
        for (const name of ["HOST", "APP_ORIGINS"]) vi.stubEnv(name, env[name]);
        const listen = vi.spyOn(express.application, "listen");
        await startServer(0);
        server = listen.mock.results[0].value;
        return server;
    }
    const allowed = async (origin: string) => (await request(server).get("/api/health").set("Origin", origin)).headers["access-control-allow-origin"];

    afterEach(() => {
        server?.close();
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
        delete (process.versions as Record<string, string>).electron;
    });

    it("listens on this computer only, unless HOST says otherwise", async () => {
        expect(((await started()).address() as AddressInfo).address).toBe("127.0.0.1");
        server.close();
        vi.restoreAllMocks();
        expect(((await started({ HOST: "0.0.0.0" })).address() as AddressInfo).address).toBe("0.0.0.0");
    });

    it("rejects when it cannot listen", async () => {
        vi.stubEnv("HOST", "192.0.2.1");
        await expect(startServer(0)).rejects.toThrow();
    });

    it("lets the app's own pages read its answers and no others", async () => {
        await started();
        for (const origin of ["http://localhost:5173", "http://127.0.0.1:5173"]) expect(await allowed(origin)).toBe(origin);
        for (const origin of ["https://elsewhere.example", "http://localhost:5173.elsewhere.example", "null", "file://"]) expect(await allowed(origin), origin).toBeUndefined();
    });

    it("answers requests without an origin", async () => {
        await started();
        expect((await request(server).get("/api/health")).body.ok).toBe(true);
    });

    it("also accepts the origins of APP_ORIGINS", async () => {
        await started({ APP_ORIGINS: "https://one.example/, https://two.example" });
        for (const origin of ["https://one.example", "https://two.example", "http://localhost:5173"]) expect(await allowed(origin)).toBe(origin);
    });

    it("accepts the desktop app's page when it runs inside Electron", async () => {
        Object.defineProperty(process.versions, "electron", { value: "39.0.0", configurable: true });
        await started();
        for (const origin of ["null", "file://"]) expect(await allowed(origin)).toBe(origin);
    });
});
