import { inferCardNameFromFilename, extractDriveId } from "./mpc";
import { ImageSource, type CardOverrides, type ReadLine } from "../../../shared/types";

export interface ImportIntent {
    name: string;
    set?: string;
    number?: string;
    mpcId?: string;

    quantity: number;

    // From "lang:fr" on the line; overrides the global card language
    language?: string;

    isToken: boolean;

    linkedBackImageId?: string;
    linkedBackSource?: ImageSource;
    linkedBackName?: string;
    linkedBackSet?: string;
    linkedBackNumber?: string;
    linkedBackGame?: string;    // When it is not the entry's game
    linkedBackOverrides?: CardOverrides;

    // Bypasses the search
    imageUrl?: string;

    // Board section (default: 'Mainboard')
    category?: string;

    // UUID of the existing card to modify
    targetCardId?: string;

    tags?: string[];

    // For uploads
    localImageId?: string;
    /** Whether the uploaded picture has built-in bleed; undefined when it is measured from the picture */
    hasBuiltInBleed?: boolean;
    cardOverrides?: Partial<CardOverrides>;

    sourcePreference?: 'scryfall' | 'mpc' | 'manual' | 'upload-library';
    /** When it is not the project's game (an entry of a shared project) */
    game?: string;

    /** The list line the entry comes from. The catalogue must be given this same object. */
    line?: ReadLine;

    /** Number of this entry in the import, for the ImportRecorder */
    entry?: number;

    // To restore the exact state of a shared project
    preferredImageId?: string; // Used instead of the default lookup
    order?: number;

    filename?: string;
}

/** Whether a query ends with an unfinished tag ("set:", "c:"), so that no request is sent while the user types. */
export function hasIncompleteTagSyntax(query: string): boolean {
    return /\b\w+:\s*$/i.test(query);
}

/** "lang:fr", "language:fr" or "l:fr". The code is checked at lookup, so that a typo shows on the card. */
const LANGUAGE_TAIL = /\s+(?:lang|language|l):(\S+)\s*$/i;

/** A picture named on a line is a community file. */
const sourceOfNamed = (picture: string | undefined): ImportIntent["sourcePreference"] => (picture ? 'mpc' : undefined);

export function parseLineToIntent(input: string, defaultQuantity: number = 1): ImportIntent {
    let s = input.trim();
    let mpcIdentifier: string | undefined;
    let isToken = false;
    let quantity = defaultQuantity;
    let language: string | undefined;

    const mpcMatch = s.match(/\[mpc:([^\]]+)\]/);
    if (mpcMatch) {
        mpcIdentifier = mpcMatch[1];
        s = s.replace(/\[mpc:[^\]]+\]/, '').trim();
    }

    // Must run before the "t:" prefix is detected
    const qtyMatch = s.match(/^\s*(\d+)\s*x?\s+(.+)$/i);
    if (qtyMatch) {
        quantity = parseInt(qtyMatch[1], 10);
        s = qtyMatch[2].trim();
    }

    // Must run before token detection ("t:Treasure lang:fr")
    const langMatch = s.match(LANGUAGE_TAIL);
    if (langMatch) {
        language = langMatch[1].toLowerCase();
        s = s.replace(LANGUAGE_TAIL, "").trim();
    }

    // Token prefix: t:"human soldier", t:human_soldier, t:treasure or t:token treasure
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
    // A star right after a number is part of the number: "(PFOO) 12★"
    const starTail = /(?<!\)\s*[a-z0-9-]*\d[a-z]?)\s*★\s*$|\s★\s*$/i;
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

    // "[FIC] {7}"
    const setNumBrackets = /\s*\[([a-z0-9]+)\]\s*\{([a-z0-9]+)\}\s*$/i;
    const mBrackets = s.match(setNumBrackets);
    if (mBrackets) {
        setCode = mBrackets[1]?.toLowerCase();
        number = mBrackets[2];
        s = s.replace(setNumBrackets, "").trim();
    }

    const numBracketsOnly = /\s*\{([a-z0-9]+)\}\s*$/i;
    // Codes over 5 characters need a digit: other words in brackets are part of the name
    const setNumTail = /\s*\(([a-z0-9]{2,5}|(?=[a-z]*\d)[a-z0-9]{6,8})\)\s*([a-z0-9-]+[★†]?)?\s*$/i;
    const setColonTail = /\s*(?:set:|s:)([a-z0-9]+)\s*$/i;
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

        // A number without a set is dropped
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

        // Language between other tags ("Sol Ring lang:fr (C21) 263")
        if (!language) {
            const m = s.match(LANGUAGE_TAIL);
            if (m) {
                language = m[1].toLowerCase();
                s = s.replace(LANGUAGE_TAIL, "").trim();
                parsing = true;
                continue;
            }
        }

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

    return {
        name: s,
        quantity,
        set: setCode,
        number,
        ...(language && { language }),
        mpcId: mpcIdentifier,
        isToken,
        sourcePreference: sourceOfNamed(mpcIdentifier)
    };
}

