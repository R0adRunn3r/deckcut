import { useEffect, useRef } from "react";
import { FIND_FLASH_MS } from "@/store/cardFind";

/** A brief ring around a card found with the find bar. Not animated with reduced motion. */
export function FindFlash() {
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const el = ref.current;
        if (!el || typeof el.animate !== "function") return;
        if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
        const animation = el.animate(
            [
                { opacity: 0, transform: "scale(1.06)" },
                { opacity: 1, transform: "scale(1)", offset: 0.12 },
                { opacity: 1, transform: "scale(1)", offset: 0.7 },
                { opacity: 0, transform: "scale(1)" },
            ],
            { duration: FIND_FLASH_MS, easing: "ease-out", fill: "forwards" },
        );
        return () => animation.cancel();
    }, []);

    return (
        <div
            ref={ref}
            data-testid="find-flash"
            aria-hidden
            className="absolute -inset-1.5 rounded-lg border-[3px] border-blue-500 ring-4 ring-blue-500/30 pointer-events-none z-30"
        />
    );
}
