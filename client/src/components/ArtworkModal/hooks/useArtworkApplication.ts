import { useCallback, useEffect, useRef } from "react";
import { addRemoteImage, changeCardArtwork, createLinkedBackCard } from "@/helpers/dbUtils";
import {
    getMpcAutofillImageUrl,
    type MpcAutofillCard,
} from "@/helpers/mpcAutofillApi";
import type { UploadLibraryItem } from "@/helpers/uploadLibrary";
import { defaultCardBack } from "@/helpers/defaultCardback";
import { useProjectStore } from "@/store";
import { useSelectionStore } from "@/store/selection";
import { useToastStore } from "@/store/toast";
import { useArtworkModalStore } from "@/store/artworkModal";
import { useSettingsStore } from "@/store/settings";
import { gameModule } from "@/games/registry";
import { isSecondFacePicture, ownerOfPicture } from "@/games/descriptions";
import { CatalogueUnavailable } from "@/games/shared/failures";
import { pictureOf } from "@/games/shared/transfer";
import type { Printing } from "@/games/types";
import { faceKey, newChoice, type Choice } from "../choiceOrder";
import { othersWaitingWith, waitsWith } from "../waitingCards";
import { chooseCard, undoableChooseCard, type ChosenCard } from "@/helpers/undoableActions";
import { parseImageIdFromUrl } from "@/helpers/imageHelper";
import { ImportOrchestrator } from "@/helpers/ImportOrchestrator";
import { handleAutoImportTokens } from "@/helpers/tokenImportHelper";
import { db } from "@/db";
import type { CardOption, ImageSource } from "../../../../../shared/types";
import { debugLog } from "@/helpers/debug";

type Side = "front" | "back";
type CardMetadata = NonNullable<Parameters<typeof changeCardArtwork>[6]>;

/** A face a choice applies to. */
interface Target {
    /** Uuid of the card's front */
    front: string;
    side: Side;
    /** Uuid of the modal's card, when this one awaits the same choice: written only while it still does... */
    waitsWith?: string;
    /** ...or did when the choice was made: anything written on it since is an earlier choice for the same cards */
    asShown?: boolean;
}

interface NewPicture {
    /** A picture already stored (an upload); otherwise it is stored from `addresses` */
    imageId?: string;
    addresses?: string[];
    source?: ImageSource;
    /** Absent: the face keeps its name */
    name?: string;
    hasBuiltInBleed?: boolean;
    metadata?: CardMetadata;
    /** The picture is another card's: its record keeps this one address */
    replacing?: boolean;
}

interface NewFront extends NewPicture {
    /**
     * The back that comes with the front. "none": the new card has one face, so a back that was the previous
     * card's second face becomes the default card back again. Absent: the backs stay as they are.
     */
    back?: NewPicture | "none";
}

interface UseArtworkApplicationProps {
    activeCard: CardOption | null | undefined;
    modalCard: CardOption | null;
    selectedFace: Side;
    applyToAll: boolean;
    /** A choice also applies to the other cards that await the same one */
    withOthersWaiting: boolean;
    secondFaceName?: string | null;
    /** Shows a picture as chosen before it is applied */
    showChosen: (cardUuid: string, artId: string, choice: Choice) => void;
    /** Called when the choice has been applied or has failed: the card shows its stored picture again */
    forgetChosen: (choice: Choice) => void;
    clearPreview: (cardUuid: string) => void;
    handleFaceTabChange: (face: Side) => void;
}

const NOT_CHANGED = "The picture was not changed.";

function failureText(error: unknown): string {
    return error instanceof CatalogueUnavailable ? `${NOT_CHANGED} ${error.message}` : `${NOT_CHANGED} Try again.`;
}

const sameName = (a: string | undefined, b: string | undefined) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** For a back that comes with its front: it carries only a name and a picture, so every other field is cleared. */
const NO_CARD_DATA: CardMetadata = {
    set: undefined, number: undefined, ref: undefined, variant: undefined, lang: undefined, rarity: undefined, colors: undefined,
    cmc: undefined, type_line: undefined, mana_cost: undefined, token_parts: undefined, needs_token: undefined, isToken: undefined,
    attributes: undefined,
};

