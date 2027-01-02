/** A project saved to a file and opened again, with the real database. */
import "fake-indexeddb/auto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { db, type Json } from "@/db";
import { useProjectStore } from "@/store/projectStore";
import { ImageSource, type CardOption } from "../../../shared/types";
import { ProjectFileError, isProjectFile, openProjectFile, projectFileName, saveProjectFile } from "./projectFile";
import { readStoredZip, writeStoredZip } from "./storedZip";
import { storeBlobsAsTheyAre } from "./blobsInDatabase.testutil";

const fixture = (name: string, type: string) => new Blob([new Uint8Array(fs.readFileSync(path.resolve(__dirname, "../../tests/fixtures", name)))], { type });
const bytesOf = async (blob: Blob) => Array.from(new Uint8Array(await blob.arrayBuffer()));

const HARBOR = "a".repeat(64) + "-std";
const TIDE = "b".repeat(64) + "-mpc";
const OWN_BACK = "cardback_1700000000000_lantern";
const CATALOGUE = "https://pictures.lantern-tide.example/keeper.png";
const BUILTIN_BACK = "cardback_builtin_deckcut";

const SETTINGS = {
    columns: 4, rows: 2, dpi: 600, bleedEdgeWidth: 2, pageSizePreset: "Letter", defaultCardbackId: OWN_BACK,
    twoSidedPrinting: true, perCardBackOffsets: { 2: { x: 0.5, y: -0.25, rotation: 0 } }, sortBy: "manual",
} satisfies Record<string, Json>;

const CARDS: CardOption[] = [
    { uuid: "harbor", name: "Harbor Watch", order: 10, isUserUpload: true, imageId: HARBOR, source: ImageSource.UploadLibrary, linkedBackId: "harbor-back", overrides: { brightness: 12, darkenUseGlobalSettings: false } as CardOption["overrides"], bleedMode: "generate", generateBleedMm: 1.5 },
    { uuid: "harbor-back", name: "Lantern", order: 10, isUserUpload: false, imageId: OWN_BACK, source: ImageSource.Cardback, linkedFrontId: "harbor", usesDefaultCardback: true },
    { uuid: "tide", name: "Rising Tide", order: 20, isUserUpload: true, imageId: TIDE, source: ImageSource.UploadLibrary, hasBuiltInBleed: true, bleedMode: "existing", existingBleedMm: 3, linkedBackId: "tide-back" },
    { uuid: "tide-back", name: "Deckcut", order: 20, isUserUpload: false, imageId: BUILTIN_BACK, source: ImageSource.Cardback, linkedFrontId: "tide", usesDefaultCardback: false },
    { uuid: "keeper", name: "Keeper of the Light", order: 30, isUserUpload: false, imageId: CATALOGUE, set: "lan", number: "7", game: "lantern-tide", attributes: { crew: 2 } },
    { uuid: "tide-again", name: "Rising Tide", order: 40, isUserUpload: true, imageId: TIDE, source: ImageSource.UploadLibrary, hasBuiltInBleed: true },
];

async function addPictures() {
    await db.user_images.bulkAdd([
        { hash: HARBOR, data: fixture("harbor-watch.png", "image/png"), type: "image/png", createdAt: 1, displayName: "Harbor Watch", isFavorite: true },
        { hash: TIDE, data: fixture("rising-tide-bleed.jpg", "image/jpeg"), type: "image/jpeg", createdAt: 2, displayName: "Rising Tide", hasBuiltInBleed: true },
    ]);
    await db.cardbacks.add({ id: OWN_BACK, originalBlob: fixture("dark-test.png", "image/png"), displayName: "Lantern", hasBuiltInBleed: true, source: ImageSource.Cardback, exportDpi: 300 });
}

let restoreClone = () => { };
beforeAll(() => {
    restoreClone = storeBlobsAsTheyAre();
});
afterAll(() => restoreClone());

beforeEach(async () => {
    for (const table of [db.cards, db.images, db.projects, db.user_images, db.cardbacks]) await table.clear();
    await db.projects.add({ id: "p", name: "Lantern Tide", createdAt: 1, lastOpenedAt: 1, cardCount: 0, settings: SETTINGS, shareId: "shared", lastSyncedHash: "h" });
    await db.cards.bulkAdd(CARDS.map((card) => ({ ...card, projectId: "p" })));
    await addPictures();
    useProjectStore.setState({ currentProjectId: null, projects: [] });
});

/** Cards in sheet order, with what identifies the copy replaced by the card's place in it. */
async function comparable(projectId: string) {
    const cards = (await db.cards.where("projectId").equals(projectId).toArray()).sort((a, b) => a.order - b.order || Number(!!a.linkedFrontId) - Number(!!b.linkedFrontId));
    const place = new Map(cards.map((card, i) => [card.uuid, i]));
    return cards.map(({ uuid: _uuid, projectId: _projectId, linkedFrontId, linkedBackId, ...card }) => ({
        ...card,
        front: linkedFrontId === undefined ? undefined : place.get(linkedFrontId),
        back: linkedBackId === undefined ? undefined : place.get(linkedBackId),
    }));
}

