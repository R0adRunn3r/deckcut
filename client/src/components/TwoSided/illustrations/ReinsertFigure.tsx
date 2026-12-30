import type { ManualFeed } from "@/helpers/duplex/types";
import { ACC_FILL, GHOST, MID, SOFT, arrowHead } from "./art";
import { Acc, Figure, Head } from "./parts";

/**
 * Putting the printed sheet back for manual two-sided printing.
 * Front tray: printed side up, arrow into the printer. Rear slot: printed side away, arrow down.
 */
export function ReinsertFigure({ feed, className }: { feed: ManualFeed; className?: string }) {
    if (feed === "rear") {
        return (
            <Figure className={className}>
                <path d="M88 8h64l6 66H82z" className="fill-white dark:fill-gray-600" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
                <path d="M120 20v20" fill="none" className={GHOST} strokeWidth={2.5} strokeLinecap="round" strokeDasharray="3 3" />
                <path d={arrowHead(120, 44, 90, 6)} fill="none" className={GHOST} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
                <path d="M101 54h38M102 62h36" fill="none" className={MID} strokeWidth={2} strokeLinecap="round" strokeDasharray="1 5" />
                <rect x={40} y={70} width={160} height={56} rx={8} className={SOFT} stroke="currentColor" strokeWidth={2} />
                <path d="M80 70l4-8h72l4 8" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
                <path d="M66 126v10h108v-10" fill="none" stroke="currentColor" strokeWidth={2} />
                <path d="M146 92h20" fill="none" className={MID} strokeWidth={2} strokeLinecap="round" />
                <circle cx={176} cy={92} r={3} fill="currentColor" />
                <Acc d="M172 12v40" dash="4 5" />
                <Head x={172} y={56} angle={90} />
            </Figure>
        );
    }
    return (
        <Figure className={className}>
            <rect x={40} y={10} width={160} height={44} rx={8} className={SOFT} stroke="currentColor" strokeWidth={2} />
            <path d="M60 54v6h120v-6" fill="none" stroke="currentColor" strokeWidth={2} />
            <path d="M54 60h132l10 92H44z" className={SOFT} stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
            <path d="M84 66h72l5 80H79z" className="fill-white dark:fill-gray-600" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
            <path d="M120 70l-5 7h3v6h4v-6h3z" className={ACC_FILL} />
            <circle cx={94} cy={92} r={3} fill="none" stroke="currentColor" strokeWidth={1.5} />
            <circle cx={146} cy={92} r={3} fill="none" stroke="currentColor" strokeWidth={1.5} />
            <path d="M96 106h48M95 116h50M94 126h30" fill="none" className={MID} strokeWidth={2} strokeLinecap="round" />
            <circle cx={92} cy={136} r={3} fill="none" stroke="currentColor" strokeWidth={1.5} />
            <Acc d="M120 50V22" dash="4 5" />
            <Head x={120} y={20} angle={-90} />
        </Figure>
    );
}
