/**
 * The sheet with its front cards in grey and, in coral, where the back is printed. A, B and C mark the
 * reading places. Small figures exaggerate the shift; the result figure is at real size with a `lens`.
 */
import { useId } from "react";
import { ZERO_MODEL, checkSheetGrid, landing, testSheetSites, type PageSize, type PrinterModel } from "@/helpers/duplex/model";
import type { Site } from "@/helpers/duplex/types";
import { mm } from "./format";
import { planLens, type Pt } from "./lens";
import { S } from "./strings";

interface Props {
    page: PageSize;
    model: PrinterModel | null;
    /** How many times larger the shift is drawn (format.exaggerationFor); 1: real size */
    exaggerate?: number;
    /** Width of the drawn sheet in CSS pixels */
    width: number;
    margin?: number;
    badges?: { current?: Site | null; done?: Site[]; marked?: Site[] } | null;
    small?: boolean;
    /** Adds an inset enlarging the corner with the largest gap; `inch` adds inches to its label */
    lens?: { inch: boolean } | null;
    label?: string;
    className?: string;
}

const CORAL = "#f2542d";
const INK = "#374151";

/** Rounded to 0.05 mm. */
function gapText(gapMm: number, inch: boolean): string {
    return S.lensGap(mm(Math.round(gapMm * 20) / 20, inch));
}

