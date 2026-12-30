import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { db } from "@/db";
import { useCardbackManagement } from "./useCardbackManagement";

const ROSE = "cardback_builtin_mtg";

beforeEach(async () => {
    await db.cardbacks.clear();
    await db.cardbacks.put({ id: ROSE, originalBlob: new Blob(["rose"]), hasBuiltInBleed: false, source: "cardback" });
});

it("does not delete a stored built-in card back, whether or not the app has its file", async () => {
    const { result } = renderHook(() => useCardbackManagement({
        isModalOpen: true, modalCard: null, selectedFace: "back", applyToAll: false, defaultCardbackId: ROSE, setDefaultCardbackId: () => { },
    }));
    await act(() => result.current.handleExecuteDelete(ROSE));
    expect(await db.cardbacks.get(ROSE)).toBeDefined();
});
