import { describe, it, expect } from "vitest";
import { buildHistoryEntries, moveFocusIndex, HISTORY_START_LABEL } from "./historyEntries";

const a = (id: string) => ({ id, type: "ADD_CARDS" as const, description: `Action ${id}` });

describe("buildHistoryEntries", () => {
    it("shows only the start row when nothing is recorded", () => {
        const entries = buildHistoryEntries([], []);
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({ label: HISTORY_START_LABEL, position: 0, status: "current", type: null });
    });

    it("lists states oldest first with the current one marked", () => {
        const entries = buildHistoryEntries([a("1"), a("2"), a("3")], []);
        expect(entries.map((e) => e.label)).toEqual([HISTORY_START_LABEL, "Action 1", "Action 2", "Action 3"]);
        expect(entries.map((e) => e.position)).toEqual([0, 1, 2, 3]);
        expect(entries.map((e) => e.status)).toEqual(["done", "done", "done", "current"]);
    });

    it("puts undone actions after the current state, next redo first", () => {
        // Redo stack: the last element is the next action to redo
        const entries = buildHistoryEntries([a("1")], [a("3"), a("2")]);
        expect(entries.map((e) => e.label)).toEqual([HISTORY_START_LABEL, "Action 1", "Action 2", "Action 3"]);
        expect(entries.map((e) => e.status)).toEqual(["done", "current", "undone", "undone"]);
        expect(entries.map((e) => e.position)).toEqual([0, 1, 2, 3]);
    });

    it("marks the start row current when everything was undone", () => {
        const entries = buildHistoryEntries([], [a("2"), a("1")]);
        expect(entries[0].status).toBe("current");
        expect(entries.slice(1).every((e) => e.status === "undone")).toBe(true);
    });

    it("uses action ids as keys", () => {
        const entries = buildHistoryEntries([a("x")], [a("y")]);
        expect(entries.map((e) => e.key)).toEqual(["start", "x", "y"]);
    });
});

describe("moveFocusIndex", () => {
    it("moves up and down without wrapping", () => {
        expect(moveFocusIndex(2, "ArrowUp", 5)).toBe(1);
        expect(moveFocusIndex(0, "ArrowUp", 5)).toBe(0);
        expect(moveFocusIndex(2, "ArrowDown", 5)).toBe(3);
        expect(moveFocusIndex(4, "ArrowDown", 5)).toBe(4);
    });

    it("jumps to the ends with Home and End", () => {
        expect(moveFocusIndex(2, "Home", 5)).toBe(0);
        expect(moveFocusIndex(2, "End", 5)).toBe(4);
    });

    it("ignores other keys and empty lists", () => {
        expect(moveFocusIndex(2, "a", 5)).toBeNull();
        expect(moveFocusIndex(0, "ArrowDown", 0)).toBeNull();
    });
});
