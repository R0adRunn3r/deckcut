import { useRef } from "react";
import { FolderOpen, Save } from "lucide-react";
import { PROJECT_FILE_EXTENSION } from "@/helpers/projectFile";
import { openProjectFromFile, saveOpenProjectToFile } from "./projectFileCommands";

const buttonClass =
    "flex-1 min-w-0 flex items-center justify-center gap-2 cursor-pointer rounded-md " +
    "bg-gray-300 hover:bg-gray-400 dark:bg-gray-600 dark:hover:bg-gray-500 " +
    "px-2 py-2 text-gray-900 dark:text-white transition-colors active:translate-y-[2px]";

export function ProjectFileButtons() {
    const fileInput = useRef<HTMLInputElement>(null);

    return (
        <div className="flex gap-2">
            <button
                type="button"
                onClick={() => void saveOpenProjectToFile()}
                title="Save this project and your pictures to one file: a backup, or a way to open it on another computer"
                className={buttonClass}
            >
                <Save className="w-4 h-4 shrink-0" aria-hidden />
                <span className="text-sm font-medium truncate">Save to File</span>
            </button>
            <button
                type="button"
                onClick={() => fileInput.current?.click()}
                title="Open a saved project file. It is added as a new project"
                className={buttonClass}
            >
                <FolderOpen className="w-4 h-4 shrink-0" aria-hidden />
                <span className="text-sm font-medium truncate">Open File…</span>
            </button>
            <input
                ref={fileInput}
                type="file"
                accept={PROJECT_FILE_EXTENSION}
                className="hidden"
                data-testid="project-file-input"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    // The same file can then be chosen again
                    e.target.value = "";
                    if (file) void openProjectFromFile(file);
                }}
            />
        </div>
    );
}
