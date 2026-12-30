type IdleWorker = {
  worker: Worker;
  timeoutId: ReturnType<typeof setTimeout> | null;
};

import { CONSTANTS } from '@/constants/commonConstants';
import { debugLog } from './debug';
import { facePixelsAt, mayPrepareAlso } from './pdf/resolution';

/** Pixels of the card with its bleed at the requested resolution; 0 when the message lacks a size or dpi. */
function facePixelsOf(message: WorkerMessage): number {
  const bleedMm = (message.bleedEdgeWidth || 0) * (message.unit === "in" ? 25.4 : 1);
  if (!(message.cardWidthMm > 0) || !(message.cardHeightMm > 0) || !(message.dpi > 0)) return 0;
  return facePixelsAt(message.dpi, { widthMm: message.cardWidthMm + 2 * bleedMm, heightMm: message.cardHeightMm + 2 * bleedMm });
}

// Prevents memory exhaustion on large imports
const MAX_QUEUE_SIZE = 200;
/** Error message of a task refused because the queue is full, not because of its picture */
export const QUEUE_FULL = 'Processing queue full, please wait for current tasks to complete';

interface WorkerMessage {
  uuid: string;
  url: string;
  bleedEdgeWidth: number;
  unit: "mm" | "in";
  apiBase: string;
  /** Whether a Deckcut server answered at startup */
  serverAvailable?: boolean;
  /** Null or absent when there is no relay */
  relayUrl?: string | null;
  /** Bypasses cached answers: the user retries a picture that failed */
  askAgain?: boolean;
  hasBuiltInBleed?: boolean;
  bleedMode?: 'generate' | 'existing' | 'none';
  existingBleedMm?: number;  // Used when bleedMode is 'existing'
  dpi: number;
  darkenMode?: number;  // 0=none, 1=darken-all, 2=contrast-edges, 3=contrast-full
  /** Default: extend. A null colour is measured from the border */
  fill?: { type: import("@/types").BleedFill; color: string | null };
  /** Default: bilinear */
  resample?: import("./resample/kernel").ResampleMethod;
  // In the message because workers cannot read the settings
  cardWidthMm: number;
  cardHeightMm: number;
  cardCornerRadiusMm: number;
  /** For a picture whose shape is not the card's; default: fill */
  pictureFit?: import("./cardSize").PictureFit;
  /** The user's own picture, whose transparent areas are kept; otherwise its corners and bleed are filled */
  isPersons?: boolean;
}

export interface WorkerSuccessResponse {
  uuid: string;
  exportBlob: Blob;
  exportDpi: number;
  exportBleedWidth: number;
  displayBlob: Blob;
  displayDpi: number;
  displayBleedWidth: number;
  // Only the darken modes that were generated are present
  exportBlobDarkenAll?: Blob;
  displayBlobDarkenAll?: Blob;
  exportBlobContrastEdges?: Blob;
  displayBlobContrastEdges?: Blob;
  exportBlobContrastFull?: Blob;
  displayBlobContrastFull?: Blob;
  // Legacy
  exportBlobDarkened?: Blob;
  displayBlobDarkened?: Blob;
  // Not darkened, for the card editor's live preview
  baseDisplayBlob: Blob;
  baseExportBlob?: Blob;
  imageCacheHit?: boolean; // Served from the 7-day persistent cache
  detectedHasBuiltInBleed?: boolean;
  darknessFactor?: number; // 0..1
  /** Pixel size of the source picture, as decoded */
  sourceWidth?: number;
  sourceHeight?: number;
  error?: undefined;
}

interface WorkerErrorResponse {
  uuid: string;
  error: string;
}

type WorkerResponse = WorkerSuccessResponse | WorkerErrorResponse;

export const Priority = {
  HIGH: 0,
  LOW: 1,
} as const;

export type Priority = (typeof Priority)[keyof typeof Priority];

interface Task {
  message: WorkerMessage;
  resolve: (value: WorkerResponse) => void;
  reject: (reason?: Error | ErrorEvent) => void;
  priority: Priority;
}

export type ActivityCallback = (isActive: boolean) => void;

export class ImageProcessor {
  static getInstance() {
    if (!ImageProcessor.instance) {
      ImageProcessor.instance = new ImageProcessor();
    }
    return ImageProcessor.instance;
  }
  private static instance: ImageProcessor;
  private static instances: Set<ImageProcessor> = new Set();
  private allWorkers: Set<Worker> = new Set();
  private idleWorkers: IdleWorker[] = [];

  private highPriorityQueue: Task[] = [];
  private lowPriorityQueue: Task[] = [];

  private activeTaskCount = 0;
  // Pixels being prepared now by all workers: bounds the video memory in use
  private activePixels = 0;
  private activityCallbacks: Set<ActivityCallback> = new Set();

  private get allTasks(): Task[] {
    return [...this.highPriorityQueue, ...this.lowPriorityQueue];
  }

  private baseMaxWorkers: number;


  private constructor() {
    // Firefox has low WebGL context limits and memory issues
    const isFirefox = typeof navigator !== 'undefined' && navigator.userAgent.includes('Firefox');
    const maxWorkers = isFirefox ? CONSTANTS.MAX_WORKERS_FIREFOX : CONSTANTS.MAX_WORKERS;

    const concurrency = navigator.hardwareConcurrency || 4;
    this.baseMaxWorkers = Math.min(maxWorkers, Math.max(1, concurrency - 1));

    if (isFirefox) {
      debugLog(`[ImageProcessor] Firefox detected - limiting to ${this.baseMaxWorkers} workers`);
    }

    ImageProcessor.instances.add(this);
  }

