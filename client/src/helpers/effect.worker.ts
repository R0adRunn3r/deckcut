// Renders card effects for EffectProcessor (effectCache.ts) off the main thread.

import type { RenderParams } from '../components/CardCanvas/types';
import { renderCardWithOverridesWorker } from './cardCanvasWorker';

interface EffectWorkerMessage {
    taskId: string;
    imageData: ArrayBuffer;  // RGBA pixels, transferred
    imageWidth: number;
    imageHeight: number;
    params: RenderParams;
}

interface EffectWorkerSuccessResponse {
    taskId: string;
    blob: Blob;
    error?: undefined;
}

interface EffectWorkerErrorResponse {
    taskId: string;
    error: string;
}

self.onmessage = async (event: MessageEvent<EffectWorkerMessage>) => {
    const { taskId, imageData, imageWidth, imageHeight, params } = event.data;

    let imageBitmap: ImageBitmap | undefined;

    try {
        const clampedArray = new Uint8ClampedArray(imageData);
        const imgData = new ImageData(clampedArray, imageWidth, imageHeight);

        imageBitmap = await createImageBitmap(imgData);

        const blob = await renderCardWithOverridesWorker(imageBitmap, params);
        const response: EffectWorkerSuccessResponse = { taskId, blob };
        self.postMessage(response);
    } catch (error) {
        const response: EffectWorkerErrorResponse = {
            taskId,
            error: error instanceof Error ? error.message : String(error),
        };
        self.postMessage(response);
    } finally {
        if (imageBitmap) {
            imageBitmap.close();
        }
    }
};
