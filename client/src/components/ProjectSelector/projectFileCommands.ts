import { saveAs } from "file-saver";
import { ProjectFileError, openProjectFile, saveProjectFile, type ProjectFileProblem } from "@/helpers/projectFile";
import { useLoadingStore } from "@/store/loading";
import { useProjectStore } from "@/store/projectStore";
import { useToastStore } from "@/store/toast";

const PROBLEMS: Record<ProjectFileProblem, string | null> = {
    invalid: "This is not a Deckcut project file, or it is damaged.",
    newer: "This file was saved by a newer version of Deckcut. Update the app (on the web, reload the page), then open it again.",
    "too-large": "This project is larger than 4 GB, the most a project file can hold.",
    // The storage message is already on screen
    "storage-full": null,
};

const NOTICE_SHOWN_MS = 12_000;

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

export function fileSizeText(bytes: number): string {
    const megabytes = bytes / (1024 * 1024);
    if (megabytes >= 1000) return `${(megabytes / 1024).toFixed(1)} GB`;
    return megabytes >= 10 ? `${Math.round(megabytes)} MB` : `${Math.max(0.1, megabytes).toFixed(1)} MB`;
}

function tellFailed(error: unknown, action: string): void {
    const toasts = useToastStore.getState();
    if (error instanceof ProjectFileError) {
        const message = PROBLEMS[error.problem];
        if (message) toasts.showErrorToast(message);
        return;
    }
    console.error(`[ProjectFile] ${action} failed:`, error);
    toasts.showErrorToast(`${action} failed. ${error instanceof Error ? error.message : String(error)}`);
}

function tell(message: string): void {
    const toasts = useToastStore.getState();
    toasts.scheduleRemoval(toasts.addToast({ type: "info", message, dismissible: true }), NOTICE_SHOWN_MS);
}

/** Downloads the open project as a project file. */
export async function saveOpenProjectToFile(): Promise<void> {
    const projectId = useProjectStore.getState().currentProjectId;
    const loading = useLoadingStore.getState();
    if (!projectId || loading.loadingTask) return;
    loading.setLoadingTask("Saving project file");
    try {
        const saved = await saveProjectFile(projectId, (done) => useLoadingStore.getState().setProgress(done * 100));
        saveAs(saved.blob, saved.fileName);
        const holds = [counted(saved.cards, "card"), ...(saved.pictures > 0 ? [counted(saved.pictures, "picture")] : []), fileSizeText(saved.blob.size)];
        useToastStore.getState().showDoneToast(`Saved "${saved.fileName}" (${holds.join(", ")})`);
        if (saved.withoutPicture > 0) {
            tell(`${counted(saved.withoutPicture, "card")} could not be saved with ${saved.withoutPicture === 1 ? "its" : "their"} picture: it is no longer stored on this device.`);
        }
    } catch (error) {
        tellFailed(error, "Saving the project file");
    } finally {
        loading.setLoadingTask(null);
    }
}

/** Adds a project file's project as a new one and opens it. */
export async function openProjectFromFile(file: Blob): Promise<void> {
    const loading = useLoadingStore.getState();
    if (loading.loadingTask) return;
    loading.setLoadingTask("Opening project file");
    try {
        const opened = await openProjectFile(file, (done) => useLoadingStore.getState().setProgress(done * 100));
        await useProjectStore.getState().switchProject(opened.projectId);
        const holds = [counted(opened.cards, "card"), ...(opened.pictures > 0 ? [counted(opened.pictures, "picture")] : [])];
        useToastStore.getState().showDoneToast(`Opened "${opened.name}" as a new project (${holds.join(", ")})`);
        if (opened.unknownGame) tell("Some of these cards are for a game this version of Deckcut does not have. They are kept as they are.");
    } catch (error) {
        tellFailed(error, "Opening the project file");
    } finally {
        loading.setLoadingTask(null);
    }
}
