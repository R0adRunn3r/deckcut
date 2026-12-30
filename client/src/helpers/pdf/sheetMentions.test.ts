/** The line a publisher asks to have on the paper: on which sheets it is, where, and that it touches no card. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { inventedIdentity } from "@/games/invented/description.testutil";
import { addIdentityForTests } from "@/games/descriptions";
import type { CardOption } from "../../../../shared/types";
import type { WorkerPdfSettings } from "../serializeSettingsForWorker";
import { planExport } from "./exportPdf";
import { applyMatrix, DEFAULT_TWO_SIDED, type ExportMode, type PlannedPage, type PrintPlan, type Rect, type TwoSidedLayout } from "./pageLayout";
import { planExportPages } from "./backPages";
import { labelBox, withSheetMentions } from "./sheetMentions";

const LINE = "Card pictures (c) Lantern Tide";
const settings: WorkerPdfSettings = {
    cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, bleedEdge: true, bleedEdgeWidthMm: 1,
    sourceSettings: { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "global", noBleedTargetAmount: 1 },
    withBleedSourceAmount: 3.175, darkenMode: "none", darkenThreshold: 30, darkenContrast: 2, darkenEdgeWidth: 0.1,
    darkenAmount: 1, darkenBrightness: -50, darkenAutoDetect: true, darkenApplyToScryfall: true, darkenApplyToMpc: false,
    darkenApplyToUploads: false, darkenApplyToCardbacks: false, dpi: 300,
    pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm", columns: 3, rows: 3, cardSpacingMm: 0, cardPositionX: 0, cardPositionY: 0,
    useCustomBackOffset: false, cardBackPositionX: 0, cardBackPositionY: 0, perCardBackOffsets: {},
    guideColor: "#39FF14", guideWidthCssPx: 1, cutLineStyle: "full", perCardGuideStyle: "corners", guidePlacement: "outside",
    cutGuideLengthMm: 6.25, registrationMarks: "none", registrationMarksPortrait: false,
};

const plain = (n: number, more: Partial<CardOption> = {}): CardOption => ({ uuid: `p${n}`, name: `Plain ${n}`, order: n, isUserUpload: false, game: "mtg", imageId: `https://cards.scryfall.io/png/front/a/b/${n}.png`, hasBuiltInBleed: false, ...more });
const lantern = (n: number, more: Partial<CardOption> = {}) => plain(n, { uuid: `l${n}`, game: inventedIdentity.id, imageId: `https://pictures.lantern-tide.example/cards/HB1-00${n}.webp`, ...more });
const back = (front: CardOption, more: Partial<CardOption> = {}): CardOption => ({ ...plain(0), uuid: `b-${front.uuid}`, name: "Back", linkedFrontId: front.uuid, imageId: "cardback_builtin_mtg", ...more });

interface Asked { mode?: ExportMode; twoSided?: Partial<TwoSidedLayout>; over?: Partial<WorkerPdfSettings>; backs?: (front: CardOption) => CardOption }
const planOf = (fronts: CardOption[], { mode = "fronts", twoSided, over, backs = back }: Asked = {}) => planExport({
    mode, settings: { ...settings, ...over }, twoSided: twoSided ? { ...DEFAULT_TWO_SIDED, ...twoSided } : undefined,
    cards: { fronts, backOf: backs, isFlipped: () => false },
});
const words = (plan: PrintPlan) => plan.pages.map((page) => (page.labels ?? []).map((label) => label.text));

/** Everything that is printed of the cards of a page, bleed included, as upright boxes, worked out here on its own */
const printed = (page: PlannedPage): Rect[] => page.slots.filter((slot) => !slot.blank).map(({ imageBox: b, transform }) => {
    const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => applyMatrix(transform, b.x + i * b.w, b.y + j * b.h));
    const [x, y] = [Math.min(...corners.map((c) => c.x)), Math.min(...corners.map((c) => c.y))];
    return { x, y, w: Math.max(...corners.map((c) => c.x)) - x, h: Math.max(...corners.map((c) => c.y)) - y };
});
const apart = (a: Rect, b: Rect) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));

