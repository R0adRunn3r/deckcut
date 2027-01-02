/**
 * Project files (.deckcut): a zip with `project.json` and the original pictures that exist only on the
 * user's device, their uploads and their own card backs. Pictures of catalogues are not included: a card
 * keeps its reference and the picture is fetched again, as after any change of project.
 */
import { db, type Cardback, type Json, type Project, type UserImage } from "@/db";
import { flushPendingSettingsSave, useProjectStore } from "@/store/projectStore";
import { PROJECT_SETTINGS_DEFAULTS } from "@/store/settings";
import { isKnownGame } from "@/games/registry";
import { ImageSource, type CardOption } from "../../../shared/types";
import { BUILTIN_CARDBACKS, invalidateCardbackUrl, usableCardback } from "./cardbackLibrary";
import { isCommunityCardback } from "./defaultCardback";
import { sortCards } from "./dbUtils";
import { isQuotaExceededError } from "./storageQuota";
import { ZipTooLargeError, ZipUnreadableError, readStoredZip, writeStoredZip, type ZipEntry, type ZipInput } from "./storedZip";
import { generateUUID } from "./uuid";

export const PROJECT_FILE_EXTENSION = ".deckcut";

const FORMAT = "deckcut-project";
/** Raised when an older version of the app could no longer read the file */
const VERSION = 1;
const MANIFEST = "project.json";

type StoredPicture = Omit<UserImage, "data" | "isFavorite">;
type StoredCardback = Pick<Cardback, "id" | "displayName" | "hasBuiltInBleed" | "exportDpi"> & { type: string };

interface ProjectFileData {
    format: typeof FORMAT;
    version: number;
    /** Version of the app that wrote the file */
    app: string;
    savedAt: string;
    name: string;
    settings: Record<string, Json>;
    /** In sheet order, without their project id */
    cards: CardOption[];
    pictures: { path: string; record: StoredPicture }[];
    cardbacks: { path: string; record: StoredCardback }[];
}

export type ProjectFileProblem = "invalid" | "newer" | "too-large" | "storage-full";

export class ProjectFileError extends Error {
    readonly problem: ProjectFileProblem;

    constructor(problem: ProjectFileProblem) {
        super(problem);
        this.problem = problem;
    }
}

export interface SavedProjectFile {
    blob: Blob;
    fileName: string;
    cards: number;
    pictures: number;
    /** Cards whose own picture is no longer on this device */
    withoutPicture: number;
}

export interface OpenedProjectFile {
    projectId: string;
    name: string;
    cards: number;
    pictures: number;
    /** Some cards are of a game this version does not have */
    unknownGame: boolean;
}

export function isProjectFile(file: Pick<File, "name">): boolean {
    return file.name.toLowerCase().endsWith(PROJECT_FILE_EXTENSION);
}

const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/bmp": "bmp", "image/avif": "avif" };

const pathFor = (folder: string, index: number, type: string) => `${folder}/${String(index + 1).padStart(4, "0")}.${EXTENSIONS[type] ?? "bin"}`;

export function projectFileName(projectName: string): string {
    // eslint-disable-next-line no-control-regex
    const name = projectName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "");
    return `${name || "project"}${PROJECT_FILE_EXTENSION}`;
}

const isCardback = (card: Pick<CardOption, "imageId" | "source">) => card.source === ImageSource.Cardback || !!card.imageId?.startsWith("cardback_");

/** The card backs a project's pictures must come with: neither built in nor downloadable by their id. */
function ownCardbackIds(cards: readonly CardOption[], settings: Record<string, Json>): string[] {
    const used = new Set(cards.flatMap((card) => (card.imageId && isCardback(card) ? [card.imageId] : [])));
    if (typeof settings.defaultCardbackId === "string") used.add(settings.defaultCardbackId);
    return [...used].filter((id) => !isCommunityCardback(id) && !BUILTIN_CARDBACKS.some((builtin) => builtin.id === id));
}

