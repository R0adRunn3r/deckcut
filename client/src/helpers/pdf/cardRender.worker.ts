/**
 * Render worker: draws one card face at a time and encodes it for the PDF. A card the device cannot
 * render at the requested resolution is rendered at the next lower one, reported in `dpi`.
 */
import { renderCardFace, releaseDrawable, FaceSourceError, type RenderStage } from "./cardRender";
import { encodeFace } from "./imageEncode";
import { readClearAreas, type ClearAreas } from "../clearAreas";
import { keepsClearAreas } from "../imageSpecs";
import type { FaceJob } from "./cardFace";
import type { PdfImage } from "./pdfWriter";
import { resolutionsToTry } from "./resolution";
import { onOneExecutor } from "../resample/gl";

declare const self: DedicatedWorkerGlobalScope;

export type RenderWorkerRequest = { type: "render"; jobId: number; job: FaceJob };
export type RenderWorkerResponse =
    | { type: "stage"; jobId: number; stage: RenderStage }
    | { type: "progress"; jobId: number; fraction: number }
    | { type: "done"; jobId: number; image: PdfImage; dpi: number; processor?: string; clear?: ClearAreas }
    | { type: "error"; jobId: number; message: string; source: boolean };

function post(msg: RenderWorkerResponse, transfer: Transferable[] = []): void {
    self.postMessage(msg, transfer);
}

function atResolution(job: FaceJob, dpi: number): FaceJob {
    if (dpi === job.settings.dpi) return job;
    const px = (mm: number) => Math.round((mm / 25.4) * dpi);
    return {
        ...job,
        settings: { ...job.settings, dpi },
        width: px(job.settings.cardWidthMm + 2 * job.targetBleedMm),
        height: px(job.settings.cardHeightMm + 2 * job.targetBleedMm),
    };
}

self.onmessage = async (event: MessageEvent<RenderWorkerRequest>) => {
    const msg = event.data;
    if (msg?.type !== "render") return;
    const { jobId, job } = msg;
    let lastError: unknown = null;
    for (const dpi of resolutionsToTry(job.settings.dpi)) {
        let canvas: OffscreenCanvas | null = null;
        try {
            const attempt = atResolution(job, dpi);
            // All the pictures of one card must come from the same version of the filter, GPU or CPU
            const rendered = await onOneExecutor(() => renderCardFace(
                attempt,
                (stage) => post({ type: "stage", jobId, stage }),
                (fraction) => post({ type: "progress", jobId, fraction: fraction * 0.8 }),
            ));
            canvas = rendered.value;
            const processor = rendered.processor ?? undefined;
            post({ type: "stage", jobId, stage: "encode" });
            const image = await encodeFace(canvas, attempt.encoding);
            // Areas where nothing is printed, which the guides need to know
            const clear = image.alpha && keepsClearAreas(attempt.card, attempt.settings) ? readClearAreas(canvas) : null;
            releaseDrawable(canvas);
            canvas = null;
            const transfer: Transferable[] = [image.color.data.buffer as ArrayBuffer];
            if (image.alpha) transfer.push(image.alpha.data.buffer as ArrayBuffer);
            post({ type: "done", jobId, image, dpi, ...(processor ? { processor } : {}), ...(clear ? { clear } : {}) }, transfer);
            return;
        } catch (error) {
            releaseDrawable(canvas);
            lastError = error;
            if (error instanceof FaceSourceError) break;
            post({ type: "progress", jobId, fraction: 0 });
        }
    }
    post({
        type: "error",
        jobId,
        message: lastError instanceof Error ? lastError.message : String(lastError),
        source: lastError instanceof FaceSourceError,
    });
};
