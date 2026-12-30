import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { db } from "@/db";
import { useProjectStore } from "@/store/projectStore";
import { useSettingsStore } from "@/store/settings";
import type { CardOption } from "../../../shared/types";
import { replaceMissingBacks } from "./missingBacks";

const card = (uuid: string, more: Partial<CardOption> = {}): CardOption => ({ uuid, name: uuid, order: 10, isUserUpload: false, projectId: "p", game: "mtg", ...more });

beforeEach(async () => {
    for (const table of [db.cards, db.images]) await table.clear();
    useSettingsStore.setState({ defaultCardbackId: "cardback_builtin_blank" });
});

it("gives the default card back to a front whose back is gone, and writes no other card", async () => {
    const damaged = card("damaged", { order: 30, linkedBackId: "gone", category: "Crew", overrides: { brightness: 5 } });
    const others = [
        card("whole", { linkedBackId: "back" }), card("back", { linkedFrontId: "whole", imageId: "own", source: "upload-library" }),
        card("without"), card("elsewhere", { projectId: "q", linkedBackId: "gone too" }),
    ];
    await db.cards.bulkAdd([damaged, ...others]);

    await replaceMissingBacks("p");

    const { linkedBackId, ...front } = (await db.cards.get("damaged"))!;
    expect({ ...front, linkedBackId: "gone" }).toEqual(damaged);
    expect(await db.cards.get(linkedBackId!)).toMatchObject({ linkedFrontId: "damaged", imageId: "cardback_builtin_blank", usesDefaultCardback: true, order: 30, projectId: "p" });
    for (const other of others) expect(await db.cards.get(other.uuid)).toEqual(other);
    expect(await db.cards.count()).toBe(6);

    await replaceMissingBacks("p");
    expect(await db.cards.count()).toBe(6);
});

it("does so when the project is opened, with that project's default", async () => {
    await db.projects.clear();
    await db.projects.add({ id: "p", name: "P", createdAt: 0, lastOpenedAt: 0, cardCount: 1, settings: { defaultCardbackId: "cardback_builtin_deckcut" } });
    await db.cards.add(card("damaged", { linkedBackId: "gone" }));
    await useProjectStore.getState().switchProject("p");
    const front = (await db.cards.get("damaged"))!;
    expect(await db.cards.get(front.linkedBackId!)).toMatchObject({ imageId: "cardback_builtin_deckcut", linkedFrontId: "damaged" });
});