/** @param onProgress called with the part written so far, 0 to 1 */
export async function saveProjectFile(projectId: string, onProgress?: (done: number) => void): Promise<SavedProjectFile> {
    if (useProjectStore.getState().currentProjectId === projectId) await flushPendingSettingsSave();
    const project = await db.projects.get(projectId);
    if (!project) throw new Error(`Project ${projectId} not found`);
    const settings = (project.settings ?? {}) as Record<string, Json>;
    const cards = sortCards(await db.cards.where("projectId").equals(projectId).toArray());

    const files: ZipInput[] = [];
    const pictures: ProjectFileData["pictures"] = [];
    let withoutPicture = 0;
    for (const id of new Set(cards.flatMap((card) => (card.imageId && !isCardback(card) ? [card.imageId] : [])))) {
        const stored = await db.user_images.get(id);
        // An upload deleted from the library is still in the open project's prepared pictures
        const data = stored?.data ?? (cards.some((card) => card.imageId === id && card.isUserUpload) ? (await db.images.get(id))?.originalBlob : undefined);
        if (!data) {
            withoutPicture += cards.filter((card) => card.imageId === id && card.isUserUpload).length;
            continue;
        }
        const { data: _data, isFavorite: _isFavorite, ...record } = stored ?? { hash: id, data, type: data.type || "image/png", createdAt: Date.now() };
        const path = pathFor("pictures", pictures.length, record.type);
        files.push({ path, data });
        pictures.push({ path, record });
    }

    const cardbacks: ProjectFileData["cardbacks"] = [];
    for (const id of ownCardbackIds(cards, settings)) {
        const stored = await db.cardbacks.get(id);
        const data = stored?.originalBlob ?? stored?.displayBlob;
        if (!stored || !data) continue;
        const type = data.type || "image/png";
        const path = pathFor("cardbacks", cardbacks.length, type);
        files.push({ path, data });
        cardbacks.push({ path, record: { id, displayName: stored.displayName, hasBuiltInBleed: stored.hasBuiltInBleed, exportDpi: stored.exportDpi, type } });
    }

    const manifest: ProjectFileData = {
        format: FORMAT,
        version: VERSION,
        app: __APP_VERSION__,
        savedAt: new Date().toISOString(),
        name: project.name,
        settings,
        cards: cards.map(({ projectId: _projectId, ...card }) => card),
        pictures,
        cardbacks,
    };
    try {
        const blob = await writeStoredZip([{ path: MANIFEST, data: new Blob([JSON.stringify(manifest)], { type: "application/json" }) }, ...files], onProgress);
        return { blob, fileName: projectFileName(project.name), cards: cards.filter((card) => !card.linkedFrontId).length, pictures: files.length, withoutPicture };
    } catch (error) {
        throw error instanceof ZipTooLargeError ? new ProjectFileError("too-large") : error;
    }
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

const isCard = (value: unknown): value is CardOption =>
    isRecord(value) && typeof value.uuid === "string" && typeof value.name === "string" && Number.isFinite(value.order)
    && (value.imageId === undefined || typeof value.imageId === "string");

const isStored = (value: unknown, id: string): value is { path: string; record: Record<string, unknown> & { type: string } } =>
    isRecord(value) && typeof value.path === "string" && isRecord(value.record) && typeof value.record[id] === "string" && typeof value.record.type === "string";

function readManifest(text: string): ProjectFileData {
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        throw new ProjectFileError("invalid");
    }
    if (!isRecord(data) || data.format !== FORMAT || typeof data.version !== "number") throw new ProjectFileError("invalid");
    if (data.version > VERSION) throw new ProjectFileError("newer");
    const { name, settings, cards, pictures, cardbacks } = data;
    if (typeof name !== "string" || !isRecord(settings) || !Array.isArray(cards) || !cards.every(isCard)
        || !Array.isArray(pictures) || !pictures.every((picture) => isStored(picture, "hash"))
        || !Array.isArray(cardbacks) || !cardbacks.every((cardback) => isStored(cardback, "id"))) {
        throw new ProjectFileError("invalid");
    }
    return data as unknown as ProjectFileData;
}

/** Without the values whose type is not the setting's: the project then has the default instead. */
function settingsOfFile(settings: Record<string, Json>): Record<string, Json> {
    const defaults: Record<string, unknown> = PROJECT_SETTINGS_DEFAULTS;
    return Object.fromEntries(Object.entries(settings).filter(([name, value]) => {
        const usual = defaults[name];
        return usual === undefined || usual === null || value === null || (typeof value === typeof usual && Array.isArray(value) === Array.isArray(usual));
    }));
}

async function freeName(name: string): Promise<string> {
    const taken = new Set((await db.projects.toArray()).map((project) => project.name));
    let free = name.trim() || "Project";
    for (let n = 2; taken.has(free); n++) free = `${name} (${n})`;
    return free;
}

const imageType = (type: string) => (type.startsWith("image/") ? type : "image/png");

/**
 * Adds the file's project as a new one; no stored project is changed. Rejects with ProjectFileError, leaving
 * nothing of the file behind.
 * @param onProgress called with the part read so far, 0 to 1
 */