export function LandingMap({ page, model, exaggerate = 1, width, margin = 0, badges, small = false, lens = null, label, className }: Props) {
    const W = page.widthMm;
    const H = page.heightMm;
    const k = width / W;
    const m = model ?? ZERO_MODEL;
    const grid = checkSheetGrid(page);
    const clipId = `lens-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
    // The check sheet's grid of 63 x 88 mm frames (3 x 3 on portrait A4 and Letter)
    const cards = grid?.cards ?? [];
    const gx = grid?.gx ?? W * 0.1;
    const gy = grid?.gy ?? H * 0.1;
    const gw = grid ? grid.cols * 63 : W * 0.8;
    const gh = grid ? grid.rows * 88 : H * 0.8;
    const P = (x: number, y: number) => {
        const p = landing(m, page, x, y, exaggerate);
        return `${(p.x * k).toFixed(1)},${(p.y * k).toFixed(1)}`;
    };
    const block = [P(gx, gy), P(gx + gw, gy), P(gx + gw, gy + gh), P(gx, gy + gh)].join(" ");
    const inner: string[] = [];
    if (grid) {
        for (let c = 1; c < grid.cols; c++) inner.push(`${P(gx + c * 63, gy)} ${P(gx + c * 63, gy + gh)}`);
        for (let r = 1; r < grid.rows; r++) inner.push(`${P(gx, gy + r * 88)} ${P(gx + gw, gy + r * 88)}`);
    }
    const R = small ? 8 : 10;
    const sites = badges ? testSheetSites(page) : [];

    let lensArt = null;
    if (lens && model) {
        const probe = planLens(m, page, width, 0);
        const text = probe.aligned ? S.lensAligned : gapText(probe.corner.gapMm, lens.inch);
        const plan = planLens(m, page, width, text.length);
        lensArt = <Lens plan={plan} model={m} text={text} clipId={clipId} />;
    }

    return (
        <svg
            viewBox={`${-margin} ${-margin} ${W * k + 2 * margin} ${H * k + 2 * margin}`}
            width={W * k + 2 * margin}
            height={H * k + 2 * margin}
            className={className}
            style={{ maxWidth: "100%", height: "auto", display: "block", overflow: "visible" }}
            role={label ? "img" : undefined}
            aria-label={label}
            aria-hidden={label ? undefined : true}
            focusable="false"
        >
            <rect x={0.5} y={0.5} width={W * k - 1} height={H * k - 1} rx={3} fill="#fff" stroke="#d1d5db" />
            {cards.map((c, i) => (
                <rect key={i} x={c.x * k} y={c.y * k} width={c.w * k} height={c.h * k} rx={2.5 * k} fill="none" stroke="#9ca3af" strokeWidth={1} />
            ))}
            <polygon points={block} fill={CORAL} fillOpacity={0.09} stroke={CORAL} strokeWidth={lens ? 1.25 : 1.75} strokeLinejoin="round" />
            {inner.map((pts, i) => (
                <polyline key={i} points={pts} fill="none" stroke={CORAL} strokeOpacity={0.55} strokeWidth={1} strokeDasharray="3 3" />
            ))}
            {sites.map((s) => {
                const done = badges?.done?.includes(s.site) ?? false;
                const cur = badges?.current === s.site;
                const marked = badges?.marked?.includes(s.site) ?? false;
                const bx = s.badge.x * k;
                const by = s.badge.y * k;
                const filled = done && !cur;
                return (
                    <g key={s.site}>
                        <circle
                            cx={bx}
                            cy={by}
                            r={R}
                            fill={filled ? INK : "#fff"}
                            stroke={cur ? CORAL : marked ? "#c27803" : done ? INK : "#9ca3af"}
                            strokeWidth={cur || marked ? 2.5 : 1.5}
                        />
                        <text
                            x={bx}
                            y={by + (small ? 3.5 : 4)}
                            textAnchor="middle"
                            fontSize={small ? 10 : 12}
                            fontWeight={700}
                            fontFamily="ui-sans-serif, system-ui, sans-serif"
                            fill={filled ? "#fff" : "#111827"}
                        >
                            {s.site}
                        </text>
                    </g>
                );
            })}
            {lensArt}
        </svg>
    );
}

/** The front and back corners with their real shift and turn, enlarged `plan.zoom` times, and the distance between them. */
function Lens({ plan, model, text, clipId }: { plan: ReturnType<typeof planLens>; model: PrinterModel; text: string; clipId: string }) {
    const { corner, k, zoom, center: C, radius: Rl, label } = plan;
    const s = k * zoom;
    // Centred between the two corners, offset into the card so that the card fills most of the lens
    const [d0, d1] = corner.inward;
    const into = (0.32 * Rl) / s;
    const focus = {
        x: (corner.front.x + corner.back.x) / 2 + (d0.x + d1.x) * into,
        y: (corner.front.y + corner.back.y) / 2 + (d0.y + d1.y) * into,
    };
    const L = (p: Pt): Pt => ({ x: C.x + (p.x - focus.x) * s, y: C.y + (p.y - focus.y) * s });
    const reach = (2.2 * Rl) / s;
    // A front edge vector transformed by the printer's turn and scale
    const carry = (e: Pt): Pt => ({ x: e.x + model.ex * e.x - model.th * e.y, y: e.y + model.th * e.x + model.ey * e.y });
    const quad = (o: Pt, a: Pt, b: Pt) => {
        const p0 = L(o);
        const p1 = L({ x: o.x + a.x * reach, y: o.y + a.y * reach });
        const p2 = L({ x: o.x + (a.x + b.x) * reach, y: o.y + (a.y + b.y) * reach });
        const p3 = L({ x: o.x + b.x * reach, y: o.y + b.y * reach });
        return { pts: [p0, p1, p2, p3].map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "), p0, p1, p3 };
    };
    const [i0, i1] = corner.inward;
    const front = quad(corner.front, i0, i1);
    const back = quad(corner.back, carry(i0), carry(i1));
    const f = L(corner.front);
    const b = L(corner.back);
    const gapPx = Math.hypot(b.x - f.x, b.y - f.y);
    const u = gapPx > 0 ? { x: (b.x - f.x) / gapPx, y: (b.y - f.y) / gapPx } : { x: 1, y: 0 };
    const n = { x: -u.y * 3.5, y: u.x * 3.5 };
    // The dimension mark runs beside the gap, on the side away from the card
    const out = { x: -(d0.x + d1.x), y: -(d0.y + d1.y) };
    let side = { x: -u.y, y: u.x };
    if (side.x * out.x + side.y * out.y < 0) side = { x: -side.x, y: -side.y };
    const off = 9;
    const f2 = { x: f.x + side.x * off, y: f.y + side.y * off };
    const b2 = { x: b.x + side.x * off, y: b.y + side.y * off };
    // Ring on the sheet's corner, and the line from it to the lens
    const fr = { x: corner.front.x * k, y: corner.front.y * k };
    const toLens = { x: C.x - fr.x, y: C.y - fr.y };
    const dist = Math.hypot(toLens.x, toLens.y) || 1;
    const a = { x: fr.x + (toLens.x / dist) * 6, y: fr.y + (toLens.y / dist) * 6 };
    const z = { x: C.x - (toLens.x / dist) * Rl, y: C.y - (toLens.y / dist) * Rl };
    return (
        <g>
            <defs>
                <clipPath id={clipId}>
                    <circle cx={C.x} cy={C.y} r={Rl} />
                </clipPath>
            </defs>
            <line x1={a.x} y1={a.y} x2={z.x} y2={z.y} stroke="#6b7280" strokeWidth={1} />
            <circle cx={fr.x} cy={fr.y} r={6} fill="none" stroke={INK} strokeWidth={1.25} />
            <circle cx={C.x} cy={C.y} r={Rl + 3} fill="#000" fillOpacity={0.06} />
            <g clipPath={`url(#${clipId})`}>
                <circle cx={C.x} cy={C.y} r={Rl} fill="#fff" />
                <polygon points={front.pts} fill="#f3f4f6" />
                <polyline points={`${front.p1.x},${front.p1.y} ${front.p0.x},${front.p0.y} ${front.p3.x},${front.p3.y}`} fill="none" stroke="#6b7280" strokeWidth={1.75} />
                <polygon points={back.pts} fill={CORAL} fillOpacity={0.1} />
                <polyline points={`${back.p1.x},${back.p1.y} ${back.p0.x},${back.p0.y} ${back.p3.x},${back.p3.y}`} fill="none" stroke={CORAL} strokeWidth={2} strokeDasharray="5 3" />
                {gapPx >= 4 && (
                    <g strokeLinecap="round">
                        <line x1={f.x} y1={f.y} x2={f2.x + side.x * 3} y2={f2.y + side.y * 3} stroke="#9ca3af" strokeWidth={1} />
                        <line x1={b.x} y1={b.y} x2={b2.x + side.x * 3} y2={b2.y + side.y * 3} stroke="#9ca3af" strokeWidth={1} />
                        <g stroke={INK} strokeWidth={1.25}>
                            <line x1={f2.x} y1={f2.y} x2={b2.x} y2={b2.y} />
                            <line x1={f2.x - n.x} y1={f2.y - n.y} x2={f2.x + n.x} y2={f2.y + n.y} />
                            <line x1={b2.x - n.x} y1={b2.y - n.y} x2={b2.x + n.x} y2={b2.y + n.y} />
                        </g>
                    </g>
                )}
            </g>
            <circle cx={C.x} cy={C.y} r={Rl} fill="none" stroke="#9ca3af" strokeWidth={1.5} />
            <rect x={label.x} y={label.y} width={label.w} height={label.h} rx={label.h / 2} fill="#fff" stroke="#d1d5db" />
            <text
                x={label.x + label.w / 2}
                y={label.y + label.h / 2 + 4}
                textAnchor="middle"
                fontSize={11}
                fontWeight={600}
                fontFamily="ui-sans-serif, system-ui, sans-serif"
                fill="#111827"
            >
                {text}
            </text>
        </g>
    );
}
