import type { GameId, TextWithLinks } from "@/games/types";
import { gameIdentity } from "@/games/descriptions";
import { focusRing } from "@/components/TwoSided/common/styles";

export function LinkedText({ text }: { text: TextWithLinks }) {
    return text.map((part, i) => (typeof part === "string" ? part : (
        <a
            key={i}
            href={part.url}
            target="_blank"
            rel="noopener noreferrer"
            className={`rounded-sm underline decoration-gray-400 underline-offset-2 hover:text-gray-900 dark:hover:text-white ${focusRing}`}
        >
            {part.label}
        </a>
    )));
}

/** The notice that the publisher or the picture source requires wherever the pictures are listed. */
export function PictureNotice({ game, className = "" }: { game: GameId; className?: string }) {
    const { notices } = gameIdentity(game);
    if ("none" in notices) return null;
    return (
        <p className={`text-xs text-gray-600 dark:text-gray-300 ${className}`}>
            <LinkedText text={notices.pictures} />
        </p>
    );
}
