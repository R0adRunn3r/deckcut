/**
 * The notice after a change of game speaks of the cards a person sees: each
 * card counts once, not once more for the back every card has.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { db } from "@/db";
import { DecklistUploader } from "./DecklistUploader";
import { useSettingsStore } from "@/store/settings";
import { useProjectStore } from "@/store/projectStore";
import { useGameChangeNoticeStore } from "@/store/gameChangeNotice";
import { DEFAULT_GAME } from "@/games/registry";
import type { CardOption } from "../../../../shared/types";

const card = (uuid: string, extra: Partial<CardOption> = {}): CardOption =>
    ({ uuid, name: uuid, order: 1, isUserUpload: true, projectId: "notice-project", ...extra }) as CardOption;

beforeEach(async () => {
    await db.cards.clear();
    useSettingsStore.getState().resetSettings();
    useSettingsStore.setState({ activeTcg: DEFAULT_GAME });
    useProjectStore.setState({ currentProjectId: "notice-project" });
});

describe("the notice after a change of game", () => {
    it("counts the fronts, not their backs", async () => {
        await db.cards.bulkAdd([
            card("a", { linkedBackId: "a-back" }), card("a-back", { linkedFrontId: "a" }),
            card("b", { linkedBackId: "b-back" }), card("b-back", { linkedFrontId: "b" }),
            card("other-project", { projectId: "elsewhere" }),
        ]);
        render(<DecklistUploader cardCount={4} />);
        // A notice that holds for the settings as they are: the size followed the game
        act(() => {
            useSettingsStore.setState({ cardSizePreset: "japanese", cardWidthMm: 59, cardHeightMm: 86, cardCornerRadiusMm: 3 });
            useGameChangeNoticeStore.getState().show({
                kind: "size-changed",
                game: DEFAULT_GAME,
                size: { widthMm: 59, heightMm: 86, cornerRadiusMm: 3 },
                previous: { widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5, preset: "standard", columns: 3, rows: 3, gridAdjustedForCardSize: null },
            });
        });
        expect(await screen.findByText("The 2 cards already here now print at 59 × 86 mm, this game's usual size.")).toBeInTheDocument();
    });
});