export function toIntent(line: ReadLine): ImportIntent {
    return {
        name: line.name,
        quantity: line.quantity,
        set: line.set,
        number: line.number,
        ...(line.lang && { language: line.lang }),
        mpcId: line.picture,
        isToken: !!line.token,
        sourcePreference: sourceOfNamed(line.picture),
        category: line.section,
        line,
    };
}

const KNOWN_CATEGORIES = ['mainboard', 'sideboard', 'maybeboard', 'commander', 'companion', 'tokens', 'main', 'side', 'deck'];

function isKnownCategory(s: string): boolean {
    return KNOWN_CATEGORIES.includes(s.toLowerCase().replace(/\s+/g, ''));
}

function normalizeCategory(s: string): string {
    const lower = s.toLowerCase().replace(/\s+/g, '');
    if (lower === 'main' || lower === 'deck') return 'Mainboard';
    if (lower === 'side' || lower === 'sb') return 'Sideboard';
    if (lower === 'maybe') return 'Maybeboard';
    return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

/** Category headers ("// Sideboard", "Sideboard:", "SIDEBOARD") apply to the cards that follow. */
export function parseDeckList(deckText: string): ImportIntent[] {
    const intents: ImportIntent[] = [];
    let currentCategory = 'Mainboard';

    deckText.split(/\r?\n/).forEach((line) => {
        const trimmed = line.trim();
        if (!trimmed) return;

        const categoryMatch = trimmed.match(/^(?:\/\/\s*)?([a-zA-Z]+):?\s*$/);
        if (categoryMatch && isKnownCategory(categoryMatch[1])) {
            currentCategory = normalizeCategory(categoryMatch[1]);
            return;
        }

        const intent = parseLineToIntent(trimmed);
        intent.category = currentCategory;
        intents.push(intent);
    });
    return intents;
}

export { inferCardNameFromFilename, extractDriveId };

/**
 * The global <cardback> is ignored: it is project-wide and must not create a linked back for each
 * card. Cards without a back of their own use the app's default card back.
 */
export function parseMpcXml(xmlContent: string): ImportIntent[] {
    const doc = new DOMParser().parseFromString(xmlContent, "text/xml");
    if (doc.getElementsByTagName("parsererror").length) {
        throw new Error("Failed to parse MPC XML: Invalid XML format");
    }

    const order = doc.querySelector("order");
    if (!order) throw new Error("Invalid MPC XML: Missing <order> tag");

    const backs = new Map<number, { backId: string; backName: string }>();
    for (const bc of Array.from(order.querySelectorAll("backs > card"))) {
        const backId = extractDriveId(bc.querySelector("id")?.textContent || undefined);
        const backNameRaw = bc.querySelector("name")?.textContent || "";
        const backName = /\.[a-z0-9]{2,4}$/i.test(backNameRaw)
            ? inferCardNameFromFilename(backNameRaw)
            : backNameRaw || "Back";

        const slotsRaw = bc.querySelector("slots")?.textContent || "";
        const slots = slotsRaw.split(",").map((s) => parseInt(s.trim(), 10)).filter(Number.isFinite);

        if (backId && slots.length) {
            for (const s of slots) backs.set(s, { backId, backName });
        }
    }

    const items: ImportIntent[] = [];
    const fronts = Array.from(order.querySelectorAll("fronts > card"));

    for (const fc of fronts) {
        const idText = fc.querySelector("id")?.textContent || undefined;
        const slotsRaw = fc.querySelector("slots")?.textContent || "";
        const nameText = fc.querySelector("name")?.textContent || "";
        const query = fc.querySelector("query")?.textContent || "";

        const frontId = extractDriveId(idText);
        const slots = slotsRaw
            .split(",")
            .map((s) => parseInt(s.trim(), 10))
            .filter(Number.isFinite);
        const qty = Math.max(1, slots.length || 1);

        let linkedBackImageId: string | undefined = undefined;
        let linkedBackName: string | undefined = undefined;

        if (slots.length > 0) {
            const firstBack = backs.get(slots[0]);

            if (slots.length > 1) {
                const allSameBack = slots.every(slot => {
                    const back = backs.get(slot);
                    return back?.backId === firstBack?.backId;
                });

                if (!allSameBack) {
                    console.warn(`[MPC XML] Card "${nameText || query}" has different backs per slot. Using first slot's back.`);
                }
            }

            if (firstBack?.backId) {
                linkedBackImageId = firstBack.backId;
                linkedBackName = firstBack.backName;
            }
        }

        const looksLikeFilename = /\.[a-z0-9]{2,4}$/i.test(nameText);
        const filename = looksLikeFilename ? nameText.trim() : undefined;
        const name = (
            looksLikeFilename
                ? inferCardNameFromFilename(nameText)
                : nameText || query || "Custom Card"
        ).trim();

        const intent: ImportIntent = {
            name,
            quantity: qty,
            mpcId: frontId,
            linkedBackImageId,
            linkedBackName,
            linkedBackSource: linkedBackImageId ? (linkedBackImageId.startsWith('cardback_') ? ImageSource.Cardback : ImageSource.MPC) : undefined,
            isToken: false,
            sourcePreference: 'mpc',
            filename,
        };

        items.push(intent);
    }

    return items;
}
