import { describe, it, expect, beforeEach, vi } from "vitest";
import type { CardOption } from "../../../shared/types";
import { db, type Image } from "@/db";
import { useSettingsStore } from "@/store/settings";
import { automaticBleedUpdates, keepAutomaticReading, projectCardsWithPictures, rereadAutomaticBleed } from "./automaticBleed";
import {
    AUTO_UPLOAD_SUFFIX, bleedFieldsFor, cardPictureShape, currentBleedReading, declaredPictureBleed, isAutoUploadId, isAutomaticBleed, keptBleedMm,
    preparedGeometryKey, preparedReadingIsCurrent, type PreparedPictureRecord,
} from "./imageSpecs";
import { classifyPicture } from "./cardDimensions";
import { expectedRenderKey, preparedRenderKey } from "./bleedFill";
import { addCards, changeCardArtwork, createLinkedBackCardsBulk } from "./dbUtils";
import { backfillSourceSize, sizeNotLookedFor } from "./pictureSize";

const STANDARD = { withBleedSourceAmount: 3.175, cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5 };
const TAROT = { withBleedSourceAmount: 3.175, cardWidthMm: 70, cardHeightMm: 120, cardCornerRadiusMm: 3 };
const card = (uuid: string, imageId: string, extra: Partial<CardOption> = {}): CardOption =>
    ({ uuid, name: uuid, order: 0, isUserUpload: true, imageId, projectId: "p1", ...extra }) as CardOption;
const apply = (c: CardOption, updates: ReturnType<typeof automaticBleedUpdates>): CardOption =>
    ({ ...c, ...(updates.find((u) => u.uuid === c.uuid)?.changes ?? {}) });

/** A print-ready Tarot picture: 70 x 120 mm with 1/8 inch of bleed at 300 DPI */
const TAROT_READY: PreparedPictureRecord = { sourceWidth: 902, sourceHeight: 1492 };
const SCAN: PreparedPictureRecord = { sourceWidth: 745, sourceHeight: 1040 };
const READY: PreparedPictureRecord = { sourceWidth: 816, sourceHeight: 1110 };
const AUTO = `tarot${AUTO_UPLOAD_SUFFIX}`;
const pictures: Record<string, PreparedPictureRecord> = {
    [AUTO]: TAROT_READY, [`scan${AUTO_UPLOAD_SUFFIX}`]: SCAN, [`ready${AUTO_UPLOAD_SUFFIX}`]: READY,
    "scan-std": SCAN, "ready-mpc": READY, "remote": SCAN, [`unknown${AUTO_UPLOAD_SUFFIX}`]: {}, [`square${AUTO_UPLOAD_SUFFIX}`]: { sourceWidth: 1000, sourceHeight: 1000 },
};
const pictureFor = (id: string) => pictures[id];

describe("which cards are automatic", () => {
    it("only a card that says so; a card without the field is declared, with the flag it has", () => {
        expect(isAutomaticBleed(card("a", AUTO, { autoBleed: true }))).toBe(true);
        expect(isAutomaticBleed(card("a", AUTO, { autoBleed: true, hasBuiltInBleed: false }))).toBe(true);
        // Every card made before the field existed, whatever its picture and its flag
        expect(isAutomaticBleed(card("old", AUTO, { hasBuiltInBleed: false }))).toBe(false);
        expect(isAutomaticBleed(card("old", AUTO, { hasBuiltInBleed: true }))).toBe(false);
        expect(isAutomaticBleed(card("old", AUTO))).toBe(false);
        expect(isAutomaticBleed(card("person", AUTO, { autoBleed: false, hasBuiltInBleed: true }))).toBe(false);
    });

    it("a card made for a picture uploaded in Auto is automatic; any other is declared by its picture's origin", () => {
        expect(isAutoUploadId("3fa9-auto")).toBe(true);
        expect(isAutoUploadId("3fa9-std")).toBe(false);
        expect(isAutoUploadId("3fa9-mpc")).toBe(false);
        expect(isAutoUploadId("cardback_builtin_mtg")).toBe(false);
        expect(isAutoUploadId(undefined)).toBe(false);
        // The library's flag (a reading made at another card size) is only what the card shows until it is read here
        expect(bleedFieldsFor("3fa9-auto", false)).toEqual({ hasBuiltInBleed: false, autoBleed: true });
        expect(bleedFieldsFor("3fa9-auto", undefined)).toEqual({ hasBuiltInBleed: undefined, autoBleed: true });
        expect(bleedFieldsFor("3fa9-std", false)).toEqual({ hasBuiltInBleed: false, autoBleed: undefined });
        expect(bleedFieldsFor("https://example.org/card.png", true)).toEqual({ hasBuiltInBleed: true, autoBleed: undefined });
        // A copy of a card keeps what the card said
        expect(bleedFieldsFor("3fa9-auto", true, false)).toEqual({ hasBuiltInBleed: true, autoBleed: false });
    });
});

