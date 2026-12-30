import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { ImportIntent } from "@/helpers/importParsers";

const process = vi.hoisted(() => vi.fn());
vi.mock("@/helpers/ImportOrchestrator", () => ({ ImportOrchestrator: { process } }));
vi.mock("@/helpers/tokenImportHelper", () => ({ handleAutoImportTokens: vi.fn() }));

import { useCardImport } from "./useCardImport";

const intent = (name: string): ImportIntent => ({ name, quantity: 1, isToken: false });

interface Running { names: string[]; signal: AbortSignal; finish: () => void }

describe("useCardImport", () => {
    let running: Running[];

    beforeEach(() => {
        running = [];
        process.mockReset();
        process.mockImplementation((intents: ImportIntent[], { signal, onComplete }: { signal: AbortSignal; onComplete: () => void }) => new Promise<void>((resolve, reject) => {
            signal.addEventListener("abort", () => reject(new DOMException("stopped", "AbortError")));
            running.push({ names: intents.map(({ name }) => name), signal, finish: () => { onComplete(); resolve(); } });
        }));
    });

    it("runs a second import after the first, and loses neither", async () => {
        const onComplete = vi.fn();
        const { result } = renderHook(() => useCardImport({ onComplete }));
        const first = result.current.processCards([intent("One")]);
        const second = result.current.processCards([intent("Two")]);
        await vi.waitFor(() => expect(running).toHaveLength(1));
        expect(running[0].names).toEqual(["One"]);
        expect(running[0].signal.aborted).toBe(false);

        running[0].finish();
        expect(await first).not.toBeNull();
        await vi.waitFor(() => expect(running).toHaveLength(2));
        expect(running[1].names).toEqual(["Two"]);
        running[1].finish();
        expect(await second).not.toBeNull();
        expect(onComplete).toHaveBeenCalledTimes(2);
    });

    it("stops the running import and those that wait, when cancelled", async () => {
        const { result } = renderHook(() => useCardImport());
        const first = result.current.processCards([intent("One")]);
        const second = result.current.processCards([intent("Two")]);
        await vi.waitFor(() => expect(running).toHaveLength(1));
        result.current.cancel();
        expect(await first).toBeNull();
        expect(await second).toBeNull();
        expect(process).toHaveBeenCalledTimes(1);
    });

    it("takes a new import after a cancelled one", async () => {
        const { result } = renderHook(() => useCardImport());
        const first = result.current.processCards([intent("One")]);
        await vi.waitFor(() => expect(running).toHaveLength(1));
        result.current.cancel();
        expect(await first).toBeNull();
        const next = result.current.processCards([intent("Two")]);
        await vi.waitFor(() => expect(running).toHaveLength(2));
        running[1].finish();
        expect(await next).not.toBeNull();
    });
});