/** After a back is written, the choice stays on screen this long, until the live query has read it again */
const BACK_READ_AGAIN_MS = 250;

/** Must run inside the choice's transaction. */
async function givePicture(card: CardOption, picture: NewPicture, metadata?: CardMetadata): Promise<void> {
    // changeCardArtwork adds the reference
    const imageId = picture.imageId ?? await addRemoteImage(picture.addresses ?? [], 0, picture.source as ImageSource);
    if (!imageId) return;
    await changeCardArtwork(
        card.imageId, imageId, card, false, picture.name, picture.replacing ? [imageId] : undefined,
        picture.metadata || metadata ? { ...picture.metadata, ...metadata } : undefined,
        picture.hasBuiltInBleed, undefined, picture.source,
    );
}

const idOfPicture = (picture: NewPicture) => picture.imageId ?? (picture.addresses?.[0] ? parseImageIdFromUrl(picture.addresses[0]) : undefined);

/** Writes on the back the front has, or on a new one. Must run inside the choice's transaction. */
async function giveBack(front: CardOption, picture: NewPicture): Promise<void> {
    const linked = front.linkedBackId ? await db.cards.get(front.linkedBackId) : undefined;
    const back = linked ?? await db.cards.get(await createLinkedBackCard(front.uuid, undefined, picture.name ?? "Back"));
    if (back) await givePicture(back, picture, { usesDefaultCardback: false });
}

