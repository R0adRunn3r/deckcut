/** Preview of a printed sheet, rendered from the same draw list as the PDF so that the two cannot differ. */
import { useMemo } from "react";
import { sheetPageToSvg, type SheetPage } from "@/helpers/duplex/drawList";
import { FOCUS, INSET, T2, cx } from "./classes";
import { S } from "./strings";

export function SheetSvg({ page, className, title }: { page: SheetPage; className?: string; title?: string }) {
    const markup = useMemo(() => sheetPageToSvg(page, { title }), [page, title]);
    return (
        <div
            className={cx("bg-white [&>svg]:block [&>svg]:h-auto [&>svg]:w-full", className)}
            // Safe: sheetPageToSvg builds the markup from numbers and escaped text
            dangerouslySetInnerHTML={{ __html: markup }}
        />
    );
}

export function SheetPair({
    pages, caption, onZoom, labels = [S.w3Front, S.w3Back], className,
}: {
    pages: [SheetPage, SheetPage];
    caption?: string;
    onZoom?: (index: 0 | 1) => void;
    labels?: [string, string];
    className?: string;
}) {
    return (
        <div className={cx("rounded-xl p-3.5", INSET, className)}>
            {caption && <div className={cx("mb-2 text-xs font-semibold", T2)}>{caption}</div>}
            <div className="flex justify-center gap-3.5">
                {pages.map((page, i) => (
                    <figure key={i} className="m-0 text-center">
                        <button
                            type="button"
                            onClick={() => onZoom?.(i as 0 | 1)}
                            aria-label={S.zoomOpen(labels[i])}
                            className={cx("block w-[118px] cursor-zoom-in overflow-hidden rounded-[3px] shadow-[0_0_0_1px_rgb(209,213,219),0_2px_6px_rgba(0,0,0,.08)] dark:shadow-[0_0_0_1px_rgb(75,85,99),0_2px_6px_rgba(0,0,0,.3)]", FOCUS)}
                        >
                            <SheetSvg page={page} />
                        </button>
                        <figcaption className={cx("mt-1.5 text-xs", T2)}>{labels[i]}</figcaption>
                    </figure>
                ))}
            </div>
        </div>
    );
}