describe("a project saved and opened again", () => {
    it("is a new project with the same settings, cards, order, backs and adjustments", async () => {
        const saved = await saveProjectFile("p");
        expect(saved).toMatchObject({ fileName: "Lantern Tide.deckcut", cards: 4, pictures: 3, withoutPicture: 0 });

        const opened = await openProjectFile(saved.blob);
        expect(opened).toMatchObject({ name: "Lantern Tide (2)", cards: 4, pictures: 3, unknownGame: true });
        expect(opened.projectId).not.toBe("p");

        const project = (await db.projects.get(opened.projectId))!;
        expect(project.settings).toEqual(SETTINGS);
        expect(project.shareId).toBeUndefined();
        expect(project.lastSyncedHash).toBeUndefined();
        expect(await comparable(opened.projectId)).toEqual(await comparable("p"));
        expect(useProjectStore.getState().projects.map(({ name }) => name).sort()).toEqual(["Lantern Tide", "Lantern Tide (2)"]);
    });

    it("leaves the project it was saved from as it was", async () => {
        const before = { project: await db.projects.get("p"), cards: await db.cards.where("projectId").equals("p").toArray() };
        await openProjectFile((await saveProjectFile("p")).blob);
        expect({ project: await db.projects.get("p"), cards: await db.cards.where("projectId").equals("p").toArray() }).toEqual(before);
    });

    it("brings its pictures byte for byte to a browser that has none of them", async () => {
        const { blob } = await saveProjectFile("p");
        for (const table of [db.cards, db.projects, db.user_images, db.cardbacks]) await table.clear();

        const opened = await openProjectFile(blob);
        expect(opened.name).toBe("Lantern Tide");
        const harbor = (await db.user_images.get(HARBOR))!;
        const tide = (await db.user_images.get(TIDE))!;
        expect(await bytesOf(harbor.data)).toEqual(await bytesOf(fixture("harbor-watch.png", "image/png")));
        expect(await bytesOf(tide.data)).toEqual(await bytesOf(fixture("rising-tide-bleed.jpg", "image/jpeg")));
        expect(harbor).toMatchObject({ type: "image/png", displayName: "Harbor Watch" });
        expect(harbor.isFavorite).toBeUndefined();
        expect(tide).toMatchObject({ type: "image/jpeg", hasBuiltInBleed: true });

        const back = (await db.cardbacks.get(OWN_BACK))!;
        expect(await bytesOf(back.originalBlob!)).toEqual(await bytesOf(fixture("dark-test.png", "image/png")));
        expect(back).toMatchObject({ displayName: "Lantern", hasBuiltInBleed: true, exportDpi: 300, source: ImageSource.Cardback });
        expect(await comparable(opened.projectId)).toHaveLength(CARDS.length);
    });

    it("holds the pictures as files any zip tool shows, and no catalogue picture", async () => {
        const entries = await readStoredZip((await saveProjectFile("p")).blob);
        expect([...entries.keys()]).toEqual(["project.json", "pictures/0001.png", "pictures/0002.jpg", "cardbacks/0001.png"]);
    });

    it("does not store again a picture that is already here, and numbers the copies' names", async () => {
        const { blob } = await saveProjectFile("p");
        await openProjectFile(blob);
        const third = await openProjectFile(blob);
        expect(third.name).toBe("Lantern Tide (3)");
        expect(await db.user_images.count()).toBe(2);
        expect((await db.user_images.get(HARBOR))!.createdAt).toBe(1);
        expect(await db.cards.count()).toBe(CARDS.length * 3);
    });

    it("saves the changes of the last second when the project is the open one", async () => {
        useProjectStore.setState({ currentProjectId: "p" });
        await expect(saveProjectFile("p")).resolves.toMatchObject({ cards: 4 });
    });

    it("tells how many cards have lost their own picture", async () => {
        await db.user_images.delete(TIDE);
        expect(await saveProjectFile("p")).toMatchObject({ pictures: 2, withoutPicture: 2 });
    });
});

describe("a card back that did not come with the file", () => {
    it("is replaced by the built-in one when it is not stored here", async () => {
        await db.cardbacks.update(OWN_BACK, { originalBlob: undefined });
        const { blob } = await saveProjectFile("p");
        await db.cardbacks.clear();

        const opened = await openProjectFile(blob);
        const back = (await db.cards.where("projectId").equals(opened.projectId).toArray()).find((card) => card.name === "Deckcut" && card.order === 10)!;
        expect(back).toMatchObject({ imageId: BUILTIN_BACK, hasBuiltInBleed: true });
        expect(((await db.projects.get(opened.projectId))!.settings as typeof SETTINGS).defaultCardbackId).toBe(BUILTIN_BACK);
    });
});

/** A file with the given project.json and further entries. */
async function fileWith(manifest: unknown, more: { path: string; data: Blob }[] = []) {
    return writeStoredZip([{ path: "project.json", data: new Blob([typeof manifest === "string" ? manifest : JSON.stringify(manifest)]) }, ...more]);
}

