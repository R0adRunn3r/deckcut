import { useSettingsStore } from "@/store/settings";
import { Button } from "flowbite-react";
import { ZoomIn, ZoomOut } from "lucide-react";
import { useRef } from "react";

type ZoomControlsProps = {
    compact?: boolean;
    /** With onZoomChange, makes the control controlled; by default it drives the settings store. */
    zoom?: number;
    onZoomChange?: (zoom: number) => void;
    minZoom?: number;
    maxZoom?: number;
};

export function ZoomControls({
    compact = false,
    zoom: controlledZoom,
    onZoomChange,
    minZoom = 0.1,
    maxZoom = 5.0,
}: ZoomControlsProps) {
    const globalZoom = useSettingsStore((state) => state.zoom);
    const globalSetZoom = useSettingsStore((state) => state.setZoom);

    const isControlled = controlledZoom !== undefined && onZoomChange !== undefined;
    const zoom = isControlled ? controlledZoom : globalZoom;
    const setZoom = isControlled ? onZoomChange : globalSetZoom;

    const containerRef = useRef<HTMLDivElement>(null);
    const isDraggingRef = useRef(false);
    const lastTapRef = useRef(0);
    const isDoubleTapRef = useRef(false);

    const toSliderValue = (z: number) => {
        // minZoom..1 fills the first half of the slider (0-50), 1..maxZoom the second
        if (z <= 1.0) return ((z - minZoom) / (1.0 - minZoom)) * 50;
        return 50 + ((z - 1.0) / (maxZoom - 1.0)) * 50;
    };

    const toZoomValue = (v: number) => {
        if (v <= 50) return minZoom + (v / 50) * (1.0 - minZoom);
        return 1.0 + ((v - 50) / 50) * (maxZoom - 1.0);
    };

    const handleZoomOut = () => setZoom(Math.max(minZoom, zoom - 0.1));
    const handleZoomIn = () => setZoom(Math.min(maxZoom, zoom + 0.1));
    const handleResetZoom = () => setZoom(1.0);

    const updateZoomFromX = (clientX: number) => {
        if (!containerRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();
        const x = clientX - rect.left;
        const val = Math.max(0, Math.min(100, (x / rect.width) * 100));

        const snapZooms: number[] = [];
        for (let z = minZoom; z < 1.0; z += 0.1) snapZooms.push(z);
        for (let z = 1.0; z <= maxZoom; z += 0.5) snapZooms.push(z);

        let newZoom = toZoomValue(val);

        for (const snapZoom of snapZooms) {
            const snapSliderVal = toSliderValue(snapZoom);
            if (Math.abs(val - snapSliderVal) < 3) {
                newZoom = snapZoom;
                break;
            }
        }

        setZoom(newZoom);
    };

    const handlePointerDown = (e: React.PointerEvent) => {
        e.stopPropagation();
        if (e.button !== 0) return;

        isDraggingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        updateZoomFromX(e.clientX);
    };

    const handlePointerMove = (e: React.PointerEvent) => {
        if (!isDraggingRef.current) return;
        e.stopPropagation();
        updateZoomFromX(e.clientX);
    };

    const handlePointerUp = (e: React.PointerEvent) => {
        if (!isDraggingRef.current) return;
        isDraggingRef.current = false;
        e.currentTarget.releasePointerCapture(e.pointerId);
    };

    const handleTouchStart = () => {
        const now = Date.now();
        const lastTap = lastTapRef.current;

        if (now - lastTap < 300) {
            isDoubleTapRef.current = true;
            handleResetZoom();
            lastTapRef.current = 0;

            setTimeout(() => {
                isDoubleTapRef.current = false;
            }, 200);
        } else {
            lastTapRef.current = now;
        }
    };

    const thumbPosition = toSliderValue(zoom);

    const labelStyle: React.CSSProperties = {
        left: `${thumbPosition}%`
    };

    // The zoom label is the visible thumb of the slider
    const labelClasses = "absolute pointer-events-none top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 flex items-center justify-center bg-blue-600 text-white border border-blue-700 rounded-full shadow-sm text-base font-bold px-3 py-1";

    // The input is transparent and takes no pointer events: the container handles them, the input serves keyboard and screen readers
    const sliderClasses = "zoom-slider w-full h-full bg-transparent appearance-none pointer-events-none relative z-10 touch-none [&::-webkit-slider-thumb]:opacity-0 [&::-moz-range-thumb]:opacity-0 [&::-webkit-slider-thumb]:w-20 [&::-webkit-slider-thumb]:h-12 [&::-moz-range-thumb]:w-20 [&::-moz-range-thumb]:h-12";

    if (compact) {
        return (
            <div className="flex items-center gap-2">
                <Button
                    size="xs"
                    color="blue"
                    onClick={handleZoomOut}
                    className="shrink-0 aspect-square p-0 flex items-center justify-center relative z-30"
                >
                    <ZoomOut className="size-4" />
                </Button>
                <div
                    ref={containerRef}
                    className="relative flex-1 h-8 flex items-center min-w-[100px] mx-4 cursor-pointer select-none touch-none"
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onDoubleClick={(e) => {
                        e.stopPropagation();
                        handleResetZoom();
                    }}
                    onTouchStart={(e) => {
                        e.stopPropagation();
                        handleTouchStart();
                    }}
                >
                    <div className="absolute w-full h-1.5 bg-gray-300 dark:bg-gray-600 rounded-lg pointer-events-none" />

                    <div
                        className={labelClasses}
                        style={labelStyle}
                    >
                        {zoom.toFixed(1)}x
                    </div>

                    <input
                        type="range"
                        min="0"
                        max="100"
                        step="1"
                        value={thumbPosition}
                        readOnly
                        tabIndex={-1}
                        className={sliderClasses}
                    />
                </div>
                <Button
                    size="xs"
                    color="blue"
                    onClick={handleZoomIn}
                    className="shrink-0 aspect-square p-0 flex items-center justify-center relative z-30"
                >
                    <ZoomIn className="size-4" />
                </Button>
            </div>
        );
    }

    return (
        <div className="flex items-center gap-3">
            <Button
                size="sm"
                color="blue"
                onClick={handleZoomOut}
                className="shrink-0 aspect-square p-0 flex items-center justify-center relative z-30"
            >
                <ZoomOut className="size-5" />
            </Button>
            <div
                ref={containerRef}
                className="relative flex-1 h-10 flex items-center min-w-[120px] mx-4 cursor-pointer select-none touch-none"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    handleResetZoom();
                }}
                onTouchStart={(e) => {
                    e.stopPropagation();
                    handleTouchStart();
                }}
            >
                <div className="absolute w-full h-2 bg-gray-300 dark:bg-gray-600 rounded-lg pointer-events-none" />

                {/* The 1x mark */}
                <div className="absolute left-1/2 -translate-x-1/2 w-1 h-10 bg-gray-400 dark:bg-gray-500 rounded pointer-events-none z-0" />

                <div
                    className={labelClasses}
                    style={labelStyle}
                >
                    {zoom.toFixed(1)}x
                </div>

                <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={thumbPosition}
                    readOnly
                    tabIndex={-1}
                    className={sliderClasses}
                />
            </div>
            <Button
                size="sm"
                color="blue"
                onClick={handleZoomIn}
                className="shrink-0 aspect-square p-0 flex items-center justify-center relative z-30"
            >
                <ZoomIn className="size-5" />
            </Button>
        </div>
    );
}
