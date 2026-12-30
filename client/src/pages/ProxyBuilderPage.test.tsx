import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const processing = vi.hoisted(() => ({
    getLoadingState: vi.fn(),
    ensureProcessed: vi.fn(),
    reprocessSelectedImages: vi.fn(),
    cancelProcessing: vi.fn(),
}));

vi.mock("dexie-react-hooks", () => ({ useLiveQuery: () => undefined }));
vi.mock("../hooks/useImageProcessing", () => ({ useImageProcessing: () => processing }));
vi.mock("../hooks/useProcessingMonitor", () => ({ useProcessingMonitor: () => { } }));
vi.mock("../hooks/useCardEnrichment", () => ({ useCardEnrichment: () => { } }));
vi.mock("../components/PageView", () => ({ PageView: () => null, PageSettingsControls: () => null }));
vi.mock("../components/UploadSection", () => ({ UploadSection: () => null }));
vi.mock("../components/Upload/ImageDropAndPaste", () => ({ ImageDropAndPaste: () => null }));
vi.mock("../components/TwoSided/wizard/TwoSidedWizardMount", () => ({ TwoSidedWizardMount: () => null }));
vi.mock("../components/common", () => ({ ToastContainer: () => null }));
vi.mock("../helpers/cardbackLibrary", () => ({ ensureBuiltinCardbacksInDb: vi.fn() }));
vi.mock("../helpers/cacheUtils", () => ({ enforceImageCacheLimits: vi.fn(), enforceMetadataCacheLimits: vi.fn() }));

import ProxyBuilderPage from "./ProxyBuilderPage";
import { useSettingsStore } from "../store";

describe("ProxyBuilderPage", () => {
    const initial = useSettingsStore.getState();

    beforeEach(() => {
        vi.useFakeTimers();
        vi.clearAllMocks();
        window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
    });

    afterEach(() => {
        cleanup();
        vi.useRealTimers();
        useSettingsStore.setState(initial, true);
    });

    it("keeps the chosen filters in the order they were picked", () => {
        useSettingsStore.setState({ filterColors: ["W", "B"], filterTypes: ["Land", "Creature"], filterCategories: ["Sideboard", "Main"] });
        render(<ProxyBuilderPage />);

        const { filterColors, filterTypes, filterCategories } = useSettingsStore.getState();
        expect(filterColors).toEqual(["W", "B"]);
        expect(filterTypes).toEqual(["Land", "Creature"]);
        expect(filterCategories).toEqual(["Sideboard", "Main"]);
    });

    it.each([["mm", 3], ["in", 0.125]] as const)("prepares the pictures again when the bleed changes, not on opening (%s)", async (bleedEdgeUnit, bleedEdgeWidth) => {
        useSettingsStore.setState({ bleedEdge: true, bleedEdgeUnit, bleedEdgeWidth });
        render(<ProxyBuilderPage />);
        await act(() => vi.advanceTimersByTimeAsync(1000));
        expect(processing.cancelProcessing).not.toHaveBeenCalled();

        act(() => useSettingsStore.setState({ bleedEdgeWidth: bleedEdgeWidth * 2 }));
        await act(() => vi.advanceTimersByTimeAsync(1000));
        expect(processing.cancelProcessing).toHaveBeenCalledTimes(1);
    });
});
