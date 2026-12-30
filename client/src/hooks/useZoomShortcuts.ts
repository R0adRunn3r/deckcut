import { useEffect, type Dispatch, type SetStateAction } from "react";

type UseZoomShortcutsProps = {
    setZoom: Dispatch<SetStateAction<number>>;
    isOpen: boolean;
    minZoom?: number;
    maxZoom?: number;
    step?: number;
    // Element that receives the wheel listener; the window when absent
    targetRef?: React.RefObject<HTMLElement>;
};

export function useZoomShortcuts({
    setZoom,
    isOpen,
    minZoom = 0.1,
    maxZoom = 5,
    step = 0.1,
    targetRef,
}: UseZoomShortcutsProps) {
    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey) {
                if (e.key === "=" || e.key === "+") {
                    e.preventDefault();
                    setZoom((z) => {
                        const next = Math.min(maxZoom, z + step);
                        return parseFloat(next.toFixed(1)); // avoid floating-point drift
                    });
                } else if (e.key === "-") {
                    e.preventDefault();
                    setZoom((z) => {
                        const next = Math.max(minZoom, z - step);
                        return parseFloat(next.toFixed(1));
                    });
                } else if (e.key === "0") {
                    e.preventDefault();
                    setZoom(1);
                }
            }
        };

        const handleWheel = (e: WheelEvent) => {
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const direction = -Math.sign(e.deltaY);
                const delta = direction * step;

                setZoom((z) => {
                    const next = Math.min(maxZoom, Math.max(minZoom, z + delta));
                    return parseFloat(next.toFixed(1));
                });
            }
        };

        window.addEventListener("keydown", handleKeyDown);

        const wheelTarget = targetRef?.current || window;
        wheelTarget.addEventListener("wheel", handleWheel as EventListener, { passive: false });

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            wheelTarget.removeEventListener("wheel", handleWheel as EventListener);
        };
    }, [isOpen, setZoom, minZoom, maxZoom, step, targetRef]);
}
