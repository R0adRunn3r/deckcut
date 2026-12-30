/**
 * Imports a share link's cards into a project. The import can stop at any moment and resume in this
 * page or another: its progress is stored in `Project.linkImport`, in the same transaction as each
 * card. Resuming asks only for missing entries and does not overwrite the user's changes.
 *
 * Projects are removed only through `removeUntouched`.
 */
import { db, type Json, type Project } from "@/db";
import { flushPendingSettingsSave, getPersistableSettings, isProjectInUse, showStoredSettings, useProjectStore } from "@/store/projectStore";
import { migrateLegacySettings, settingsAsLoaded, useSettingsStore, type LegacySettingsState } from "@/store/settings";
import type { CardOption } from "../../../shared/types";
import { usableCardback } from "./cardbackLibrary";
import { deleteCard, rebalanceCardOrders } from "./dbUtils";
import type { ImportIntent } from "./importParsers";
import { ImportOrchestrator } from "./ImportOrchestrator";
import { BOTH_SIDES, type ImportRecorder, type OpenSides } from "./importRecorder";
import { changesTo, contentOf, fingerprint, hashOfSettings, isUntouched, producedState, sidesOf } from "./shareSync";

type LinkImport = NonNullable<Project["linkImport"]>;

export interface LinkToImport {
    /** Hash of the link's content (linkHash) */
    link: string;
    /** `entry` is required on each */
    intents: ImportIntent[];
    /** Applies the link's settings to the open project */
    applySettings: () => void;
    defaultCardback?: { id: string; name: string };
}

export interface LinkImportResult {
    /** Every entry has its answer, and the project belongs to the link */
    complete: boolean;
    /** Entries requested in this run */
    asked: number;
    /** Entries still without an answer */
    missing: number;
}

const isOpen = (projectId: string) => useProjectStore.getState().currentProjectId === projectId;

const recordOf = (projectId: string) => db.projects.get(projectId);

/** Settings are saved with a delay: call this before comparing a project with what is stored. */
async function saveIfOpen(projectId: string): Promise<void> {
    if (isOpen(projectId)) await flushPendingSettingsSave();
}

const lockOf = (projectId: string) => `deckcut:link-import:${projectId}`;

/** Holds a shared lock during `work`, so that other pages can see the import; the browser releases it if this page closes. */
async function whileImporting<T>(projectId: string, work: () => Promise<T>): Promise<T> {
    let begun = false;
    try {
        if (navigator.locks) return await navigator.locks.request(lockOf(projectId), { mode: "shared" }, () => { begun = true; return work(); });
    } catch (e) {
        if (begun) throw e;
        // Locks are not available to this page
    }
    return work();
}

/** Whether any page is importing into the project; false when the browser cannot tell. */
async function isBeingImported(projectId: string): Promise<boolean> {
    try {
        const { held } = await navigator.locks.query();
        return !!held?.some((lock) => lock.name === lockOf(projectId));
    } catch {
        return false;
    }
}

async function createLinkProject(name: string, { link, intents }: LinkToImport, { shareId, replaces }: { shareId?: string; replaces?: LinkImport["replaces"] }): Promise<string> {
    const linkImport: LinkImport = {
        link,
        order: [...intents].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((intent) => intent.entry!),
        done: {}, waiting: {}, cards: {}, madeWith: {}, ...(replaces ? { replaces } : {}),
    };
    const id = await useProjectStore.getState().createProject(name, { linkImport, ...(shareId ? { shareId } : {}) });
    // Stored complete, as opening the project would store them: any later difference is a choice of the user
    const settings = settingsAsLoaded(migrateLegacySettings((await recordOf(id))!.settings as LegacySettingsState)) as unknown as Json;
    await db.projects.update(id, { linkImport: { ...linkImport, madeWith: settings }, settings });
    return id;
}

/** Undefined when the link already has a project, which another page may have just created. */
export function projectForLink(shareId: string, name: string, what: LinkToImport): Promise<string | undefined> {
    return db.transaction("rw", db.projects, db.userPreferences, async () => {
        if (await db.projects.where("shareId").equals(shareId).count() > 0) return undefined;
        return await createLinkProject(name, what, { shareId });
    });
}

