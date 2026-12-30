import { useState } from "react";
import { Info, X } from "lucide-react";
import { useGameChangeNoticeStore, noticeStillHolds } from "@/store/gameChangeNotice";
import { previousSizeProblem, projectBleedMmOf, useSettingsStore } from "@/store/settings";
import { sizeText, sizeUnit } from "@/components/CardSize/format";
import { neutralButton, focusRing } from "@/components/TwoSided/common/styles";
import { noticeText, unbrokenSize } from "./format";
import { gameChangeStrings as S } from "./strings";

interface Props {
    /** Cards in the project; undefined while they are being counted */
    cardCount: number | undefined;
    /** Moves the focus once "Keep" has removed the notice */
    focusAfterKeep?: () => void;
    /** Moves the focus once the notice is closed */
    focusAfterClose?: () => void;
}

/**
 * Tells what a change of game did to the card size: it followed the new game, or the new game's
 * usual size does not fit the page. Shown only while the settings are as the change left them.
 */
export function GameChangeNotice({ cardCount, focusAfterKeep, focusAfterClose }: Props) {
    const notice = useGameChangeNoticeStore((s) => s.notice);
    const dismiss = useGameChangeNoticeStore((s) => s.dismiss);
    const activeTcg = useSettingsStore((s) => s.activeTcg);
    const cardWidthMm = useSettingsStore((s) => s.cardWidthMm);
    const cardHeightMm = useSettingsStore((s) => s.cardHeightMm);
    const cardCornerRadiusMm = useSettingsStore((s) => s.cardCornerRadiusMm);
    const cardSizeUnit = useSettingsStore((s) => s.cardSizeUnit);
    const pageSizePreset = useSettingsStore((s) => s.pageSizePreset);
    const bleedMm = useSettingsStore(projectBleedMmOf);
    // Screen reader text after "Keep"
    const [said, setSaid] = useState<string | null>(null);
    const [seenNotice, setSeenNotice] = useState(notice);
    // Cards present when the game changed: later ones never had another size
    const [cardsThen, setCardsThen] = useState(cardCount);
    if (seenNotice !== notice) {
        setSeenNotice(notice);
        setCardsThen(cardCount);
        if (notice) setSaid(null);
    }
    if (cardsThen === undefined && cardCount !== undefined) setCardsThen(cardCount);
    const cardsSpokenOf = Math.min(cardsThen ?? 0, cardCount ?? 0);

    const holds = noticeStillHolds(notice, { activeTcg, cardWidthMm, cardHeightMm, cardCornerRadiusMm });
    // A size that followed the game matters only to cards already there
    const shown = holds && (notice.kind === "does-not-fit" || cardsSpokenOf > 0) ? notice : null;

    // The page may have changed since and not fit the previous size
    const canKeep = useSettingsStore((state) => previousSizeProblem(notice, state) === null);

    const keep = () => {
        if (!shown || shown.kind !== "size-changed") return;
        const previous = shown.previous;
        if (useSettingsStore.getState().keepPreviousSize()) return;
        setSaid(S.sizeAgain(sizeText(previous, sizeUnit(previous, cardSizeUnit))));
        focusAfterKeep?.();
    };

    const close = () => {
        dismiss();
        focusAfterClose?.();
    };

    return (
        <div aria-live="polite">
            {shown && (
                <div className="flex items-start gap-2.5 rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-white">
                    <Info className="mt-0.5 size-4 shrink-0 text-gray-500 dark:text-gray-300" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                        <p>{noticeText(shown, cardsSpokenOf, { cardSizeUnit, pageSizePreset, bleedMm })}</p>
                        {shown.kind === "size-changed" && canKeep && (
                            <button type="button" className={`mt-2 ${neutralButton("sm")}`} onClick={keep}>
                                {S.keep(unbrokenSize(sizeText(shown.previous, sizeUnit(shown.previous, cardSizeUnit))))}
                            </button>
                        )}
                    </div>
                    <button
                        type="button"
                        className={`-m-1 shrink-0 rounded-md p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-white pointer-coarse:-m-2.5 pointer-coarse:p-2.5 ${focusRing}`}
                        aria-label={S.close}
                        title={S.close}
                        onClick={close}
                    >
                        <X className="size-4" aria-hidden="true" />
                    </button>
                </div>
            )}
            {!shown && said && <p className="sr-only">{said}</p>}
        </div>
    );
}