describe("bleed read from a picture's shape follows the card size", () => {
    it("an Auto upload made under one size is read again under another: the order of upload and size does not matter", () => {
        const uploaded = card("a", AUTO, { autoBleed: true });
        // Uploaded while the project is Standard: not that card's bleed shape
        const atStandard = apply(uploaded, automaticBleedUpdates([uploaded], pictureFor, STANDARD));
        expect(atStandard).toMatchObject({ hasBuiltInBleed: false, autoBleed: true });
        expect(cardPictureShape(atStandard, STANDARD, TAROT_READY).shape).toBe("other");
        // Then Tarot is chosen. Even before the card is written again it is read as print-ready...
        expect(cardPictureShape(atStandard, TAROT, TAROT_READY)).toMatchObject({ shape: "card-with-bleed", hasBuiltInBleed: true });
        expect(currentBleedReading(atStandard, TAROT, TAROT_READY)).toBe(true);
        expect(declaredPictureBleed(atStandard, TAROT)).toMatchObject({ automatic: true, declared: undefined, existingBleedMm: 3.175 });
        // ...and the reading kept on the card follows
        const atTarot = apply(atStandard, automaticBleedUpdates([atStandard], pictureFor, TAROT));
        expect(atTarot).toMatchObject({ hasBuiltInBleed: true, autoBleed: true });
        // Choosing Tarot first gives the same card
        expect(apply(uploaded, automaticBleedUpdates([uploaded], pictureFor, TAROT))).toEqual(atTarot);
        // And back
        expect(apply(atTarot, automaticBleedUpdates([atTarot], pictureFor, STANDARD))).toEqual(atStandard);
        // Nothing to write when the reading already is the one for this size
        expect(automaticBleedUpdates([atTarot], pictureFor, TAROT)).toEqual([]);
        // The prepared picture's key is the same whatever the last reading was
        expect(preparedGeometryKey(atStandard, { ...TAROT, pictureFit: "whole" }, TAROT_READY)).toBe(preparedGeometryKey(atTarot, { ...TAROT, pictureFit: "whole" }, TAROT_READY));
    });

    it("the same picture taken from the upload library into a Tarot project is read against the Tarot card", () => {
        // The library kept the reading made when the picture was uploaded, under the standard size: "no bleed"
        const fromLibrary = card("lib", AUTO, bleedFieldsFor(AUTO, false));
        expect(isAutomaticBleed(fromLibrary)).toBe(true);
        expect(declaredPictureBleed(fromLibrary, TAROT)).toMatchObject({ automatic: true, declared: undefined });
        expect(cardPictureShape(fromLibrary, TAROT, TAROT_READY)).toMatchObject({ shape: "card-with-bleed", hasBuiltInBleed: true });
        expect(apply(fromLibrary, automaticBleedUpdates([fromLibrary], pictureFor, TAROT))).toMatchObject({ hasBuiltInBleed: true, autoBleed: true });
    });

    it("leaves a picture whose size is not known for when it is prepared", () => {
        const unknown = card("u", `unknown${AUTO_UPLOAD_SUFFIX}`, { hasBuiltInBleed: true, autoBleed: true });
        expect(automaticBleedUpdates([unknown, card("n", "nowhere-auto", { autoBleed: true })], pictureFor, TAROT)).toEqual([]);
        // Until then it is the shape its last reading says, never another shape
        expect(cardPictureShape(unknown, TAROT, {}).shape).toBe("card-with-bleed");
        expect(currentBleedReading(unknown, TAROT, {})).toBe(true);
    });
});

