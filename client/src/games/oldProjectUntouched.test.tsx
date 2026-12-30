import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import * as fs from "node:fs";
import * as path from "node:path";
import type { CardOption } from "../../../shared/types";
import { db, type Json } from "@/db";
import { useProjectStore, flushPendingSettingsSave } from "@/store/projectStore";
import { useSettingsStore } from "@/store/settings";
import { useCardEnrichment } from "@/hooks/useCardEnrichment";
import { rebalanceCardOrders } from "@/helpers/dbUtils";
import { gameFolder } from "./recordedAnswers.testutil";
import { gameOfCard, projectGameOf, sourceOfCard } from "./legacy";

/** A project as the version before games were stored saved it (written by that version's code). */
const before = JSON.parse(fs.readFileSync(path.join(gameFolder("fixtures"), "project-before-games.json"), "utf-8")) as {
    settingsDefault: Record<string, unknown>;
    cards: CardOption[];
    secondGameCard: CardOption;
};

const UPLOAD = `${"b7c1".repeat(16)}-std`;

/** Every card of a project as text, in a fixed order: what "byte-identical" is checked on. */
async function cardsAsStored(projectId: string): Promise<string[]> {
    const cards = await db.cards.where("projectId").equals(projectId).toArray();
    return cards.sort((a, b) => a.uuid.localeCompare(b.uuid)).map((card) => JSON.stringify(card));
}

/** What the app does when a project is opened and left open for a while, then another one is opened. */
async function openLeaveOpenAndClose(projectId: string, other: string) {
    await useProjectStore.getState().switchProject(projectId);
    // The project selector tidies card orders on open
    await rebalanceCardOrders(projectId);
    // The page looks for cards whose data is not complete: a second after it shows, and on every change
    const enrichment = renderHook(() => useCardEnrichment());
    await new Promise((resolve) => setTimeout(resolve, 1600));
    // The settings are saved a second after the project has loaded
    await flushPendingSettingsSave();
    enrichment.unmount();
    await useProjectStore.getState().switchProject(other);
}

describe("opening a project saved before games were stored", () => {
    beforeEach(async () => {
        vi.mocked(fetch).mockReset();
        await db.cards.clear();
        await db.projects.clear();
        await db.images.clear();
        await db.userPreferences.clear();
        await db.userPreferences.put({ id: "default", settings: {}, favoriteCardbacks: [] });
        useProjectStore.setState({ currentProjectId: null, projects: [], isLoading: false });
        await db.projects.add({ id: "elsewhere", name: "elsewhere", createdAt: 1, lastOpenedAt: 1, cardCount: 0, settings: {} as Json });
    });
    afterEach(async () => { await flushPendingSettingsSave(); });

    it("leaves every card of a project of the first game exactly as it was, and asks no catalogue for anything", async () => {
        const cards: CardOption[] = [
            ...before.cards.map((card) => ({ ...card, projectId: "old" })),
            // A card of the second game added to it (labelled, as then, with the first game's catalogue), and a card whose lookup failed
            { ...before.secondGameCard, projectId: "old" },
            { uuid: "c9", name: "Sol Rign", order: 70, isUserUpload: false, projectId: "old", lookupError: "Card not found on Scryfall.", colors: [], cmc: 0, type_line: "Card", rarity: "common", mana_cost: "" },
        ];
        await db.projects.add({ id: "old", name: "old", createdAt: 1, lastOpenedAt: 1, cardCount: cards.length, settings: before.settingsDefault as Json });
        await db.cards.bulkAdd(cards);
        const stored = await cardsAsStored("old");
        expect(stored).toHaveLength(9);

        await openLeaveOpenAndClose("old", "elsewhere");

        expect(await cardsAsStored("old")).toEqual(stored);
        expect(fetch).not.toHaveBeenCalled();

        // And they read as what they are
        const byUuid = Object.fromEntries((await db.cards.where("projectId").equals("old").toArray()).map((card) => [card.uuid, card]));
        expect(Object.values(byUuid).every((card) => !("game" in card))).toBe(true);
        expect(gameOfCard(byUuid.c1, "mtg")).toBe("mtg");
        expect(gameOfCard(byUuid.c8, "mtg")).toBe("pokemon");
        expect(sourceOfCard(byUuid.c8)).toBe("tcgdex");
        expect(projectGameOf((await db.projects.get("old"))!.settings as { activeTcg?: unknown })).toBe("mtg");
    }, 30000);

    it("leaves every card of a project of the second game exactly as it was, also an upload still waiting for card data, which is not looked up in the first game's catalogue", async () => {
        // Orders as an opened project has them (10, 20, 30…: opening has always tidied them)
        const cards: CardOption[] = [
            { ...before.secondGameCard, order: 10, projectId: "second" },
            { ...before.secondGameCard, uuid: "w1", name: "Mewtwo", order: 20, imageId: "https://assets.tcgdex.net/en/sv/sv07/059/high.png", set: "sv07", number: "059", projectId: "second" },
            { uuid: "u1", name: "Pikachu", order: 30, isUserUpload: true, imageId: UPLOAD, source: "upload-library", needsEnrichment: true, projectId: "second" },
            { uuid: "e1", name: "Pikachuu", order: 40, isUserUpload: false, projectId: "second", lookupError: "Card not found on TCGdex." },
        ];
        await db.projects.add({ id: "second", name: "second", createdAt: 1, lastOpenedAt: 1, cardCount: cards.length, settings: { ...before.settingsDefault, activeTcg: "pokemon" } as Json });
        await db.cards.bulkAdd(cards);
        const stored = await cardsAsStored("second");

        await openLeaveOpenAndClose("second", "elsewhere");

        expect(await cardsAsStored("second")).toEqual(stored);
        expect(fetch).not.toHaveBeenCalled();
        expect(useSettingsStore.getState().activeTcg).toBe("mtg"); // "elsewhere" is open now, a project without a game
        expect(projectGameOf((await db.projects.get("second"))!.settings as { activeTcg?: unknown })).toBe("pokemon");
    }, 30000);
});
