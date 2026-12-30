import { describe, it, expect, beforeEach, vi, type Mock } from "vitest";
import { ImageSource } from '../../../shared/types';
import { useCardsStore } from "./cards";
import { db } from "../db";
import { usePdfExportStore } from "./pdfExport";

// Mock the db
vi.mock("../db", () => ({
  db: {
    transaction: vi.fn(),
    cards: {
      clear: vi.fn(),
      where: vi.fn(() => ({
        equals: vi.fn(() => ({
          delete: vi.fn(),
        })),
      })),
    },
    images: {
      clear: vi.fn(),
    },
  },
  ImageSource,
}));

// Mock useProjectStore
vi.mock("./projectStore", () => ({
  useProjectStore: {
    getState: vi.fn(() => ({
      currentProjectId: "test-project-id",
    })),
  },
}));

describe("useCardsStore", () => {
  beforeEach(() => {
    // Reset mocks before each test
    vi.clearAllMocks();
  });

  it("should clear current project cards and images", async () => {
    const { clearAllCardsAndImages } = useCardsStore.getState();

    // Mock the transaction implementation
    (db.transaction as Mock).mockImplementation(async (...args: unknown[]) => {
      const txFunc = args.pop() as () => Promise<void>;
      await txFunc();
    });

    await clearAllCardsAndImages();

    expect(db.transaction).toHaveBeenCalledWith(
      "rw",
      db.cards,
      db.images,
      expect.any(Function)
    );
    // Now clears by projectId, so we check where().equals().delete() chain
    expect(db.cards.where).toHaveBeenCalledWith("projectId");
    expect(db.images.clear).toHaveBeenCalledTimes(1);
  });

  it("leaves the outcome of the last export behind, but not an export that is running", async () => {
    const exports = usePdfExportStore.getState();
    exports.setState({ status: "failed", message: "The disk is full" });
    await useCardsStore.getState().clearAllCardsAndImages();
    expect(usePdfExportStore.getState().state).toEqual({ status: "idle" });

    exports.setState({ status: "running", progress: null, startedAt: 1 });
    await useCardsStore.getState().clearAllCardsAndImages();
    expect(usePdfExportStore.getState().state.status).toBe("running");
    exports.setState({ status: "idle" });
  });
});