describe("a project made before the field existed", () => {
    // Its cards carry flags and nothing else: Auto uploads read at the standard size, by the rule of that time or today's,
    // flags a person set, flags a picture's source set
    const old = [
        card("auto-scan", `scan${AUTO_UPLOAD_SUFFIX}`, { hasBuiltInBleed: false }),
        card("auto-ready", `ready${AUTO_UPLOAD_SUFFIX}`, { hasBuiltInBleed: true }),
        card("auto-square", `square${AUTO_UPLOAD_SUFFIX}`, { hasBuiltInBleed: true }),
        card("auto-tarot", AUTO, { hasBuiltInBleed: true }),
        card("auto-unread", `scan${AUTO_UPLOAD_SUFFIX}`),
        card("mode-std", "scan-std", { hasBuiltInBleed: false }),
        card("mode-bleed", "ready-mpc", { hasBuiltInBleed: true }),
        card("catalogue", "remote", { hasBuiltInBleed: false, isUserUpload: false }),
        card("catalogue-unread", "remote", { isUserUpload: false }),
        card("back", "cardback_builtin_mtg", { hasBuiltInBleed: false, isUserUpload: false }),
    ];

    it("is never rewritten: no card is marked, no flag is read again, at any card size", () => {
        for (const settings of [STANDARD, TAROT]) expect(automaticBleedUpdates(old, pictureFor, settings)).toEqual([]);
        for (const c of old) expect(isAutomaticBleed(c)).toBe(false);
    });

    it("reads every card as declared, with the flag it has", () => {
        // A 3:4 picture the old reading called "with bleed": declared, so compared with the bleed shape, then the card, as declared pictures are
        const threeFour = { sourceWidth: 750, sourceHeight: 1000, generatedHasBuiltInBleed: true };
        const flagged = card("old", "x-auto", { hasBuiltInBleed: true });
        expect(declaredPictureBleed(flagged, STANDARD, threeFour)).toMatchObject({ automatic: false, declared: true });
        expect(cardPictureShape(flagged, STANDARD, threeFour).shape).toBe(classifyPicture(750, 1000, { widthMm: 63, heightMm: 88 }, true, 3.175).shape);
        // Its prepared picture stays as prepared: same key, same reading
        const settings = { ...STANDARD, bleedFill: "extend" as const, bleedSolidMode: "border" as const, bleedSolidColor: "#000000", resampleFilter: "bilinear" };
        expect(preparedRenderKey({ generatedBleedFill: "extend" })).toBe(expectedRenderKey(flagged, settings, threeFour));
        expect(preparedReadingIsCurrent(flagged, STANDARD, threeFour)).toBe(true);
        // A card not read yet is read once when it is prepared, and keeps that as a plain flag (below, in the database)
        expect(declaredPictureBleed(old[4], STANDARD)).toMatchObject({ automatic: false, declared: undefined });
    });
});

