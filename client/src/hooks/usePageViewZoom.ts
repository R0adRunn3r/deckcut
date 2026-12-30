import { useRef, useState, useCallback, useEffect, useLayoutEffect } from "react";
import { usePinch, useDrag } from "@use-gesture/react";

interface UsePageViewZoomProps {
    zoom: number;
    setZoom: (zoom: number) => void;
    mobile?: boolean;
    active?: boolean;
    pageWidth: number;
    pageHeight: number;
}

export function usePageViewZoom({
    zoom,
    setZoom,
    mobile,
    active,
    pageWidth,
    pageHeight,
}: UsePageViewZoomProps) {
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const prevZoomRef = useRef(zoom);
    const lastCenterOffsetRef = useRef({ x: 0, y: 0 });
    const pinchState = useRef({ active: false, x: 0, y: 0 });
    const lastPinchPosRef = useRef({ x: 0, y: 0 });
    const [isPinching, setIsPinching] = useState(false);

    const updateCenterOffset = useCallback(() => {
        const container = scrollContainerRef.current;
        if (!container) return;

        const maxScrollTop = container.scrollHeight - container.clientHeight;
        const ratioY = maxScrollTop > 0 ? container.scrollTop / maxScrollTop : 0;

        lastCenterOffsetRef.current = {
            x: 0,
            y: ratioY,
        };
    }, []);

    useLayoutEffect(() => {
        const container = scrollContainerRef.current;
        if (!container) return;

        const prevZoom = prevZoomRef.current;
        if (prevZoom === zoom) return;

        // Zoom about the pinch center
        if (mobile && pinchState.current.active) {
            const { x: currX, y: currY } = pinchState.current;
            const { x: prevX, y: prevY } = lastPinchPosRef.current;
            const ratio = zoom / prevZoom;

            container.scrollLeft = (container.scrollLeft + prevX) * ratio - currX;
            container.scrollTop = (container.scrollTop + prevY) * ratio - currY;

            lastPinchPosRef.current = { x: currX, y: currY };
        } else if (mobile) {
            const cx = container.clientWidth / 2;
            const cy = container.clientHeight / 2;
            const ratio = zoom / prevZoom;

            container.scrollLeft = (container.scrollLeft + cx) * ratio - cx;
            container.scrollTop = (container.scrollTop + cy) * ratio - cy;
        } else {
            const { y: ratioY } = lastCenterOffsetRef.current;

            const targetScrollLeft = (container.scrollWidth - container.clientWidth) / 2;

            // Keep the relative vertical scroll position
            const maxScrollTop = container.scrollHeight - container.clientHeight;
            const targetScrollTop = ratioY * maxScrollTop;

            container.scrollLeft = targetScrollLeft;
            container.scrollTop = targetScrollTop;
        }

        updateCenterOffset();

        prevZoomRef.current = zoom;
    }, [zoom, updateCenterOffset, mobile]);

    useEffect(() => {
        updateCenterOffset();
        window.addEventListener("resize", updateCenterOffset);
        return () => window.removeEventListener("resize", updateCenterOffset);
    }, [updateCenterOffset]);

    usePinch(
        ({ offset: [s], origin: [ox, oy], first, last, event }) => {
            if (event.type === 'wheel') return;

            if (first) {
                setIsPinching(true);
                pinchState.current.active = true;
                const container = scrollContainerRef.current;
                if (container) {
                    const rect = container.getBoundingClientRect();
                    const x = ox - rect.left;
                    const y = oy - rect.top;
                    lastPinchPosRef.current = { x, y };
                    pinchState.current.x = x;
                    pinchState.current.y = y;
                }
            }

            if (pinchState.current.active) {
                const container = scrollContainerRef.current;
                if (container) {
                    const rect = container.getBoundingClientRect();
                    pinchState.current.x = ox - rect.left;
                    pinchState.current.y = oy - rect.top;
                }
            }

            setZoom(s);

            if (last) {
                setTimeout(() => {
                    pinchState.current.active = false;
                    setIsPinching(false);
                }, 0);
            }
        },
        {
            target: document,
            scaleBounds: { min: 0.1, max: 5 },
            eventOptions: { passive: false, capture: true },
            from: () => [zoom, 0],
            rubberband: true,
            enabled: active,
        }
    );

    // Shift+drag zooms on desktop, e.g. in DevTools touch emulation
    useDrag(
        ({ movement: [, my], shiftKey, first, last, memo = zoom, event }) => {
            // Shift+arrow keys also reach useDrag
            if (event && event.type.startsWith('key')) {
                return memo;
            }

            if (first && shiftKey) setIsPinching(true);
            if (last) setIsPinching(false);

            if (shiftKey) {
                const delta = my * -0.01;
                const newZoom = Math.min(Math.max(0.1, memo + delta), 5);
                setZoom(newZoom);
                return memo;
            }
            return memo;
        },
        {
            target: document,
            eventOptions: { passive: false, capture: true },
            enabled: active,
            pointer: { touch: false }, // avoids the touch-action warning
        }
    );

    useEffect(() => {
        if (mobile) return;

        const container = scrollContainerRef.current;
        if (!container) return;

        // Wait for the layout to update
        requestAnimationFrame(() => {
            const x = (container.scrollWidth - container.clientWidth) / 2;
            const y = (container.scrollHeight - container.clientHeight) / 2;
            container.scrollTo(x, y);

            updateCenterOffset();
        });
    }, [pageWidth, pageHeight, updateCenterOffset, mobile]);

    return {
        scrollContainerRef,
        isPinching,
        updateCenterOffset,
    };
}
