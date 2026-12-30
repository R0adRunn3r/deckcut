/**
 * A pool of render workers, sized by a pixel budget. A worker that crashes (usually out of memory)
 * or goes silent is replaced, and its job fails with a reason so the caller can retry or skip it.
 */
import { workerDidNotLoad } from "../missingPart";
import type { FaceJob } from "./cardFace";
import type { ClearAreas } from "../clearAreas";
import type { PdfImage } from "./pdfWriter";
import type { RenderWorkerResponse } from "./cardRender.worker";
import { PREPARED_EXPORT_MAX_DPI } from "./resolution";

/** "missing": the worker's script did not load */
export type RenderFailureKind = "source" | "crash" | "stall" | "error" | "missing" | "cancelled";

export class RenderFailure extends Error {
    readonly kind: RenderFailureKind;
    constructor(kind: RenderFailureKind, message: string) {
        super(message);
        this.name = "RenderFailure";
        this.kind = kind;
    }
}

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;

/**
 * Peak GPU and page memory of one card render, per output pixel. Measured in Chromium at about
 * 40 B/px for one 2400 DPI card, on top of roughly 0.7 GB the workers need at any card size.
 */
export const PEAK_BYTES_PER_PIXEL = 40;
/** The same for cards rendered in tiles: only the card canvas and the encoder's copy scale with the card. */
export const TILED_BYTES_PER_PIXEL = 12;

export function bytesPerPixelAt(dpi: number): number {
    return dpi > PREPARED_EXPORT_MAX_DPI ? TILED_BYTES_PER_PIXEL : PEAK_BYTES_PER_PIXEL;
}

export interface ConcurrencyEnv {
    /** navigator.deviceMemory (GB, capped at 8 by Chrome); undefined where unsupported */
    deviceMemoryGb?: number;
    cores?: number;
}

export function memoryBudgetBytes(env: ConcurrencyEnv): number {
    const gb = env.deviceMemoryGb && env.deviceMemoryGb > 0 ? env.deviceMemoryGb : 4;
    return Math.min(2 * GiB, Math.max(512 * MiB, gb * GiB * 0.25));
}

export function planConcurrency(cardPixels: number, env: ConcurrencyEnv, bytesPerPixel = PEAK_BYTES_PER_PIXEL): number {
    const perJob = Math.max(1, cardPixels) * bytesPerPixel;
    const byBudget = Math.floor(memoryBudgetBytes(env) / perJob);
    const cores = env.cores && env.cores > 0 ? env.cores : 4;
    const byCores = Math.max(1, Math.floor(cores / 2));
    return Math.max(1, Math.min(4, byBudget, byCores));
}

/** Silence allowed from a worker before its job counts as stalled. */
export function stallTimeoutMs(job: Pick<FaceJob, "width" | "height">): number {
    const mp = (job.width * job.height) / 1e6;
    return Math.max(60_000, Math.round(mp * 3_000));
}

export interface RenderedFace {
    image: PdfImage;
    /** Lower than the resolution asked for when the device could not reach it */
    dpi: number;
    /** Set when the card was filtered on the CPU: the reason */
    processor?: string;
    /** Kept clear areas of the face, where no guide is drawn */
    clear?: ClearAreas;
}

interface Task {
    jobId: number;
    job: FaceJob;
    onProgress?: (fraction: number) => void;
    resolve: (face: RenderedFace) => void;
    reject: (err: RenderFailure) => void;
    timer?: ReturnType<typeof setTimeout>;
}

export interface RenderPoolOptions {
    concurrency: number;
    createWorker: () => Worker;
    stallMs?: (job: FaceJob) => number;
    /** Called on every message from a worker */
    onActivity?: () => void;
}

export class RenderPool {
    private readonly opts: RenderPoolOptions;
    private readonly idle: Worker[] = [];
    private readonly busy = new Map<Worker, Task>();
    private readonly queue: Task[] = [];
    /** Workers that have sent a message, so their script did load */
    private readonly heard = new WeakSet<Worker>();
    private live = 0;
    private nextId = 1;
    private closed = false;