describe("a prepared picture and its card's current reading", () => {
    const auto = card("a", AUTO, { autoBleed: true, hasBuiltInBleed: false });

    it("is stale when the reading changed under the same key, and only for an automatic card", () => {
        // Prepared as "no bleed" for a Tarot card (by another card's declaration, or under another bleed amount): the key is the Tarot key either way
        const prepared = { ...TAROT_READY, generatedHasBuiltInBleed: false, generatedCardKey: "c70x120r3", generatedBleedFill: "extend" };
        const settings = { ...TAROT, bleedFill: "extend" as const, bleedSolidMode: "border" as const, bleedSolidColor: "#000000", resampleFilter: "bilinear" };
        expect(preparedRenderKey(prepared)).toBe(expectedRenderKey(auto, settings, prepared));
        expect(preparedReadingIsCurrent(auto, TAROT, prepared)).toBe(false);
        expect(preparedReadingIsCurrent(auto, TAROT, { ...prepared, generatedHasBuiltInBleed: true })).toBe(true);
        // The bleed print-ready pictures carry is a setting: with 1 mm the same file is no longer that shape
        expect(preparedReadingIsCurrent(auto, { ...TAROT, withBleedSourceAmount: 1 }, { ...prepared, generatedHasBuiltInBleed: true })).toBe(false);
        // A declared card is checked by its flag where it always was; nothing to compare is not stale
        expect(preparedReadingIsCurrent(card("d", AUTO, { hasBuiltInBleed: true }), TAROT, prepared)).toBe(true);
        expect(preparedReadingIsCurrent(auto, TAROT, { generatedHasBuiltInBleed: false })).toBe(true);
        expect(preparedReadingIsCurrent(auto, TAROT, { ...TAROT_READY })).toBe(true);
    });

    it("keeps a picture's own bleed only when it has one (the per-card bleed mode 'existing')", () => {
        const tarot = { widthMm: 70, heightMm: 120 };
        const ready = classifyPicture(902, 1492, tarot, undefined);
        const plain = classifyPicture(827, 1417, tarot, undefined);
        // Automatic: by the reading. A no-bleed picture has nothing to keep (it was trimmed by 3.175 mm less the bleed)
        expect(keptBleedMm(undefined, ready, 3.175)).toBe(3.175);
        expect(keptBleedMm(undefined, plain, 3.175)).toBe(0);
        // Declared "with bleed": as declared, unless the picture is the card's own shape or another shape
        expect(keptBleedMm(true, classifyPicture(902, 1492, tarot, true), 2)).toBe(2);
        expect(keptBleedMm(true, classifyPicture(827, 1417, tarot, true), 3.175)).toBe(0);
        expect(keptBleedMm(true, classifyPicture(1000, 1000, tarot, true), 3.175)).toBe(0);
        // Declared "no bleed" with an amount set on the card: that amount, as always
        expect(keptBleedMm(false, classifyPicture(827, 1417, tarot, false), 2)).toBe(2);
        expect(keptBleedMm(false, classifyPicture(827, 1417, tarot, false), undefined)).toBe(3.175);
    });
});