  /** Starts workers at app init to avoid cold-start latency. */
  prewarm(count: number = CONSTANTS.PREWARM_WORKER_COUNT): void {
    for (let i = 0; i < Math.min(count, this.baseMaxWorkers); i++) {
      if (this.allWorkers.size < this.baseMaxWorkers) {
        const worker = this.createWorker();
        this.returnWorkerToPool(worker);
      }
    }
  }

  private createWorker(): Worker {
    const worker = new Worker(new URL("./bleed.webgl.worker.ts", import.meta.url), {
      type: "module",
    });
    this.allWorkers.add(worker);
    return worker;
  }

  private notifyActivityChange(isActive: boolean) {
    this.activityCallbacks.forEach(cb => cb(isActive));
  }

  /** Called when processing starts and stops. Returns an unsubscribe function. */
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

  private terminateWorker(worker: Worker) {
    const idleWorkerIndex = this.idleWorkers.findIndex(
      (iw) => iw.worker === worker
    );
    if (idleWorkerIndex > -1) {
      const idleWorker = this.idleWorkers[idleWorkerIndex];
      if (idleWorker.timeoutId) {
        clearTimeout(idleWorker.timeoutId);
      }
      this.idleWorkers.splice(idleWorkerIndex, 1);
    }

    if (this.allWorkers.has(worker)) {
      worker.terminate();
      this.allWorkers.delete(worker);
    }
  }

  private returnWorkerToPool(worker: Worker) {
    const timeoutId = setTimeout(() => {
      this.terminateWorker(worker);
    }, CONSTANTS.WORKER_IDLE_TIMEOUT_MS);
    this.idleWorkers.push({ worker, timeoutId });
    this.processNextTask();
  }

  private processNextTask() {
    let task = this.highPriorityQueue.shift();

    if (!task) {
      task = this.lowPriorityQueue.shift();
    }

    if (!task) {
      return;
    }

    // Over the pixel limit, the task waits for a running one to finish
    const taskPixels = facePixelsOf(task.message);
    if (!mayPrepareAlso(this.activeTaskCount, this.activePixels, taskPixels)) {
      if (task.priority === Priority.HIGH) {
        this.highPriorityQueue.unshift(task);
      } else {
        this.lowPriorityQueue.unshift(task);
      }
      return;
    }

    let worker: Worker | null = null;

    if (this.idleWorkers.length > 0) {
      const idleWorker = this.idleWorkers.pop()!;
      if (idleWorker.timeoutId) {
        clearTimeout(idleWorker.timeoutId);
      }
      worker = idleWorker.worker;
    } else if (this.allWorkers.size < this.baseMaxWorkers) {
      worker = this.createWorker();
    }

    if (worker) {
      const currentTask = task;

      this.taskStarted();
      this.activePixels += taskPixels;

      worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
        this.activePixels = Math.max(0, this.activePixels - taskPixels);
        this.taskCompleted();
        this.returnWorkerToPool(worker!);
        currentTask.resolve(e.data);
      };

      worker.onerror = (e: ErrorEvent) => {
        this.activePixels = Math.max(0, this.activePixels - taskPixels);
        this.taskCompleted();
        console.error("Worker error, terminating:", e);
        this.terminateWorker(worker!);
        currentTask.reject(e);
        this.processNextTask();
      };

      worker.postMessage(currentTask.message);
    } else {
      if (task.priority === Priority.HIGH) {
        this.highPriorityQueue.unshift(task);
      } else {
        this.lowPriorityQueue.unshift(task);
      }
    }
  }

  process(message: WorkerMessage, priority: Priority = Priority.LOW): Promise<WorkerResponse> {
    return new Promise((resolve, reject) => {
      const totalQueued = this.highPriorityQueue.length + this.lowPriorityQueue.length;
      if (totalQueued >= MAX_QUEUE_SIZE) {
        reject(new Error(QUEUE_FULL));
        return;
      }

      const task: Task = { message, resolve, reject, priority };

      if (priority === Priority.HIGH) {
        const existingLowIndex = this.lowPriorityQueue.findIndex(t => t.message.uuid === message.uuid);
        if (existingLowIndex > -1) {
          const [existingTask] = this.lowPriorityQueue.splice(existingLowIndex, 1);
          existingTask.reject(new Error("Promoted to high priority"));
        }
      }

      if (priority === Priority.HIGH) {
        this.highPriorityQueue.push(task);
      } else {
        this.lowPriorityQueue.push(task);
      }

      this.processNextTask();
    });
  }

  promoteToHighPriority(uuid: string) {
    const lowIndex = this.lowPriorityQueue.findIndex(t => t.message.uuid === uuid);
    if (lowIndex > -1) {
      const [task] = this.lowPriorityQueue.splice(lowIndex, 1);
      task.priority = Priority.HIGH;
      this.highPriorityQueue.push(task);
    }
  }

  private terminateAllWorkers() {
    this.idleWorkers.forEach(({ worker, timeoutId }) => {
      if (timeoutId) clearTimeout(timeoutId);
      worker.terminate();
    });
    this.idleWorkers = [];
    this.allWorkers.forEach(worker => worker.terminate());
    this.allWorkers.clear();
  }

  destroy() {
    this.cancelAll();
    ImageProcessor.instances.delete(this);
  }

  cancelAll() {
    this.allTasks.forEach(task => {
      task.reject(new Error("Cancelled") as unknown as ErrorEvent);
    });
    this.highPriorityQueue = [];
    this.lowPriorityQueue = [];

    if (this.activeTaskCount > 0) {
      this.activeTaskCount = 0;
      this.notifyActivityChange(false);
    }
    this.activePixels = 0;

    this.terminateAllWorkers();
  }

  static destroyAll() {
    for (const instance of ImageProcessor.instances) {
      instance.destroy();
    }
  }
}