export function useArtworkApplication({
    activeCard,
    modalCard,
    selectedFace,
    applyToAll,
    withOthersWaiting,
    secondFaceName,
    showChosen,
    forgetChosen,
    clearPreview,
    handleFaceTabChange,
}: UseArtworkApplicationProps) {
    // A ref, for answers that arrive after the user has switched face
    const faceNow = useRef(selectedFace);
    useEffect(() => {
        faceNow.current = selectedFace;
    }, [selectedFace]);

    /**
     * By the uuid of the modal's card, the other cards written with it because they awaited the same choice.
     * Until the modal shows the updated card, another choice for it still applies to all of them.
     */
    const givenTogether = useRef(new Map<string, Set<string>>());
    useEffect(() => {
        givenTogether.current.clear();
    }, [modalCard]);

    /**
     * The faces a choice applies to, decided when it is made and not when its answer arrives:
     * - several cards selected: the front of each;
     * - a card that awaits a choice: with it, the others that await the same one, never a card that has a picture;
     * - "apply to all": the same face of every card of that name in the project;
     * - otherwise the face on screen.
     */
    const facesChosenFor = useCallback(
        (choice: Choice, front: CardOption, side: Side): Promise<Target[]> => {
            const own: Target = { front: front.uuid, side };
            const claim = (targets: Target[]) => {
                choice.claim(targets.map((target) => faceKey(target.front, target.side)));
                return targets;
            };
            claim([own]);

            const selected = useSelectionStore.getState().selectedCards;
            if (side === "front" && selected.size > 1 && modalCard && selected.has(modalCard.uuid)) {
                const uuids = Array.from(selected);
                choice.claim(uuids.map((uuid) => faceKey(uuid, "front")));
                return db.cards.bulkGet(uuids).then((cards) => cards.flatMap((card) => (card && !card.linkedFrontId ? [{ front: card.uuid, side }] : [])));
            }
            if (side === "front" && front.awaitsChoice) {
                if (!withOthersWaiting) return Promise.resolve([own]);
                const together = (shown: Iterable<string>, others: Iterable<string> = []) => {
                    const asShown = new Set(shown);
                    return claim([own, ...Array.from(new Set([...asShown, ...others]), (uuid): Target => ({ front: uuid, side, waitsWith: front.uuid, asShown: asShown.has(uuid) }))]);
                };
                // The cards already known are claimed at once, so that a choice made during the lookup below counts as later for them
                const known = useArtworkModalStore.getState().allCards.filter((card) => card.uuid !== front.uuid && waitsWith(card, front)).map((card) => card.uuid);
                const given = givenTogether.current.get(front.uuid) ?? [];
                together([...known, ...given]);
                // givenTogether is read again: the previous choice may be written during the lookup
                return othersWaitingWith(front).then((others) => together([...known, ...given, ...givenTogether.current.get(front.uuid) ?? []], others.map((card) => card.uuid)));
            }
            if (!applyToAll) return Promise.resolve([own]);

            return db.cards.where("name").equals(front.name).toArray().then((cards) => {
                const others = cards
                    .filter((card) => card.projectId === front.projectId && !(side === "back" && card.linkedFrontId))
                    .map((card): Target => (card.linkedFrontId ? { front: card.linkedFrontId, side: "back" } : { front: card.uuid, side }))
                    .filter((target) => target.front !== own.front || target.side !== own.side);
                return claim([own, ...others]);
            });
        },
        [modalCard, applyToAll, withOthersWaiting],
    );

    /** Whether a back is the front's second face, rather than something the user chose instead. */
    const cameWithFront = useCallback(
        (front: CardOption, back: CardOption) => {
            const owner = ownerOfPicture(back.imageId);
            if (!owner || back.usesDefaultCardback) return false;
            return isSecondFacePicture(back.imageId) || (front.uuid === modalCard?.uuid && sameName(back.name, secondFaceName ?? undefined));
        },
        [modalCard?.uuid, secondFaceName],
    );

    /**
     * Writes a choice on its faces in one transaction, reading each card again there and skipping the faces
     * that have a later choice. The writes on cards that awaited a choice are one undo step.
     * Returns the number of cards changed.
     */
    const applyChoice = useCallback(
        async (choice: Choice, targets: Target[], picture: NewFront, onlyWithoutPicture = false): Promise<number> => {
            const defaultBack = picture.back === "none" ? await defaultCardBack() : undefined;
            /** Does nothing when a back has been chosen for the card since. */
            const giveBackWithFront = async (front: CardOption) => {
                const backKey = faceKey(front.uuid, "back");
                if (!picture.back || !choice.stands(backKey)) return;
                const back = front.linkedBackId ? await db.cards.get(front.linkedBackId) : undefined;
                if (picture.back === "none") {
                    if (!back || !cameWithFront(front, back) || !defaultBack) return;
                    await givePicture(
                        back,
                        { imageId: defaultBack.id, name: defaultBack.name, hasBuiltInBleed: defaultBack.hasBuiltInBleed },
                        { ...NO_CARD_DATA, usesDefaultCardback: true },
                    );
                } else {
                    // On the other cards, a card back or an upload the user put there stays
                    const onPurpose = front.uuid !== modalCard?.uuid && back && !back.usesDefaultCardback && !!back.imageId && !cameWithFront(front, back);
                    if (onPurpose) return;
                    await giveBack(front, { ...picture.back, metadata: NO_CARD_DATA });
                }
                choice.wrote(backKey);
            };
            const pictureIds = [picture, ...(picture.back && picture.back !== "none" ? [picture.back] : [])].map(idOfPicture);
            const chosen: ChosenCard[] = [];
            const written = await db.transaction("rw", db.cards, db.images, db.cardbacks, db.user_images, async () => {
                const fronts: string[] = [];
                for (const target of targets) {
                    const front = await db.cards.get(target.front);
                    const key = faceKey(target.front, target.side);
                    if (!front || !choice.stands(key) || (onlyWithoutPicture && front.imageId)) continue;
                    if (target.waitsWith) {
                        if (!front.awaitsChoice && !target.asShown) continue;
                        const together = givenTogether.current.get(target.waitsWith) ?? new Set();
                        givenTogether.current.set(target.waitsWith, together.add(front.uuid));
                    }
                    fronts.push(front.uuid);
                    if (target.side === "back") {
                        await giveBack(front, picture);
                        continue;
                    }
                    const write = async () => {
                        await givePicture(front, picture);
                        await giveBackWithFront(front);
                    };
                    // The modal's card may still show as waiting after an earlier choice: each choice is then its own undo step
                    const isForWaiting = front.awaitsChoice || !!target.waitsWith || (front.uuid === modalCard?.uuid && !!modalCard.awaitsChoice);
                    const kept = isForWaiting ? await chooseCard(front, pictureIds, write) : await write();
                    if (kept) chosen.push(kept);
                }
                return fronts;
            });
            // The undo history belongs to the open project
            const openProject = useProjectStore.getState().currentProjectId;
            undoableChooseCard(chosen.filter(({ after }) => after.front.projectId === openProject));
            for (const stored of await db.cards.bulkGet(written)) {
                if (stored) useArtworkModalStore.getState().updateCard(stored);
            }
            return written.length;
        },
        [modalCard, cameWithFront],
    );

    const announce = useCallback(
        (cardUuid: string, side: Side, changed: number) => {
            // Not flipped when the user has since switched to the other face of the same card
            const elsewhere = useArtworkModalStore.getState().card?.uuid !== cardUuid;
            if (elsewhere || faceNow.current === side) {
                useSelectionStore.getState().setFlipped([cardUuid], side === "back");
            }
            handleAutoImportTokens({ silent: true });
            const toastId = useToastStore.getState().addToast({
                type: "success",
                message: changed > 1 || applyToAll ? `Art applied to ${changed} card${changed === 1 ? "" : "s"}` : "Art applied successfully",
                dismissible: false,
            });
            setTimeout(() => useToastStore.getState().removeToast(toastId), 2000);
        },
        [applyToAll],
    );

    /**
     * Gives the card a printing of its game's catalogue: the picture of the face that was shown and the card data,
     * with the other face as its back when the printing has two.
     *
     * @param options.keepName the card keeps its name when the printing is one of its own
     * @param options.replacing the printing is another card, shown as a preview
     * @param options.guess an automatic guess: applied only to a front with no picture and no choice by the user
     */
    const handleSelectPrinting = useCallback(
        async (
            picked: Printing,
            face: 0 | 1 = 0,
            options: { keepName?: boolean; replacing?: boolean; guess?: Choice } = {},
        ) => {
            if (!activeCard || !modalCard) return;
            const game = gameModule(picked.ref.game);
            const source = game.sources.find((s) => s.id === picked.ref.source) ?? game.sources[0];
            const pickedUrl = pictureOf(game, picked, "full", face);
            debugLog("[ArtworkModal] handleSelectPrinting:", {
                picture: pickedUrl?.substring(0, 80),
                print: picked.ref,
                face,
                activeCardName: activeCard.name,
            });
            if (!source || !pickedUrl) {
                clearPreview(activeCard.uuid);
                return;
            }
            const side = options.guess ? "front" : selectedFace;
            const shown = activeCard;
            const choice = options.guess ?? newChoice();
            const targets = options.guess
                ? Promise.resolve([{ front: modalCard.uuid, side } as Target])
                : facesChosenFor(choice, modalCard, side);
            showChosen(shown.uuid, pickedUrl, choice);
            let applied = 0;
            try {
                const context = {
                    lang: useSettingsStore.getState().globalLanguage ?? "en",
                    options: {},
                    preferredSets: [],
                };
                const full = game.catalogue?.complete ? await game.catalogue.complete(picked, context) : picked;
                const fields = game.toCard(full);
                const ownPrinting = !!options.keepName && game.catalogue?.cardPictures !== "name-search";
                const faceName = face === 1 ? full.faces?.[1]?.name ?? picked.faces?.[1]?.name : undefined;
                const faces = await targets;
                // One of the card's own printings leaves its name; the other cards take it
                const name = faceName ?? (ownPrinting ? (faces.length > 1 ? shown.name : undefined) : fields.name);
                const backName = full.faces && full.faces.length > 1 ? full.faces[1].name : undefined;
                const backUrl = side === "front" && backName !== undefined ? pictureOf(game, full, "full", 1) : undefined;
                applied = await applyChoice(choice, faces, {
                    addresses: [pickedUrl],
                    source: source.id as ImageSource,
                    name,
                    metadata: {
                        set: fields.set,
                        number: fields.number,
                        rarity: fields.rarity,
                        lang: fields.lang,
                        colors: fields.colors,
                        cmc: fields.cmc,
                        type_line: fields.type_line,
                        mana_cost: fields.mana_cost,
                        token_parts: fields.token_parts,
                        needs_token: fields.needs_token,
                        isToken: shown.isToken || fields.isToken || false,
                        // Set and number alone would name the card's front
                        ref: side === "back" ? `${fields.ref ?? full.ref.id}${face === 1 ? "/back" : ""}` : fields.ref,
                        variant: fields.variant,
                        attributes: fields.attributes,
                    },
                    replacing: options.replacing,
                    ...(backUrl
                        ? { back: { addresses: [backUrl], source: source.id as ImageSource, name: backName || "Back" } }
                        : options.replacing && side === "front" ? { back: "none" as const } : {}),
                }, !!options.guess);
                if (applied) announce(modalCard.uuid, side, applied);
                else choice.drop();
            } catch (e) {
                console.error("Failed to resolve artwork selection:", e);
                debugLog("Failed to resolve artwork selection:", e);
                const stood = choice.stands(faceKey(modalCard.uuid, side));
                choice.drop();
                // Silent for a guess, and for a choice that a later one has replaced
                if (stood && !options.guess) useToastStore.getState().showErrorToast(failureText(e));
            } finally {
                if (applied && side === "back") setTimeout(() => forgetChosen(choice), BACK_READ_AGAIN_MS);
                else forgetChosen(choice);
                clearPreview(shown.uuid);
            }
        },
        [activeCard, modalCard, selectedFace, facesChosenFor, applyChoice, announce, showChosen, forgetChosen, clearPreview],
    );

    /**
     * Gives the card a picture of its game's second source, with the card data found for its name.
     * @param options.replacing the picture was searched for as another card's
     */
    const handleSelectMpcArt = useCallback(
        async (card: MpcAutofillCard, options: { replacing?: boolean } = {}) => {
            debugLog("[ArtworkModal] handleSelectMpcArt:", {
                cardIdentifier: card.identifier,
                cardName: card.name,
                activeCardName: activeCard?.name,
                activeCardUuid: activeCard?.uuid,
            });
            if (!activeCard || !modalCard) {
                debugLog(
                    "[ArtworkModal] handleSelectMpcArt: no activeCard, returning early",
                );
                return;
            }
            const side = selectedFace;
            const shown = activeCard;
            const choice = newChoice();
            const targets = facesChosenFor(choice, modalCard, side);
            showChosen(shown.uuid, getMpcAutofillImageUrl(card.identifier), choice);
            let applied = 0;
            try {
                const projectId =
                    activeCard.projectId || useProjectStore.getState().currentProjectId!;
                const { cardsToAdd, backCardTasks } = await ImportOrchestrator.resolveCommunityPicture(
                    { name: card.name, mpcId: card.identifier, quantity: 1, isToken: activeCard.isToken || false },
                    projectId,
                );
                const resolved = cardsToAdd[0];
                debugLog("[ArtworkModal] handleSelectMpcArt resolved:", {
                    resolvedName: resolved?.name,
                    resolvedImageId: resolved?.imageId,
                    cardsToAddLength: cardsToAdd.length,
                    backCardTasksLength: backCardTasks?.length,
                });
                if (!resolved?.imageId) throw new Error(`No picture for ${card.name}`);
                const task = backCardTasks.at(0);
                const anotherCard = !!options.replacing && !sameName(resolved.name, shown.name);
                applied = await applyChoice(choice, await targets, {
                    imageId: resolved.imageId,
                    source: resolved.source,
                    name: resolved.name,
                    hasBuiltInBleed: resolved.hasBuiltInBleed,
                    metadata: {
                        isToken: resolved.isToken,
                        token_parts: resolved.token_parts,
                        needs_token: resolved.needs_token,
                        set: resolved.set,
                        number: resolved.number,
                        rarity: resolved.rarity,
                        lang: resolved.lang,
                        colors: resolved.colors,
                        cmc: resolved.cmc,
                        type_line: resolved.type_line,
                        mana_cost: resolved.mana_cost,
                        ref: undefined,
                        variant: undefined,
                        attributes: undefined,
                        // A back never has card data of its own
                        needsEnrichment: side === "front" && !!resolved.needsEnrichment,
                    },
                    ...(side !== "front" ? {} : task
                        ? { back: { imageId: task.backImageId, name: task.backName, hasBuiltInBleed: task.hasBuiltInBleed, source: task.source } }
                        : anotherCard ? { back: "none" as const } : {}),
                });
                if (applied) announce(modalCard.uuid, side, applied);
                else choice.drop();
                debugLog("[ArtworkModal] handleSelectMpcArt: completed", { applied });
            } catch (e) {
                console.error("Failed to resolve MPC selection:", e);
                debugLog("Failed to resolve MPC selection:", e);
                const stood = choice.stands(faceKey(modalCard.uuid, side));
                choice.drop();
                if (stood) useToastStore.getState().showErrorToast(failureText(e));
            } finally {
                if (applied && side === "back") setTimeout(() => forgetChosen(choice), BACK_READ_AGAIN_MS);
                else forgetChosen(choice);
            }
        },
        [activeCard, modalCard, selectedFace, facesChosenFor, applyChoice, announce, showChosen, forgetChosen],
    );

    const handleSelectUploadLibraryArt = useCallback(
        async (upload: UploadLibraryItem) => {
            if (!activeCard || !modalCard) {
                console.warn(
                    `[ArtworkModal] handleSelectUploadLibraryArt aborted because activeCard or modalCard is missing.`,
                );
                return;
            }
            const pictureOfUpload = (item: { hash: string; displayName?: string; canonicalCardName?: string; hasBuiltInBleed?: boolean }, untitled?: string): NewPicture => ({
                imageId: item.hash,
                name: item.displayName || item.canonicalCardName || untitled,
                hasBuiltInBleed: item.hasBuiltInBleed ?? false,
            });
            // Uploads linked as the two faces of a card are applied together
            const isPair = !!upload.linkedFrontHash || !!upload.linkedBackHash;
            const side: Side = isPair ? "front" : selectedFace;
            const choice = newChoice();
            const targets = facesChosenFor(choice, modalCard, side);
            if (isPair) choice.claim([faceKey(modalCard.uuid, "back")]);
            clearPreview(activeCard.uuid);
            showChosen(activeCard.uuid, upload.hash, choice);
            let applied = 0;
            try {
                let front = pictureOfUpload(upload);
                let back: NewPicture | undefined;
                if (upload.linkedFrontHash) {
                    const partner = await db.user_images.get(upload.linkedFrontHash);
                    if (partner) {
                        back = front;
                        front = pictureOfUpload(partner, "Untitled Front");
                    }
                } else if (upload.linkedBackHash) {
                    const partner = await db.user_images.get(upload.linkedBackHash);
                    if (partner) back = pictureOfUpload(partner, "Untitled Back");
                }
                applied = await applyChoice(choice, await targets, {
                    ...front,
                    metadata: upload.canonicalCardSet
                        ? { set: upload.canonicalCardSet, number: upload.canonicalCardNumber, ref: undefined, variant: undefined, attributes: undefined }
                        : undefined,
                    ...(back ? { back } : {}),
                });
                if (!applied) {
                    choice.drop();
                    return;
                }
                // Shows the face that was clicked, if the modal is still on this card
                const faceToShow: Side = upload.linkedFrontHash ? "back" : upload.linkedBackHash ? "front" : side;
                if (faceToShow !== faceNow.current && isPair && useArtworkModalStore.getState().card?.uuid === modalCard.uuid) {
                    faceNow.current = faceToShow;
                    handleFaceTabChange(faceToShow);
                }
                announce(modalCard.uuid, faceToShow, applied);
            } catch (e) {
                console.error("Failed to use the upload:", e);
                choice.drop();
                useToastStore.getState().showErrorToast(failureText(e));
            } finally {
                if (applied && selectedFace === "back") setTimeout(() => forgetChosen(choice), BACK_READ_AGAIN_MS);
                else forgetChosen(choice);
            }
        },
        [
            activeCard,
            modalCard,
            selectedFace,
            facesChosenFor,
            applyChoice,
            announce,
            clearPreview,
            showChosen,
            forgetChosen,
            handleFaceTabChange,
        ],
    );

    return {
        handleSelectPrinting,
        handleSelectMpcArt,
        handleSelectUploadLibraryArt,
        selectedUploadId: activeCard?.isUserUpload ? activeCard?.imageId : undefined,
    };
}
