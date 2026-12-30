import { useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { AlertTriangle } from "lucide-react";
import { linkButton } from "@/components/TwoSided/common/styles";
import { db } from "@/db";
import { usePictureFailures } from "@/store/pictureFailures";
import { useProjectStore } from "@/store/projectStore";
import { pictureFailureStrings as S } from "./strings";

/**
 * How many cards have a picture that could not be loaded; front and back count as one card.
 * Always mounted, and keeps its space once shown, for the same reasons as the line in GameNotices.tsx.
 */
export function PictureFailures() {
    const failed = usePictureFailures((state) => state.failed);
    const tryAgain = usePictureFailures((state) => state.tryAgain);
    const project = useProjectStore((state) => state.currentProjectId);
    const line = useRef<HTMLDivElement>(null);
    const count = useLiveQuery(async () => {
        if (!project || failed.size === 0) return 0;
        const cards = await db.cards.where("projectId").equals(project).toArray();
        return new Set(cards.flatMap(({ uuid, linkedFrontId, imageId }) => (imageId && failed.has(imageId) ? [linkedFrontId ?? uuid] : []))).size;
    }, [project, failed], 0);
    const [seen, setSeen] = useState(false);
    if (count > 0 && !seen) setSeen(true);

    return (
        <div ref={line} role="status" tabIndex={-1} className={seen ? "flex min-h-5 items-start gap-2 text-sm text-gray-600 focus:outline-none dark:text-gray-300" : "sr-only"}>
            {count > 0 && (
                <>
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-yellow-600 dark:text-yellow-300" aria-hidden="true" />
                    <span className="min-w-0">
                        {S.count(count)}{" "}
                        <button
                            type="button"
                            className={`${linkButton} pointer-coarse:-my-3 pointer-coarse:py-3`}
                            onClick={() => {
                                // The button disappears while the pictures load, so the line takes the focus
                                line.current?.focus();
                                tryAgain();
                            }}
                        >
                            {S.again}
                        </button>
                    </span>
                </>
            )}
        </div>
    );
}
