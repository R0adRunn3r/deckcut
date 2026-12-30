import { beforeEach, describe, expect, it, vi } from "vitest";
import { useToastStore } from "@/store/toast";
import { importSummary, showImportSummary } from "./importSummary";

const names = (count: number) => Array.from({ length: count }, (_, i) => ({ asked: `Nmae ${i + 1}`, name: `Name ${i + 1}` }));

describe("what an import has to tell", () => {
    it("is nothing when every line was read as written", () => {
        expect(importSummary([], [])).toBeNull();
    });

    it("names up to three lines that were left out, and counts the rest", () => {
        expect(importSummary(["My deck"], [])).toBe("One line was left out: “My deck”.");
        expect(importSummary(["My deck", "by me"], [])).toBe("2 lines were left out: “My deck” and “by me”.");
        expect(importSummary(["a", "b", "c"], [])).toBe("3 lines were left out: “a”, “b” and “c”.");
        expect(importSummary(["a", "b", "c", "d"], [])).toBe("4 lines were left out: “a”, “b”, “c” and 1 more.");
        expect(importSummary(["a", "b", "c", "d", "e", "f", "g"], [])).toBe("7 lines were left out: “a”, “b”, “c” and 4 more.");
    });

    it("says how a name with a typing slip was read, the same way", () => {
        expect(importSummary([], names(1))).toBe("“Nmae 1” was read as “Name 1”.");
        expect(importSummary([], names(2))).toBe("2 names were corrected: “Nmae 1” is “Name 1” and “Nmae 2” is “Name 2”.");
        expect(importSummary([], names(5))).toBe("5 names were corrected: “Nmae 1” is “Name 1”, “Nmae 2” is “Name 2”, “Nmae 3” is “Name 3” and 2 more.");
    });

    it("says which printings were not found, the same way", () => {
        const asked = ["Vigor [SUP242]", "OP01-016_p99", "Name 3 (1-999)", "Name 4 (1-999)", "Name 5 (1-999)"];
        expect(importSummary([], [], asked.slice(0, 1))).toBe("The printing “Vigor [SUP242]” was not found, so another one was used.");
        expect(importSummary([], [], asked.slice(0, 2))).toBe("2 printings were not found, so others were used: “Vigor [SUP242]” and “OP01-016_p99”.");
        expect(importSummary([], [], asked)).toBe("5 printings were not found, so others were used: “Vigor [SUP242]”, “OP01-016_p99”, “Name 3 (1-999)” and 2 more.");
        expect(importSummary([], [], ["word ".repeat(40)])!.length).toBeLessThan(130);
    });

    it("counts first the cards that were not found and those that wait for a choice", () => {
        expect(importSummary([], [], [], { notFound: 1 })).toBe("One card was not found.");
        expect(importSummary([], [], [], { notFound: 5, toChoose: 1 })).toBe("5 cards were not found. One card is waiting for your choice.");
        expect(importSummary(["My deck"], [], [], { toChoose: 4 })).toBe("4 cards are waiting for your choice. One line was left out: “My deck”.");
        expect(importSummary([], [], [], { notFound: 0, toChoose: 0 })).toBeNull();
    });

    it("says all of it in one message, and cuts a very long line", () => {
        expect(importSummary(["My deck"], names(1), ["Vigor [SUP242]"])).toBe("One line was left out: “My deck”. “Nmae 1” was read as “Name 1”. The printing “Vigor [SUP242]” was not found, so another one was used.");
        const long = importSummary(["word ".repeat(40)], [])!;
        expect(long.length).toBeLessThan(90);
        expect(long).toMatch(/word…”\.$/);
    });
});

describe("the message on the page", () => {
    beforeEach(() => {
        useToastStore.getState().clearToasts();
    });

    it("is one, can be closed, and goes away by itself", () => {
        vi.useFakeTimers();
        try {
            showImportSummary([], []);
            expect(useToastStore.getState().toasts).toEqual([]);
            showImportSummary(["My deck"], names(1));
            expect(useToastStore.getState().toasts).toEqual([
                expect.objectContaining({ type: "info", message: "One line was left out: “My deck”. “Nmae 1” was read as “Name 1”.", dismissible: true }),
            ]);
            vi.advanceTimersByTime(60_000);
            expect(useToastStore.getState().toasts).toEqual([]);
        } finally {
            vi.useRealTimers();
        }
    });
});