async function stored(uuid: string) {
    const card = await db.cards.get(uuid);
    const back = card?.linkedBackId ? await db.cards.get(card.linkedBackId) : undefined;
    return card && { card, sides: sidesOf(card, back) };
}

/** The sides unchanged since the import last wrote them; undefined when the card is gone. */
async function openSides(state: LinkImport, uuid: string): Promise<OpenSides | undefined> {
    const now = await stored(uuid);
    const written = state.cards[uuid];
    return now && { front: now.sides.front === written?.front, back: now.sides.back === written?.back };
}

/** Records the sides the import has just written. The others keep their old record, so that the user's changes to them stay detectable. */
async function note(state: LinkImport, uuid: string, written: OpenSides = BOTH_SIDES): Promise<void> {
    const now = (await stored(uuid))?.sides;
    if (!now) return;
    const before = state.cards[uuid];
    state.cards[uuid] = { front: written.front || !before ? now.front : before.front, back: written.back || !before ? now.back : before.back };
}

async function takeBack(state: LinkImport, uuid: string): Promise<void> {
    await deleteCard(uuid);
    delete state.cards[uuid];
}

async function putAt(card: CardOption, order: number): Promise<void> {
    await db.cards.update(card.uuid, { order });
    if (card.linkedBackId) await db.cards.update(card.linkedBackId, { order });
}

/**
 * Places a new card between the present cards of the entries before and after it in the link.
 * Its own `order` is not reliable once cards were moved or their orders rebalanced.
 */
async function placeAmong(state: LinkImport, entry: number, uuid: string): Promise<void> {
    const card = await db.cards.get(uuid);
    if (!card) return;
    const at = state.order.indexOf(entry);
    const nearest = async (from: number, step: 1 | -1): Promise<number | undefined> => {
        for (let i = from; i >= 0 && i < state.order.length; i += step) {
            const other = state.done[state.order[i]] || state.waiting[state.order[i]];
            const there = other && other !== uuid ? await db.cards.get(other) : undefined;
            if (there) return there.order;
        }
        return undefined;
    };
    const before = await nearest(at - 1, -1) ?? -Infinity;
    const after = await nearest(at + 1, 1) ?? Infinity;
    if ((card.order > before && card.order < after) || before >= after) return;
    await putAt(card, after === Infinity ? before + 5 : before === -Infinity ? after - 5 : (before + after) / 2);
}

function recorderFor(projectId: string, link: string): ImportRecorder {
    /** `otherwise` runs when the project is not in this import: another page finished it, or the project was detached from the link */
    const update = async <T>(change: (state: LinkImport) => Promise<T>, otherwise: () => Promise<T>): Promise<T> => {
        const state = (await recordOf(projectId))?.linkImport;
        if (state?.link !== link) return otherwise();
        const result = await change(state);
        await db.projects.update(projectId, { linkImport: state });
        return result;
    };
    return {
        write: (work) => db.transaction("rw", [db.cards, db.images, db.cardbacks, db.user_images, db.projects], async () => {
            if (!(await recordOf(projectId))) throw new Error("The project the link's cards were for has been deleted.");
            return await work();
        }),
        waiting: (entry, uuid) => update(async (state) => {
            const before = state.waiting[entry];
            if (entry in state.done || before) {
                await deleteCard(uuid);
                return before ?? uuid;
            }
            await placeAmong(state, entry, uuid);
            await note(state, uuid);
            state.waiting[entry] = uuid;
            return uuid;
        }, async () => { await deleteCard(uuid); return uuid; }),
        open: (entry, uuid) => update(async (state) => {
            if (entry in state.done) return undefined;
            const sides = await openSides(state, uuid);
            if (!sides) {
                delete state.waiting[entry];
                state.done[entry] = "";
            }
            return sides;
        }, async () => undefined),
        answered: (entry, uuid, answer, written) => update(async (state) => {
            if (entry in state.done) {
                if (state.done[entry] !== uuid) await deleteCard(uuid);
                return state.done[entry] === uuid;
            }
            const waiting = state.waiting[entry];
            if (waiting && waiting !== uuid) {
                if (answer === "unavailable") { await deleteCard(uuid); return false; }
                delete state.waiting[entry];
                const sides = await openSides(state, waiting);
                if (!sides?.front || !sides.back) {
                    // The user removed or edited the placeholder: the entry counts as done
                    await deleteCard(uuid);
                    state.done[entry] = "";
                    return false;
                }
                const { order } = (await db.cards.get(waiting))!;
                await takeBack(state, waiting);
                await putAt((await db.cards.get(uuid))!, order);
            } else if (!waiting) {
                await placeAmong(state, entry, uuid);
            }
            await note(state, uuid, written);
            if (answer === "unavailable") {
                state.waiting[entry] = uuid;
            } else {
                delete state.waiting[entry];
                state.done[entry] = uuid;
            }
            return true;
        }, async () => { await deleteCard(uuid); return false; }),
    };
}

