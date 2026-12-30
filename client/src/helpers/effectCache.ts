/** Export images of cards with adjustments, rendered ahead of an export by a pool of workers and cached. */

import { db, type EffectCacheEntry } from '../db';
import type { CardOverrides, CardOption } from '../../../shared/types';
import { enforceEffectCacheLimits } from './cacheUtils';
import { hasActiveAdjustments } from './adjustmentUtils';
import { overridesToRenderParams } from './cardCanvasWorker';
import type { RenderParams } from '../components/CardCanvas/types';
import { useSettingsStore } from '../store/settings';
import { CONSTANTS } from '../constants/commonConstants';
import { projectPreparedDpi } from './pdf/resolution';
import { preparedRenderKey } from './bleedFill';

interface IdleWorker {
    worker: Worker;
    timeoutId: ReturnType<typeof setTimeout> | null;
}

interface EffectTask {
    taskId: string;
    resolve: (blob: Blob) => void;
    reject: (error: Error) => void;
}

export type ActivityCallback = (isActive: boolean) => void;

class EffectProcessor {
    private static instance: EffectProcessor;
    private workers: Worker[] = [];
    private idleWorkers: IdleWorker[] = [];
    private pendingTasks: Map<string, EffectTask> = new Map();
    private taskQueue: Array<{
        imageData: ArrayBuffer;
        imageWidth: number;
        imageHeight: number;
        params: RenderParams;
        taskId: string;
    }> = [];
    private taskIdCounter = 0;
    private readonly maxWorkers: number;
    private workerToTaskId: Map<Worker, string> = new Map();

    private activeTaskCount = 0;
    private activityCallbacks: Set<ActivityCallback> = new Set();

    private constructor() {
        this.maxWorkers = Math.min(CONSTANTS.MAX_WORKERS, navigator.hardwareConcurrency || 2);
    }

    static getInstance(): EffectProcessor {
        if (!EffectProcessor.instance) {
            EffectProcessor.instance = new EffectProcessor();
        }
        return EffectProcessor.instance;
    }

    private notifyActivityChange(isActive: boolean) {
        this.activityCallbacks.forEach(cb => cb(isActive));
    }

    /** Called when the pool starts working and when it becomes idle. Returns the unsubscribe function. */
    onActivityChange(callback: ActivityCallback): () => void {
        this.activityCallbacks.add(callback);
        return () => {
            this.activityCallbacks.delete(callback);
        };
    }

    private taskStarted() {
        const wasIdle = this.activeTaskCount === 0;
        this.activeTaskCount++;
        if (wasIdle) {
            this.notifyActivityChange(true);
        }
    }

    private taskCompleted() {
        this.activeTaskCount = Math.max(0, this.activeTaskCount - 1);
        if (this.activeTaskCount === 0) {
            this.notifyActivityChange(false);
        }
    }

    private createWorker(): Worker {
        const worker = new Worker(
            new URL('./effect.worker.ts', import.meta.url),
            { type: 'module' }
        );

        worker.onmessage = (event) => {
            const { taskId, blob, error } = event.data;
            const task = this.pendingTasks.get(taskId);
            if (task) {
                this.pendingTasks.delete(taskId);
                this.taskCompleted();
                if (error) {
                    task.reject(new Error(error));
                } else {
                    task.resolve(blob);
                }
            }

            this.workerToTaskId.delete(worker);

            const timeoutId = setTimeout(() => {
                const idx = this.idleWorkers.findIndex(w => w.worker === worker);
                if (idx > -1) {
                    this.idleWorkers.splice(idx, 1);
                    const workerIdx = this.workers.indexOf(worker);
                    if (workerIdx > -1) this.workers.splice(workerIdx, 1);
                    worker.terminate();
                }
            }, CONSTANTS.WORKER_IDLE_TIMEOUT_MS);

            this.idleWorkers.push({ worker, timeoutId });
            this.processNextTask();
        };

        worker.onerror = (event) => {
            console.error('[EffectProcessor] Worker error:', event);
            // Without this the task's promise would never settle
            const taskId = this.workerToTaskId.get(worker);
            if (taskId) {
                const task = this.pendingTasks.get(taskId);
                if (task) {
                    task.reject(new Error('Worker crashed: ' + (event.message || 'Unknown error')));
                    this.pendingTasks.delete(taskId);
                }
                this.workerToTaskId.delete(worker);
            }
            this.taskCompleted();
            const idx = this.workers.indexOf(worker);
            if (idx > -1) this.workers.splice(idx, 1);
            worker.terminate();
            this.processNextTask();
        };

        this.workers.push(worker);
        return worker;
    }

    private processNextTask() {
        if (this.taskQueue.length === 0) return;

        let worker: Worker | null = null;

        if (this.idleWorkers.length > 0) {
            const idleWorker = this.idleWorkers.pop()!;
            if (idleWorker.timeoutId) clearTimeout(idleWorker.timeoutId);
            worker = idleWorker.worker;
        } else if (this.workers.length < this.maxWorkers) {
            worker = this.createWorker();
        }

        if (worker) {
            const task = this.taskQueue.shift()!;
            this.taskStarted();
            this.workerToTaskId.set(worker, task.taskId);
            worker.postMessage({
                taskId: task.taskId,
                imageData: task.imageData,
                imageWidth: task.imageWidth,
                imageHeight: task.imageHeight,
                params: task.params,
            }, [task.imageData]);
        }
    }

