import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

// A test-only game whose cards are usually Japanese size, and one whose usual size is Tarot:
// no game of this version has a usual size other than the standard one
vi.mock("@/games/descriptions", async (importOriginal) => {
    const original = await importOriginal<typeof import("@/games/descriptions")>();
    const extra: Record<string, ReturnType<typeof original.gameIdentity>> = {
        "test-japanese": { id: "test-japanese", name: "Japanese Test Game", kind: "catalogue", usualCardSize: "japanese", sources: [], notices: { none: "a game made up for the test" } },
        "test-tarot": { id: "test-tarot", name: "Tarot Test Game", kind: "catalogue", usualCardSize: "tarot", sources: [], notices: { none: "a game made up for the test" } },
        "test-poker": { id: "test-poker", name: "Poker Test Game", kind: "catalogue", usualCardSize: "poker", sources: [], notices: { none: "a game made up for the test" } },
    };
    return {
        ...original,
        gameIdentity: (id: string | null | undefined) => (id && extra[id]) || original.gameIdentity(id),
        isKnownGame: (id: unknown) => (typeof id === "string" && id in extra) || original.isKnownGame(id),
    };
});

import { GameChangeNotice } from "./GameChangeNotice";
import { useSettingsStore, cardSizeOf } from "@/store/settings";
import { useGameChangeNoticeStore } from "@/store/gameChangeNotice";
import { DEFAULT_GAME } from "@/games/registry";

function startFrom(patch: Partial<ReturnType<typeof useSettingsStore.getState>> = {}) {
    useSettingsStore.getState().resetSettings();
    useSettingsStore.setState({ activeTcg: DEFAULT_GAME, ...patch });
    useGameChangeNoticeStore.getState().dismiss();
}

const notice = () => screen.queryByText(/already here|usually/);
/** The button's name keeps the size on one line (no-break spaces) */
const keep63 = /^Keep 63\s×\s88\smm$/;

beforeEach(() => startFrom());