/** Opens the project, because an import works on the open one, and returns its record. */
async function openForImport(projectId: string): Promise<Project> {
    // The user may open another project at the same moment
    for (let attempt = 0; attempt < 5; attempt++) {
        if (!isOpen(projectId)) await useProjectStore.getState().switchProject(projectId);
        const project = await recordOf(projectId);
        if (!project) throw new Error("The project the link's cards are for has been deleted.");
        if (isOpen(projectId)) return project;
    }
    throw new Error("The project the link's cards are for could not be opened.");
}

/** Gives the project the link's settings once, except those the user has changed since it was created. */
async function giveSettings(projectId: string, { link, applySettings, defaultCardback }: LinkToImport): Promise<void> {
    // Must run before a card gets the back: it stores the back's name and bleed in the library
    if (defaultCardback) await usableCardback(defaultCardback.id, defaultCardback.name);
    const { linkImport, settings: stored } = await openForImport(projectId);
    if (linkImport?.link !== link) return;
    const onScreen = () => getPersistableSettings(useSettingsStore.getState());
    const madeWith = linkImport.madeWith as object;
    if (linkImport.settings) {
        // Another page may have applied them after this one opened the project, and left it out of date
        const shown = hashOfSettings(onScreen());
        if (shown === hashOfSettings(madeWith) && !linkImport.settings.includes(shown)) showStoredSettings(stored);
        return;
    }

    // The link's settings are applied to the initial ones; the user's changes go back on top
    const chosenHere = changesTo(onScreen(), madeWith);
    useSettingsStore.getState().loadProjectSettings(madeWith);
    applySettings();
    const given = onScreen();
    useSettingsStore.setState(chosenHere);
    const shown = onScreen();

    // Settings and their hashes are stored together, so that no other page takes them for the user's changes
    const now = await db.transaction("rw", db.projects, async () => {
        const project = await recordOf(projectId);
        if (project?.linkImport?.link !== link || project.linkImport.settings) return project?.settings;
        const settings = { ...given, ...changesTo(project.settings as object, madeWith), ...chosenHere } as unknown as Json;
        // streamCards sets sortBy to "manual" at the first card
        const hashes = [given, { ...given, sortBy: "manual" }].map(hashOfSettings);
        await db.projects.update(projectId, { settings, linkImport: { ...project.linkImport, settings: hashes } });
        return settings;
    });
    if (!now || !isOpen(projectId)) return;
    const chosenSince = changesTo(onScreen(), shown);
    showStoredSettings(now);
    useSettingsStore.setState(chosenSince);
}

/**
 * Opens the project and imports the link's missing entries. Once complete, an update replaces the
 * project it is for. Rejects when the import fails; what had arrived stays, with its record.
 */
