import { memo } from "react";
import { cutAtWord } from "@/helpers/cutText";
import { noPictureStrings, pictureFailureStrings } from "../Games/strings";

export interface PlaceholderCardProps {
    name?: string;
    /** Shown instead of the loading spinner */
    error?: string;
    /** Several cards share the name and the user has to choose one */
    toChoose?: boolean;
    onErrorClick?: (e: React.MouseEvent) => void;
    /** Given when the picture failed to load. Clicks outside the button still reach the card. */
    onTryAgain?: () => void;
    className?: string;
}

/** In characters: about two lines on a card of standard size */
const NAME_LENGTH = 60;

/** A long name is cut at a word, but stays whole in the tooltip and for screen readers. */
function CardName({ name = "" }: { name?: string }) {
    const shown = cutAtWord(name, NAME_LENGTH);
    return (
        <div className="font-medium mb-1 line-clamp-3 wrap-break-word" title={name}>
            <span aria-hidden={shown !== name || undefined}>&ldquo;{shown}&rdquo;</span>
            {shown !== name && <span className="sr-only">{name}</span>}
        </div>
    );
}

const actionClass = "no-active-translate mt-2 px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white";

export const PlaceholderCard = memo(function PlaceholderCard({
    name,
    error,
    toChoose,
    onErrorClick,
    onTryAgain,
    className = "",
}: PlaceholderCardProps) {
    const isError = !!error;

    if (!isError && onTryAgain) {
        return (
            <div className={`absolute inset-0 rounded-lg flex flex-col items-center justify-center z-5 bg-black cursor-pointer pointer-events-auto ${className}`}>
                <div className="text-white text-center px-2 text-xs leading-tight max-w-full">
                    <CardName name={name} />
                    <div className="text-gray-400 wrap-break-word">{pictureFailureStrings.onCard}</div>
                </div>
                <button
                    type="button"
                    className={actionClass}
                    onClick={(e) => {
                        e.stopPropagation();
                        onTryAgain();
                    }}
                >
                    {pictureFailureStrings.again}
                </button>
            </div>
        );
    }

    return (
        <div
            className={`absolute inset-0 rounded-lg flex flex-col items-center justify-center z-5 bg-black ${isError ? 'cursor-pointer pointer-events-auto' : 'pointer-events-none'
                } ${className}`}
            onClick={isError ? onErrorClick : undefined}
        >
            {isError ? (
                <>
                    <div className="text-white text-center px-2 text-xs leading-tight max-w-full">
                        <CardName name={name} />
                        <div className="text-gray-400 wrap-break-word" title={error}>{noPictureStrings.lookupError(error)}</div>
                    </div>
                    {toChoose ? (
                        // A button only for keyboard access: the click bubbles to the card
                        <button type="button" className={actionClass}>
                            Click to choose
                        </button>
                    ) : (
                    <div className="mt-2 px-3 py-1 bg-red-600 hover:bg-red-700 text-white text-xs rounded-full transition-colors">
                        Click to replace
                    </div>
                    )}
                </>
            ) : (
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-gray-300 border-t-transparent" />
            )}
        </div>
    );
});

export default PlaceholderCard;
