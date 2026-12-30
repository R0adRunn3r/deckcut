import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import type { CardOption } from "../../../shared/types";
import { replaceMissingCardbacks } from "./missingCardbacks";
import { hashOfSettings } from "./shareSync";

const ROSE = "cardback_builtin_mtg", DECKCUT = "cardback_builtin_deckcut", OWN = "cardback_0123456789abcdef";
const back = (uuid: string, imageId: string, more: Partial<CardOption> = {}): CardOption => ({
    uuid, name: "Rose", order: 10, isUserUpload: false, projectId: "a", source: "cardback", hasBuiltInBleed: false, linkedFrontId: `${uuid}-front`, imageId, ...more,
});
const project = (id: string, settings: object) => ({ id, name: id, createdAt: 1, lastOpenedAt: 1, cardCount: 0, settings: { ...settings } });
const everything = async () => [await db.cards.toArray(), await db.projects.toArray(), await db.userPreferences.toArray()];

describe("stored references to a card back without a file", () => {
    beforeEach(async () => {
        for (const table of [db.cards, db.projects, db.userPreferences, db.cardbacks]) await table.clear();
        await db.cards.bulkAdd([
            back("follows", ROSE, { usesDefaultCardback: true, overrides: { brightness: 5 } }),
            back("chosen", ROSE, { projectId: "b", usesDefaultCardback: false }),
            back("own", OWN, { name: "Mine" }),
        ]);
        await db.projects.bulkAdd([project("a", { defaultCardbackId: ROSE, columns: 4 }), project("b", { defaultCardbackId: OWN }), project("c", { columns: 2 })]);
        await db.userPreferences.add({ id: "default", settings: { defaultCardbackId: ROSE, columns: 5 }, favoriteCardbacks: [] });
    });

    it.each([["original", "originalBlob"], ["prepared", "displayBlob"]])("stay as they are where its %s picture is stored", async (_what, field) => {
        await db.cardbacks.put({ id: ROSE, hasBuiltInBleed: false, [field]: new Blob(["rose"]) });
        const before = await everything();
        await replaceMissingCardbacks();
        expect(await everything()).toEqual(before);
    });

    it.each([["there is no record of it", undefined], ["its record has no picture", { id: ROSE, sourceUrl: "/cardbacks/mtg.png", hasBuiltInBleed: false }]])("become the Deckcut one where %s", async (_what, record) => {
        if (record) await db.cardbacks.put(record);
        const own = await db.cards.get("own");
        await replaceMissingCardbacks();
        const deckcut = { imageId: DECKCUT, name: "Deckcut", hasBuiltInBleed: true };
        expect(await db.cards.get("follows")).toEqual(back("follows", DECKCUT, { ...deckcut, usesDefaultCardback: true, overrides: { brightness: 5 } }));
        expect(await db.cards.get("chosen")).toEqual(back("chosen", DECKCUT, { ...deckcut, projectId: "b", usesDefaultCardback: false }));
        expect(await db.cards.get("own")).toEqual(own);
        expect((await db.projects.orderBy(":id").toArray()).map(({ settings }) => settings)).toEqual([
            { defaultCardbackId: DECKCUT, columns: 4 }, { defaultCardbackId: OWN }, { defaultCardbackId: DECKCUT, columns: 2 },
        ]);
        expect((await db.userPreferences.get("default"))?.settings).toEqual({ defaultCardbackId: DECKCUT, columns: 5 });

        const after = await everything();
        await replaceMissingCardbacks();
        expect(await everything()).toEqual(after);
    });
});

it("choosing the Deckcut card back in a project of a link counts as a change, and the earlier default does not", () => {
    expect(hashOfSettings({ defaultCardbackId: ROSE })).toBe(hashOfSettings({}));
    expect(hashOfSettings({ defaultCardbackId: DECKCUT })).not.toBe(hashOfSettings({}));
});