    async process(
        exportBlob: Blob,
        params: RenderParams
    ): Promise<Blob> {
        const bitmap = await createImageBitmap(exportBlob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            bitmap.close();
            throw new Error('Failed to get 2d context for effect processing');
        }
        ctx.drawImage(bitmap, 0, 0);
        const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        bitmap.close();

        const taskId = `task-${++this.taskIdCounter}`;

        return new Promise<Blob>((resolve, reject) => {
            const task: EffectTask = { taskId, resolve, reject };
            this.pendingTasks.set(taskId, task);

            this.taskQueue.push({
                taskId,
                imageData: imageData.data.buffer,
                imageWidth: imageData.width,
                imageHeight: imageData.height,
                params,
            });

            this.processNextTask();
        });
    }

    destroy() {
        this.workers.forEach(w => w.terminate());
        this.workers = [];
        this.idleWorkers.forEach(w => {
            if (w.timeoutId) clearTimeout(w.timeoutId);
            w.worker.terminate();
        });
        this.idleWorkers = [];
        this.taskQueue = [];
        this.pendingTasks.clear();
        if (this.activeTaskCount > 0) {
            this.activeTaskCount = 0;
            this.notifyActivityChange(false);
        }
    }
    static destroyInstance() {
        if (EffectProcessor.instance) {
            EffectProcessor.instance.destroy();
            // @ts-expect-error - we need to clear the instance
            EffectProcessor.instance = undefined;
        }
    }
}

export function getEffectProcessor(): EffectProcessor {
    return EffectProcessor.getInstance();
}

/** For tests. */
export function destroyEffectProcessor(): void {
    EffectProcessor.destroyInstance();
}

/** djb2 */
function hashString(str: string): string {
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) + hash) ^ str.charCodeAt(i);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * The image id must come first: dropPreRenderedEffects (cacheUtils.ts) deletes by that prefix.
 * @param sourceBytes size of the file the effect is rendered from: it tells apart the pictures one image is prepared as
 * @param fillKey render key of the image the effect is rendered from (bleedFill.ts); "extend" is left out of the key
 */
export function computeCacheKey(imageId: string, overrides: CardOverrides, dpi: number, sourceBytes: number, fillKey = "extend"): string {
    // Of what is rendered, not of the stored overrides: an entry is never found for another rendering
    const renderHash = hashString(JSON.stringify(overridesToRenderParams(overrides)));
    const source = `${imageId}:${dpi}:${sourceBytes}`;
    return fillKey === "extend" ? `${source}:${renderHash}` : `${source}:${fillKey}:${renderHash}`;
}

async function currentFillKey(imageId: string): Promise<string> {
    try {
        return preparedRenderKey(await db.images.get(imageId));
    } catch {
        return "extend";
    }
}

/** The effect rendered from exactly `source`, the image's prepared picture without darkening. */
export async function getEffectCacheEntry(
    imageId: string,
    overrides: CardOverrides,
    source: Blob,
    dpi: number,
    fillKey?: string
): Promise<Blob | undefined> {
    const key = computeCacheKey(imageId, overrides, dpi, source.size, fillKey ?? await currentFillKey(imageId));
    const entry = await db.effectCache.get(key);
    if (entry) {
        // Eviction is least recently used, by cachedAt
        await db.effectCache.update(key, { cachedAt: Date.now() });
        return entry.blob;
    }
    return undefined;
}

/** Does not enforce the cache limit, which would slow an export down. `source` as in getEffectCacheEntry. */
export async function setEffectCacheEntry(
    imageId: string,
    overrides: CardOverrides,
    source: Blob,
    blob: Blob,
    dpi: number,
    fillKey: string
): Promise<void> {
    const key = computeCacheKey(imageId, overrides, dpi, source.size, fillKey);
    const entry: EffectCacheEntry = {
        key,
        blob,
        size: blob.size,
        cachedAt: Date.now(),
    };
    await db.effectCache.put(entry);
}

/** Renders and caches a card's adjusted export image from `exportBlob`, which has no darkening. Logs failures and never rejects. */
export async function preRenderEffect(
    card: CardOption,
    exportBlob: Blob,
    fillKey?: string
): Promise<void> {
    if (!card.imageId || !card.overrides || !hasActiveAdjustments(card.overrides)) {
        return;
    }

    try {
        const fill = fillKey ?? await currentFillKey(card.imageId);
        const dpi = projectPreparedDpi(useSettingsStore.getState());
        const params = { ...overridesToRenderParams(card.overrides), dpi };
        const processor = EffectProcessor.getInstance();
        const renderedBlob = await processor.process(exportBlob, params);
        await setEffectCacheEntry(card.imageId, card.overrides, exportBlob, renderedBlob, dpi, fill);
        await enforceEffectCacheLimits();
    } catch (error) {
        console.error('[effectCache] Pre-render failed:', error);
    }
}

export function queueBulkPreRender(
    tasks: Array<{ card: CardOption; exportBlob: Blob; fillKey?: string }>
): void {
    if (tasks.length === 0) return;

    // The pool limits how many run at once
    for (const task of tasks) {
        preRenderEffect(task.card, task.exportBlob, task.fillKey)
            .catch(err => console.error('[effectCache] Bulk pre-render task failed:', err));
    }
}
