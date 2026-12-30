import { describe, it, expect, beforeEach } from "vitest";
import type { FaceJob } from "./cardFace";
import { estimateFromProbe, knownReach, probeCard, rememberReach } from "./exportProbe";
import { FakeRenderWorker, createFakeWorker } from "./testWorker";

const job = (dpi: number): FaceJob => ({
    card: { uuid: "c", name: "c", order: 0, isUserUpload: false, imageId: "img" },
    targetBleedMm: 1, width: 100, height: 140,
    settings: { dpi } as FaceJob["settings"],
    encoding: { kind: "jpeg", quality: 0.98 },
});

describe("probeCard", () => {
    beforeEach(() => FakeRenderWorker.reset());

    it("renders one real card and reports time, size and the resolution reached", async () => {
        const r = await probeCard(job(2400), createFakeWorker);
        expect(r.dpi).toBe(2400);
        expect(r.reached).toBe(2400);
        expect(r.bytesPerCard).toBe(5);
        expect(r.msPerCard).toBeGreaterThan(0);
        expect(FakeRenderWorker.created.every((w) => w.terminated)).toBe(true);
    });

    it("tells when the device only reached a lower resolution", async () => {
        FakeRenderWorker.reset(() => "reduced");
        expect((await probeCard(job(4400), createFakeWorker)).reached).toBe(2200);
    });
});

describe("estimateFromProbe", () => {
    const probe = { dpi: 2400, reached: 2400, msPerCard: 1000, bytesPerCard: 2_000_000 };
    it("scales one card to the export", () => {
        expect(estimateFromProbe(probe, 60, 1)).toEqual({ bytes: 121_200_000, seconds: 60 });
    });
    it("counts cards rendering side by side as a partial overlap", () => {
        expect(estimateFromProbe(probe, 60, 3).seconds).toBe(30);
    });
});

describe("remembered reach", () => {
    beforeEach(() => localStorage.clear());

    it("is unknown until tried, then remembered per resolution", () => {
        expect(knownReach(4400, "")).toBeNull();
        rememberReach(4400, 2400, "");
        rememberReach(1800, 1800, "");
        expect(knownReach(4400, "")).toBe(2400);
        expect(knownReach(1800, "")).toBe(1800);
        // A later full success replaces the earlier result
        rememberReach(4400, 4400, "");
        expect(knownReach(4400, "")).toBe(4400);
    });

    it("belongs to this browser only", () => {
        rememberReach(3600, 2400, "");
        const stored = JSON.parse(localStorage.getItem("deckcut.exportReach.v1")!);
        stored.fp = "another browser";
        localStorage.setItem("deckcut.exportReach.v1", JSON.stringify(stored));
        expect(knownReach(3600, "")).toBeNull();
    });
});