    constructor(opts: RenderPoolOptions) {
        this.opts = { ...opts, concurrency: Math.max(1, Math.floor(opts.concurrency)) };
    }

    get concurrency(): number {
        return this.opts.concurrency;
    }

    /** `onProgress` receives the share of this card done, 0..1. */
    render(job: FaceJob, onProgress?: (fraction: number) => void): Promise<RenderedFace> {
        if (this.closed) return Promise.reject(new RenderFailure("cancelled", "Export cancelled"));
        return new Promise<RenderedFace>((resolve, reject) => {
            this.queue.push({ jobId: this.nextId++, job, onProgress, resolve, reject });
            this.pump();
        });
    }

    private spawn(): Worker {
        const worker = this.opts.createWorker();
        this.live++;
        worker.onmessage = (e: MessageEvent<RenderWorkerResponse>) => this.onMessage(worker, e.data);
        worker.onerror = (e) => {
            e.preventDefault?.();
            this.kill(worker, workerDidNotLoad(e) && !this.heard.has(worker)
                ? new RenderFailure("missing", "The render worker could not be loaded")
                : new RenderFailure("crash", "The render worker stopped (likely out of memory)"));
        };
        worker.onmessageerror = () => this.kill(worker, new RenderFailure("error", "A rendered card could not be received"));
        return worker;
    }

    private pump(): void {
        while (!this.closed && this.queue.length > 0) {
            let worker = this.idle.pop();
            if (!worker) {
                if (this.live >= this.opts.concurrency) return;
                worker = this.spawn();
            }
            const task = this.queue.shift()!;
            this.busy.set(worker, task);
            this.arm(worker, task);
            worker.postMessage({ type: "render", jobId: task.jobId, job: task.job });
        }
    }

    private arm(worker: Worker, task: Task): void {
        if (task.timer) clearTimeout(task.timer);
        const ms = (this.opts.stallMs ?? stallTimeoutMs)(task.job);
        task.timer = setTimeout(() => {
            this.kill(worker, new RenderFailure("stall", "Rendering this card stopped responding"));
        }, ms);
    }

    private onMessage(worker: Worker, msg: RenderWorkerResponse): void {
        this.heard.add(worker);
        const task = this.busy.get(worker);
        if (!task || msg.jobId !== task.jobId) return;
        this.opts.onActivity?.();
        if (msg.type === "stage" || msg.type === "progress") {
            this.arm(worker, task);
            if (msg.type === "progress") task.onProgress?.(msg.fraction);
            return;
        }
        if (task.timer) clearTimeout(task.timer);
        this.busy.delete(worker);
        if (msg.type === "done") task.resolve({ image: msg.image, dpi: msg.dpi, ...(msg.processor ? { processor: msg.processor } : {}), ...(msg.clear ? { clear: msg.clear } : {}) });
        else task.reject(new RenderFailure(msg.source ? "source" : "error", msg.message));
        if (this.closed) {
            worker.terminate();
            this.live--;
        } else {
            this.idle.push(worker);
            this.pump();
        }
    }

    private kill(worker: Worker, failure: RenderFailure): void {
        const task = this.busy.get(worker);
        this.busy.delete(worker);
        const idleAt = this.idle.indexOf(worker);
        if (idleAt >= 0) this.idle.splice(idleAt, 1);
        worker.terminate();
        this.live = Math.max(0, this.live - 1);
        if (task) {
            if (task.timer) clearTimeout(task.timer);
            task.reject(failure);
        }
        this.pump();
    }

    /** Stops all work at once and rejects the pending jobs. */
    terminate(): void {
        if (this.closed) return;
        this.closed = true;
        const cancelled = new RenderFailure("cancelled", "Export cancelled");
        for (const [worker, task] of this.busy) {
            if (task.timer) clearTimeout(task.timer);
            worker.terminate();
            task.reject(cancelled);
        }
        this.busy.clear();
        for (const worker of this.idle) worker.terminate();
        this.idle.length = 0;
        for (const task of this.queue.splice(0)) task.reject(cancelled);
        this.live = 0;
    }
}
