import { vi, describe, beforeEach, afterEach, afterAll, it, expect } from 'vitest';
import request from "supertest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import { imageRouter } from "./imageRouter";

const { get, root } = vi.hoisted(() => ({
    get: vi.fn(),
    root: `${process.env.TEMP || process.env.TMPDIR || "/tmp"}/deckcut-image-cache-${process.pid}`,
}));

vi.mock("axios", () => ({ default: { create: () => ({ get }) } }));

// The router places its cache relative to its own file
vi.mock("url", async (original) => ({
    ...await original<typeof import("url")>(),
    fileURLToPath: () => `${root}/src/routes/imageRouter.ts`,
}));

const cacheDir = path.join(root, "data", "cached-images");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 2)]);
const WEBP = Buffer.concat([Buffer.from("RIFF\x64\0\0\0WEBPVP8 ", "latin1"), Buffer.alloc(100, 3)]);
const GIF = Buffer.concat([Buffer.from("GIF89a", "latin1"), Buffer.alloc(100, 4)]);

const answer = (data: Buffer, type: string) => ({ status: 200, data, headers: { "content-type": type } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const app = express();
app.use("/images", imageRouter);

describe("image cache on disk", () => {
    beforeEach(() => {
        get.mockReset();
        vi.spyOn(console, "error").mockImplementation(() => { });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        for (const file of fs.readdirSync(cacheDir)) fs.unlinkSync(path.join(cacheDir, file));
    });

    afterAll(() => {
        expect(path.resolve(root).startsWith(path.resolve(os.tmpdir()))).toBe(true);
        fs.rmSync(root, { recursive: true, force: true });
    });

    it.each([
        ["image/png", PNG],
        ["image/jpeg", JPEG],
        ["image/webp", WEBP],
        ["image/gif", GIF],
    ])("/mpc serves a cached file as %s, like the first time", async (type, data) => {
        get.mockResolvedValue(answer(data, type));

        const first = await request(app).get("/images/mpc?id=abc");
        const second = await request(app).get("/images/mpc?id=abc");

        expect(get).toHaveBeenCalledTimes(1);
        expect(first.headers["content-type"]).toBe(type);
        expect(second.headers["content-type"]).toBe(type);
        expect(second.body.equals(data)).toBe(true);
    });

    it("/mpc refuses an id or size that is not one, before it reads or fetches anything", async () => {
        fs.writeFileSync(path.join(root, "secret.json"), "{}");
        for (const query of ["id=x&size=/../../../secret.json", "id=x_/../../../secret.json%3F&size=full", "id=../x", "id=a.b", "id=x&size=huge", "id=x&id=y"]) {
            expect((await request(app).get(`/images/mpc?${query}`)).status, query).toBe(400);
        }
        expect(get).not.toHaveBeenCalled();
    });

    const routes: [string, string][] = [
        ["/proxy", `/images/proxy?url=${encodeURIComponent("https://pictures.example/picture.png")}`],
        ["/mpc", "/images/mpc?id=picture&size=small"],
    ];

    it.each(routes)("%s downloads a picture once for requests that overlap", async (_route, url) => {
        get.mockImplementation(async () => { await wait(300); return answer(PNG, "image/png"); });

        const answers = await Promise.all([request(app).get(url), request(app).get(url), request(app).get(url)]);

        expect(get).toHaveBeenCalledTimes(1);
        for (const res of answers) {
            expect(res.status).toBe(200);
            expect(res.body.equals(PNG)).toBe(true);
        }
    });

    it.each(routes)("%s never serves a file that is still being written", async (_route, url) => {
        get.mockResolvedValue(answer(PNG, "image/png"));
        const writeFile = fs.promises.writeFile;
        vi.spyOn(fs.promises, "writeFile").mockImplementation(async (file, data) => {
            await writeFile(file, (data as Buffer).subarray(0, 20));
            await wait(300);
            await writeFile(file, data);
        });

        const first = request(app).get(url).then((res) => res);
        await wait(150);
        const second = await request(app).get(url);

        expect(second.body.equals(PNG)).toBe(true);
        expect((await first).body.equals(PNG)).toBe(true);
    });

    it.each(routes)("%s keeps nothing of a file it could not write whole", async (_route, url) => {
        get.mockResolvedValue(answer(PNG, "image/png"));
        const writeFile = fs.promises.writeFile;
        const full = vi.spyOn(fs.promises, "writeFile").mockImplementation(async (file, data) => {
            await writeFile(file, (data as Buffer).subarray(0, 20));
            throw new Error("ENOSPC");
        });

        expect((await request(app).get(url)).status).toBe(502);
        expect(fs.readdirSync(cacheDir)).toEqual([]);

        full.mockRestore();
        expect((await request(app).get(url)).body.equals(PNG)).toBe(true);
    });

    it("/proxy gives overlapping requests the same error, and tries again on the next one", async () => {
        get.mockImplementation(async () => { await wait(200); return answer(Buffer.from("hello"), "text/plain"); });

        const url = `/images/proxy?url=${encodeURIComponent("https://pictures.example/failing.png")}`;
        const answers = await Promise.all([request(app).get(url), request(app).get(url)]);

        expect(get).toHaveBeenCalledTimes(1);
        for (const res of answers) {
            expect(res.status).toBe(502);
            expect(res.body.error).toBe("Upstream not image");
        }

        get.mockResolvedValue(answer(PNG, "image/png"));
        expect((await request(app).get(url)).status).toBe(200);
    });
});
