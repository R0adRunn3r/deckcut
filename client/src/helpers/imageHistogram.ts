import { computeDarknessFactorFromPixels } from "./imageProcessing";

/** 0..1, higher for darker images; 0.5 when the image cannot be read. */
export async function calculateDarknessFactorFromBlob(blob: Blob): Promise<number> {
    return new Promise((resolve) => {
        const img = new Image();
        const url = URL.createObjectURL(blob);

        img.onload = () => {
            try {
                const canvas = typeof OffscreenCanvas !== 'undefined'
                    ? new OffscreenCanvas(img.width, img.height)
                    : document.createElement('canvas');

                if (!(canvas instanceof OffscreenCanvas)) {
                    canvas.width = img.width;
                    canvas.height = img.height;
                }

                const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
                if (!ctx) {
                    console.warn('[imageHistogram] Could not get canvas context, using default');
                    resolve(0.5);
                    return;
                }

                ctx.drawImage(img, 0, 0);
                const imageData = ctx.getImageData(0, 0, img.width, img.height);

                const darknessFactor = computeDarknessFactorFromPixels(imageData.data);
                resolve(darknessFactor);
            } catch (err) {
                console.error('[imageHistogram] Error calculating darkness factor:', err);
                resolve(0.5);
            } finally {
                URL.revokeObjectURL(url);
            }
        };

        img.onerror = () => {
            URL.revokeObjectURL(url);
            console.warn('[imageHistogram] Failed to load image, using default');
            resolve(0.5);
        };

        img.src = url;
    });
}