export function importLink(projectId: string, shareId: string, what: LinkToImport, onArrived?: () => void): Promise<LinkImportResult> {
    return whileImporting(projectId, async () => {
        const { link, intents } = what;
        await giveSettings(projectId, what);

        // Placeholders the user edited or removed count as done
        const done = await db.transaction("rw", db.cards, db.projects, async () => {
            const { linkImport } = (await recordOf(projectId)) ?? {};
            if (linkImport?.link !== link) return undefined;
            for (const entry of Object.keys(linkImport.waiting).map(Number)) {
                const sides = await openSides(linkImport, linkImport.waiting[entry]);
                if (sides?.front && sides.back) continue;
                delete linkImport.waiting[entry];
                linkImport.done[entry] = "";
            }
            await db.projects.update(projectId, { linkImport });
            return linkImport.done;
        });
        const asked = done ? intents.filter((intent) => !(intent.entry! in done)) : [];
        if (asked.length > 0) {
            await openForImport(projectId);
            const { finished } = await ImportOrchestrator.process(asked, { onComplete: onArrived, recorder: recorderFor(projectId, link) });
            await finished;
        }

        await finishImport(projectId, shareId, what);
        // Read again: another page may have finished it, or the project may be detached or deleted
        const { linkImport, lastSyncedLink } = (await recordOf(projectId)) ?? {};
        const missing = linkImport?.link === link ? missingOf(linkImport, intents) : 0;
        return { complete: !linkImport && lastSyncedLink === link, asked: asked.length, missing };
    });
}

const missingOf = ({ done }: LinkImport, intents: readonly ImportIntent[]) => intents.filter((intent) => !(intent.entry! in done)).length;

/** Once every entry has its answer: records the project as in sync, unless the user has changed it, and lets an update replace the old project. */
async function finishImport(projectId: string, shareId: string, { link, intents }: LinkToImport): Promise<void> {
    const isComplete = (project: Project | undefined): project is Project => project?.linkImport?.link === link && missingOf(project.linkImport, intents) === 0;
    if (!isComplete(await recordOf(projectId))) return;
    // Opening a project does this too: done now, so that opening it later does not count as a change
    await rebalanceCardOrders(projectId);
    await saveIfOpen(projectId);
    const project = await recordOf(projectId);
    if (!project) return;
    const produced = await producedState(project, link);
    const replaces = project.linkImport?.replaces;
    await db.transaction("rw", db.cards, db.projects, async () => {
        const now = await recordOf(projectId);
        if (!isComplete(now)) return;
        // `produced` was read before this transaction: it must still match what is stored
        const untouched = await isUntouched(now) && produced.lastSyncedContent === fingerprint(await contentOf(now));
        await db.projects.update(projectId, {
            linkImport: undefined,
            ...(untouched ? produced : { lastSyncedHash: undefined, lastSyncedLink: link, lastSyncedContent: undefined }),
            ...(replaces ? await takePlaceOf(replaces, shareId, now) : {}),
        });
    });
}

/** Removes or detaches the link's old projects and returns the fields the update takes from the one it replaces. Must run in the transaction that finishes the import. */
async function takePlaceOf(replaces: NonNullable<LinkImport["replaces"]>, shareId: string, update: Project): Promise<Partial<Project>> {
    const before = await recordOf(replaces.id);
    // Both were renamed: the update cannot take the old title, so the old project stays
    const keepsTitle = !!before && before.name !== replaces.name && update.name !== replaces.name;
    for (const { id } of await db.projects.where("shareId").equals(shareId).toArray()) {
        if (id !== update.id && ((keepsTitle && id === before.id) || !(await removeUntouched(id)))) await letGo(id);
    }
    if (!before || await recordOf(before.id)) return { shareId };
    return { shareId, createdAt: before.createdAt, ...(update.name === replaces.name ? { name: before.name } : {}) };
}

/** An unfinished update is created with the name of the project it is for: another name is the user's. */
const isRenamed = ({ name, linkImport }: Project): boolean => !!linkImport?.replaces && name !== linkImport.replaces.name;

/**
 * Deletes a project if the user has not changed it and it is not open here (an open project can hold
 * work that is not stored yet). Returns true also when it does not exist. The only place where the
 * app deletes a project by itself, so the check must stay in the deleting transaction.
 */
function removeUntouched(projectId: string): Promise<boolean> {
    return db.transaction("rw", db.cards, db.projects, async () => {
        const project = await recordOf(projectId);
        if (!project) return true;
        if (isRenamed(project) || !(await isUntouched(project)) || isProjectInUse(projectId)) return false;
        await db.cards.where("projectId").equals(projectId).delete();
        await db.projects.delete(projectId);
        return true;
    });
}

