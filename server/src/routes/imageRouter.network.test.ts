import { vi, describe, beforeAll, beforeEach, afterAll, it, expect } from 'vitest';
import request from "supertest";
import express from "express";
import fs from "fs";
import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import { imageRouter } from "./imageRouter";

const { root, resolved } = vi.hoisted(() => ({
    root: `${process.env.TEMP || process.env.TMPDIR || "/tmp"}/deckcut-image-network-${process.pid}`,
    resolved: vi.fn(),
}));

// The router places its cache relative to its own file
vi.mock("url", async (original) => ({
    ...await original<typeof import("url")>(),
    fileURLToPath: () => `${root}/src/routes/imageRouter.ts`,
}));

vi.mock("dns", async (original) => {
    const dns = await original<typeof import("dns")>();
    const lookup = (name: string, _options: unknown, done: (error: Error | null, found: unknown) => void) => done(null, resolved(name));
    return { ...dns, default: { ...dns, lookup } };
});

const app = express();
app.use("/images", imageRouter);
const ask = (url: string) => request(app).get(`/images/proxy?url=${encodeURIComponent(url)}`);

describe("addresses /proxy may fetch", () => {
    let inside: Server;
    let port: number;
    let asked: string[];

    beforeAll(async () => {
        inside = createServer((req, res) => {
            asked.push(req.url!);
            res.setHeader("Content-Type", "image/png");
            res.end("inside");
        });
        await new Promise<void>((resolve) => inside.listen(0, "127.0.0.1", resolve));
        port = (inside.address() as AddressInfo).port;
        vi.spyOn(console, "error").mockImplementation(() => { });
    });

    beforeEach(() => {
        asked = [];
    });

    afterAll(async () => {
        await new Promise((resolve) => inside.close(resolve));
        fs.rmSync(root, { recursive: true, force: true });
    });

    it("refuses this computer, however the address is written", async () => {
        for (const host of ["127.0.0.1", "2130706433", "0x7f.1", "0.0.0.0", "[::ffff:127.0.0.1]", "[::1]"]) {
            expect((await ask(`http://${host}:${port}/${host}.png`)).status, host).toBe(400);
        }
        expect(asked).toEqual([]);
    });

    it("refuses private addresses, other schemes and paths of this server", async () => {
        for (const url of ["http://192.168.1.1/a.png", "http://169.254.169.254/latest", "ftp://pictures.example/a.png", "file:///etc/hosts", "/api/health", "nonsense"]) {
            expect((await ask(url)).status, url).toBe(400);
        }
    });

    it("refuses a name that resolves to this computer", async () => {
        resolved.mockReturnValue([{ address: "127.0.0.1", family: 4 }]);
        expect((await ask(`http://pictures.example:${port}/a.png`)).status).toBe(502);
        expect(resolved).toHaveBeenCalledWith("pictures.example");
        expect(asked).toEqual([]);
    });
});
