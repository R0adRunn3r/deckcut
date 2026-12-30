import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/db";
import {
    computeTabLabels,
    getCurrentCardFace,
} from "@/helpers/dfcHelpers";
import { type CardOption, ImageSource } from "../../../../../shared/types";
import type { ArtSource } from "../../common/ArtSourceToggle";
import type { Image, Cardback } from "@/db";
import { gameModule } from "@/games/registry";
import { ownerOfPicture } from "@/games/descriptions";
import { artTabOf, SECOND_TAB } from "@/games/artTabs";
import { gameOfCard, projectGameOf } from "@/games/legacy";
import { pictureOf } from "@/games/shared/transfer";
import { askedOf, useCataloguePrintings } from "@/hooks/useCataloguePrintings";
import { useSettingsStore } from "@/store/settings";
import type { ArtPreview } from "./useArtworkSearch";

interface PrefetchedData {
    imageObject: Image | Cardback | null | undefined;
    linkedBackCard: CardOption | null | undefined;
}

interface UseArtworkDisplayMetadataProps {
    isModalOpen: boolean;
    modalCard: CardOption | null;
    initialFace: "front" | "back";
    selectedFace: "front" | "back";
    prefetchedData: PrefetchedData;
    preview: ArtPreview | null;
    selectedArtState: { cardUuid: string; artId: string } | null;
    setArtSource: (source: ArtSource) => void;
    setSelectedFace: (face: "front" | "back") => void;
}