describe("in the database", () => {
    beforeEach(async () => {
        await Promise.all([db.cards.clear(), db.images.clear(), db.user_images.clear(), db.cardbacks.clear()]);
        useSettingsStore.setState({ cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, cardSizePreset: "standard", withBleedSourceAmount: 3.175 });
    });

    const image = (id: string, size: PreparedPictureRecord): Image => ({ id, refCount: 1, ...size }) as Image;
    const projectCards = () => db.cards.where("projectId").equals("p1").toArray();

    it("reads the automatic cards again when the card size changes; an old project's cards are not touched, and no record is read for them", async () => {
        await db.images.bulkAdd([image(AUTO, TAROT_READY), image("scan-std", SCAN)]);
        await db.cards.bulkAdd([
            card("a", AUTO, { autoBleed: true }),
            card("a2", AUTO, { autoBleed: true, hasBuiltInBleed: true }),
            card("old-auto", AUTO, { hasBuiltInBleed: false }),
            card("declared", "scan-std", { hasBuiltInBleed: false }),
        ]);
        expect(await rereadAutomaticBleed(await projectCards())).toBe(2);
        expect(await db.cards.get("a")).toMatchObject({ hasBuiltInBleed: false, autoBleed: true });
        expect(await rereadAutomaticBleed(await projectCards())).toBe(0);
        useSettingsStore.setState({ cardWidthMm: 70, cardHeightMm: 120, cardCornerRadiusMm: 3 });
        expect(await rereadAutomaticBleed(await projectCards())).toBe(2);
        expect(await db.cards.get("a")).toMatchObject({ hasBuiltInBleed: true, autoBleed: true });
        expect(await db.cards.get("a2")).toMatchObject({ hasBuiltInBleed: true, autoBleed: true });
        // The card from before the field: exactly as it was stored
        expect(await db.cards.get("old-auto")).toEqual(card("old-auto", AUTO, { hasBuiltInBleed: false }));
        expect(await db.cards.get("declared")).toEqual(card("declared", "scan-std", { hasBuiltInBleed: false }));
        // A project without automatic cards: nothing is read at all
        const read = vi.spyOn(db.images, "bulkGet");
        const before = await db.cards.toArray();
        expect(await rereadAutomaticBleed(before.filter((c) => !c.autoBleed))).toBe(0);
        expect(read).not.toHaveBeenCalled();
        read.mockRestore();
        expect(await db.cards.toArray()).toEqual(before);
    });

    it("keeps the reading made when a picture is prepared: on automatic cards every time, on a card not read yet once, never on a declared one", async () => {
        await db.cards.bulkAdd([
            card("a", "x-auto", { hasBuiltInBleed: false, autoBleed: true }),
            card("b", "x-auto", { autoBleed: true }),
            card("mine", "x-auto", { hasBuiltInBleed: false, autoBleed: false }),
            card("old", "x-auto", { hasBuiltInBleed: false }),
            card("elsewhere", "x-auto", { projectId: "p2", hasBuiltInBleed: false, autoBleed: true }),
            card("unread", "remote", { isUserUpload: false }),
        ]);
        await keepAutomaticReading((await db.cards.get("a"))!, true);
        expect(await db.cards.get("a")).toMatchObject({ hasBuiltInBleed: true, autoBleed: true });
        expect(await db.cards.get("b")).toMatchObject({ hasBuiltInBleed: true, autoBleed: true });
        expect(await db.cards.get("mine")).toMatchObject({ hasBuiltInBleed: false, autoBleed: false });
        expect(await db.cards.get("old")).toEqual(card("old", "x-auto", { hasBuiltInBleed: false }));
        expect(await db.cards.get("elsewhere")).toMatchObject({ hasBuiltInBleed: false });
        // Declared cards are never written, whatever was read
        await keepAutomaticReading((await db.cards.get("mine"))!, true);
        await keepAutomaticReading((await db.cards.get("old"))!, true);
        expect(await db.cards.get("mine")).toMatchObject({ hasBuiltInBleed: false, autoBleed: false });
        expect(await db.cards.get("old")).toEqual(card("old", "x-auto", { hasBuiltInBleed: false }));
        // A card with no flag yet takes its first reading as a plain flag, and is declared from then on
        await keepAutomaticReading((await db.cards.get("unread"))!, false);
        const read = (await db.cards.get("unread"))!;
        expect(read.hasBuiltInBleed).toBe(false);
        expect(read.autoBleed).toBeUndefined();
        await keepAutomaticReading(read, true);
        expect((await db.cards.get("unread"))!.hasBuiltInBleed).toBe(false);
    });

    it("makes an automatic card for a picture uploaded in Auto, wherever the card is made", async () => {
        // From the upload library, with the flag the library kept
        const [front] = await addCards([{ name: "from library", imageId: AUTO, isUserUpload: true, hasBuiltInBleed: false, projectId: "p1" }]);
        expect(await db.cards.get(front.uuid)).toMatchObject({ hasBuiltInBleed: false, autoBleed: true });
        // Its back, from the library too
        await createLinkedBackCardsBulk([{ frontUuid: front.uuid, backImageId: `back${AUTO_UPLOAD_SUFFIX}`, backName: "back", options: { hasBuiltInBleed: true, usesDefaultCardback: false } }]);
        const back = (await db.cards.toArray()).find((c) => c.linkedFrontId === front.uuid)!;
        expect(back).toMatchObject({ hasBuiltInBleed: true, autoBleed: true });
        // Other pictures give declared cards, with no field at all
        const [declared, copy] = await addCards([
            { name: "std", imageId: "scan-std", isUserUpload: true, hasBuiltInBleed: false, projectId: "p1" },
            { name: "copy of a person's choice", imageId: AUTO, isUserUpload: true, hasBuiltInBleed: true, autoBleed: false, projectId: "p1" },
        ]);
        expect("autoBleed" in (await db.cards.get(declared.uuid))!).toBe(false);
        expect(await db.cards.get(copy.uuid)).toMatchObject({ hasBuiltInBleed: true, autoBleed: false });
    });

    it("writes whether the flag is a reading together with the flag when a card's picture is replaced", async () => {
        await db.images.bulkAdd([image(AUTO, TAROT_READY), image("remote", SCAN), image("x-auto", SCAN)]);
        await db.user_images.bulkAdd([{ hash: AUTO, data: new Blob(["x"]), type: "image/png", createdAt: 1 }, { hash: "x-auto", data: new Blob(["y"]), type: "image/png", createdAt: 1 }]);
        const [c] = await addCards([{ name: "c", imageId: "x-auto", isUserUpload: true, projectId: "p1" }]);
        expect((await db.cards.get(c.uuid))!.autoBleed).toBe(true);
        // A catalogue picture: declared by its source, no longer a reading
        await changeCardArtwork("x-auto", "remote", (await db.cards.get(c.uuid))!, false, undefined, undefined, undefined, false);
        const catalogue = (await db.cards.get(c.uuid))!;
        expect(catalogue.hasBuiltInBleed).toBe(false);
        expect(catalogue.autoBleed).toBeUndefined();
        expect(isAutomaticBleed(catalogue)).toBe(false);
        // An Auto upload from the library, with the library's flag: automatic again
        await changeCardArtwork("remote", AUTO, catalogue, false, undefined, undefined, undefined, false);
        expect(await db.cards.get(c.uuid)).toMatchObject({ imageId: AUTO, hasBuiltInBleed: false, autoBleed: true });
        // A card back: declared
        await changeCardArtwork(AUTO, "cardback_1700_abc", (await db.cards.get(c.uuid))!, false, undefined, undefined, undefined, true);
        const back = (await db.cards.get(c.uuid))!;
        expect(back.hasBuiltInBleed).toBe(true);
        expect(back.autoBleed).toBeUndefined();
    });

    it("prepares again the open project's cards only", async () => {
        await db.cards.bulkAdd([card("a", "one"), card("b", "two"), card("empty", undefined as unknown as string), card("c", "three", { projectId: "p2" })]);
        expect((await projectCardsWithPictures("p1")).map((c) => c.uuid).sort()).toEqual(["a", "b"]);
        expect((await projectCardsWithPictures("p2")).map((c) => c.uuid)).toEqual(["c"]);
        expect(await projectCardsWithPictures(null)).toEqual([]);
    });

    it("looks for a picture's size once: a miss is kept on the record", async () => {
        const png = (w: number, h: number) => {
            const b = new Uint8Array(33);
            b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
            new DataView(b.buffer).setUint32(16, w);
            new DataView(b.buffer).setUint32(20, h);
            return new Blob([b], { type: "image/png" });
        };
        await db.images.bulkAdd([
            { id: "remote", refCount: 1 } as Image,
            { id: "stored", refCount: 1, originalBlob: png(902, 1492) } as Image,
            { id: "broken", refCount: 1, originalBlob: new Blob([new Uint8Array(40)]) } as Image,
        ]);
        expect(sizeNotLookedFor(await db.images.get("remote"))).toBe(true);
        expect(await backfillSourceSize("remote")).toBeNull();
        // The miss is on the record, so the next run does not look again
        expect(await db.images.get("remote")).toMatchObject({ sourceWidth: 0, sourceHeight: 0 });
        expect(sizeNotLookedFor(await db.images.get("remote"))).toBe(false);
        expect(await backfillSourceSize("broken")).toBeNull();
        expect(sizeNotLookedFor(await db.images.get("broken"))).toBe(false);
        // (the test database does not keep a file's bytes: the record is handed over with them)
        const get = vi.spyOn(db.images, "get").mockResolvedValueOnce({ id: "stored", refCount: 1, originalBlob: png(902, 1492) } as Image);
        expect(await backfillSourceSize("stored")).toEqual({ sourceWidth: 902, sourceHeight: 1492 });
        get.mockRestore();
        expect(await db.images.get("stored")).toMatchObject({ sourceWidth: 902, sourceHeight: 1492 });
        expect(sizeNotLookedFor(undefined)).toBe(false);
        // A size of 0 x 0 is "not known" to every reader
        expect(cardPictureShape(card("r", "remote", { hasBuiltInBleed: true }), STANDARD, (await db.images.get("remote"))!).shape).toBe("card-with-bleed");
    });
});
