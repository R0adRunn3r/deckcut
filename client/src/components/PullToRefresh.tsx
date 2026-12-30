import { useDrag } from "@use-gesture/react";
import { animated, useSpring } from "@react-spring/web";
import { logoSvg } from "@/assets";

import { type ReactNode, useState, forwardRef, useEffect } from "react";

type Props = {
    children: ReactNode;
    disabled?: boolean;
    hideScrollbars?: boolean;
} & React.HTMLAttributes<HTMLDivElement>;

export const PullToRefresh = forwardRef<HTMLDivElement, Props>(({ children, className, style, onScroll, disabled, hideScrollbars = false, ...props }, ref) => {
    const [loading, setLoading] = useState(false);
    const [ready, setReady] = useState(false);
    const [isPulling, setIsPulling] = useState(false);
    const [hasScrollbar, setHasScrollbar] = useState(false);

    const [{ y }, api] = useSpring(() => ({ y: 0 }));

    const TRIGGER_THRESHOLD = 180;
    const CANCEL_THRESHOLD = 140; // hysteresis: ready until pulled back below this
    const RESISTANCE = 0.5;

    const bind = useDrag(
        ({ down, movement: [, my], currentTarget, canceled, cancel, event, first, memo = 0 }) => {
            if (disabled) {
                cancel();
                return memo;
            }

            // Touch only; mouse events have no pointerType
            const isMouse = (event as PointerEvent).pointerType === 'mouse' || event.type.startsWith('mouse');
            if (isMouse) return;

            // A pinch zooms
            // @ts-expect-error - touches property exists on TouchEvent
            if (event.touches && event.touches.length > 1) {
                cancel();
                return memo;
            }

            // Shift is how DevTools emulates a pinch
            if (event.shiftKey) {
                cancel();
                return memo;
            }

            if (loading) return;

            const element = currentTarget as HTMLElement;

            // memo: the scroll position when the gesture started
            if (first) {
                memo = element.scrollTop;
                // 1 px of tolerance for sub-pixel sizes
                setHasScrollbar(element.scrollHeight > element.clientHeight + 1);
            }

            // The pull counts from the top: without the distance spent scrolling there
            const effectiveY = my - memo;

            if (canceled) {
                setReady(false);
                setIsPulling(false);
                api.start({ y: 0 });
                return memo;
            }

            if (element.scrollTop <= 0 && effectiveY > 0) {
                if (down) {
                    setIsPulling(true);

                    if (effectiveY > TRIGGER_THRESHOLD && !ready) setReady(true);
                    if (effectiveY < CANCEL_THRESHOLD && ready) setReady(false);

                    api.start({ y: Math.min(effectiveY * RESISTANCE, 150), immediate: true });
                } else {
                    setIsPulling(false);
                    if (ready) {
                        setLoading(true);
                        api.start({ y: 60 }); // keeps the loader visible
                        window.location.reload();
                    } else {
                        setReady(false);
                        api.start({ y: 0 });
                    }
                }
            } else {
                setIsPulling(false);
                if (ready) setReady(false);
                api.start({ y: 0 });
            }

            return memo;
        },
        {
            axis: "y",
            eventOptions: { passive: false },
            from: () => [0, y.get()],
            filterTaps: true,
            pointer: { touch: true },
        }
    );

    const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
        if (onScroll) onScroll(e);

        if (e.currentTarget.scrollTop > 0) {
            if (ready) setReady(false);
            if (y.get() > 0) api.start({ y: 0 });
        }
    };

    useEffect(() => {
        if (ready && navigator.vibrate) {
            try {
                navigator.vibrate(50);
            } catch {
                // Vibration is blocked
            }
        }
    }, [ready]);

    // Short content has no scrollbar: none must appear during the pull
    const shouldHideScrollbars = isPulling || loading
        ? (hideScrollbars || !hasScrollbar)
        : false;

    return (
        <div
            ref={ref}
            {...bind()}
            className={`h-full overflow-y-auto touch-pan-y overscroll-y-none relative ${shouldHideScrollbars ? 'mobile-scrollbar-hide' : ''} ${className || ''}`}
            style={style}
            onScroll={handleScroll}
            {...props}
        >
            <animated.div
                style={{
                    y: y.to(val => val / 2 + 40), // centred in the gap: 40 is half of its own height (h-20)
                    opacity: y.to(val => Math.min(val / 60, 1))
                }}
                className="absolute top-0 left-0 w-full flex flex-col justify-center -mt-20 h-20 items-center pointer-events-none z-0"
            >
                <animated.img
                    src={logoSvg}
                    alt="Refresh"
                    className="w-8 h-8 object-contain mb-2"
                    style={{
                        transform: y.to(val => {
                            const rotation = Math.min(val * 3, 360);
                            const scale = 1 + Math.min(val / 90, 1) * 0.05;
                            return `rotate(${rotation}deg) scale(${scale})`;
                        }),
                        opacity: y.to(val => Math.min(val / 60, 1))
                    }}
                />
                <span className={`text-xs font-medium transition-all duration-200 ${ready ? 'text-green-500 font-bold scale-110' : 'text-gray-500 dark:text-gray-300'}`}>
                    {ready ? "Release to Refresh" : "Pull to Refresh"}
                </span>
            </animated.div>

            <animated.div
                style={{ y }}
                className="min-h-full w-full flex flex-col relative z-10"
            >
                {children}
            </animated.div>
        </div>
    );
});
