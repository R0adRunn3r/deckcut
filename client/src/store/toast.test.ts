import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useToastStore, resetStorageFullToastForTests, STORAGE_FULL_MESSAGE, STORAGE_FULL_TOAST_KEY } from "./toast";
import { reportStorageFull } from "@/helpers/storageQuota";
import { useSettingsStore } from "./settings";

// Mock settings store
vi.mock("./settings", () => ({
    useSettingsStore: {
        getState: vi.fn(() => ({
            showProcessingToasts: true,
        })),
    },
}));

describe("useToastStore", () => {
    beforeEach(() => {
        // Reset store state before each test
        useToastStore.setState({ toasts: [] });
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe("addToast", () => {
        it("should add a toast with generated ID", () => {
            const { addToast } = useToastStore.getState();

            const id = addToast({
                type: "processing",
                message: "Test message",
                dismissible: true,
            });

            expect(id).toMatch(/^processing-\d+$/);
            expect(useToastStore.getState().toasts.length).toBe(1);
        });

        it("should give toasts added in the same millisecond different IDs", () => {
            const { addToast, removeToast } = useToastStore.getState();

            const first = addToast({ type: "error", message: "First", dismissible: true });
            const second = addToast({ type: "error", message: "Second", dismissible: true });

            expect(second).not.toBe(first);
            removeToast(first);
            expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual(["Second"]);
        });

        it("should add toast with correct properties", () => {
            const { addToast } = useToastStore.getState();

            addToast({
                type: "success",
                message: "Success!",
                dismissible: false,
            });

            const toast = useToastStore.getState().toasts[0];
            expect(toast.type).toBe("success");
            expect(toast.message).toBe("Success!");
            expect(toast.dismissible).toBe(false);
        });

        it("should support multiple toasts", () => {
            const { addToast } = useToastStore.getState();

            addToast({ type: "processing", message: "Processing", dismissible: true });
            addToast({ type: "metadata", message: "Metadata", dismissible: true });
            addToast({ type: "success", message: "Success", dismissible: false });

            expect(useToastStore.getState().toasts.length).toBe(3);
        });
    });

    describe("askFor", () => {
        it("knows the games whose cards are being asked for, once for each that asks, until it is told", () => {
            const { askFor } = useToastStore.getState();
            const listDone = askFor(["a", "a", "b"]);
            const linkDone = askFor(["a"]);
            expect(useToastStore.getState().asking).toEqual(["a", "b", "a"]);
            listDone();
            expect(useToastStore.getState().asking).toEqual(["a"]);
            // Told twice, it takes nothing from who still asks
            listDone();
            expect(useToastStore.getState().asking).toEqual(["a"]);
            linkDone();
            expect(useToastStore.getState().asking).toEqual([]);
        });

        it("is not a message: clearing the messages leaves it", () => {
            const done = useToastStore.getState().askFor(["a"]);
            useToastStore.getState().clearToasts();
            expect(useToastStore.getState().asking).toEqual(["a"]);
            done();
        });
    });

    describe("removeToast", () => {
        it("should remove toast by ID", () => {
            const { addToast, removeToast } = useToastStore.getState();
            const id = addToast({ type: "processing", message: "Test", dismissible: true });

            removeToast(id);

            expect(useToastStore.getState().toasts.length).toBe(0);
        });

        it("should only remove specified toast", () => {
            const { addToast, removeToast } = useToastStore.getState();
            const id1 = addToast({ type: "processing", message: "Test 1", dismissible: true });
            addToast({ type: "metadata", message: "Test 2", dismissible: true });

            removeToast(id1);

            const toasts = useToastStore.getState().toasts;
            expect(toasts.length).toBe(1);
            expect(toasts[0].message).toBe("Test 2");
        });

        it("should handle removing non-existent toast", () => {
            const { addToast, removeToast } = useToastStore.getState();
            addToast({ type: "processing", message: "Test", dismissible: true });

            removeToast("non-existent-id");

            expect(useToastStore.getState().toasts.length).toBe(1);
        });
    });

    describe("clearToasts", () => {
        it("should remove all toasts", () => {
            const { addToast, clearToasts } = useToastStore.getState();
            addToast({ type: "processing", message: "Test 1", dismissible: true });
            addToast({ type: "metadata", message: "Test 2", dismissible: true });

            clearToasts();

            expect(useToastStore.getState().toasts.length).toBe(0);
        });
    });

    describe("showProcessingToast", () => {
        it("should add processing toast when enabled", () => {
            const { showProcessingToast } = useToastStore.getState();

            showProcessingToast();

            const toasts = useToastStore.getState().toasts;
            expect(toasts.length).toBe(1);
            expect(toasts[0].type).toBe("processing");
            expect(toasts[0].message).toBe("Processing images...");
        });

        it("should not add duplicate processing toast", () => {
            const { showProcessingToast } = useToastStore.getState();

            showProcessingToast();
            showProcessingToast();

            expect(useToastStore.getState().toasts.length).toBe(1);
        });

        it("should not add toast when disabled in settings", () => {
            vi.mocked(useSettingsStore.getState).mockReturnValue({
                showProcessingToasts: false,
            } as ReturnType<typeof useSettingsStore.getState>);

            const { showProcessingToast } = useToastStore.getState();
            showProcessingToast();

            expect(useToastStore.getState().toasts.length).toBe(0);

            // Restore mock
            vi.mocked(useSettingsStore.getState).mockReturnValue({
                showProcessingToasts: true,
            } as ReturnType<typeof useSettingsStore.getState>);
        });
    });

    describe("hideProcessingToast", () => {
        it("should remove processing toasts", () => {
            const { addToast, hideProcessingToast } = useToastStore.getState();
            addToast({ type: "processing", message: "Processing...", dismissible: true });
            addToast({ type: "metadata", message: "Other toast", dismissible: true });

            hideProcessingToast();

            const toasts = useToastStore.getState().toasts;
            expect(toasts.length).toBe(1);
            expect(toasts[0].type).toBe("metadata");
        });
    });

    describe("showMetadataToast", () => {
        it("should add metadata toast when enabled", () => {
            const { showMetadataToast } = useToastStore.getState();

            showMetadataToast();

            const toasts = useToastStore.getState().toasts;
            expect(toasts.length).toBe(1);
            expect(toasts[0].type).toBe("metadata");
            expect(toasts[0].message).toBe("Fetching metadata...");
        });

        it("should not add duplicate metadata toast", () => {
            const { showMetadataToast } = useToastStore.getState();

            showMetadataToast();
            showMetadataToast();

            expect(useToastStore.getState().toasts.length).toBe(1);
        });

        it("should not add toast when disabled in settings", () => {
            vi.mocked(useSettingsStore.getState).mockReturnValue({
                showProcessingToasts: false,
            } as ReturnType<typeof useSettingsStore.getState>);

            const { showMetadataToast } = useToastStore.getState();
            showMetadataToast();

            expect(useToastStore.getState().toasts.length).toBe(0);

            // Restore mock
            vi.mocked(useSettingsStore.getState).mockReturnValue({
                showProcessingToasts: true,
            } as ReturnType<typeof useSettingsStore.getState>);
        });
    });

    describe("hideMetadataToast", () => {
        it("should remove metadata toasts", () => {
            const { addToast, hideMetadataToast } = useToastStore.getState();
            addToast({ type: "metadata", message: "Metadata...", dismissible: true });
            addToast({ type: "processing", message: "Other toast", dismissible: true });

            hideMetadataToast();

            const toasts = useToastStore.getState().toasts;
            expect(toasts.length).toBe(1);
            expect(toasts[0].type).toBe("processing");
        });
    });

    describe("showDoneToast", () => {
        it("says its own words, in place of an earlier one", () => {
            useToastStore.getState().showSuccessToast("Lightning Bolt");
            useToastStore.getState().showDoneToast("Imported 8 cards from shared deck");
            expect(useToastStore.getState().toasts.map(({ type, message }) => [type, message])).toEqual([["success", "Imported 8 cards from shared deck"]]);
        });
    });

    describe("showSuccessToast", () => {
        it("should add success toast with card name", () => {
            const { showSuccessToast } = useToastStore.getState();

            showSuccessToast("Lightning Bolt");

            const toasts = useToastStore.getState().toasts;
            expect(toasts.length).toBe(1);
            expect(toasts[0].type).toBe("success");
            expect(toasts[0].message).toBe("Added Lightning Bolt");
            expect(toasts[0].dismissible).toBe(false);
        });

        it("should auto-dismiss after 2 seconds", () => {
            const { showSuccessToast } = useToastStore.getState();

            showSuccessToast("Lightning Bolt");
            expect(useToastStore.getState().toasts.length).toBe(1);

            vi.advanceTimersByTime(2000);

            expect(useToastStore.getState().toasts.length).toBe(0);
        });

        it("should remove existing success toasts before adding new one", () => {
            const { showSuccessToast } = useToastStore.getState();

            showSuccessToast("Lightning Bolt");
            showSuccessToast("Dark Ritual");

            const toasts = useToastStore.getState().toasts;
            expect(toasts.length).toBe(1);
            expect(toasts[0].message).toBe("Added Dark Ritual");
        });
    });

    describe("error toasts", () => {
        it("close after 8 seconds unless held, and a few seconds after release", () => {
            const { showErrorToast } = useToastStore.getState();
            showErrorToast("Boom");
            const id = useToastStore.getState().toasts[0].id;

            useToastStore.getState().holdToast(id);
            vi.advanceTimersByTime(60000);
            expect(useToastStore.getState().toasts).toHaveLength(1);

            useToastStore.getState().releaseToast(id);
            vi.advanceTimersByTime(3999);
            expect(useToastStore.getState().toasts).toHaveLength(1);
            vi.advanceTimersByTime(1);
            expect(useToastStore.getState().toasts).toHaveLength(0);
        });

        it("close after 8 seconds when nobody holds them", () => {
            useToastStore.getState().showErrorToast("Boom");
            vi.advanceTimersByTime(7999);
            expect(useToastStore.getState().toasts).toHaveLength(1);
            vi.advanceTimersByTime(1);
            expect(useToastStore.getState().toasts).toHaveLength(0);
        });
    });

    describe("storage full", () => {
        beforeEach(() => {
            resetStorageFullToastForTests();
        });

        it("shows one message, pointing to the storage settings, until it is closed", () => {
            reportStorageFull();
            reportStorageFull();
            reportStorageFull();

            const toasts = useToastStore.getState().toasts;
            expect(toasts).toHaveLength(1);
            expect(toasts[0]).toMatchObject({ type: "error", key: STORAGE_FULL_TOAST_KEY, dismissible: true });
            expect(STORAGE_FULL_MESSAGE).toMatch(/storage is full/i);
            expect(STORAGE_FULL_MESSAGE).toMatch(/Storage in the Application settings/);

            // It does not close by itself
            vi.advanceTimersByTime(10 * 60 * 1000);
            expect(useToastStore.getState().toasts).toHaveLength(1);
        });

        it("stays quiet for a while after it is closed", () => {
            reportStorageFull();
            useToastStore.getState().removeToast(useToastStore.getState().toasts[0].id);

            vi.advanceTimersByTime(60 * 1000);
            reportStorageFull();
            expect(useToastStore.getState().toasts).toHaveLength(0);

            vi.advanceTimersByTime(2 * 60 * 1000);
            reportStorageFull();
            expect(useToastStore.getState().toasts).toHaveLength(1);
        });

        it("is not replaced by a later error toast", () => {
            reportStorageFull();
            useToastStore.getState().showErrorToast("Another error");

            const messages = useToastStore.getState().toasts.map((t) => t.message);
            expect(messages).toEqual([STORAGE_FULL_MESSAGE, "Another error"]);
        });
    });
});