export async function openProjectFile(file: Blob, onProgress?: (done: number) => void): Promise<OpenedProjectFile> {
    let entries: Map<string, ZipEntry>;
    let manifest: ProjectFileData;
    try {
        entries = await readStoredZip(file);
        const entry = entries.get(MANIFEST);
        if (!entry) throw new ProjectFileError("invalid");
        manifest = readManifest(new TextDecoder().decode(await (await entry.read()).arrayBuffer()));
    } catch (error) {
        throw error instanceof ProjectFileError ? error : new ProjectFileError("invalid");
    }

    const stored = [...manifest.pictures, ...manifest.cardbacks];
    if (stored.some(({ path }) => !entries.has(path))) throw new ProjectFileError("invalid");
    const total = stored.reduce((sum, { path }) => sum + entries.get(path)!.size, 0);
    let read = 0;
    const passed = (path: string) => {
        read += entries.get(path)!.size;
        onProgress?.(total > 0 ? read / total : 1);
    };

    const addedPictures: string[] = [];
    const addedCardbacks: string[] = [];
    const projectId = generateUUID();
    try {
        const inFile = new Set(manifest.pictures.map(({ record }) => record.hash));
        for (const { path, record } of manifest.pictures) {
            if (!(await db.user_images.get(record.hash))) {
                const type = imageType(record.type);
                await db.user_images.add({
                    ...record,
                    type,
                    data: await entries.get(path)!.read(type),
                    createdAt: Date.now(),
                    linkedFrontHash: record.linkedFrontHash && inFile.has(record.linkedFrontHash) ? record.linkedFrontHash : undefined,
                    linkedBackHash: record.linkedBackHash && inFile.has(record.linkedBackHash) ? record.linkedBackHash : undefined,
                });
                addedPictures.push(record.hash);
            }
            passed(path);
        }

        for (const { path, record } of manifest.cardbacks) {
            const { id, type, ...known } = record;
            const here = await db.cardbacks.get(id);
            if (!here?.originalBlob && !here?.displayBlob) {
                await db.cardbacks.put({ ...here, ...known, id, originalBlob: await entries.get(path)!.read(imageType(type)), source: ImageSource.Cardback });
                invalidateCardbackUrl(id);
                addedCardbacks.push(id);
            }
            passed(path);
        }

        // A card back that is not stored here is replaced as a share link's would be
        const settings = settingsOfFile(manifest.settings);
        const backs = new Map<string, NonNullable<Awaited<ReturnType<typeof usableCardback>>>>();
        const backFor = async (id: string, name: string) => {
            const known = backs.get(id) ?? await usableCardback(id, name) ?? (await usableCardback(BUILTIN_CARDBACKS[0].id, BUILTIN_CARDBACKS[0].name))!;
            backs.set(id, known);
            return known;
        };
        if (typeof settings.defaultCardbackId === "string") {
            settings.defaultCardbackId = (await backFor(settings.defaultCardbackId, "Default")).id;
        }

        const ids = new Map(manifest.cards.map((card) => [card.uuid, generateUUID()]));
        const cards: CardOption[] = [];
        for (const card of manifest.cards) {
            const back = card.imageId && isCardback(card) ? await backFor(card.imageId, card.name) : undefined;
            const replaced = back && back.id !== card.imageId
                ? { imageId: back.id, hasBuiltInBleed: back.hasBuiltInBleed, ...(card.linkedFrontId ? { name: back.name } : {}) }
                : {};
            cards.push({
                ...card,
                ...replaced,
                uuid: ids.get(card.uuid)!,
                projectId,
                linkedFrontId: card.linkedFrontId ? ids.get(card.linkedFrontId) : undefined,
                linkedBackId: card.linkedBackId ? ids.get(card.linkedBackId) : undefined,
            });
        }

        const name = await db.transaction("rw", db.projects, db.cards, async () => {
            const project: Project = { id: projectId, name: await freeName(manifest.name), createdAt: Date.now(), lastOpenedAt: Date.now(), cardCount: cards.length, settings };
            await db.projects.add(project);
            await db.cards.bulkAdd(cards);
            return project.name;
        });
        await useProjectStore.getState().loadProjects();

        return {
            projectId,
            name,
            cards: cards.filter((card) => !card.linkedFrontId).length,
            pictures: stored.length,
            unknownGame: cards.some((card) => card.game !== undefined && !isKnownGame(card.game))
                || (settings.activeTcg !== undefined && !isKnownGame(settings.activeTcg)),
        };
    } catch (error) {
        await db.user_images.bulkDelete(addedPictures).catch(() => { });
        await db.cardbacks.bulkDelete(addedCardbacks).catch(() => { });
        if (error instanceof ProjectFileError) throw error;
        if (isQuotaExceededError(error)) throw new ProjectFileError("storage-full");
        if (error instanceof ZipUnreadableError) throw new ProjectFileError("invalid");
        throw error;
    }
}
