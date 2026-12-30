import { useRef, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import type { GameModule } from "@/games/types";
import { linkButton } from "@/components/TwoSided/common/styles";
import { cardListStrings as S } from "./strings";
import { useCanFetch, useCardListState } from "./useCanFetch";

const lineClass = "text-sm text-gray-600 dark:text-gray-300";

/** Why a game's cards cannot be fetched on this site, or the state of its card list download. */
export function GameNotices({ game }: { game: GameModule }) {
    const canFetch = useCanFetch(game.id);
    if (!canFetch) return <p role="status" className={lineClass}>{S.noPictures}</p>;
    return game.catalogue?.bulk ? <CardListLine key={game.id} game={game} /> : null;
}

/**
 * Always mounted, visually hidden while empty, so that screen readers announce its first text.
 * Once shown it keeps its space, so the controls below do not move under the pointer.
 */
function CardListLine({ game }: { game: GameModule }) {
    const state = useCardListState(game.id);
    const line = useRef<HTMLDivElement>(null);
    const loading = state?.phase === "loading";
    const failed = state?.phase === "failed";
    const [seen, setSeen] = useState(false);
    if ((loading || failed) && !seen) setSeen(true);

    const again = () => {
        // The button disappears while the list loads, so the line takes the focus
        line.current?.focus();
        // A failure is reported through the state
        game.catalogue?.bulk?.load().catch(() => undefined);
    };

    return (
        <div ref={line} role="status" tabIndex={-1} className={loading || failed || seen ? `flex min-h-5 items-start gap-2 focus:outline-none ${lineClass}` : "sr-only"}>
            {loading && (
                <>
                    <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    <span>
                        {S.loading}
                        {state.percent !== undefined && <span aria-live="off" className="tabular-nums"> {S.percent(state.percent)}</span>}
                    </span>
                </>
            )}
            {failed && (
                <>
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-yellow-600 dark:text-yellow-300" aria-hidden="true" />
                    <span className="min-w-0">
                        {S.failed}{state.problem ? ` ${state.problem}` : ""}{" "}
                        <button type="button" className={`${linkButton} pointer-coarse:-my-3 pointer-coarse:py-3`} onClick={again}>{S.again}</button>
                    </span>
                </>
            )}
        </div>
    );
}
