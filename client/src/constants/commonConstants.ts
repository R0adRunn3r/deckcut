export const CONSTANTS = {
    /** Pixels at 300 DPI */
    EDGE_ZONE_BASE_PX: 64,

    MAX_WORKERS: 8,

    MAX_WORKERS_FIREFOX: 8,

    /** Idle time before a worker is terminated */
    WORKER_IDLE_TIMEOUT_MS: 20000,

    MPC_CHUNK_SIZE: 50,

    PREWARM_WORKER_COUNT: 2,

    MM_PER_IN: 25.4,
    DISPLAY_MM_TO_PX: 96 / 25.4,

    PAGE_GAP_PX: 16,

    CANVAS_DPI: 72,
    SCREEN_DPI: 96,
    DEFAULT_DISPLAY_DPI: 300,

    /** 1/8 inch */
    DEFAULT_MPC_BLEED_MM: 3.175,

    /** Bleed trims smaller than this are skipped */
    BLEED_TRIM_EPSILON_MM: 0.05,
} as const;

export const IN_TO_PX = (inches: number, dpi: number) => Math.round(inches * dpi);
const MM_TO_IN = (mm: number) => mm / CONSTANTS.MM_PER_IN;
export const MM_TO_PX = (mm: number, dpi: number) => IN_TO_PX(MM_TO_IN(mm), dpi);
