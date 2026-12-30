/** The setup's modal window, full screen up to 640 px. Escape asks before closing, the X does not; the draft is kept either way. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { SheetPage } from "@/helpers/duplex/drawList";
import { FOCUS, LINE_SOFT, SURFACE, T1, T2, cx } from "./classes";
import { FrameContext, useFrame, type FrameApi } from "./frameContext";
import { Rail, TopSteps } from "./Rail";
import { SheetSvg } from "./SheetPreview";
import { S } from "./strings";
import { Button } from "./ui";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0 || el === document.activeElement);
}

/** Events that must not reach the app's own shortcuts, paste and drop handlers. */
const STOPPED = ["keydown", "keyup", "keypress", "paste", "dragenter", "dragleave", "dragover", "drop"] as const;

interface Props {
    /** The welcome: a smaller window without the steps */
    intro: boolean;
    step: number;
    descs: Array<string | null>;
    /** A change scrolls to the top and focuses the new heading */
    viewKey: string;
    /** False closes at once on Escape */
    askOnEscape: boolean;
    onClose: () => void;
    children: ReactNode;
}

export function WizardFrame({ intro, step, descs, viewKey, askOnEscape, onClose, children }: Props) {
    const [host] = useState(() => {
        const el = document.createElement("div");
        el.setAttribute("data-two-sided-setup", "");
        return el;
    });
    const modalRef = useRef<HTMLDivElement>(null);
    const [confirming, setConfirming] = useState(false);
    const [zoomed, setZoomed] = useState<{ pages: [SheetPage, SheetPage]; index: 0 | 1; labels: [string, string] } | null>(null);
    const before = useRef<HTMLElement | null>(null);
    const titleId = "two-sided-setup-title";

    useLayoutEffect(() => {
        before.current = document.activeElement as HTMLElement | null;
        document.body.appendChild(host);
        const stop = (e: Event) => {
            if (e.type === "dragover" || e.type === "drop") e.preventDefault();
            e.stopPropagation();
        };
        STOPPED.forEach((t) => host.addEventListener(t, stop));
        const root = document.getElementById("root");
        const wasInert = root?.hasAttribute("inert") ?? false;
        if (root && !wasInert) root.setAttribute("inert", "");
        return () => {
            STOPPED.forEach((t) => host.removeEventListener(t, stop));
            if (root && !wasInert) root.removeAttribute("inert");
            host.remove();
            const prev = before.current;
            if (prev && document.contains(prev)) prev.focus({ preventScroll: true });
        };
    }, [host]);

    useEffect(() => {
        const modal = modalRef.current;
        if (!modal) return;
        modal.querySelectorAll<HTMLElement>("[data-scroll-top]").forEach((el) => { el.scrollTop = 0; });
        const heading = modal.querySelector<HTMLElement>("[data-step-heading]");
        (heading ?? modal).focus({ preventScroll: true });
    }, [viewKey]);

    const askClose = useCallback(() => {
        if (askOnEscape) setConfirming(true);
        else onClose();
    }, [askOnEscape, onClose]);

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "Escape") {
            e.preventDefault();
            if (zoomed) setZoomed(null);
            else if (confirming) setConfirming(false);
            else askClose();
            return;
        }
        if (e.key !== "Tab") return;
        const layer = modalRef.current?.querySelector<HTMLElement>("[data-top-layer]") ?? modalRef.current;
        if (!layer) return;
        const list = focusables(layer);
        if (list.length === 0) {
            e.preventDefault();
            return;
        }
        const first = list[0];
        const last = list[list.length - 1];
        const active = document.activeElement as HTMLElement | null;
        const inside = active ? layer.contains(active) : false;
        if (e.shiftKey && (active === first || !inside)) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && (active === last || !inside)) {
            e.preventDefault();
            first.focus();
        }
    };

    const frame: FrameApi = useMemo(() => ({
        rail: intro ? null : <Rail step={step} descs={descs} />,
        zoom: (pages, index, labels = [S.w3Front, S.w3Back]) => setZoomed({ pages, index, labels }),
    }), [intro, step, descs]);

    return createPortal(
        <div
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-gray-900/50 p-6 max-[640px]:bg-white max-[640px]:p-0 dark:bg-gray-950/65 max-[640px]:dark:bg-gray-700"
            onKeyDown={onKeyDown}
        >
            <div
                ref={modalRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                className={cx(
                    "relative flex flex-col overflow-hidden rounded-xl outline-none shadow-[0_20px_25px_-5px_rgba(0,0,0,.12),0_8px_10px_-6px_rgba(0,0,0,.1)] dark:shadow-[0_20px_25px_-5px_rgba(0,0,0,.5),0_8px_10px_-6px_rgba(0,0,0,.4)]",
                    SURFACE, T1,
                    "text-sm leading-[1.45]",
                    intro ? "max-h-full w-[min(920px,100%)]" : "h-[min(744px,100%)] w-[min(1040px,100%)]",
                    "max-[640px]:h-full max-[640px]:max-h-none max-[640px]:w-full max-[640px]:rounded-none max-[640px]:shadow-none",
                )}
            >
                <div className={cx("flex shrink-0 items-center justify-between border-b py-3.5 pr-4 pl-6 max-[640px]:py-2.5 max-[640px]:pr-2 max-[640px]:pl-4", LINE_SOFT)}>
                    <div id={titleId} className="text-lg font-semibold max-[640px]:text-[15px]">{S.title}</div>
                    <button
                        type="button"
                        aria-label={S.close}
                        title={S.close}
                        onClick={onClose}
                        className={cx("flex size-9 items-center justify-center rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600 max-[640px]:size-11", T2, FOCUS)}
                    >
                        <X className="size-5" aria-hidden="true" />
                    </button>
                </div>
                {!intro && <TopSteps step={step} />}
                <FrameContext.Provider value={frame}>{children}</FrameContext.Provider>

                {zoomed && (
                    <ZoomView
                        pages={zoomed.pages}
                        index={zoomed.index}
                        labels={zoomed.labels}
                        onIndex={(index) => setZoomed({ ...zoomed, index })}
                        onClose={() => setZoomed(null)}
                    />
                )}
                {confirming && <ConfirmClose onStay={() => setConfirming(false)} onClose={onClose} />}
            </div>
        </div>,
        host,
    );
}

