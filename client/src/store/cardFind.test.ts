import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useCardFindStore, FIND_FLASH_MS } from "./cardFind";

describe("cardFind store", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        useCardFindStore.getState().clearFlash();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("highlights a card briefly", () => {
        useCardFindStore.getState().flashCard("a");
        expect(useCardFindStore.getState().flash?.uuid).toBe("a");
        vi.advanceTimersByTime(FIND_FLASH_MS + 1000);
        expect(useCardFindStore.getState().flash).toBeNull();
    });

    it("restarts the highlight for a new card", () => {
        useCardFindStore.getState().flashCard("a");
        const first = useCardFindStore.getState().flash!.token;
        vi.advanceTimersByTime(FIND_FLASH_MS);
        useCardFindStore.getState().flashCard("b");
        const second = useCardFindStore.getState().flash!;
        expect(second.uuid).toBe("b");
        expect(second.token).not.toBe(first);
        // The first timer must not clear the second highlight
        vi.advanceTimersByTime(900);
        expect(useCardFindStore.getState().flash?.uuid).toBe("b");
    });

    it("clears on demand", () => {
        useCardFindStore.getState().flashCard("a");
        useCardFindStore.getState().clearFlash();
        expect(useCardFindStore.getState().flash).toBeNull();
    });
});
