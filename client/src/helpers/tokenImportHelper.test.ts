import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSettingsStore } from "@/store/settings";
import { ImportOrchestrator } from "./ImportOrchestrator";
import { handleAutoImportTokens } from "./tokenImportHelper";

describe("adding the tokens that cards make", () => {
    const importMissing = vi.spyOn(ImportOrchestrator, "importMissingTokens");
    beforeEach(() => {
        importMissing.mockReset();
        importMissing.mockResolvedValue([]);
    });
    afterEach(() => useSettingsStore.setState({ autoImportTokens: false }));
    const set = (autoImportTokens: boolean) => useSettingsStore.setState({ autoImportTokens });

    it("after an import goes by the setting, and leaves out tokens that are there", async () => {
        set(false);
        await handleAutoImportTokens({ silent: true });
        expect(importMissing).not.toHaveBeenCalled();
        set(true);
        await handleAutoImportTokens({ silent: true });
        expect(importMissing.mock.calls).toEqual([[expect.objectContaining({ skipExisting: true })]]);
    });

    it.each([false, true])("is done when the person asks for it, whatever the setting says (%s)", async (setting) => {
        set(setting);
        const [onComplete, onNoTokens] = [vi.fn(), vi.fn()];
        const { signal } = new AbortController();
        await handleAutoImportTokens({ signal, onComplete, onNoTokens });
        expect(importMissing.mock.calls).toEqual([[{ skipExisting: false, signal, onComplete, onNoTokens }]]);
    });

    it("tells the person who asked that it failed, and nobody else", async () => {
        set(true);
        vi.spyOn(console, "error").mockImplementation(() => { });
        importMissing.mockRejectedValue(new Error("no answer"));
        await expect(handleAutoImportTokens({ silent: true })).resolves.toBeUndefined();
        await expect(handleAutoImportTokens()).rejects.toThrow("no answer");
    });
});
