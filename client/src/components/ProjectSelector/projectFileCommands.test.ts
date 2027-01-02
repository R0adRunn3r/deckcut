import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectFileError } from "@/helpers/projectFile";
import { useLoadingStore } from "@/store/loading";
import { useProjectStore } from "@/store/projectStore";
import { useToastStore } from "@/store/toast";
import { fileSizeText, openProjectFromFile, saveOpenProjectToFile } from "./projectFileCommands";

const { saveAs, saveProjectFile, openProjectFile } = vi.hoisted(() => ({ saveAs: vi.fn(), saveProjectFile: vi.fn(), openProjectFile: vi.fn() }));
vi.mock("file-saver", () => ({ saveAs }));
vi.mock("@/helpers/projectFile", async (original) => ({ ...(await original<typeof import("@/helpers/projectFile")>()), saveProjectFile, openProjectFile }));

const messages = () => useToastStore.getState().toasts.map(({ type, message }) => `${type}: ${message}`);
const switchProject = vi.fn(async () => { });

beforeEach(() => {
    vi.clearAllMocks();
    useToastStore.getState().clearToasts();
    useLoadingStore.getState().setLoadingTask(null);
    useProjectStore.setState({ currentProjectId: "p", switchProject });
});

describe("saving the open project to a file", () => {
    it("downloads the file and says what it holds", async () => {
        const blob = new Blob([new Uint8Array(3 * 1024 * 1024)]);
        saveProjectFile.mockResolvedValue({ blob, fileName: "Lantern Tide.deckcut", cards: 36, pictures: 1, withoutPicture: 0 });
        await saveOpenProjectToFile();
        expect(saveProjectFile).toHaveBeenCalledWith("p", expect.any(Function));
        expect(saveAs).toHaveBeenCalledWith(blob, "Lantern Tide.deckcut");
        expect(messages()).toEqual(['success: Saved "Lantern Tide.deckcut" (36 cards, 1 picture, 3.0 MB)']);
        expect(useLoadingStore.getState().loadingTask).toBeNull();
    });

    it("tells when a card's own picture could not go with it", async () => {
        saveProjectFile.mockResolvedValue({ blob: new Blob([]), fileName: "A.deckcut", cards: 1, pictures: 0, withoutPicture: 1 });
        await saveOpenProjectToFile();
        expect(messages()).toEqual([
            'success: Saved "A.deckcut" (1 card, 0.1 MB)',
            "info: 1 card could not be saved with its picture: it is no longer stored on this device.",
        ]);
    });

    it("says when the project is too large for a file", async () => {
        saveProjectFile.mockRejectedValue(new ProjectFileError("too-large"));
        await saveOpenProjectToFile();
        expect(saveAs).not.toHaveBeenCalled();
        expect(messages()).toEqual(["error: This project is larger than 4 GB, the most a project file can hold."]);
        expect(useLoadingStore.getState().loadingTask).toBeNull();
    });
});

describe("opening a project file", () => {
    it("opens the new project and says what came with it", async () => {
        openProjectFile.mockResolvedValue({ projectId: "new", name: "Lantern Tide (2)", cards: 2, pictures: 3, unknownGame: false });
        await openProjectFromFile(new Blob([]));
        expect(switchProject).toHaveBeenCalledWith("new");
        expect(messages()).toEqual(['success: Opened "Lantern Tide (2)" as a new project (2 cards, 3 pictures)']);
    });

    it("tells when some cards are of a game this version does not have", async () => {
        openProjectFile.mockResolvedValue({ projectId: "new", name: "A", cards: 1, pictures: 0, unknownGame: true });
        await openProjectFromFile(new Blob([]));
        expect(messages()[1]).toBe("info: Some of these cards are for a game this version of Deckcut does not have. They are kept as they are.");
    });

    it.each([
        ["invalid", "This is not a Deckcut project file, or it is damaged."],
        ["newer", "This file was saved by a newer version of Deckcut. Update the app (on the web, reload the page), then open it again."],
    ] as const)("a file that is %s is refused with its reason, and no project is opened", async (problem, message) => {
        openProjectFile.mockRejectedValue(new ProjectFileError(problem));
        await openProjectFromFile(new Blob([]));
        expect(switchProject).not.toHaveBeenCalled();
        expect(messages()).toEqual([`error: ${message}`]);
        expect(useLoadingStore.getState().loadingTask).toBeNull();
    });

    it("adds nothing to the storage message when storage is full", async () => {
        openProjectFile.mockRejectedValue(new ProjectFileError("storage-full"));
        await openProjectFromFile(new Blob([]));
        expect(messages()).toEqual([]);
    });

    it("does not start while another task is shown", async () => {
        useLoadingStore.getState().setLoadingTask("Exporting ZIP");
        await openProjectFromFile(new Blob([]));
        expect(openProjectFile).not.toHaveBeenCalled();
    });
});

describe("file sizes", () => {
    it("are in megabytes, then gigabytes", () => {
        expect(fileSizeText(1000)).toBe("0.1 MB");
        expect(fileSizeText(2.66 * 1024 ** 2)).toBe("2.7 MB");
        expect(fileSizeText(86.4 * 1024 ** 2)).toBe("86 MB");
        expect(fileSizeText(1.5 * 1024 ** 3)).toBe("1.5 GB");
    });
});
