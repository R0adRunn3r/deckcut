import { renderHook, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import { useImageProcessing } from "./useImageProcessing";
import { db } from "../db";
import { ImageProcessor } from "../helpers/imageProcessor";
import type { CardOption } from "../../../shared/types";
import { dropPreRenderedEffects } from "../helpers/cacheUtils";
import { EDGE_RULES } from "../helpers/pictureEdges";
import { useSettingsStore } from "../store";

// Mocks
vi.mock("../db", () => ({
  db: {
    images: {
      get: vi.fn(),
      update: vi.fn(),
      put: vi.fn(),
    },
    user_images: {
      get: vi.fn(),
    },
    cards: {
      update: vi.fn(),
    },
  },
}));

vi.mock("../helpers/imageProcessor");

vi.mock("../helpers/cacheUtils", () => ({
  emergencyCleanup: vi.fn().mockResolvedValue(true),
  dropPreRenderedEffects: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../store", () => ({
  useSettingsStore: Object.assign(
    vi.fn((selector) => selector({
      dpi: 300,
      darkenMode: 'none',
      hasHydrated: true,
    })),
    {
      persist: {
        hasHydrated: vi.fn().mockReturnValue(true),
        onFinishHydration: vi.fn().mockReturnValue(() => { }),
      },
      getState: vi.fn().mockReturnValue({
        dpi: 300,
        darkenMode: 'none',
        bleedEdgeWidth: 1, // Default matching default props in tests
        unit: 'mm',
        cardWidthMm: 63,
        cardHeightMm: 88,
        cardCornerRadiusMm: 2.5,
      }),
    }
  ),
  useProjectStore: vi.fn((selector) => selector({
    currentProjectId: 'test-project-id',
  })),
}));

describe("useImageProcessing", () => {
  const card: CardOption = {
    uuid: "123",
    name: "Test Card",
    order: 1,
    imageId: "image123",
    isUserUpload: false,
  };

  let mockImageProcessor: ImageProcessor;
  let mockProcess: Mock;

  beforeEach(() => {
    vi.clearAllMocks();
    mockImageProcessor = new (ImageProcessor as unknown as Mock)();
    mockProcess = mockImageProcessor.process as Mock;
  });

  it("should not process if card has no imageId", async () => {
    const { result } = renderHook(() =>
      useImageProcessing({
        unit: "mm",
        bleedEdgeWidth: 1,
        imageProcessor: mockImageProcessor,
      })
    );

    await act(async () => {
      await result.current.ensureProcessed({ ...card, imageId: undefined });
    });

    expect(db.images.get).not.toHaveBeenCalled();
    expect(mockProcess).not.toHaveBeenCalled();
  });

  it("should not process if image already has displayBlob", async () => {
    (db.images.get as Mock).mockResolvedValue({ displayBlob: new Blob() });

    const { result } = renderHook(() =>
      useImageProcessing({
        unit: "mm",
        bleedEdgeWidth: 1,
        imageProcessor: mockImageProcessor,
      })
    );

    await act(async () => {
      await result.current.ensureProcessed(card);
    });

    expect(db.images.get).toHaveBeenCalledWith("image123");
    expect(mockProcess).not.toHaveBeenCalled();
  });

  it("should call imageProcessor.process for an unprocessed image", async () => {
    (db.images.get as Mock).mockResolvedValue({ sourceUrl: "http://example.com/img.png" });
    mockProcess.mockResolvedValue({
      displayBlob: new Blob(['processed']),
      displayDpi: 300,
      displayBleedWidth: 1,
      exportBlob: new Blob(['processed_export']),
      exportDpi: 600,
      exportBleedWidth: 1,
      displayBlobDarkened: new Blob(['processed_darkened']),
      exportBlobDarkened: new Blob(['processed_export_darkened']),
    });


    const { result } = renderHook(() =>
      useImageProcessing({
        unit: "mm",
        bleedEdgeWidth: 1,
        imageProcessor: mockImageProcessor,
      })
    );

    await act(async () => {
      await result.current.ensureProcessed(card);
    });

    expect(mockProcess).toHaveBeenCalledTimes(1);
    expect(db.images.put).toHaveBeenCalled();
  });

  it("should handle image processing failure", async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    (db.images.get as Mock).mockResolvedValue({ sourceUrl: "http://example.com/img.png" });
    mockProcess.mockRejectedValue(new Error("Processing failed"));

    const { result } = renderHook(() =>
      useImageProcessing({
        unit: "mm",
        bleedEdgeWidth: 1,
        imageProcessor: mockImageProcessor,
      })
    );

    await act(async () => {
      await result.current.ensureProcessed(card);
    });

    // With imageId-keyed loading state, check using getLoadingState
    expect(result.current.getLoadingState(card.imageId)).toBe("error");
    expect(db.images.put).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("reprocessSelectedImages should process multiple cards", async () => {
    const cards = [
      { ...card, uuid: '1', imageId: 'img1' },
      { ...card, uuid: '2', imageId: 'img2' }
    ];

    (db.images.get as Mock).mockImplementation((id) => {
      if (id === 'img1') return Promise.resolve({ sourceUrl: 'https://example.com/url1' });
      if (id === 'img2') return Promise.resolve({ sourceUrl: 'https://example.com/url2' });
      return Promise.resolve(undefined);
    });

    mockProcess.mockResolvedValue({
      displayBlob: new Blob(['processed']),
      displayDpi: 300,
      displayBleedWidth: 1,
      exportBlob: new Blob(['processed_export']),
      exportDpi: 600,
      exportBleedWidth: 1,
      displayBlobDarkened: new Blob(['processed_darkened']),
      exportBlobDarkened: new Blob(['processed_export_darkened']),
    });

    const { result } = renderHook(() =>
      useImageProcessing({
        unit: "mm",
        bleedEdgeWidth: 1,
        imageProcessor: mockImageProcessor,
      })
    );

    await act(async () => {
      await result.current.reprocessSelectedImages(cards, 2);
    });

    expect(mockProcess).toHaveBeenCalledTimes(2);
    expect(db.images.put).toHaveBeenCalledTimes(2);
  });

  it("should use originalBlob if available", async () => {
    const blob = new Blob(['test'], { type: 'image/png' });
    (db.images.get as Mock).mockResolvedValue({ originalBlob: blob });
    global.URL.createObjectURL = vi.fn(() => "blob:test");
    global.URL.revokeObjectURL = vi.fn();

    mockProcess.mockResolvedValue({
      displayBlob: new Blob(['processed']),
      displayDpi: 300,
      displayBleedWidth: 1,
      exportBlob: new Blob(['processed_export']),
      exportDpi: 600,
      exportBleedWidth: 1,
      displayBlobDarkened: new Blob(['processed_darkened']),
      exportBlobDarkened: new Blob(['processed_export_darkened']),
    });

    const { result } = renderHook(() =>
      useImageProcessing({
        unit: "mm",
        bleedEdgeWidth: 1,
        imageProcessor: mockImageProcessor,
      })
    );

    await act(async () => {
      await result.current.ensureProcessed(card);
    });

    expect(global.URL.createObjectURL).toHaveBeenCalledWith(blob);
    expect(mockProcess).toHaveBeenCalledWith(
      expect.objectContaining({ url: "blob:test" }),
      expect.any(Number)
    );
    expect(global.URL.revokeObjectURL).toHaveBeenCalledWith("blob:test");
  });

  it("should handle process returning error object", async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    (db.images.get as Mock).mockResolvedValue({ sourceUrl: "http://example.com/img.png" });
    mockProcess.mockResolvedValue({ error: "Processing failed gracefully" });

    const { result } = renderHook(() =>
      useImageProcessing({
        unit: "mm",
        bleedEdgeWidth: 1,
        imageProcessor: mockImageProcessor,
      })
    );

    await act(async () => {
      await result.current.ensureProcessed(card);
    });

    // With imageId-keyed loading state, check using getLoadingState
    expect(result.current.getLoadingState(card.imageId)).toBe("error");
    expect(db.images.put).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("reprocessSelectedImages should handle errors", async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => { });
    const cards = [{ ...card, uuid: '1', imageId: 'img1' }];
    (db.images.get as Mock).mockResolvedValue({ sourceUrl: 'https://example.com/url1' });
    mockProcess.mockResolvedValue({ error: "Processing failed" });

    const { result } = renderHook(() =>
      useImageProcessing({
        unit: "mm",
        bleedEdgeWidth: 1,
        imageProcessor: mockImageProcessor,
      })
    );

    await act(async () => {
      await result.current.reprocessSelectedImages(cards, 2);
    });

    expect(mockProcess).toHaveBeenCalledTimes(1);
    expect(db.images.put).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  describe("storage quota retry", () => {
    it("should save the same data again after an emergency cleanup", async () => {
      const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => { });
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => { });
      (db.images.get as Mock).mockResolvedValue({ sourceUrl: "http://example.com/img.png" });
      mockProcess.mockResolvedValue({
        displayBlob: new Blob(['processed']),
        displayDpi: 300,
        displayBleedWidth: 1,
        exportBlob: new Blob(['processed_export']),
        exportDpi: 600,
        exportBleedWidth: 1,
        displayBlobDarkened: new Blob(['processed_darkened']),
        exportBlobDarkened: new Blob(['processed_export_darkened']),
        darknessFactor: 0.4,
        detectedHasBuiltInBleed: false,
      });
      const quotaError = new Error("Quota exceeded");
      quotaError.name = "QuotaExceededError";
      (db.images.put as Mock).mockRejectedValueOnce(quotaError).mockResolvedValueOnce(undefined);

      const { result } = renderHook(() =>
        useImageProcessing({
          unit: "mm",
          bleedEdgeWidth: 1,
          imageProcessor: mockImageProcessor,
        })
      );

      await act(async () => {
        await result.current.ensureProcessed(card);
      });

      expect(db.images.put).toHaveBeenCalledTimes(2);
      const [firstAttempt] = (db.images.put as Mock).mock.calls[0];
      const [retry] = (db.images.put as Mock).mock.calls[1];
      expect(retry).toEqual(firstAttempt);
      expect(retry).toEqual(expect.objectContaining({ darknessFactor: 0.4, exportDpi: 600, generatedHasBuiltInBleed: false }));
      expect(result.current.getLoadingState(card.imageId)).toBe("idle");
      expect(consoleError).not.toHaveBeenCalled();
      consoleWarn.mockRestore();
      consoleError.mockRestore();
    });
  });

  describe("in-flight deduplication", () => {
    it("should NOT call process twice for same imageId requested concurrently", async () => {
      (db.images.get as Mock).mockResolvedValue({ sourceUrl: "http://example.com/img.png" });

      // Make process take some time to complete
      let resolveProcess: (value: unknown) => void;
      mockProcess.mockReturnValue(new Promise(resolve => {
        resolveProcess = resolve;
      }));

      const { result } = renderHook(() =>
        useImageProcessing({
          unit: "mm",
          bleedEdgeWidth: 1,
          imageProcessor: mockImageProcessor,
        })
      );

      // Start two requests for the same imageId concurrently
      const card1 = { ...card, uuid: "card1", imageId: "shared-image" };
      const card2 = { ...card, uuid: "card2", imageId: "shared-image" };

      let promise1Complete = false;
      let promise2Complete = false;

      await act(async () => {
        result.current.ensureProcessed(card1).then(() => { promise1Complete = true; });
        result.current.ensureProcessed(card2).then(() => { promise2Complete = true; });
      });

      // Should only call process ONCE even though two cards requested the same image
      expect(mockProcess).toHaveBeenCalledTimes(1);

      // Now resolve the process
      await act(async () => {
        resolveProcess!({
          displayBlob: new Blob(['test']),
          displayDpi: 300,
          displayBleedWidth: 1,
          exportBlob: new Blob(['test']),
          exportDpi: 600,
          exportBleedWidth: 1,
          displayBlobDarkened: new Blob(['test']),
          exportBlobDarkened: new Blob(['test']),
        });
        // Wait for promises to settle
        await new Promise(resolve => setTimeout(resolve, 10));
      });

      // Both cards should complete
      expect(promise1Complete).toBe(true);
      expect(promise2Complete).toBe(true);
    });

    it("should skip processing for already-processed imageIds in same session", async () => {
      // First call: image needs processing
      (db.images.get as Mock).mockResolvedValue({ sourceUrl: "http://example.com/img.png" });
      mockProcess.mockResolvedValue({
        displayBlob: new Blob(['test']),
        displayDpi: 300,
        displayBleedWidth: 1,
        exportBlob: new Blob(['test']),
        exportDpi: 600,
        exportBleedWidth: 1,
        displayBlobDarkened: new Blob(['test']),
        exportBlobDarkened: new Blob(['test']),
      });

      const { result } = renderHook(() =>
        useImageProcessing({
          unit: "mm",
          bleedEdgeWidth: 1,
          imageProcessor: mockImageProcessor,
        })
      );

      await act(async () => {
        await result.current.ensureProcessed(card);
      });

      expect(mockProcess).toHaveBeenCalledTimes(1);
      mockProcess.mockClear();

      // Second call with different card but same imageId
      // Mock should return generatedHasBuiltInBleed to indicate settings are not invalidated
      (db.images.get as Mock).mockResolvedValue({
        sourceUrl: "http://example.com/img.png",
        generatedHasBuiltInBleed: false,  // Settings not invalidated
      });
      const card2 = { ...card, uuid: "different-uuid", imageId: "image123" };

      await act(async () => {
        await result.current.ensureProcessed(card2);
      });

      // Should NOT call process again - already processed in this session
      expect(mockProcess).not.toHaveBeenCalled();
    });
  });

  describe("getLoadingState", () => {
    it("should return 'idle' for undefined imageId", () => {
      const { result } = renderHook(() =>
        useImageProcessing({
          unit: "mm",
          bleedEdgeWidth: 1,
          imageProcessor: mockImageProcessor,
        })
      );

      expect(result.current.getLoadingState(undefined)).toBe("idle");
    });

    it("should return 'idle' for unknown imageId", () => {
      const { result } = renderHook(() =>
        useImageProcessing({
          unit: "mm",
          bleedEdgeWidth: 1,
          imageProcessor: mockImageProcessor,
        })
      );

      expect(result.current.getLoadingState("unknown-image")).toBe("idle");
    });

    it("should return 'loading' while processing", async () => {
      (db.images.get as Mock).mockResolvedValue({ sourceUrl: "http://example.com/img.png" });

      let resolveProcess: (value: unknown) => void;
      mockProcess.mockReturnValue(new Promise(resolve => {
        resolveProcess = resolve;
      }));

      const { result } = renderHook(() =>
        useImageProcessing({
          unit: "mm",
          bleedEdgeWidth: 1,
          imageProcessor: mockImageProcessor,
        })
      );

      // Start processing (don't await)
      act(() => {
        result.current.ensureProcessed(card);
      });

      // Give time for state update
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 10));
      });

      // Should be loading
      expect(result.current.getLoadingState(card.imageId)).toBe("loading");

      // Complete processing
      await act(async () => {
        resolveProcess!({
          displayBlob: new Blob(['test']),
          displayDpi: 300,
          displayBleedWidth: 1,
          exportBlob: new Blob(['test']),
          exportDpi: 600,
          exportBleedWidth: 1,
          displayBlobDarkened: new Blob(['test']),
          exportBlobDarkened: new Blob(['test']),
        });
        await new Promise(resolve => setTimeout(resolve, 10));
      });

      // Should be idle after completion
      expect(result.current.getLoadingState(card.imageId)).toBe("idle");
    });
  });

  describe("pictures that are stored prepared", () => {
    // The project as the hook reads it: the standard card at 300 DPI
    const selected = useSettingsStore as unknown as Mock;
    const usual = selected.getMockImplementation();
    beforeEach(() => {
      selected.mockImplementation((selector: (state: unknown) => unknown) => selector({
        dpi: 300, darkenMode: 'none', hasHydrated: true, cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5,
      }));
    });
    afterEach(() => {
      selected.mockImplementation(usual!);
    });

    /** A record as it was written before the card size could change (no card key), prepared for the settings of these tests */
    const earlier = (sourceWidth: number, sourceHeight: number, hadBleed: boolean, extra: Record<string, unknown> = {}) => ({
      sourceUrl: "http://example.com/img.png",
      displayBlob: new Blob(["display"]), displayBlobDarkened: new Blob(["darkened"]), exportBlob: new Blob(["export"]),
      exportBleedWidth: 1, exportDpi: 300, generatedBleedMode: "generate",
      generatedHasBuiltInBleed: hadBleed, sourceWidth, sourceHeight, ...extra,
    });
    const prepare = async (c: CardOption, times = 1) => {
      const { result } = renderHook(() =>
        useImageProcessing({ unit: "mm", bleedEdgeWidth: 1, imageProcessor: mockImageProcessor })
      );
      for (let i = 0; i < times; i++) {
        await act(async () => {
          await result.current.ensureProcessed(c);
        });
      }
    };
    const processed = (sourceWidth: number, sourceHeight: number) => ({
      displayBlob: new Blob(["display 2"]), displayDpi: 300, displayBleedWidth: 1,
      exportBlob: new Blob(["export 2"]), exportDpi: 300, exportBleedWidth: 1,
      displayBlobDarkened: new Blob(["darkened 2"]), exportBlobDarkened: new Blob(["export darkened 2"]),
      sourceWidth, sourceHeight,
    });

    it("an ordinary one is left as it is: nothing prepared, nothing written", async () => {
      const ordinary: [number, number, boolean][] = [
        [745, 1040, false], [672, 936, false], [488, 680, false], // scans
        [816, 1110, true], [822, 1122, true], // print-ready files
        [1104, 1616, false], // a picture of another shape that always covered the card
        [0, 0, false], // one that is not stored here: its size is not known
      ];
      for (const [w, h, hadBleed] of ordinary) {
        (db.images.get as Mock).mockResolvedValue(earlier(w, h, hadBleed));
        await prepare({ ...card, hasBuiltInBleed: hadBleed });
      }
      expect(mockProcess).not.toHaveBeenCalled();
      expect(db.images.put).not.toHaveBeenCalled();
      expect(db.images.update).not.toHaveBeenCalled();
      expect(db.cards.update).not.toHaveBeenCalled();
      expect(dropPreRenderedEffects).not.toHaveBeenCalled();
    });

    it.each([
      ["of another shape, drawn as if it carried bleed", 1000, 1000],
      ["declared with bleed but the card's own shape", 744, 1039],
      ["between 0.5 % and 2 % off its shape, laid edge to edge", 826, 1110],
    ])("one %s is prepared again, once", async (_case, w, h) => {
      let record: Record<string, unknown> = earlier(w, h, true);
      (db.images.get as Mock).mockImplementation(async () => record);
      (db.images.put as Mock).mockImplementation(async (next: Record<string, unknown>) => { record = next; });
      mockProcess.mockResolvedValue(processed(w, h));

      await prepare({ ...card, hasBuiltInBleed: true }, 2);

      expect(mockProcess).toHaveBeenCalledTimes(1);
      expect(mockProcess.mock.calls[0][0]).toEqual(expect.objectContaining({ hasBuiltInBleed: true, bleedMode: "generate", cardWidthMm: 63, cardHeightMm: 88 }));
      // The record now says which card it was made for, so it is not judged again
      expect(record.generatedCardKey).toBe("");
      // Adjustments pre-rendered from the earlier picture are dropped with it
      expect(dropPreRenderedEffects).toHaveBeenCalledTimes(1);
      expect(dropPreRenderedEffects).toHaveBeenCalledWith(card.imageId);
    });

    it("the same pictures prepared since are not prepared again", async () => {
      for (const [w, h] of [[1000, 1000], [744, 1039], [826, 1110]]) {
        (db.images.get as Mock).mockResolvedValue(earlier(w, h, true, { generatedCardKey: "" }));
        await prepare({ ...card, hasBuiltInBleed: true });
      }
      expect(mockProcess).not.toHaveBeenCalled();
      expect(db.images.put).not.toHaveBeenCalled();
    });

    it.each([
      ["an upload", "a3f5c1", true, true],
      ["a back the person uploaded", "cardback_1766800000000_x1y2z3a", false, true],
      ["a source's picture", "https://cards.scryfall.io/png/front/4/c/4cbc6901.png", false, false],
      ["a source's picture on a card that says it is an upload", "https://cards.scryfall.io/png/front/4/c/4cbc6901.png", true, false],
      ["a back that comes with the app", "cardback_builtin_deckcut", false, false],
      ["a back from the source of shared pictures", "cardback_mpc_1AbC", false, false],
    ])("the worker is told whose picture it is: %s", async (_case, imageId, isUserUpload, isPersons) => {
      (db.images.get as Mock).mockResolvedValue({ sourceUrl: "http://example.com/img.png", originalBlob: new Blob(["x"]) });
      mockProcess.mockResolvedValue(processed(745, 1040));
      await prepare({ ...card, imageId, isUserUpload, hasBuiltInBleed: false });
      expect(mockProcess.mock.calls[0][0]).toMatchObject({ isPersons });
    });

    it("a person's picture is prepared as a source's when the project does not keep transparent areas, and again when it does", async () => {
      let record: Record<string, unknown> = { sourceUrl: "http://example.com/img.png", originalBlob: new Blob(["x"]) };
      (db.images.get as Mock).mockImplementation(async () => record);
      (db.images.put as Mock).mockImplementation(async (next: Record<string, unknown>) => { record = next; });
      mockProcess.mockResolvedValue(processed(745, 1040));
      const own = { ...card, imageId: "a3f5c1", isUserUpload: true, hasBuiltInBleed: false };
      const project = useSettingsStore.getState as unknown as Mock;
      const usualProject = project.getMockImplementation()!;
      for (const keepTransparency of [false, true]) {
        project.mockImplementation(() => ({ ...usualProject(), keepTransparency }));
        await prepare(own, 2);
      }
      project.mockImplementation(usualProject);
      expect(mockProcess.mock.calls.map(([message]) => message.isPersons)).toEqual([false, true]);
    });

    // A display version with an alpha channel, which a browser saves only for a picture that is see-through somewhere
    const seeThrough = () => new Blob([new Uint8Array([..."RIFF\0\0\0\0WEBPVP8X\n\0\0\0\x10"].map((c) => c.charCodeAt(0)))], { type: "image/webp" });

    it("one prepared with its soft edges as they are in the file is prepared again, once, and says by which rules", async () => {
      let record: Record<string, unknown> = earlier(745, 1040, false, { generatedCardKey: "", displayBlob: seeThrough() });
      (db.images.get as Mock).mockImplementation(async () => record);
      (db.images.put as Mock).mockImplementation(async (next: Record<string, unknown>) => { record = next; });
      // It may still be see-through: a hole in a picture is its own
      mockProcess.mockResolvedValue({ ...processed(745, 1040), displayBlob: seeThrough() });

      await prepare({ ...card, hasBuiltInBleed: false }, 3);
      await prepare({ ...card, hasBuiltInBleed: false });

      expect(mockProcess).toHaveBeenCalledTimes(1);
      expect(record.generatedEdges).toBe(EDGE_RULES);
      // Adjustments pre-rendered from it show the same edges, under the same key
      expect(dropPreRenderedEffects).toHaveBeenCalledTimes(1);
    });

    it("one of those whose file cannot be had stays as it is, and is asked for once while its project is open", async () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => { });
      (db.images.get as Mock).mockResolvedValue(earlier(745, 1040, false, { generatedCardKey: "", displayBlob: seeThrough() }));
      mockProcess.mockResolvedValue({ error: "The image could not be downloaded" });

      await prepare({ ...card, hasBuiltInBleed: false }, 3);

      expect(mockProcess).toHaveBeenCalledTimes(1);
      expect(db.images.put).not.toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it("a picture prepared since keeps its pre-rendered adjustments when it is prepared again", async () => {
      // (prepared for another bleed width: the checks that always compared it prepare it again)
      let record: Record<string, unknown> = earlier(745, 1040, false, { generatedCardKey: "", generatedEdges: EDGE_RULES, exportBleedWidth: 3 });
      (db.images.get as Mock).mockImplementation(async () => record);
      (db.images.put as Mock).mockImplementation(async (next: Record<string, unknown>) => { record = next; });
      mockProcess.mockResolvedValue(processed(745, 1040));

      await prepare({ ...card, hasBuiltInBleed: false });

      expect(mockProcess).toHaveBeenCalledTimes(1);
      expect(dropPreRenderedEffects).not.toHaveBeenCalled();
    });
  });
});