export function StepView({ footer, children }: { footer: ReactNode; children: ReactNode }) {
    const { rail } = useFrame();
    return (
        <>
            <div className="flex min-h-0 flex-1">
                {rail}
                <div
                    data-scroll-top=""
                    className="min-w-0 flex-1 overflow-auto px-8 pt-7 pb-6 max-[640px]:px-4 max-[640px]:pt-[18px] max-[640px]:pb-5 [@media(max-height:820px)_and_(min-width:641px)]:pt-[22px]"
                >
                    {children}
                </div>
            </div>
            {footer}
        </>
    );
}

export interface FooterAction {
    label: ReactNode;
    onClick: () => void;
    disabled?: boolean;
    busy?: boolean;
}

export function Footer({ back, secondary, primary, note }: { back?: FooterAction | null; secondary?: ReactNode; primary?: FooterAction | null; note?: ReactNode }) {
    return (
        <div className={cx("flex shrink-0 items-center justify-between gap-3 border-t px-6 py-3.5 max-[640px]:px-4 max-[640px]:py-2.5", LINE_SOFT)}>
            <div className="max-[640px]:flex max-[640px]:flex-1 max-[640px]:[&>button]:w-full max-[640px]:empty:hidden">
                {back && (
                    <Button variant="neutral" onClick={back.onClick} disabled={back.disabled} className="max-[640px]:h-12">
                        {back.label}
                    </Button>
                )}
            </div>
            <div className="flex items-center gap-3 max-[640px]:flex-[2] max-[640px]:[&>button]:h-12 max-[640px]:[&>button]:flex-1">
                {note && <span className={cx("text-xs max-[640px]:hidden", T2)}>{note}</span>}
                {secondary}
                {primary && (
                    <Button variant="primary" onClick={primary.onClick} disabled={primary.disabled || primary.busy} aria-busy={primary.busy || undefined} data-primary="">
                        {primary.label}
                    </Button>
                )}
            </div>
        </div>
    );
}

