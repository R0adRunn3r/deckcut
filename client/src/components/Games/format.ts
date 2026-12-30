import type { GameIdentity, PictureSourceInfo } from "@/games/types";
import { reachOf, type SiteReach } from "@/games/shared/reach";
import type { GameChangeNotice } from "@/store/gameChangeNotice";
import { cardSizePreset, type CardSizeUnit } from "@/helpers/cardSize";
import { limitText, pageName, sizeText, sizeUnit } from "@/components/CardSize/format";
import { gameChangeStrings } from "./strings";

export type GameEntry = Pick<GameIdentity, "id" | "name" | "kind" | "usualCardSize"> & {
    sources?: readonly Pick<PictureSourceInfo, "needsServer" | "relay">[];
};

/** With at least this many games the list has a find field. */
export const FIND_FIELD_FROM = 13;

/** Lower case, without accents. */
export function comparable(text: string): string {
    return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Whether any word of the name starts with the typed text ("lor" finds "Disney Lorcana"). */
export function matchesWordStart(name: string, typed: string): boolean {
    const wanted = comparable(typed).trim();
    if (!wanted) return true;
    const text = comparable(name);
    for (let i = 0; i < text.length; i++) {
        const startsWord = i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]);
        if (startsWord && text.startsWith(wanted, i)) return true;
    }
    return false;
}

/** The game's usual size as text; null when it is the standard one or there is none. */
export function usualSizeNote(game: GameEntry): string | null {
    if (!game.usualCardSize || game.usualCardSize === "standard") return null;
    const preset = cardSizePreset(game.usualCardSize);
    return preset ? sizeText(preset, preset.definedIn) : null;
}

/** Whether at least one of the game's sources works on this site; true for a game with no sources. */
export function picturesLoadOn(site: SiteReach, game: Pick<GameEntry, "sources">): boolean {
    const sources = game.sources ?? [];
    return sources.length === 0 || sources.some((source) => reachOf(source, site) === "ok");
}

/** The host without "www." */
export function siteName(site: string): string {
    try {
        return new URL(site).hostname.replace(/^www\./, "");
    } catch {
        return site;
    }
}

/** Uses no-break spaces, so a size never wraps in running text. */
export function unbrokenSize(size: string): string {
    return size.replace(/ /g, "\u00a0");
}

export function noticeText(
    notice: GameChangeNotice,
    cardCount: number,
    settings: { cardSizeUnit: CardSizeUnit; pageSizePreset: string; bleedMm: number },
): string {
    if (notice.kind === "size-changed") {
        return gameChangeStrings.sizeChanged(cardCount, unbrokenSize(sizeText(notice.size, sizeUnit(notice.size, settings.cardSizeUnit))));
    }
    const wanted = cardSizePreset(notice.wanted)!;
    const unit = wanted.definedIn;
    const page = pageName(settings.pageSizePreset);
    const bleed = settings.bleedMm > 0;
    const max = unbrokenSize(`${limitText("maxMm" in notice.problem ? notice.problem.maxMm : 0, unit)} ${unit}`);
    const problem = notice.problem.reason === "too-wide"
        ? gameChangeStrings.tooWide(page, max, bleed)
        : notice.problem.reason === "too-tall"
            ? gameChangeStrings.tooTall(page, max, bleed)
            : gameChangeStrings.tooLarge(page, bleed);
    return gameChangeStrings.doesNotFit(
        unbrokenSize(sizeText(wanted, unit)), problem, unbrokenSize(sizeText(notice.size, sizeUnit(notice.size, settings.cardSizeUnit))),
    );
}