describe("the line in the margin of a sheet", () => {
    let remove: () => void;
    beforeEach(() => { remove = addIdentityForTests(inventedIdentity); });
    afterEach(() => remove());

    it("is on the sheets that hold a card of the game, once, among whatever other cards, and on no other", () => {
        const plan = planOf([...Array.from({ length: 9 }, (_, i) => plain(i)), ...Array.from({ length: 8 }, (_, i) => plain(10 + i)), lantern(1), lantern(2), lantern(3)]);
        expect(words(plan)).toEqual([[], [LINE], [LINE]]);
        expect(plan.documents![0].pages).toEqual(plan.pages);
        expect(plan.mentionsLeftOut).toBeUndefined();
    });

    it("is asked for by the card's game, or by whose picture it is; never by an empty place", () => {
        expect(words(planOf([lantern(1, { imageId: "a".repeat(64), isUserUpload: true })]))).toEqual([[LINE]]);
        expect(words(planOf([lantern(1, { game: undefined })]))).toEqual([[LINE]]);
        expect(words(planOf([plain(1, { imageId: "https://pictures.lantern-tide.example/cards/HB1-001.webp" })]))).toEqual([[LINE]]);
        expect(words(planOf([plain(1), plain(2)], { mode: "backs", backs: (front) => back(front, { game: inventedIdentity.id }) }))).toEqual([[]]);
    });

    it("is small and grey, in the widest margin, clear of every card's bleed", () => {
        for (const over of [
            {}, { bleedEdgeWidthMm: 3 }, { cardSpacingMm: 4 }, { cardPositionX: 5, cardPositionY: 3 }, { pageWidth: 297, pageHeight: 210, columns: 4, rows: 2 }, { pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in" as const },
            { registrationMarks: "4" as const }, { cardWidthMm: 59, cardHeightMm: 86 }, { columns: 1, rows: 1 }, { columns: 2, rows: 3 },
        ] as Partial<WorkerPdfSettings>[]) {
            const plan = planOf(Array.from({ length: 3 }, (_, i) => lantern(i)), { over });
            const [page] = plan.pages;
            expect(page.labels, JSON.stringify(over)).toHaveLength(1);
            const [label] = page.labels!;
            expect(label).toMatchObject({ text: LINE, sizePt: 6 });
            expect(label.gray).toBeGreaterThan(0.3);
            const box = labelBox(label);
            expect(Math.min(box.x, box.y, page.widthMm - box.x - box.w, page.heightMm - box.y - box.h), JSON.stringify(over)).toBeGreaterThan(0);
            for (const other of [...printed(page), ...page.registrationMarks]) expect(apart(box, other), JSON.stringify(over)).toBeGreaterThanOrEqual(0);
        }
    });

    it("is beside a card, not on the cut line between two, whatever the rows and columns", () => {
        for (const over of [
            { columns: 2, rows: 2 }, { columns: 4, rows: 2, pageWidth: 297, pageHeight: 210 }, { columns: 3, rows: 2 }, { columns: 3, rows: 2, cutLineStyle: "edges" },
            { columns: 2, rows: 2, guidePlacement: "inside", cardSpacingMm: 3 }, { columns: 4, rows: 4, cardWidthMm: 41, cardHeightMm: 63 },
        ] as Partial<WorkerPdfSettings>[]) {
            const [page] = planOf([lantern(1), lantern(2), lantern(3)], { over }).pages;
            expect(page.cutLines.length).toBeGreaterThan(0);
            const box = labelBox(page.labels![0]);
            for (const other of [...printed(page), ...page.cutLines]) expect(apart(box, other), JSON.stringify(over)).toBeGreaterThan(0);
        }
        // With no cut lines it stays in the middle
        const [plainPage] = planOf([lantern(1)], { over: { columns: 2, rows: 2, cutLineStyle: "none" } }).pages;
        const box = labelBox(plainPage.labels![0]);
        expect(Math.min(Math.abs(box.x + box.w / 2 - 105), Math.abs(box.y + box.h / 2 - 148.5))).toBeLessThan(0.5);
    });

    it("moves to another margin when a card is moved into the widest one, and says so when none has room", () => {
        // Three cards in a row on a tight page: only the bottom margin is free
        const tight = { pageWidth: 191, pageHeight: 100, columns: 3, rows: 1, bleedEdge: false, cardPositionY: -5 };
        const [page] = planOf([lantern(1)], { over: tight }).pages;
        const box = labelBox(page.labels![0]);
        for (const other of printed(page)) expect(apart(box, other)).toBeGreaterThanOrEqual(0);

        const full = planOf([lantern(1), lantern(2)], { over: { pageWidth: 63, pageHeight: 88, columns: 1, rows: 1, bleedEdge: false } });
        expect(words(full)).toEqual([[], []]);
        expect(full.mentionsLeftOut).toEqual([LINE]);
        // The text itself does not fit a page this narrow, whatever the margin
        expect(planOf([lantern(1)], { over: { pageWidth: 26, pageHeight: 26, cardWidthMm: 16, cardHeightMm: 16, columns: 1, rows: 1, bleedEdge: false } }).mentionsLeftOut).toEqual([LINE]);
    });

    it("on two-sided sheets it is on the front page only, also when only a back asks for it", () => {
        const onBack = (front: CardOption) => (front.uuid === "p10" ? back(front, { imageId: "https://pictures.lantern-tide.example/cards/HB1-020_back.webp" }) : back(front));
        const fronts = [...Array.from({ length: 9 }, (_, i) => plain(i)), plain(10)];
        expect(words(planOf(fronts, { mode: "duplex", twoSided: { mode: "automatic" }, backs: onBack }))).toEqual([[], [], [LINE], []]);
        const short = planOf([lantern(1)], { mode: "duplex", twoSided: { mode: "automatic", flip: "short" } });
        expect(words(short)).toEqual([[LINE], []]);
    });

    it("follows the sheet's number, in one line, where a sheet has one", () => {
        const manual = planOf([...Array.from({ length: 9 }, (_, i) => plain(i)), lantern(1)], { mode: "duplex", twoSided: { mode: "manual", backOrder: "reverse" } });
        expect(words(manual)).toEqual([["Sheet 1 of 2, front"], [`Sheet 2 of 2, front, ${LINE}`], ["Sheet 2 of 2, back"], ["Sheet 1 of 2, back"]]);
        // The files hold the same pages
        expect(manual.documents!.flatMap((document) => document.pages)).toEqual(manual.pages);
        const [, page] = manual.pages;
        const box = labelBox(page.labels![0]);
        expect(box.w > box.h ? box.x + box.w / 2 : box.y + box.h / 2).toBeCloseTo(box.w > box.h ? page.widthMm / 2 : page.heightMm / 2, 0);
        for (const other of printed(page)) expect(apart(box, other)).toBeGreaterThanOrEqual(0);
    });

    it("is not on the backs printed by themselves, and nothing is said of it there", () => {
        const plan = planOf([lantern(1)], { mode: "backs" });
        expect(words(plan)).toEqual([[]]);
        expect(plan.mentionsLeftOut).toBeUndefined();
    });

    it("a plan that asks for none is the very same plan", () => {
        const plan = planExportPages("fronts", { fronts: [plain(1)], backOf: () => undefined, isFlipped: () => false }, planOf([plain(1)]).settings, null);
        expect(withSheetMentions(plan)).toBe(plan);
        remove();
        const lanterns = planExportPages("fronts", { fronts: [lantern(1)], backOf: () => undefined, isFlipped: () => false }, planOf([plain(1)]).settings, null);
        expect(withSheetMentions(lanterns)).toBe(lanterns);
    });
});