/** Detaches the project from its link: it becomes an ordinary project. */
const letGo = (projectId: string) => db.projects.update(projectId, { linkImport: undefined, shareId: undefined });

const updatesOf = (projectId: string) => db.projects.filter((project) => project.linkImport?.replaces?.id === projectId).toArray();

/** Deletes interrupted updates of a project, except `but`; those the user has changed are detached instead. */
export async function clearUnfinishedUpdates(replaces: string, but?: string): Promise<void> {
    for (const { id } of await updatesOf(replaces)) {
        if (id === but || await isBeingImported(id)) continue;
        await saveIfOpen(id);
        if (!(await removeUntouched(id)) && !isProjectInUse(id)) await letGo(id);
    }
    await useProjectStore.getState().loadProjects();
}

/** For a start without a link: when the open project is an interrupted update that the user has not changed, opens the project it was for. */
export async function takeUpOpenProject(): Promise<void> {
    const projectId = useProjectStore.getState().currentProjectId;
    const replaces = projectId ? (await recordOf(projectId))?.linkImport?.replaces : undefined;
    if (projectId && replaces && !(await isBeingImported(projectId))) await goBack(projectId, replaces.id);
}

/** Abandons an update and opens the project it was for, unless the user has changed the update. */
async function goBack(projectId: string, before: string): Promise<void> {
    await saveIfOpen(projectId);
    const { switchProject, loadProjects } = useProjectStore.getState();
    const project = await recordOf(projectId);
    if (project && isOpen(projectId) && !isRenamed(project) && await isUntouched(project)) await switchProject(before);
    // Another page may still complete the same update
    if (!(await isBeingImported(projectId)) && !(await removeUntouched(projectId))) await letGo(projectId);
    await loadProjects();
}

/** The project to import a new version into: an unchanged one already begun for the same version, else a new one. */
function projectOfUpdate(before: Project, what: LinkToImport): Promise<string> {
    return db.transaction("rw", db.cards, db.projects, db.userPreferences, async () => {
        for (const begun of await updatesOf(before.id)) {
            if (begun.linkImport?.link === what.link && await isUntouched(begun)) return begun.id;
        }
        return await createLinkProject(before.name, what, { replaces: { id: before.id, name: before.name } });
    });
}

export type UpdateOutcome =
    /** The new version replaced the old project */
    | { is: "replaced" }
    /** The old project was changed or is open: both are kept */
    | { is: "beside" }
    /** The import was incomplete: the old project is unchanged */
    | { is: "failed" }
    /** The import was incomplete and the old project was deleted meanwhile: the link keeps the incomplete one */
    | { is: "partial"; missing: number };

/**
 * Imports a new version of a link into a separate project, which replaces the old one only when it is
 * complete and the old one is exactly as its import left it.
 */
export async function updateFromLink(before: Project, shareId: string, what: LinkToImport): Promise<UpdateOutcome> {
    const { switchProject, loadProjects } = useProjectStore.getState();
    const projectId = await projectOfUpdate(before, what);
    await switchProject(projectId);
    await clearUnfinishedUpdates(before.id, projectId);

    let result: LinkImportResult | undefined;
    try {
        result = await importLink(projectId, shareId, what);
    } catch (e) {
        console.error("[Share] The new version of the link could not be imported:", e);
    }
    if (result?.complete) {
        await loadProjects();
        return { is: await recordOf(before.id) ? "beside" : "replaced" };
    }

    if (await recordOf(before.id)) {
        await goBack(projectId, before.id);
        return { is: "failed" };
    }
    const partial = await db.transaction("rw", db.projects, async () => {
        const { linkImport } = (await recordOf(projectId)) ?? {};
        if (!linkImport) return undefined;
        await db.projects.update(projectId, { shareId, linkImport: { ...linkImport, replaces: undefined } });
        return linkImport;
    });
    await loadProjects();
    return partial ? { is: "partial", missing: missingOf(partial, what.intents) } : { is: "failed" };
}