export function useArtworkDisplayMetadata({
    isModalOpen,
    modalCard,
    initialFace,
    selectedFace,
    prefetchedData,
    preview,
    selectedArtState,
    setArtSource,
    setSelectedFace,
}: UseArtworkDisplayMetadataProps) {
    const linkedBackCardLive = useLiveQuery(
        () =>
            modalCard?.linkedBackId ? db.cards.get(modalCard.linkedBackId) : undefined,
        [modalCard?.linkedBackId]
    );
    // The prefetched back stands in until the live query answers
    const linkedBackCard = [linkedBackCardLive, prefetchedData?.linkedBackCard]
        .find((back) => !!back && back.uuid === modalCard?.linkedBackId) || undefined;

    const hasUploadLibraryItems = useLiveQuery(
        () => db.user_images.count().then((c) => c > 0),
        [],
        false
    );

    const projectGame = useSettingsStore((state) => projectGameOf(state));

    // Opens the second source's tab, once, for a back whose picture comes from it
    const autoSecondTabForBackImageId = useRef<string | undefined>(undefined);
    useEffect(() => {
        if (selectedFace === "back" && linkedBackCard?.imageId && modalCard) {
            if (autoSecondTabForBackImageId.current !== linkedBackCard.imageId) {
                const game = gameOfCard(modalCard, projectGame);
                if (artTabOf(game, ownerOfPicture(linkedBackCard.imageId)?.source) === SECOND_TAB) {
                    setArtSource(SECOND_TAB);
                    autoSecondTabForBackImageId.current = linkedBackCard.imageId;
                }
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedFace, linkedBackCard?.imageId, setArtSource]);

    const activeCard =
        selectedFace === "back" && linkedBackCard ? linkedBackCard : modalCard;

    const previewPrint = preview && preview.cardUuid === activeCard?.uuid ? preview.print : null;
    const previewPicture = useMemo(
        () => (previewPrint ? pictureOf(gameModule(previewPrint.ref.game), previewPrint, "full", preview?.face ?? 0) : undefined),
        [previewPrint, preview?.face]
    );

    // Read with the id it was asked for, so that "no record yet" (a project just opened) counts as an answer
    // and the modal does not stay on the previous card
    const imageRead =
        useLiveQuery(async (): Promise<{ of: string; image: Image | Cardback | null } | undefined> => {
            const imageId = activeCard?.imageId;
            if (!imageId) return undefined;
            const img = await db.images.get(imageId);
            if (img && (img.displayBlob || img.originalBlob)) {
                return { of: imageId, image: img };
            }
            if (activeCard.source === ImageSource.Cardback || imageId.startsWith('cardback_')) {
                const cb = await db.cardbacks.get(imageId);
                if (cb) {
                    return { of: imageId, image: img ? { ...cb, ...img } as typeof img : cb };
                }
            }
            return { of: imageId, image: img ?? null };
        }, [activeCard?.imageId]);
    const imageObject =
        prefetchedData?.imageObject !== undefined
            ? prefetchedData?.imageObject
            : imageRead?.of === activeCard?.imageId ? imageRead?.image ?? null : null;

    const previousBlobRef = useRef<Blob | null>(null);
    const previousUrlRef = useRef<string | null>(null);

    const processedDisplayUrl = useMemo(() => {
        const currentBlob = imageObject?.displayBlob ?? null;
        if (currentBlob === previousBlobRef.current) {
            return previousUrlRef.current;
        }
        if (previousUrlRef.current) {
            URL.revokeObjectURL(previousUrlRef.current);
        }
        const newUrl = currentBlob ? URL.createObjectURL(currentBlob) : null;
        previousBlobRef.current = currentBlob;
        previousUrlRef.current = newUrl;
        return newUrl;
    }, [imageObject?.displayBlob]);

    useEffect(() => {
        return () => {
            if (previousUrlRef.current) {
                URL.revokeObjectURL(previousUrlRef.current);
            }
        };
    }, []);

    const cardImageId = activeCard?.imageId || undefined;
    const selectedArtId =
        selectedArtState && selectedArtState.cardUuid === activeCard?.uuid
            ? selectedArtState.artId
            : null;
    const effectiveArtId = selectedArtId ?? cardImageId;

    const displayName = previewPrint?.name || activeCard?.name;

    const isImageObjectReady =
        (imageRead?.of === activeCard?.imageId) ||
        (!!imageObject && "id" in imageObject && imageObject.id === activeCard?.imageId);

    const isDataReady =
        !activeCard?.imageId || !!previewPrint || isImageObjectReady;

    const displaySelectedArtId =
        previewPicture || effectiveArtId;
    const finalProcessedDisplayUrl =
        !previewPrint && effectiveArtId === cardImageId
            ? processedDisplayUrl
            : null;

    const currentRenderProps = useMemo(
        () => ({
            modalCard,
            linkedBackCard,
            selectedFace,
            isDFC: false,
            previewPrint,
            displayName,
            displaySelectedArtId,
            finalProcessedDisplayUrl,
            displayBleedWidth: imageObject?.displayBleedWidth,
            activeCard,
        }),
        [
            modalCard,
            linkedBackCard,
            selectedFace,
            previewPrint,
            displayName,
            displaySelectedArtId,
            finalProcessedDisplayUrl,
            imageObject,
            activeCard,
        ]
    );

    const [frozenProps, setFrozenProps] = useState(currentRenderProps);

    useEffect(() => {
        if (isDataReady) {
            setFrozenProps(currentRenderProps);
        }
    }, [isDataReady, currentRenderProps]);

    const propsToRender = isDataReady ? currentRenderProps : frozenProps;

    // Whether the card has two faces is known from its printings: those of the pending replacement, else of the game's catalogue
    const shownCard = propsToRender.modalCard;
    const shownGame = shownCard ? gameOfCard(shownCard, projectGame) : projectGame;
    const twoFacedGame = gameModule(shownGame).capabilities.twoFaced;
    const shownPreview = propsToRender.previewPrint;
    const cardPrintings = useCataloguePrintings(
        shownGame,
        shownCard?.name ?? "",
        isModalOpen && twoFacedGame,
        askedOf(shownCard)
    );
    /** The faces of the stored card: those of its first printing with a picture for each */
    const ownFaceNames = useMemo(() => {
        // Candidates of an ambiguous name say nothing about the card's faces
        if (!twoFacedGame || cardPrintings.choice) return [];
        const twoFaced = cardPrintings.prints.find((print) => (print.faces?.length ?? 0) > 1 && (print.pictures?.length ?? 0) > 1);
        return twoFaced?.faces?.map((face) => face.name) ?? [];
    }, [twoFacedGame, cardPrintings.prints, cardPrintings.choice]);
    // While a front is being replaced, the faces are the new card's; replacing a back does not change them
    const newFront = shownPreview && propsToRender.activeCard?.uuid === shownCard?.uuid ? shownPreview : null;
    const faceNames = useMemo(
        () => (newFront
            ? newFront.faces && newFront.faces.length > 1 && (newFront.pictures?.length ?? 0) > 1 ? newFront.faces.map((face) => face.name) : []
            : ownFaceNames),
        [newFront, ownFaceNames]
    );

    const isUsingCardbackLibrary = propsToRender.linkedBackCard?.imageId
        ? (propsToRender.linkedBackCard.source === ImageSource.Cardback || propsToRender.linkedBackCard.imageId.startsWith('cardback_'))
        : false;

    const isDFC = faceNames.length > 1;

    propsToRender.isDFC = isDFC;

    const dfcBackFaceName = faceNames[1] || null;

    // Offered wherever the back's own pictures are listed: for a back that has one, and always for a two-faced card
    const showCardbackButton =
        selectedFace === 'back' &&
        (isDFC || (!!propsToRender.linkedBackCard && !isUsingCardbackLibrary));

    const isUploadLibraryItem = !!propsToRender.activeCard?.isUserUpload;

    const tabLabels = useMemo(
        () =>
            computeTabLabels(
                faceNames,
                propsToRender.modalCard?.name || "Card",
                propsToRender.linkedBackCard?.name
            ),
        [faceNames, propsToRender.modalCard?.name, propsToRender.linkedBackCard?.name]
    );

    /** The card whose face is settled, by the user or once automatically */
    const faceSettledFor = useRef<string | null>(null);
    const faceChosen = useCallback(() => {
        faceSettledFor.current = modalCard?.uuid ?? null;
    }, [modalCard?.uuid]);
    const currentCardFace = useMemo(
        () =>
            getCurrentCardFace(
                isDFC,
                propsToRender.modalCard?.name || "",
                dfcBackFaceName || undefined
            ),
        [isDFC, dfcBackFaceName, propsToRender.modalCard?.name]
    );

    // A card named after its second face opens on that face: once per card, and never after the user has chosen one
    const shownUuid = propsToRender.modalCard?.uuid;
    useEffect(() => {
        if (!isModalOpen) {
            faceSettledFor.current = null;
            return;
        }
        if (!isDFC || !shownUuid || shownUuid !== modalCard?.uuid || faceSettledFor.current === shownUuid) return;
        faceSettledFor.current = shownUuid;
        if (initialFace !== "back" && currentCardFace === "back") setSelectedFace("back");
    }, [isModalOpen, isDFC, shownUuid, modalCard?.uuid, currentCardFace, initialFace, setSelectedFace]);

    return {
        propsToRender,
        isDFC,
        tabLabels,
        showCardbackButton,
        isUploadLibraryItem,
        hasUploadLibraryItems,
        secondFaceName: ownFaceNames[1] ?? null,
        faceChosen,
    };
}
