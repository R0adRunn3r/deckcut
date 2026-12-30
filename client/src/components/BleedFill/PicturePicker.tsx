import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { db } from "@/db";
import { rgb255ToHex } from "@/helpers/bleedFill";
import { focusRing } from "@/components/TwoSided/common/styles";
import { bleedStrings as S } from "./strings";

const MAX_W = 260;

const bleedPixels = (bleedMm: number | undefined, dpi: number | undefined) =>
    bleedMm && dpi ? Math.round((bleedMm / 25.4) * dpi) : 0;

/**
 * The original file when there is one, else the processed image. `crop` is the generated bleed
 * on each side in pixels, cut away so that only the card's own colours can be picked.
 */
async function pictureSource(imageId: string): Promise<{ blob: Blob; crop: number } | null> {
    const image = await db.images.get(imageId);
    if (image?.originalBlob) return { blob: image.originalBlob, crop: 0 };
    if (imageId.startsWith("cardback_")) {
        const cb = await db.cardbacks.get(imageId);
        if (cb?.originalBlob) return { blob: cb.originalBlob, crop: 0 };
    }
    if (image?.displayBlob) return { blob: image.displayBlob, crop: bleedPixels(image.displayBleedWidth, image.displayDpi) };
    if (image?.exportBlob) return { blob: image.exportBlob, crop: bleedPixels(image.exportBleedWidth, image.exportDpi) };
    return null;
}

/** Picks a colour from the card's picture, by pointer or with the arrow keys and Enter. */
export function PicturePicker({ imageId, onPick, onReady }: { imageId: string; onPick: (hex: string) => void; onReady?: () => void }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [size, setSize] = useState<{ w: number; h: number } | null>(null);
    const [failed, setFailed] = useState(false);
    const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
    const [under, setUnder] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        let bitmap: ImageBitmap | null = null;
        void (async () => {
            const source = await pictureSource(imageId).catch(() => null);
            if (!source || cancelled) { if (!cancelled) setFailed(true); return; }
            try {
                bitmap = await createImageBitmap(source.blob);
            } catch {
                if (!cancelled) setFailed(true);
                return;
            }
            if (cancelled) return;
            const crop = source.crop * 2 < Math.min(bitmap.width, bitmap.height) ? source.crop : 0;
            const sw = bitmap.width - 2 * crop;
            const sh = bitmap.height - 2 * crop;
            const w = Math.min(MAX_W, sw);
            const h = Math.round((sh / sw) * w);
            const canvas = canvasRef.current;
            if (!canvas) return;
            canvas.width = w;
            canvas.height = h;
            canvas.getContext("2d", { willReadFrequently: true })?.drawImage(bitmap, crop, crop, sw, sh, 0, 0, w, h);
            setSize({ w, h });
            setSpot({ x: Math.round(w / 2), y: 4 });
        })();
        return () => { cancelled = true; bitmap?.close(); };
    }, [imageId]);

    // Called after the render that gives the canvas its real size
    const readyRef = useRef(onReady);
    useEffect(() => { readyRef.current = onReady; });
    useEffect(() => { if (size) readyRef.current?.(); }, [size]);

    const sample = (x: number, y: number): string | null => {
        const ctx = canvasRef.current?.getContext("2d", { willReadFrequently: true });
        if (!ctx || !size) return null;
        const x0 = Math.max(0, Math.min(size.w - 3, Math.round(x) - 1));
        const y0 = Math.max(0, Math.min(size.h - 3, Math.round(y) - 1));
        const d = ctx.getImageData(x0, y0, 3, 3).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) {
            if (d[i + 3] < 128) continue;
            r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
        }
        return n ? rgb255ToHex([r / n, g / n, b / n]) : null;
    };
    const at = (e: MouseEvent<HTMLCanvasElement>) => {
        const r = e.currentTarget.getBoundingClientRect();
        if (!size) return null;
        return { x: ((e.clientX - r.left) / r.width) * size.w, y: ((e.clientY - r.top) / r.height) * size.h };
    };
    const move = (p: { x: number; y: number }) => {
        if (!size) return;
        const q = { x: Math.max(0, Math.min(size.w - 1, p.x)), y: Math.max(0, Math.min(size.h - 1, p.y)) };
        setSpot(q);
        setUnder(sample(q.x, q.y));
    };
    const pick = (p: { x: number; y: number } | null) => {
        if (!p) return;
        const hex = sample(p.x, p.y);
        if (hex) onPick(hex);
    };
    const onKey = (e: KeyboardEvent<HTMLCanvasElement>) => {
        if (!spot) return;
        const step = e.shiftKey ? 12 : 2;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (d) { e.preventDefault(); move({ x: spot.x + d[0], y: spot.y + d[1] }); }
        else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(spot); }
    };

    if (failed) return <p className="text-xs text-gray-600 dark:text-gray-300">{S.picker.unavailable}</p>;
    return (
        <div className="flex flex-col items-start gap-2">
            <div className="relative">
                <canvas
                    ref={canvasRef}
                    tabIndex={0}
                    role="application"
                    aria-label={S.picker.label}
                    onPointerMove={(e) => { const p = at(e); if (p) move(p); }}
                    onClick={(e) => pick(at(e))}
                    onKeyDown={onKey}
                    onFocus={() => { if (spot) setUnder(sample(spot.x, spot.y)); }}
                    className={`block max-w-full cursor-crosshair rounded-md ring-1 ring-gray-300 dark:ring-gray-600 ${focusRing}`}
                    style={{ width: size ? Math.min(size.w, MAX_W) : MAX_W, height: "auto", minHeight: size ? undefined : 120 }}
                />
                {spot && size && (
                    <span
                        aria-hidden="true"
                        className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.7)]"
                        style={{ left: `${(spot.x / size.w) * 100}%`, top: `${(spot.y / size.h) * 100}%` }}
                    />
                )}
            </div>
            <p className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-200" aria-live="polite">
                {under && <span aria-hidden="true" className="size-4 rounded border border-gray-400" style={{ backgroundColor: under }} />}
                {under ? S.picker.under(under) : ""}
            </p>
        </div>
    );
}
