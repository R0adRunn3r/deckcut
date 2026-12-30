/**
 * Mounts the artwork modal and the card editor once their chunk is loaded. A card opened before that waits in the
 * store and opens when the chunk arrives; a failed load is reported with a way to try again.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Loader2 } from "lucide-react";
import { useArtworkModalStore } from "@/store/artworkModal";
import { useCardEditorModalStore } from "@/store/cardEditorModal";
import { Callout } from "@/components/TwoSided/common/ui";
import { ghostButton, primaryButton } from "@/components/TwoSided/common/styles";
import { cardModalStrings as S, loadCardModals, loadedCardModals, preloadCardModals, subscribeCardModals } from "./cardModals";

/** The chunk is requested at most this long after the page has loaded, idle or not */
const IDLE_TIMEOUT_MS = 3000;

type IdleWindow = Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
};

const closeBoth = () => {
    if (useArtworkModalStore.getState().open) useArtworkModalStore.getState().closeModal();
    if (useCardEditorModalStore.getState().open) useCardEditorModalStore.getState().closeModal();
};

export function CardModalsMount() {
    // Not React.lazy: Suspense would delay the first opening
    const modals = useSyncExternalStore(subscribeCardModals, loadedCardModals, loadedCardModals);
    const ready = modals !== null;
    const artworkOpen = useArtworkModalStore((s) => s.open);
    const editorOpen = useCardEditorModalStore((s) => s.open);
    const wanted = artworkOpen || editorOpen;
    // Failed attempts while a card waits to open
    const [failures, setFailures] = useState(0);
    const [attempt, setAttempt] = useState(0);
    const [retrying, setRetrying] = useState(false);
    const retry = () => {
        if (retrying) return;
        setRetrying(true);
        setAttempt((a) => a + 1);
    };
    const giveUp = () => {
        setFailures(0);
        setRetrying(false);
        closeBoth();
    };

    useEffect(() => {
        if (loadedCardModals()) return;
        const w = window as IdleWindow;
        let idle: number | undefined;
        let fallback: ReturnType<typeof setTimeout> | undefined;
        const whenIdle = () => {
            if (w.requestIdleCallback) idle = w.requestIdleCallback(preloadCardModals, { timeout: IDLE_TIMEOUT_MS });
            else fallback = setTimeout(preloadCardModals, IDLE_TIMEOUT_MS / 2);
        };
        if (document.readyState === "complete") whenIdle();
        else window.addEventListener("load", whenIdle, { once: true });
        return () => {
            window.removeEventListener("load", whenIdle);
            if (idle !== undefined) w.cancelIdleCallback?.(idle);
            clearTimeout(fallback);
        };
    }, []);

    useEffect(() => {
        if (!wanted || ready) return;
        let live = true;
        loadCardModals().catch(() => {
            if (!live) return;
            setFailures((n) => n + 1);
            setRetrying(false);
        });
        return () => { live = false; };
    }, [wanted, ready, attempt]);

    // Escape while waiting cancels the opening
    useEffect(() => {
        if (!wanted || ready) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            setFailures(0);
            setRetrying(false);
            closeBoth();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [wanted, ready]);

    if (modals) {
        const { ArtworkModal, CardEditorModalWrapper } = modals;
        return (
            <>
                <ArtworkModal />
                <CardEditorModalWrapper />
            </>
        );
    }
    if (!wanted) return null;
    // On the body: the page's gesture handling must not catch these clicks
    if (failures > 0) {
        return createPortal(
            <div className="fixed inset-x-0 bottom-6 z-10000 flex justify-center px-4">
                {/* An opaque base for the translucent callout */}
                <div className="w-full max-w-sm rounded-[10px] bg-white shadow-lg dark:bg-gray-800">
                    <Callout
                        tone="warn"
                        role="alert"
                        title={S.failedTitle}
                        actions={
                            <div className="flex flex-wrap gap-2">
                                {failures > 1 && (
                                    <button type="button" autoFocus className={primaryButton("sm")} onClick={() => window.location.reload()}>{S.reload}</button>
                                )}
                                <button
                                    type="button"
                                    autoFocus={failures === 1}
                                    aria-disabled={retrying || undefined}
                                    className={failures > 1 ? ghostButton("sm") : primaryButton("sm")}
                                    onClick={retry}
                                >
                                    {retrying && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                                    {retrying ? S.retrying : S.retry}
                                </button>
                                {failures === 1 && (
                                    <button type="button" className={ghostButton("sm")} onClick={() => window.location.reload()}>{S.reload}</button>
                                )}
                                <button type="button" className={ghostButton("sm")} onClick={giveUp}>{S.close}</button>
                            </div>
                        }
                    >
                        <p>{failures > 1 ? S.failedAgainBody : S.failedBody}</p>
                    </Callout>
                </div>
            </div>,
            document.body,
        );
    }
    // A CSS delay keeps this hidden during a quick load
    return createPortal(
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-10000 flex justify-center px-4">
            <p
                role="status"
                className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3.5 py-2 text-sm text-gray-800 opacity-100 shadow-md transition-opacity delay-[400ms] duration-150 starting:opacity-0 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
            >
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {S.opening}
            </p>
        </div>,
        document.body,
    );
}
