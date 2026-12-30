import type { CardInfo } from "../../../shared/types";

/** True when a query ends with a tag that has no value yet ("set:"): searching must wait until the user types it. */
export function hasIncompleteTagSyntax(query: string): boolean {
  return /\b\w+:\s*$/i.test(query);
}

export function extractCardInfo(input: string, quantity: number = 1): CardInfo {
  let s = input.trim();
  let mpcIdentifier: string | undefined;
  let isToken: boolean | undefined;

  // Before the bracket clean-up below, which would drop it
  const mpcMatch = s.match(/\[mpc:([^\]]+)\]/);
  if (mpcMatch) {
    mpcIdentifier = mpcMatch[1];
    s = s.replace(/\[mpc:[^\]]+\]/, '').trim();
  }

  // Before the t: prefix, which is matched at the start: "4x t:treasure"
  const qtyMatch = s.match(/^\s*(\d+)\s*x?\s+(.+)$/i);
  if (qtyMatch) {
    quantity = parseInt(qtyMatch[1], 10);
    s = qtyMatch[2].trim();
  }

  // Tokens: t:"human soldier", t:human_soldier, t:token human soldier or t:treasure
  const quotedTokenMatch = s.match(/^t:["']([^"']+)["']$/i);
  if (quotedTokenMatch) {
    isToken = true;
    s = quotedTokenMatch[1].trim();
  }
  else if (/^t:[a-z0-9]+_[a-z0-9_]+$/i.test(s)) {
    isToken = true;
    s = s.slice(2).replace(/_/g, ' ').trim();
  }
  else {
    const tokenPrefixMatch = s.match(/^t:(?:token\s+)?(.+)$/i);
    if (tokenPrefixMatch) {
      isToken = true;
      s = tokenPrefixMatch[1].trim();
    }
  }



  const caretTail = /\s*\^[^^]*\^\s*$/;
  const bracketTail = /\s*\[[^\]]*]\s*$/;
  const starTail = /\s*[★]\s*$/;
  let changed = true;
  while (changed) {
    const before = s;
    s = s.replace(caretTail, "").trim();
    s = s.replace(bracketTail, "").trim();
    s = s.replace(starTail, "").trim();
    changed = s !== before;
  }

  let setCode: string | undefined;
  let number: string | undefined;

  // [FIC] {7}
  const setNumBrackets = /\s*\[([a-z0-9]+)\]\s*\{([a-z0-9]+)\}\s*$/i;
  const mBrackets = s.match(setNumBrackets);
  if (mBrackets) {
    setCode = mBrackets[1]?.toLowerCase();
    number = mBrackets[2];
    s = s.replace(setNumBrackets, "").trim();
  }

  // Name {123}: a number without a set identifies nothing, so it is dropped
  const numBracketsOnly = /\s*\{([a-z0-9]+)\}\s*$/i;
  const setNumTail = /\s*\(([a-z0-9]{2,5})\)\s*([a-z0-9-]+)?\s*$/i;
  // \b keeps "s:" from matching inside Scryfall's "is:"
  const setColonTail = /\s*(?:set:|\bs:)([a-z0-9]+)\s*$/i;
  const numColonTail = /\s*(?:num:|cn:)([a-z0-9]+)\s*$/i;

  let parsing = true;
  while (parsing) {
    parsing = false;

    if (!setCode) {
      const m = s.match(setNumBrackets);
      if (m) {
        setCode = m[1].toLowerCase();
        if (m[2]) number = m[2];
        s = s.replace(setNumBrackets, "").trim();
        parsing = true;
        continue;
      }
    }

    if (!number) {
      const m = s.match(numBracketsOnly);
      if (m) {
        s = s.replace(numBracketsOnly, "").trim();
        parsing = true;
        continue;
      }
    }

    if (!setCode && !number) {
      const m = s.match(setNumTail);
      if (m) {
        setCode = m[1].toLowerCase();
        number = m[2] ?? undefined;
        s = s.replace(setNumTail, "").trim();
        parsing = true;
        continue;
      }
    }

    if (!setCode) {
      const m = s.match(setColonTail);
      if (m) {
        setCode = m[1].toLowerCase();
        s = s.replace(setColonTail, "").trim();
        parsing = true;
        continue;
      }
    }

    if (!number) {
      const m = s.match(numColonTail);
      if (m) {
        number = m[1];
        s = s.replace(numColonTail, "").trim();
        parsing = true;
        continue;
      }
    }

    // Other marks, such as [Foil]
    if (s.match(bracketTail)) {
      s = s.replace(bracketTail, "").trim();
      parsing = true;
      continue;
    }

    if (s.match(caretTail)) {
      s = s.replace(caretTail, "").trim();
      parsing = true;
      continue;
    }
  }

  return { name: s, quantity, set: setCode, number, mpcIdentifier, isToken };
}

export function parseDeckToInfos(deckText: string): CardInfo[] {
  const infos: CardInfo[] = [];
  deckText.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    const qtyMatch = trimmed.match(/^\s*(\d+)\s*x?\s+(.*)$/i);
    if (qtyMatch) {
      const count = parseInt(qtyMatch[1], 10);
      const rest = qtyMatch[2];
      const info = extractCardInfo(rest, count);
      infos.push(info);
    } else {
      const info = extractCardInfo(trimmed);
      infos.push(info);
    }
  });
  return infos;
}

export function cardKey(ci: CardInfo): string {
  return `${ci.name.toLowerCase()}|${(ci.set ?? "").toLowerCase()}|${ci.number ?? ""}`;
}