describe("after a change of game that changed the card size", () => {
    it("says so with the number of cards, offers the earlier size back and a close button", () => {
        render(<GameChangeNotice cardCount={18} />);
        act(() => useSettingsStore.getState().setGame("test-japanese"));
        expect(screen.getByText("The 18 cards already here now print at 59 × 86 mm, this game's usual size.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: keep63 })).toBeInTheDocument();
        const close = screen.getByRole("button", { name: "Close this notice" });
        expect(close).toHaveAttribute("title", "Close this notice");
    });

    it("speaks of one card in the singular", () => {
        render(<GameChangeNotice cardCount={1} />);
        act(() => useSettingsStore.getState().setGame("test-japanese"));
        expect(screen.getByText("The card already here now prints at 59 × 86 mm, this game's usual size.")).toBeInTheDocument();
    });

    it("says nothing when there are no cards: the size simply follows the game", () => {
        render(<GameChangeNotice cardCount={0} />);
        act(() => useSettingsStore.getState().setGame("test-japanese"));
        expect(notice()).toBeNull();
        expect(cardSizeOf(useSettingsStore.getState())).toMatchObject({ widthMm: 59, heightMm: 86 });
    });

    it("speaks of the cards that were there, not of those that came since", () => {
        const empty = render(<GameChangeNotice cardCount={0} />);
        act(() => useSettingsStore.getState().setGame("test-japanese"));
        empty.rerender(<GameChangeNotice cardCount={9} />);
        expect(notice()).toBeNull();
        empty.unmount();

        startFrom();
        const some = render(<GameChangeNotice cardCount={2} />);
        act(() => useSettingsStore.getState().setGame("test-japanese"));
        some.rerender(<GameChangeNotice cardCount={9} />);
        expect(notice()).toHaveTextContent("The 2 cards already here now print at");
        some.rerender(<GameChangeNotice cardCount={1} />);
        expect(notice()).toHaveTextContent("The card already here now prints at");
    });

    it("is announced politely", () => {
        const { container } = render(<GameChangeNotice cardCount={3} />);
        act(() => useSettingsStore.getState().setGame("test-japanese"));
        expect(container.firstElementChild).toHaveAttribute("aria-live", "polite");
        expect(container.firstElementChild).toContainElement(notice());
    });

    it("puts the earlier size back with Keep, goes away, says so to screen readers and moves the focus on", () => {
        const focusAfterKeep = vi.fn();
        render(<GameChangeNotice cardCount={5} focusAfterKeep={focusAfterKeep} />);
        act(() => useSettingsStore.getState().setGame("test-japanese"));
        fireEvent.click(screen.getByRole("button", { name: keep63 }));
        expect(cardSizeOf(useSettingsStore.getState())).toMatchObject({ widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 });
        expect(useSettingsStore.getState().activeTcg).toBe("test-japanese");
        expect(notice()).toBeNull();
        expect(screen.getByText("Card size is 63 × 88 mm again.")).toHaveClass("sr-only");
        expect(focusAfterKeep).toHaveBeenCalled();
    });

    it("goes away with the close button, leaving the new size, and moves the focus on", () => {
        const focusAfterClose = vi.fn();
        render(<GameChangeNotice cardCount={5} focusAfterClose={focusAfterClose} />);
        act(() => useSettingsStore.getState().setGame("test-japanese"));
        fireEvent.click(screen.getByRole("button", { name: "Close this notice" }));
        expect(notice()).toBeNull();
        expect(cardSizeOf(useSettingsStore.getState())).toMatchObject({ widthMm: 59, heightMm: 86 });
        expect(focusAfterClose).toHaveBeenCalled();
    });

    it("is shown only while the settings are as the change left them", () => {
        render(<GameChangeNotice cardCount={5} />);
        act(() => useSettingsStore.getState().setGame("test-japanese"));
        expect(notice()).not.toBeNull();
        // Another size chosen by hand: the notice no longer holds
        act(() => { useSettingsStore.getState().setCardSizePreset("tarot"); });
        expect(notice()).toBeNull();
        act(() => { useSettingsStore.getState().setCardSizePreset("japanese"); });
        expect(notice()).not.toBeNull();
        // Another game
        act(() => useSettingsStore.setState({ activeTcg: DEFAULT_GAME }));
        expect(notice()).toBeNull();
    });

    it("writes each size in the unit it is defined in", () => {
        render(<GameChangeNotice cardCount={2} />);
        act(() => useSettingsStore.getState().setGame("test-poker"));
        expect(screen.getByText("The 2 cards already here now print at 2.5 × 3.5 in, this game's usual size.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: keep63 })).toBeInTheDocument();
    });

    it("does not come when the size was not the old game's usual one: it was chosen, and stays", () => {
        startFrom({ cardSizePreset: "poker", cardWidthMm: 63.5, cardHeightMm: 88.9, cardCornerRadiusMm: 3.175 });
        render(<GameChangeNotice cardCount={2} />);
        act(() => useSettingsStore.getState().setGame("test-japanese"));
        expect(notice()).toBeNull();
        expect(cardSizeOf(useSettingsStore.getState())).toMatchObject({ widthMm: 63.5, heightMm: 88.9 });
    });
});

describe("after a change of game whose usual size does not fit the page", () => {
    it("says the size was left as it was, and why, with a close button and no Keep", () => {
        // A 100 × 100 mm page with 1 mm bleed takes standard cards, not Tarot ones
        startFrom({ pageSizePreset: "Custom", pageSizeUnit: "mm", pageWidth: 100, pageHeight: 100 });
        render(<GameChangeNotice cardCount={4} />);
        act(() => useSettingsStore.getState().setGame("test-tarot"));
        expect(cardSizeOf(useSettingsStore.getState())).toMatchObject({ widthMm: 63, heightMm: 88 });
        const bleed = useSettingsStore.getState().bleedEdge ? " with this bleed" : "";
        expect(screen.getByText(
            `This game's cards are usually 70 × 120 mm, too tall for this page: at most ${100 - 2 * useSettingsStore.getState().bleedEdgeWidth} mm${bleed}. The card size stays 63 × 88 mm.`,
        )).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /^Keep/ })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Close this notice" }));
        expect(notice()).toBeNull();
    });

    it("comes even with no cards: the size could not follow the game", () => {
        startFrom({ pageSizePreset: "Custom", pageSizeUnit: "mm", pageWidth: 100, pageHeight: 100 });
        render(<GameChangeNotice cardCount={0} />);
        act(() => useSettingsStore.getState().setGame("test-tarot"));
        expect(screen.getByText(/^This game's cards are usually 70 × 120 mm, too tall for this page/)).toBeInTheDocument();
    });

    it("names the page by its size's name, and says when the width is what does not fit", () => {
        // Letter with 75 mm of bleed: room for 65.9 mm, enough for standard cards and not for Tarot ones
        startFrom({ bleedEdge: true, bleedEdgeWidth: 75, bleedEdgeUnit: "mm" });
        render(<GameChangeNotice cardCount={4} />);
        act(() => useSettingsStore.getState().setGame("test-tarot"));
        expect(screen.getByText("This game's cards are usually 70 × 120 mm, too wide for Letter: at most 65.9 mm with this bleed. The card size stays 63 × 88 mm.")).toBeInTheDocument();
    });
});
