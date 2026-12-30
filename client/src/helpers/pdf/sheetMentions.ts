/**
 * Adds the line a publisher requires on paper (Notices.sheet of a game) to the margin of each
 * sheet with one of its cards, once, on the front side. It never covers a card or a registration
 * mark; where no margin has room it is left out and reported in the plan.
 */
import type { CardOption } from "../../../../shared/types";
import { gameIdentities, ownerOfPicture } from "@/games/descriptions";
import { PT_TO_MM, textWidthMm } from "../duplex/drawList";
import { marginLabel, marginsOf, type MarginSide } from "./backPages";
import { applyMatrix, type PageLabel, type PlannedPage, type PlannedSlot, type PrintPlan, type Rect } from "./pageLayout";

/** Helvetica, in ems */
const ASCENT = 0.74;
const DESCENT = 0.22;

function mentionsByGame(): Map<string, string> {
    return new Map(gameIdentities().flatMap(({ id, notices }) => ("none" in notices || !notices.sheet ? [] : [[id, notices.sheet] as const])));
}

/** The line of the card's own game, else of the game its picture belongs to. */
function mentionOf(card: CardOption, mentions: ReadonlyMap<string, string>): string | undefined {
    return mentions.get(card.game ?? "") ?? mentions.get(ownerOfPicture(card.imageId)?.game ?? "");
}

function around(points: readonly { x: number; y: number }[]): Rect {
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Bounding box of a printed card, bleed and transform included. */
function printedBox({ imageBox: b, transform }: PlannedSlot): Rect {
    return around([[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].map(([x, y]) => applyMatrix(transform, x, y)));
}

export function labelBox({ x, y, text, sizePt, rotateDeg }: PageLabel): Rect {
    const em = sizePt * PT_TO_MM;
    const width = textWidthMm(text, sizePt);
    if (rotateDeg === -90) return { x: x - ASCENT * em, y: y - width, w: (ASCENT + DESCENT) * em, h: width };
    if (rotateDeg === 90) return { x: x - DESCENT * em, y, w: (ASCENT + DESCENT) * em, h: width };
    return { x, y: y - ASCENT * em, w: width, h: (ASCENT + DESCENT) * em };
}

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Whether a label is on the page and clear of cards, registration marks, other labels and `more`. */
function hasRoom(page: PlannedPage, label: PageLabel, others: readonly PageLabel[], more: readonly Rect[] = []): boolean {
    const box = labelBox(label);
    if (box.x < 0 || box.y < 0 || box.x + box.w > page.widthMm || box.y + box.h > page.heightMm) return false;
    const taken = [...page.slots.filter((slot) => !slot.blank).map(printedBox), ...page.registrationMarks, ...others.map(labelBox), ...more];
    return !taken.some((other) => overlap(box, other));
}

/** Candidate positions: the middle of the margin, then level with the middle of each card, nearest first, since cut lines run between cards. */
function alongMargin(page: PlannedPage, label: PageLabel): PageLabel[] {
    const runsDown = label.rotateDeg !== 0;
    const middle = (runsDown ? page.heightMm : page.widthMm) / 2;
    const cards = [...new Set(page.slots.map(({ trim }) => (runsDown ? trim.y + trim.h / 2 : trim.x + trim.w / 2)))];
    cards.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    return [middle, ...cards].map((at) => (runsDown ? { ...label, y: label.y + at - middle } : { ...label, x: label.x + at - middle }));
}

/** The page's labels with `words` added: after the sheet label if there is one, else in the widest margin with room. Null when nothing fits. */
function labelsWith(page: PlannedPage, words: string): PageLabel[] | null {
    const labels = page.labels ?? [];
    const [sheet, ...others] = labels;
    if (sheet) {
        const both = marginLabel(page, `${sheet.text}, ${words}`, sheet.sizePt);
        if (hasRoom(page, both, others)) return [both, ...others];
    }
    const margins = marginsOf(page);
    const sides = (Object.keys(margins) as MarginSide[]).sort((a, b) => margins[b] - margins[a]);
    const places = sides.flatMap((side) => alongMargin(page, marginLabel(page, words, undefined, side)));
    // Across a cut line only as a last resort
    const alone = places.find((label) => hasRoom(page, label, labels, page.cutLines)) ?? places.find((label) => hasRoom(page, label, labels));
    return alone ? [...labels, alone] : null;
}

export function withSheetMentions(plan: PrintPlan): PrintPlan {
    const mentions = mentionsByGame();
    if (mentions.size === 0) return plan;

    /** Back page by sheet number, for a two-sided plan */
    const reverse = new Map(plan.pages.flatMap((page) => (page.side === "back" && page.sheet !== undefined ? [[page.sheet, page] as const] : [])));
    const leftOut = new Set<string>();
    const labelled = new Map<PlannedPage, PlannedPage>();
    for (const page of plan.pages) {
        if (page.side !== "front") continue;
        const slots = [...page.slots, ...(page.sheet === undefined ? [] : reverse.get(page.sheet)?.slots ?? [])];
        const asked = [...new Set(slots.flatMap(({ blank, card }) => (blank ? [] : mentionOf(card, mentions) ?? [])))];
        if (asked.length === 0) continue;
        const labels = labelsWith(page, asked.join(", "));
        if (labels) labelled.set(page, { ...page, labels });
        else asked.forEach((words) => leftOut.add(words));
    }
    if (labelled.size === 0 && leftOut.size === 0) return plan;

    const now = (page: PlannedPage) => labelled.get(page) ?? page;
    return {
        ...plan,
        pages: plan.pages.map(now),
        ...(plan.documents ? { documents: plan.documents.map((document) => ({ ...document, pages: document.pages.map(now) })) } : {}),
        ...(leftOut.size > 0 ? { mentionsLeftOut: [...leftOut] } : {}),
    };
}
