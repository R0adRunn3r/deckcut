import { isBleedFill, resolveBleedFill, type BleedFill, type BleedFillSettings, type ResolvedBleedFill } from "@/helpers/bleedFill";
import type { BorderColorResult } from "@/helpers/borderColor";
import type { CardBleedFillChange } from "@/helpers/undoableActions";
import type { CardOption } from "@/types";
import { bleedStrings as S, fillTypeStrings } from "./strings";

export type FillChoice = "follow" | BleedFill;

export function fillChoiceOf(card: Pick<CardOption, "bleedFill"> | undefined): FillChoice {
    return isBleedFill(card?.bleedFill) ? card!.bleedFill! : "follow";
}

/** "follow" clears the card's own type but keeps its colour for later. */
export function changeForChoice(choice: FillChoice): CardBleedFillChange {
    return choice === "follow" ? { bleedFill: null } : { bleedFill: choice };
}

export type FillAdvice = "noDominant" | "noBorder";

export interface CardFillView {
    choice: FillChoice;
    resolved: ResolvedBleedFill;
    /** "Now: Extend the edge", beside "Follow the project" */
    followNote: string;
    /** The card ends up with a solid fill, its own or the project's */
    showSolid: boolean;
    /** "#rrggbb"; null while the border is measured or when it has no colour */
    colour: string | null;
    /** Where the colour comes from, as interface text */
    sourceWords: string | null;
    /** The colour to go back to; null unless the card has its own */
    backTo: { label: string; target: "border" | "project" } | null;
    /** The border colour is being measured */
    measuring: boolean;
    advice: FillAdvice | null;
}

/** `border`: the measured border colour; undefined while measuring, null when there is none. */
export function cardFillView(
    card: Pick<CardOption, "bleedFill" | "bleedFillColor"> | undefined,
    project: BleedFillSettings,
    border: BorderColorResult | null | undefined,
): CardFillView {
    const resolved = resolveBleedFill(card, project);
    const projectType = resolveBleedFill(undefined, project).type;
    const choice = fillChoiceOf(card);
    const followNote = S.card.followNow(fillTypeStrings[projectType].name);
    const base = { choice, resolved, followNote, showSolid: false, colour: null, sourceWords: null, backTo: null, measuring: false, advice: null };
    if (resolved.type !== "solid") return base;

    const proposal: "border" | "project" = project.bleedSolidMode === "fixed" ? "project" : "border";
    const backTo = resolved.colorSource === "card"
        ? { label: proposal === "project" ? S.card.backToProject : S.card.backToBorder, target: proposal }
        : null;
    if (resolved.colorSource === "border") {
        if (border === undefined) return { ...base, showSolid: true, measuring: true, sourceWords: S.card.source.border };
        if (border === null) return { ...base, showSolid: true, sourceWords: S.card.source.border, advice: "noBorder" };
        return {
            ...base,
            showSolid: true,
            colour: border.color,
            sourceWords: S.card.source.border,
            advice: border.dominant ? null : "noDominant",
        };
    }
    return {
        ...base,
        showSolid: true,
        colour: resolved.color,
        sourceWords: resolved.colorSource === "card" ? S.card.source.card : S.card.source.project,
        backTo,
    };
}

/** Whether a solid fill would take this card's border colour, so the border has to be measured. */
export function solidComesFromBorder(card: Pick<CardOption, "bleedFillColor"> | undefined, project: BleedFillSettings): boolean {
    return resolveBleedFill({ bleedFill: "solid", bleedFillColor: card?.bleedFillColor }, project).colorSource === "border";
}

/**
 * The colour a solid fill would give this card: its own, else the project's fixed colour,
 * else its measured border. Null while unknown.
 */
export function solidColourIfChosen(
    card: Pick<CardOption, "bleedFillColor"> | undefined,
    project: BleedFillSettings,
    border: BorderColorResult | null | undefined,
): string | null {
    const r = resolveBleedFill({ bleedFill: "solid", bleedFillColor: card?.bleedFillColor }, project);
    return r.colorSource === "border" ? border?.color ?? null : r.color;
}

/** Null when each card takes its own border's colour. */
export function projectSolidPictureColour(s: Pick<BleedFillSettings, "bleedSolidMode" | "bleedSolidColor">): string | null {
    return s.bleedSolidMode === "fixed" ? s.bleedSolidColor : null;
}

export function projectFillControls(s: Pick<BleedFillSettings, "bleedFill" | "bleedSolidMode">, bleedOn: boolean) {
    const solid = s.bleedFill === "solid";
    return {
        typeEnabled: bleedOn,
        showSource: solid,
        showColour: solid && s.bleedSolidMode === "fixed",
    };
}
