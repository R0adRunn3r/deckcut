import type { CardOption } from "../../../shared/types";
import { gameModule } from "@/games/registry";
import { gameOfCard, gamesInProject, projectGameOf } from "@/games/legacy";
import { languageTail } from "@/games/shared/listLine";
import type { GameId, ListFormat } from "@/games/types";
import { extractMpcIdentifierFromImageId } from "./mpcAutofillApi";

type DecklistEntry = {
  name: string;
  set?: string;
  number?: string;
  isUpload: boolean;
  count: number;
  mpcIdentifier?: string;
  isToken?: boolean;
  /** Only for a printing of a game that has cards in several languages */
  lang?: string;
  /** Only for a game with its own list format */
  own?: { card: CardOption; write: NonNullable<ListFormat["write"]> };
};

/**
 * Must be awaited before writing a list: games with their own list format reload their catalogue from this device
 * (Catalogue.recall). Undefined when there is nothing to wait for.
 */
export function listsReady(cards: readonly CardOption[], projectGame?: GameId): Promise<void> | undefined {
  const waits = gamesInProject(projectGameOf({ activeTcg: projectGame }), cards)
    .map(gameModule)
    .flatMap(({ list, catalogue }) => (list?.write && catalogue?.recall ? [catalogue.recall()] : []));
  // A failed recall is harmless: the lines are only more verbose than needed
  return waits.length > 0 ? Promise.allSettled(waits).then(() => undefined) : undefined;
}

/** Tells apart printings with the same set and number, in games with their own list format. */
const versionOf = ({ ref, variant, lang }: CardOption) => [ref, variant, lang].join("|");

/**
 * Counts identical cards for a decklist; only adjacent ones, to keep the display order.
 * @param projectGame the game of cards that record none
 */
export function groupCardsForDecklist(cards: CardOption[], projectGame?: GameId): DecklistEntry[] {
  const otherwise = projectGameOf({ activeTcg: projectGame });
  const result: DecklistEntry[] = [];

  for (const c of cards) {
    if (!c?.name || c.name.toLowerCase().includes("card back") || c.linkedFrontId) continue;

    const name = c.name.trim();
    const set = c.set;
    const number = c.number;
    const isUpload = !!c.isUserUpload;
    const isToken = c.type_line?.toLowerCase().includes('token') || false;
    const mpcId = extractMpcIdentifierFromImageId(c.imageId);
    const { list, capabilities } = gameModule(gameOfCard(c, otherwise));
    const write = list?.write;
    const lang = capabilities.languages.length > 0 && set && number ? c.lang : undefined;

    const prev = result[result.length - 1];
    if (
      prev &&
      prev.name.toLowerCase() === name.toLowerCase() &&
      (prev.set?.toLowerCase() ?? "") === (set?.toLowerCase() ?? "") &&
      (prev.number ?? "") === (number ?? "") &&
      (prev.mpcIdentifier ?? "") === (mpcId ?? "") &&
      prev.lang === lang &&
      prev.own?.write === write &&
      (!prev.own || versionOf(prev.own.card) === versionOf(c))
    ) {
      prev.count += 1;
    } else {
      result.push({
        name,
        set,
        number,
        isUpload,
        count: 1,
        mpcIdentifier: mpcId ?? undefined,
        isToken,
        lang,
        ...(write ? { own: { card: c, write } } : {}),
      });
    }
  }

  return result;
}

/** A line in the game's own format; just the name for a card that is not a known printing (an upload, one not found yet). */
function writeOwnLine({ card, write }: NonNullable<DecklistEntry["own"]>, count: number, language?: string): string {
  return card.ref || card.number ? write({ ...card, name: card.name.trim() }, count, language) : `${count}x ${card.name.trim()}`;
}

export function formatDecklistLine(
  entry: {
    name: string;
    set?: string;
    number?: string;
    isUpload: boolean;
    count: number;
    mpcIdentifier?: string;
  },
  style: "plain" | "withSetNum" | "scryfallish" | "withMpc" = "plain"
) {
  const prefix = `${entry.count}x`;
  switch (style) {
    case "withSetNum":
      if (entry.set && entry.number)
        return `${prefix} ${entry.name} (${entry.set}) ${entry.number}`;
      if (entry.set) return `${prefix} ${entry.name} (${entry.set})`;
      return `${prefix} ${entry.name}`;

    case "scryfallish": {
      const parts = [`${prefix} ${JSON.stringify(entry.name)}`];
      if (entry.set) parts.push(`set:${entry.set}`);
      if (entry.number) parts.push(`number=${entry.number}`);
      return parts.join(" ");
    }

    case "withMpc": {
      if (entry.mpcIdentifier) {
        return `${prefix} ${entry.name} [mpc:${entry.mpcIdentifier}]`;
      }
      if (entry.set && entry.number)
        return `${prefix} ${entry.name} (${entry.set}) ${entry.number}`;
      if (entry.set) return `${prefix} ${entry.name} (${entry.set})`;
      return `${prefix} ${entry.name}`;
    }

    case "plain":
    default:
      return `${prefix} ${entry.name}`;
  }
}

export function buildDecklist(
  cards: CardOption[],
  opts?: {
    style?: "plain" | "withSetNum" | "scryfallish" | "withMpc";
    sort?: "alpha" | "none";
    /** The game of cards that record none */
    projectGame?: GameId;
    /** The project's language; cards in another one name theirs on the line */
    language?: string;
  }
) {
  const groups = groupCardsForDecklist(cards, opts?.projectGame);

  if (opts?.sort === "alpha") {
    groups.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
    );
  }

  const style = opts?.style ?? "plain";

  // In a game's own list format a token is a card like any other
  const regularCards = groups.filter(g => !g.isToken || g.own);
  const tokenCards = groups.filter(g => g.isToken && !g.own);

  const lines = regularCards.map((g) => {
    if (g.own) return writeOwnLine(g.own, g.count, opts?.language);
    // The language belongs only on lines that name a printing
    const saysPrinting = style === "withSetNum" || (style === "withMpc" && !g.mpcIdentifier);
    return formatDecklistLine(g, style) + (saysPrinting ? languageTail(g.lang, opts?.language) : "");
  });

  if (tokenCards.length > 0) {
    lines.push("");
    lines.push("// Tokens");
    tokenCards.forEach((g) => {
      // The importer recognises tokens by "t:"
      lines.push(`${g.count}x t:${g.name}`);
    });
  }

  return lines.join("\n");
}

export function downloadDecklist(filename: string, text: string) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
