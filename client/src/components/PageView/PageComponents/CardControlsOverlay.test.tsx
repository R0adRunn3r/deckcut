/** What a card with no picture says and opens: the search, the cards it can be, or its picture asked for again. */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DndContext } from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";
import { useArtworkModalStore } from "@/store/artworkModal";
import type { CardOption } from "@/types";
import { usePictureFailures } from "@/store/pictureFailures";
import { useSelectionStore } from "@/store/selection";
import { CardControlsOverlay, type CardControlLayout } from "./CardControlsOverlay";

const show = (card: CardOption, more: Partial<CardControlLayout> = {}) => render(
    <DndContext>
        <SortableContext items={[card.uuid]}>
            <CardControlsOverlay
                cardLayouts={[{ card, globalIndex: 0, screenX: 0, screenY: 0, width: 100, height: 140, hasImage: false, ...more }]}
                allCards={[card]} containerWidth={500} containerHeight={500} scrollContainerRef={{ current: null }} zoom={1} setContextMenu={() => undefined}
            />
        </SortableContext>
    </DndContext>,
);
const card = (more: Partial<CardOption>): CardOption => ({ uuid: "a", name: "Captain Nell", order: 10, isUserUpload: false, ...more });

describe("a card with no picture on the page", () => {
    afterEach(() => useArtworkModalStore.getState().closeModal());

    it("that waits for a choice says so on a button, which opens the window with no search over it", () => {
        show(card({ awaitsChoice: true, lookupError: "4 cards have this name" }));
        expect(screen.getByText("4 cards have this name")).toBeInTheDocument();
        expect(screen.getByText(/Captain Nell/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Click to choose" }));
        expect(useArtworkModalStore.getState()).toMatchObject({ open: true, initialOpenAdvancedSearch: false, card: { uuid: "a" } });
    });

    describe("because it could not be loaded", () => {
        afterEach(() => act(() => {
            usePictureFailures.getState().clear();
            useSelectionStore.setState({ flippedCards: new Set() });
        }));
        const spins = () => !!document.querySelector(".animate-spin");
        const says = () => screen.queryByText("The picture could not be loaded") !== null;

        it("says so and asks for it again; while it is on its way it spins, and it shows no words once it is there", () => {
            const view = show(card({ imageId: "picture" }));
            expect([spins(), says()]).toEqual([true, false]);
            act(() => usePictureFailures.getState().noteFailed("picture"));
            expect([spins(), says()]).toEqual([false, true]);
            fireEvent.click(screen.getByRole("button", { name: "Try again" }));
            expect(usePictureFailures.getState().askedAgain).toEqual({ imageIds: ["picture"] });
            expect(useArtworkModalStore.getState().open).toBe(false);
            expect([spins(), says()]).toEqual([true, false]);
            act(() => usePictureFailures.getState().noteFailed("picture"));
            expect(says()).toBe(true);
            view.unmount();
            show(card({ imageId: "picture" }), { hasImage: true });
            expect([spins(), says()]).toEqual([false, false]);
        });

        it("is told of the side in view", () => {
            const back = card({ uuid: "b", name: "The other side", imageId: "back-picture", linkedFrontId: "a" });
            act(() => usePictureFailures.getState().noteFailed("back-picture"));
            show(card({ imageId: "picture" }), { back });
            expect([spins(), says()]).toEqual([true, false]);
            act(() => useSelectionStore.setState({ flippedCards: new Set(["a"]) }));
            expect(says()).toBe(true);
            expect(screen.getByText("“The other side”")).toBeInTheDocument();
            fireEvent.click(screen.getByRole("button", { name: "Try again" }));
            expect(usePictureFailures.getState().askedAgain).toEqual({ imageIds: ["back-picture"] });
        });
    });

    it("that was not found opens with the search, as ever", () => {
        show(card({ lookupError: "Card not found." }));
        expect(screen.queryByRole("button", { name: "Click to choose" })).toBeNull();
        fireEvent.click(screen.getByText("Click to replace"));
        expect(useArtworkModalStore.getState()).toMatchObject({ open: true, initialOpenAdvancedSearch: true });
    });
});
