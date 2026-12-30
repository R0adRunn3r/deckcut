/** Fake render worker for tests: returns a tiny image, fails, crashes or goes silent as `behaviour` decides. */
import type { FaceJob } from "./cardFace";
import type { PdfImage } from "./pdfWriter";
import type { RenderWorkerRequest, RenderWorkerResponse } from "./cardRender.worker";

export type FakeBehaviour = (job: FaceJob, attempt: number) => "ok" | "reduced" | "source-error" | "error" | "crash" | "silent" | "no-file";

export function tinyJpeg(): PdfImage {
    return { width: 4, height: 6, color: { filter: "DCTDecode", components: 3, data: new Uint8Array([0xff, 0xd8, 0, 0xff, 0xd9]) } };
}

export class FakeRenderWorker {
    static created: FakeRenderWorker[] = [];
    static attempts = new Map<string, number>();
    static behaviour: FakeBehaviour = () => "ok";
    static active = 0;
    static maxActive = 0;

    onmessage: ((e: MessageEvent<RenderWorkerResponse>) => void) | null = null;
    onerror: ((e: ErrorEvent) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    terminated = false;
    busy = false;
    jobs: FaceJob[] = [];

    constructor() {
        FakeRenderWorker.created.push(this);
    }

    static reset(behaviour: FakeBehaviour = () => "ok"): void {
        FakeRenderWorker.created = [];
        FakeRenderWorker.attempts = new Map();
        FakeRenderWorker.behaviour = behaviour;
        FakeRenderWorker.active = 0;
        FakeRenderWorker.maxActive = 0;
    }

    private send(msg: RenderWorkerResponse): void {
        if (!this.terminated) this.onmessage?.({ data: msg } as MessageEvent<RenderWorkerResponse>);
    }

    postMessage(msg: RenderWorkerRequest): void {
        const id = msg.job.card.imageId ?? msg.job.card.uuid;
        const attempt = (FakeRenderWorker.attempts.get(id) ?? 0) + 1;
        FakeRenderWorker.attempts.set(id, attempt);
        this.jobs.push(msg.job);
        this.busy = true;
        FakeRenderWorker.active++;
        FakeRenderWorker.maxActive = Math.max(FakeRenderWorker.maxActive, FakeRenderWorker.active);
        const what = FakeRenderWorker.behaviour(msg.job, attempt);
        setTimeout(() => {
            if (this.terminated) return;
            // A worker whose script fails to load raises an error event with no message
            if (what === "no-file") return this.onerror?.(new Event("error") as ErrorEvent);
            this.send({ type: "stage", jobId: msg.jobId, stage: "load" });
            this.send({ type: "progress", jobId: msg.jobId, fraction: 0.5 });
            setTimeout(() => {
                if (this.terminated) return;
                if (what !== "crash") { this.busy = false; FakeRenderWorker.active--; }
                if (what === "ok") this.send({ type: "done", jobId: msg.jobId, image: tinyJpeg(), dpi: msg.job.settings.dpi });
                else if (what === "reduced") this.send({ type: "done", jobId: msg.jobId, image: tinyJpeg(), dpi: msg.job.settings.dpi / 2 });
                else if (what === "source-error") this.send({ type: "error", jobId: msg.jobId, message: "The image server answered 404", source: true });
                else if (what === "error") this.send({ type: "error", jobId: msg.jobId, message: "boom", source: false });
                else if (what === "crash") this.onerror?.({ preventDefault() { /* test */ } } as ErrorEvent);
            }, 1);
        }, 1);
    }

    terminate(): void {
        if (this.busy) { this.busy = false; FakeRenderWorker.active--; }
        this.terminated = true;
    }
}

export const createFakeWorker = (): Worker => new FakeRenderWorker() as unknown as Worker;