const VALID = { format: "deckcut-project", version: 1, app: "0.1.0", savedAt: "2027-01-01T00:00:00.000Z", name: "From a file", settings: {}, cards: [], pictures: [], cardbacks: [] };

describe("a file that cannot be opened", () => {
    const problemOf = async (file: Blob) => {
        const error = await openProjectFile(file).then(() => undefined, (e: unknown) => e);
        expect(error).toBeInstanceOf(ProjectFileError);
        return (error as ProjectFileError).problem;
    };
    const untouched = async () => {
        expect(await db.projects.count()).toBe(1);
        expect(await db.cards.count()).toBe(CARDS.length);
    };

    it("opens when it is well formed (the base of the cases below)", async () => {
        expect(await openProjectFile(await fileWith(VALID))).toMatchObject({ name: "From a file", cards: 0, unknownGame: false });
    });

    it.each([
        ["a picture", fixture("harbor-watch.png", "image/png")],
        ["an empty file", new Blob([])],
    ])("%s is not a project file", async (_what, file) => {
        expect(await problemOf(file)).toBe("invalid");
        await untouched();
    });

    it("a zip of something else is not a project file", async () => {
        expect(await problemOf(await writeStoredZip([{ path: "notes.txt", data: new Blob(["hello"]) }]))).toBe("invalid");
        expect(await problemOf(await fileWith("not json"))).toBe("invalid");
        expect(await problemOf(await fileWith({ ...VALID, format: "another-project" }))).toBe("invalid");
        expect(await problemOf(await fileWith({ ...VALID, cards: [{ name: "No id" }] }))).toBe("invalid");
        expect(await problemOf(await fileWith({ ...VALID, settings: [] }))).toBe("invalid");
        await untouched();
    });

    it("a file of a later format says so", async () => {
        expect(await problemOf(await fileWith({ ...VALID, version: 2, cards: "whatever a later version writes" }))).toBe("newer");
        await untouched();
    });

    it("a file that lacks one of its pictures is damaged", async () => {
        const manifest = { ...VALID, pictures: [{ path: "pictures/0001.png", record: { hash: "c".repeat(64), type: "image/png" } }] };
        expect(await problemOf(await fileWith(manifest))).toBe("invalid");
        await untouched();
    });

    it("a damaged picture leaves nothing of the file behind", async () => {
        const first = "c".repeat(64);
        const second = "d".repeat(64);
        const manifest = {
            ...VALID,
            cards: [{ uuid: "x", name: "X", order: 10, isUserUpload: true, imageId: first }],
            pictures: [{ path: "pictures/0001.png", record: { hash: first, type: "image/png" } }, { path: "pictures/0002.png", record: { hash: second, type: "image/png" } }],
        };
        const pictures = [{ path: "pictures/0001.png", data: fixture("harbor-watch.png", "image/png") }, { path: "pictures/0002.png", data: fixture("dark-test.png", "image/png") }];
        const whole = new Uint8Array(await (await fileWith(manifest, pictures)).arrayBuffer());
        // The last bytes before the directory belong to the second picture
        const directory = whole.length - 22 - new DataView(whole.buffer).getUint32(whole.length - 22 + 12, true);
        whole[directory - 5] ^= 0xff;

        expect(await problemOf(new Blob([whole]))).toBe("invalid");
        await untouched();
        expect(await db.user_images.get(first)).toBeUndefined();
        expect(await db.user_images.count()).toBe(2);
    });
});

describe("what a file says is not taken on trust", () => {
    it("a setting of the wrong type is left to its default", async () => {
        const opened = await openProjectFile(await fileWith({ ...VALID, settings: { columns: "four", rows: 5, dpi: null, perCardBackOffsets: [1], somethingOlder: "kept" } }));
        expect((await db.projects.get(opened.projectId))!.settings).toEqual({ rows: 5, dpi: null, somethingOlder: "kept" });
    });

    it("a card keeps no link to a card that is not in the file", async () => {
        const opened = await openProjectFile(await fileWith({ ...VALID, cards: [{ uuid: "x", name: "X", order: 10, isUserUpload: false, linkedBackId: "gone", projectId: "p" }] }));
        const [card] = await db.cards.where("projectId").equals(opened.projectId).toArray();
        expect(card.linkedBackId).toBeUndefined();
        expect(card.uuid).not.toBe("x");
    });
});

describe("file names", () => {
    it("are the project's name without what a file system refuses", () => {
        expect(projectFileName("Lantern Tide")).toBe("Lantern Tide.deckcut");
        expect(projectFileName('Tide: "Rising" / part 2?')).toBe("Tide_ _Rising_ _ part 2_.deckcut");
        expect(projectFileName("  ..  ")).toBe("project.deckcut");
    });

    it("are told by their extension", () => {
        expect(isProjectFile({ name: "Lantern Tide.DECKCUT" })).toBe(true);
        expect(isProjectFile({ name: "Lantern Tide.deckcut.png" })).toBe(false);
    });
});
