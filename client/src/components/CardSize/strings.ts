// General text never names a game or a picture service.
import type { CardSizeUnit } from "@/helpers/cardSize";

const pictures = (n: number) => (n === 1 ? "1 picture is" : `${n} pictures are`);
const withBleed = (bleed: boolean) => (bleed ? " with this bleed" : "");

export const cardSizeStrings = {
    game: "Game",
    label: "Card size",
    usualTag: "Usual for this game",
    custom: "Custom",
    width: "Width",
    height: "Height",
    cornerRadius: "Corner radius",
    unit: "Unit",
    /** For screen readers only, after a field's name */
    inUnit: (unit: CardSizeUnit) => ` (${unit})`,
    notUsual: (usual: string) => `This game's cards are usually ${usual}. `,
    backToUsual: (usual: string) => `Use ${usual}`,
    otherShape: (n: number) => `${pictures(n)} not this shape. `,
    otherShapeLink: (n: number) => (n === 1 ? "Choose how it fits" : "Choose how they fit"),
    /** Used in limits and errors when the page has a custom size */
    thisPage: "this page",
    limits: (min: string, w: string, h: string, unit: CardSizeUnit, page: string, bleed: boolean) =>
        `From ${min} up to ${w} × ${h} ${unit} on ${page}${withBleed(bleed)}.`,
    errors: {
        notANumber: (unit: CardSizeUnit) => (unit === "in" ? "Enter a number, like 2.5 or 3.5." : "Enter a number, like 63 or 63.5."),
        tooSmall: (min: string) => `At least ${min}.`,
        /** For a size typed or chosen in the menu */
        tooWide: (page: string, max: string, bleed: boolean) =>
            `Too wide for ${page}: at most ${max}${withBleed(bleed)}. The cards keep their last size until this is fixed.`,
        tooTall: (page: string, max: string, bleed: boolean) =>
            `Too tall for ${page}: at most ${max}${withBleed(bleed)}. The cards keep their last size until this is fixed.`,
        /** For the size in use, after the page, its orientation or the bleed changed */
        inUseTooWide: (page: string, max: string, bleed: boolean) =>
            `Too wide for ${page}: at most ${max}${withBleed(bleed)}. These cards do not fit on the page: choose a smaller size or a larger page.`,
        inUseTooTall: (page: string, max: string, bleed: boolean) =>
            `Too tall for ${page}: at most ${max}${withBleed(bleed)}. These cards do not fit on the page: choose a smaller size or a larger page.`,
        corners: (max: string) => `Corners can be at most ${max}, half the shorter side.`,
    },
};

export const pictureFitStrings = {
    heading: "Pictures of another shape",
    count: (n: number, size: string) =>
        n === 1 ? `1 picture has a different shape from this card (${size}).` : `${n} pictures have a different shape from this card (${size}).`,
    fill: "Fill the card",
    fillDetail: "Trims the edges that do not fit.",
    whole: "Show the whole picture",
    wholeDetail: (bleedType: string) => `Fills the gap the way the bleed does: ${bleedType}.`,
    wholeNoBleed: "Leaves the gap blank. Turn bleed on to fill it.",
};

export const gridNoteStrings = {
    adjusted: (columns: number, rows: number) => `Set to ${columns} × ${rows}, the most that fit at this size.`,
};
