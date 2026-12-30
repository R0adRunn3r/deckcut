import React, { useRef, useState } from "react";
import { Upload, Settings } from "lucide-react";
import { db } from "@/db";
import { SplitButton, type SplitButtonOption } from "../common";
import { UploadLibraryEditor } from "./UploadLibraryEditor";
import { useLiveQuery } from "dexie-react-hooks";
import { useImageFileImport, type UploadMode } from "./useImageFileImport";
import { useSettingsStore } from "@/store/settings";
import { useServerFeatures } from "@/store/serverStatus";
import { gameModule } from "@/games/registry";
import { projectGameOf } from "@/games/legacy";
import { MpcXmlInput } from "./MpcXmlInput";

const UPLOAD_MODE_OPTIONS: SplitButtonOption<UploadMode>[] = [
    { value: "auto", label: "Auto Detect Bleed", description: "Detect built in bleed" },
    { value: "standard", label: "Without Bleed", description: "Pictures that stop at the card's edge" },
    { value: "withBleed", label: "With Bleed", description: "Pictures that already run past the cut" },
    { value: "cardback", label: "Cardback", description: "Custom card back for printing" },
];

type Props = {
    mobile?: boolean;
    onUploadComplete?: () => void;
};

export function FileUploader({ mobile, onUploadComplete }: Props) {
    const [uploadMode, setUploadMode] = useState<UploadMode>("auto");
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const [isEditorOpen, setIsEditorOpen] = useState(false);
    const hasUploads = useLiveQuery(() => db.user_images.count().then(c => c > 0), [], false);
    const importImageFiles = useImageFileImport({
        onComplete: () => onUploadComplete?.()
    });
    const game = gameModule(useSettingsStore((s) => projectGameOf(s)));
    const pictureList = game.capabilities.pictureListImport;
    const serverFeatures = useServerFeatures();
    const offerXml = !!pictureList && (!pictureList.needsServer || serverFeatures);
    const xmlInputRef = useRef<HTMLInputElement>(null);

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            await importImageFiles(Array.from(e.target.files), uploadMode);
        }
    };

    const inputId = "upload-images-unified";
    return (
        <div className={`space-y-1 ${mobile ? '' : ''}`}>
            <h6 className="font-medium dark:text-white sr-only">Upload Images</h6>

            <SplitButton
                label="Upload Images"
                sublabel={UPLOAD_MODE_OPTIONS.find((o) => o.value === uploadMode)?.label}
                // Without a card search, uploading is the primary action
                color={game.catalogue ? "gray" : "blue"}
                icon={Upload}
                asLabel
                htmlFor={inputId}
                onClick={() => { }}
                isOpen={isDropdownOpen}
                onToggle={() => setIsDropdownOpen(!isDropdownOpen)}
                onClose={() => setIsDropdownOpen(false)}
                options={UPLOAD_MODE_OPTIONS}
                value={uploadMode}
                onSelect={setUploadMode}
                extraAction={hasUploads ? {
                    icon: Settings,
                    onClick: () => setIsEditorOpen(true),
                    title: "Manage Uploads",
                } : undefined}
                menuActions={offerXml && pictureList
                    ? [{ label: pictureList.label, description: pictureList.description, onSelect: () => xmlInputRef.current?.click() }]
                    : undefined}
            />

            <input
                id={inputId}
                type="file"
                accept="image/*"
                multiple
                onChange={handleFileUpload}
                onClick={(e) => ((e.target as HTMLInputElement).value = "")}
                className="hidden"
            />
            {offerXml && pictureList && <MpcXmlInput ref={xmlInputRef} accept={pictureList.accept} onUploadComplete={onUploadComplete} />}
            <UploadLibraryEditor isOpen={isEditorOpen} onClose={() => setIsEditorOpen(false)} />
        </div>
    );
}
