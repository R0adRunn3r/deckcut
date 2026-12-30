import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { db } from "@/db";
import { useProjectStore } from "@/store/projectStore";
import { setServerStatusForTests } from "@/store/serverStatus";
import { ImageSource, type CardOption } from "../../../shared/types";
import { useMpcOptionsVisible } from "./useMpcOptionsVisible";

const card = (uuid: string, projectId: string, source: CardOption["source"]): CardOption => ({
    uuid, name: uuid, order: 1, isUserUpload: false, projectId, source,
});

describe("useMpcOptionsVisible", () => {
    beforeEach(async () => {
        await db.cards.clear();
        useProjectStore.setState({ currentProjectId: "open" });
    });

    it("is true while a server is reachable", () => {
        const { result } = renderHook(() => useMpcOptionsVisible());
        expect(result.current).toBe(true);
    });

    it("is false without a server when the open project has no MPC card", async () => {
        setServerStatusForTests("unavailable");
        // An MPC card in another project does not count
        await db.cards.bulkAdd([card("a", "open", ImageSource.Scryfall), card("b", "other", ImageSource.MPC)]);
        const { result } = renderHook(() => useMpcOptionsVisible());
        await new Promise((r) => setTimeout(r, 50));
        expect(result.current).toBe(false);
    });

    it("is true without a server when the open project has an MPC card", async () => {
        setServerStatusForTests("unavailable");
        await db.cards.bulkAdd([card("a", "open", ImageSource.MPC)]);
        const { result } = renderHook(() => useMpcOptionsVisible());
        await waitFor(() => expect(result.current).toBe(true));
    });

    it("uses the cards it is given instead of the database", () => {
        setServerStatusForTests("unavailable");
        const { result, rerender } = renderHook(({ cards }) => useMpcOptionsVisible(cards), {
            initialProps: { cards: [card("a", "open", ImageSource.Scryfall)] },
        });
        expect(result.current).toBe(false);
        rerender({ cards: [card("a", "open", ImageSource.Scryfall), card("m", "open", ImageSource.MPC)] });
        expect(result.current).toBe(true);
    });
});
