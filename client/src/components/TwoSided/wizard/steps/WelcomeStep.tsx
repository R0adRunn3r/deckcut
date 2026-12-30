/** The welcome: what the setup needs, and importing a profile file instead of measuring. */
import { useRef, useState, type ChangeEvent } from "react";
import { Clock, Files, Lightbulb, Upload } from "lucide-react";
import type { ProfileFileError } from "@/helpers/duplex/profile";
import { profileMatchesPage, profilePage } from "@/helpers/duplex/profile";
import type { PrinterProfile } from "@/helpers/duplex/types";
import { usePrinterProfilesStore, type ImportChoice, type ImportResult } from "@/store/printerProfiles";
import { useSettingsStore } from "@/store/settings";
import { SetupFigure } from "../../illustrations/SetupFigure";
import { NUM_DOT, T1, T2, cx } from "../classes";
import { modeLabel, paperName, statusWords } from "../format";
import { S } from "../strings";
import { Button, Callout, FigureBox, Lead, Reveal, StepHeading } from "../ui";
import { Footer, StepView } from "../WizardFrame";
import { useProjectPage } from "../useProjectPage";

type Imported =
    | { kind: "done"; profile: PrinterProfile; replaced: boolean }
    | { kind: "clash"; existing: PrinterProfile; incoming: PrinterProfile; file: File }
    | { kind: "error"; error: ProfileFileError; fileName: string };

const ERRORS: Record<ProfileFileError, string> = {
    "not-a-profile": S.importBad,
    "newer-version": S.importNewer,
    damaged: S.importDamaged,
};

export function WelcomeStep({ onStart, onClose }: { onStart: () => void; onClose: () => void }) {
    const projectPage = useProjectPage();
    const fileRef = useRef<HTMLInputElement>(null);
    const [imported, setImportedState] = useState<Imported | null>(null);
    // Makes the Reveal key change even when the same kind of result comes twice
    const [revealCount, setRevealCount] = useState(0);
    const setImported = (r: Imported | null) => {
        setImportedState(r);
        setRevealCount((n) => n + 1);
    };
    const [busy, setBusy] = useState(false);
    const setProfileId = useSettingsStore((s) => s.setTwoSidedProfileId);
    const setTwoSided = useSettingsStore((s) => s.setTwoSidedPrinting);

    const run = async (file: File, choice?: ImportChoice) => {
        setBusy(true);
        try {
            const r: ImportResult = await usePrinterProfilesStore.getState().importFile(file, choice);
            if (r.status === "added" || r.status === "replaced") setImported({ kind: "done", profile: r.profile, replaced: r.status === "replaced" });
            else if (r.status === "clash") setImported({ kind: "clash", existing: r.existing, incoming: r.incoming, file });
            else setImported({ kind: "error", error: r.error, fileName: file.name });
        } catch {
            setImported({ kind: "error", error: "not-a-profile", fileName: file.name });
        } finally {
            setBusy(false);
        }
    };

    const onPick = (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void run(file);
    };

    const done = imported?.kind === "done" ? imported.profile : null;
    const fits = done ? profileMatchesPage(done, projectPage) && done.status !== "incomplete" : false;
    const useIt = () => {
        if (!done) return;
        setTwoSided(true);
        setProfileId(done.id);
        onClose();
    };

    const importButton = (
        <Button variant="ghost" onClick={() => fileRef.current?.click()} disabled={busy}>
            <Upload className="size-4" aria-hidden="true" />
            {S.w0Import}
        </Button>
    );

    const footer = (
        <Footer
            secondary={
                <>
                    {importButton}
                    {fits && <Button variant="neutral" onClick={onStart}>{S.w0Start}</Button>}
                </>
            }
            primary={fits ? { label: S.importUse, onClick: useIt } : { label: S.w0Start, onClick: onStart }}
        />
    );

    return (
        <StepView footer={footer}>
            <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={onPick} />
            <div className="grid grid-cols-2 items-center gap-10 px-2 pt-2 pb-3 max-[760px]:grid-cols-1 max-[760px]:gap-5 max-[640px]:px-0">
                <FigureBox className="h-[300px] p-5 max-[760px]:h-[190px] max-[640px]:h-[160px]">
                    <SetupFigure className="h-full w-full" />
                </FigureBox>
                <div className="min-w-0">
                    <StepHeading className="text-[26px]! max-[640px]:text-[22px]!">{S.w0Title}</StepHeading>
                    <Lead className="mt-2.5">{S.w0Lead}</Lead>
                    <div className={cx("mt-[22px] font-semibold", T1)}>{S.w0Need}</div>
                    <ul className="m-0 mt-2.5 flex list-none flex-col gap-2.5 p-0">
                        <li className="flex items-center gap-3"><span className={NUM_DOT} aria-hidden="true"><Files className="size-3.5" /></span>{S.w0Need1}</li>
                        <li className="flex items-center gap-3"><span className={NUM_DOT} aria-hidden="true"><Lightbulb className="size-3.5" /></span>{S.w0Need2}</li>
                        <li className="flex items-center gap-3"><span className={NUM_DOT} aria-hidden="true"><Clock className="size-3.5" /></span>{S.w0Need3}</li>
                    </ul>
                    <p className={cx("mt-[18px] mb-0 text-[13px]", T2)}>{S.w0Note}</p>
                    <Reveal reveal={imported ? `${imported.kind}-${revealCount}` : null}>
                        {imported && (
                            <ImportResultView
                                imported={imported}
                                projectPaper={paperName(projectPage)}
                                fits={fits}
                                busy={busy}
                                onChoice={(choice) => imported.kind === "clash" && void run(imported.file, choice)}
                                onDismiss={() => setImported(null)}
                            />
                        )}
                    </Reveal>
                </div>
            </div>
        </StepView>
    );
}

function ImportResultView({ imported, projectPaper, fits, busy, onChoice, onDismiss }: {
    imported: Imported;
    projectPaper: string;
    fits: boolean;
    busy: boolean;
    onChoice: (c: ImportChoice) => void;
    onDismiss: () => void;
}) {
    if (imported.kind === "error") {
        return (
            <Callout tone="warn" className="mt-4" title={S.importFailed}>
                <span className="block break-all font-medium text-gray-900 dark:text-white">{imported.fileName}</span>
                {ERRORS[imported.error]}
            </Callout>
        );
    }
    if (imported.kind === "clash") {
        return (
            <Callout
                tone="info"
                className="mt-4"
                title={S.importDup(imported.existing.name)}
                actions={
                    <>
                        <Button size="sm" variant="neutral" disabled={busy} onClick={() => onChoice("keep-both")}>{S.importKeepBoth}</Button>
                        <Button size="sm" variant="neutral" disabled={busy} onClick={() => onChoice("replace")}>{S.importReplace}</Button>
                        <Button size="sm" variant="ghost" disabled={busy} onClick={onDismiss}>{S.importCancel}</Button>
                    </>
                }
            >
                {S.profileMeta(paperName(profilePage(imported.incoming)), modeLabel(imported.incoming.duplex), statusWords(imported.incoming))}
            </Callout>
        );
    }
    const p = imported.profile;
    return (
        <Callout tone="ok" className="mt-4" title={S.importOk(p.name || paperName(profilePage(p)))}>
            <span className="block">{S.profileMeta(paperName(profilePage(p)), modeLabel(p.duplex), statusWords(p))}</span>
            <span className="mt-1.5 block">{S.importOtherPrinter}</span>
            {!fits && <span className="mt-1.5 block">{S.importOtherPaper(projectPaper)}</span>}
        </Callout>
    );
}

