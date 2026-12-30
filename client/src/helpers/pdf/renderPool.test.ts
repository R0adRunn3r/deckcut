import { describe, it, expect, beforeEach } from "vitest";
import type { FaceJob } from "./cardFace";
import { RenderPool, RenderFailure, planConcurrency, memoryBudgetBytes, stallTimeoutMs, bytesPerPixelAt, PEAK_BYTES_PER_PIXEL, TILED_BYTES_PER_PIXEL } from "./renderPool";
import { FakeRenderWorker, createFakeWorker } from "./testWorker";

const job = (id: string, width = 100, height = 100): FaceJob => ({
    card: { uuid: id, name: id, order: 0, isUserUpload: false, imageId: id },
    targetBleedMm: 1, width, height,
    settings: {} as FaceJob["settings"],
    encoding: { kind: "jpeg", quality: 0.98 },
});

describe("planConcurrency", () => {
    it("fits the pixel budget", () => {
        const env = { deviceMemoryGb: 8, cores: 16 };
        const budget = memoryBudgetBytes(env);
        expect(budget).toBe(2 * 1024 ** 3);
        // A 2400 DPI card (about 52 MP) fits once in 2 GB
        expect(planConcurrency(6142 * 8494, env)).toBe(1);
        // A 900 DPI card (about 7 MP) fits several times, capped at 4
        expect(planConcurrency(2303 * 3185, env)).toBe(4);
        const mp = Math.floor(budget / PEAK_BYTES_PER_PIXEL / 3);
        expect(planConcurrency(mp, env)).toBe(3);
    });
    it("stays modest on small devices and never goes below one", () => {
        expect(planConcurrency(2303 * 3185, { deviceMemoryGb: 2, cores: 4 })).toBe(1);
        expect(planConcurrency(1535 * 2126, { deviceMemoryGb: 4, cores: 4 })).toBe(2);
        expect(planConcurrency(1e12, { deviceMemoryGb: 1, cores: 1 })).toBe(1);
        expect(memoryBudgetBytes({})).toBe(1024 ** 3);
    });
    it("costs less memory per pixel when cards render in tiles", () => {
        expect(bytesPerPixelAt(900)).toBe(PEAK_BYTES_PER_PIXEL);
        expect(bytesPerPixelAt(2400)).toBe(TILED_BYTES_PER_PIXEL);
        const env = { deviceMemoryGb: 8, cores: 16 };
        // A 2400 DPI card renders three at a time in tiles, one at a time whole
        expect(planConcurrency(6142 * 8504, env, bytesPerPixelAt(2400))).toBe(3);
        expect(planConcurrency(6142 * 8504, env)).toBe(1);
    });
    it("allows more silence for bigger cards", () => {
        expect(stallTimeoutMs({ width: 100, height: 100 })).toBe(60_000);
        expect(stallTimeoutMs({ width: 9829, height: 13373 })).toBeGreaterThan(300_000);
    });
});

describe("RenderPool", () => {
    beforeEach(() => FakeRenderWorker.reset());

    it("renders jobs with at most `concurrency` workers busy", async () => {
        const pool = new RenderPool({ concurrency: 2, createWorker: createFakeWorker });
        const results = await Promise.all(["a", "b", "c", "d", "e"].map((id) => pool.render(job(id))));
        expect(results).toHaveLength(5);
        expect(FakeRenderWorker.created).toHaveLength(2);
        expect(FakeRenderWorker.maxActive).toBe(2);
        pool.terminate();
        expect(FakeRenderWorker.created.every((w) => w.terminated)).toBe(true);
    });

    it("passes on progress within a card and the resolution the card reached", async () => {
        const pool = new RenderPool({ concurrency: 1, createWorker: createFakeWorker });
        const fractions: number[] = [];
        const done = await pool.render(job("a"), (f) => fractions.push(f));
        expect(fractions).toEqual([0.5]);
        expect(done.dpi).toBe(job("a").settings.dpi);
        expect(done.image.width).toBe(4);
        FakeRenderWorker.reset(() => "reduced");
        const lower = await new RenderPool({ concurrency: 1, createWorker: createFakeWorker }).render({ ...job("b"), settings: { dpi: 4400 } as FaceJob["settings"] });
        expect(lower.dpi).toBe(2200);
        pool.terminate();
    });

    it("reports source errors and replaces a crashed worker", async () => {
        FakeRenderWorker.reset((j) => (j.card.uuid === "bad" ? "source-error" : j.card.uuid === "boom" ? "crash" : "ok"));
        const pool = new RenderPool({ concurrency: 1, createWorker: createFakeWorker });
        await expect(pool.render(job("bad"))).rejects.toMatchObject({ kind: "source" });
        await expect(pool.render(job("boom"))).rejects.toMatchObject({ kind: "crash" });
        await expect(pool.render(job("fine"))).resolves.toBeTruthy();
        expect(FakeRenderWorker.created).toHaveLength(2);
        expect(FakeRenderWorker.created[0].terminated).toBe(true);
        pool.terminate();
    });

    it("gives up on a silent worker after the stall time", async () => {
        FakeRenderWorker.reset(() => "silent");
        const pool = new RenderPool({ concurrency: 1, createWorker: createFakeWorker, stallMs: () => 30 });
        const failure = await pool.render(job("x")).catch((e) => e);
        expect(failure).toBeInstanceOf(RenderFailure);
        expect(failure.kind).toBe("stall");
        expect(FakeRenderWorker.created[0].terminated).toBe(true);
        pool.terminate();
    });

    it("terminate stops everything and rejects what is pending", async () => {
        FakeRenderWorker.reset(() => "silent");
        let activity = 0;
        const pool = new RenderPool({ concurrency: 1, createWorker: createFakeWorker, onActivity: () => activity++ });
        const a = pool.render(job("a")).catch((e) => e);
        const b = pool.render(job("b")).catch((e) => e);
        await new Promise((r) => setTimeout(r, 10));
        expect(activity).toBeGreaterThan(0); // the stage message
        pool.terminate();
        expect((await a).kind).toBe("cancelled");
        expect((await b).kind).toBe("cancelled");
        await expect(pool.render(job("c"))).rejects.toMatchObject({ kind: "cancelled" });
        expect(FakeRenderWorker.created.every((w) => w.terminated)).toBe(true);
    });
});