function ConfirmClose({ onStay, onClose }: { onStay: () => void; onClose: () => void }) {
    const closeRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        const prev = document.activeElement as HTMLElement | null;
        closeRef.current?.focus();
        return () => {
            if (prev && document.contains(prev)) prev.focus({ preventScroll: true });
        };
    }, []);
    return (
        <div data-top-layer="" className="absolute inset-0 z-20 flex items-center justify-center bg-gray-900/40 p-6 dark:bg-gray-950/60">
            <div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="two-sided-close-text"
                className={cx("w-[min(440px,100%)] rounded-xl border p-5 shadow-xl", SURFACE, LINE_SOFT)}
            >
                <p id="two-sided-close-text" className={cx("m-0 text-[15px] leading-snug", T1)}>{S.closeConfirm}</p>
                <div className="mt-5 flex justify-end gap-3 max-[640px]:[&>button]:flex-1">
                    <Button variant="neutral" onClick={onStay}>{S.keepGoing}</Button>
                    <Button ref={closeRef} variant="primary" onClick={onClose}>{S.close}</Button>
                </div>
            </div>
        </div>
    );
}

function ZoomView({ pages, index, labels, onIndex, onClose }: {
    pages: [SheetPage, SheetPage];
    index: 0 | 1;
    labels: [string, string];
    onIndex: (i: 0 | 1) => void;
    onClose: () => void;
}) {
    const closeRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        const prev = document.activeElement as HTMLElement | null;
        closeRef.current?.focus();
        return () => {
            if (prev && document.contains(prev)) prev.focus({ preventScroll: true });
        };
    }, []);
    const page = pages[index];
    const landscape = page.widthMm > page.heightMm;
    return (
        <div data-top-layer="" role="dialog" aria-modal="true" aria-label={labels[index]} className={cx("absolute inset-0 z-10 flex flex-col", SURFACE)}>
            <div className={cx("flex shrink-0 items-center justify-between gap-3 border-b py-2.5 pr-4 pl-6 max-[640px]:pl-4", LINE_SOFT)}>
                <div role="group" className="grid h-10 auto-cols-fr grid-flow-col rounded-lg bg-gray-200 p-0.5 dark:bg-gray-600">
                    {labels.map((l, i) => (
                        <button
                            key={l}
                            type="button"
                            aria-pressed={i === index}
                            onClick={() => onIndex(i as 0 | 1)}
                            className={cx(
                                "rounded-md px-5 text-sm font-medium",
                                FOCUS,
                                i === index ? "bg-white text-gray-900 shadow-sm dark:bg-gray-500 dark:text-white" : "text-gray-600 dark:text-gray-300",
                            )}
                        >
                            {l}
                        </button>
                    ))}
                </div>
                <button
                    ref={closeRef}
                    type="button"
                    aria-label={S.zoomClose}
                    title={S.zoomClose}
                    onClick={onClose}
                    className={cx("flex size-9 items-center justify-center rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600", T2, FOCUS)}
                >
                    <X className="size-5" aria-hidden="true" />
                </button>
            </div>
            <div className="flex min-h-0 flex-1 items-start justify-center overflow-auto bg-gray-100 p-6 dark:bg-gray-800 max-[640px]:p-3">
                <SheetSvg
                    page={page}
                    title={labels[index]}
                    className={cx("shadow-[0_0_0_1px_rgb(209,213,219),0_4px_14px_rgba(0,0,0,.12)]", landscape ? "w-full max-w-[860px]" : "w-full max-w-[620px]")}
                />
            </div>
        </div>
    );
}
