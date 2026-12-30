import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { CheckCircle2, CircleCheck, Download, Pencil, Play, Printer, RotateCcw, Trash2, Upload, X } from "lucide-react";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { useSettingsStore } from "@/store/settings";
import { useTwoSidedWizardStore } from "@/store/twoSidedWizard";
import { resolveProfile } from "@/helpers/duplex/profile";
import type { PrinterProfile } from "@/helpers/duplex/types";
import { Dialog } from "../common/Dialog";
import { ActionMenu, type MenuItem } from "../common/ActionMenu";
import { Callout, Pill } from "../common/ui";
import { dangerButton, dangerOutlineButton, focusRing, ghostButton, neutralButton, primaryButton } from "../common/styles";
import { modeName, profilePaperName, profileStatus, projectPage } from "../common/format";
import { importNotice, type ImportNotice } from "./importNotice";
import { profilesStrings as S } from "./strings";

type Notice = (ImportNotice & { file?: File }) | { kind: "saved"; title: string };

export function ProfilesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const profiles = usePrinterProfilesStore((s) => s.profiles);
    const loaded = usePrinterProfilesStore((s) => s.loaded);
    const chosenId = useSettingsStore((s) => s.twoSidedProfileId);
    const pageWidth = useSettingsStore((s) => s.pageWidth);
    const pageHeight = useSettingsStore((s) => s.pageHeight);
    const pageSizeUnit = useSettingsStore((s) => s.pageSizeUnit);
    const [notice, setNotice] = useState<Notice | null>(null);
    const [renaming, setRenaming] = useState<string | null>(null);
    const [deleting, setDeleting] = useState<PrinterProfile | null>(null);
    const [importing, setImporting] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);
    const titleId = useId();
    const leadId = useId();

    useEffect(() => {
        if (open && !loaded) void usePrinterProfilesStore.getState().ensureLoaded();
    }, [open, loaded]);
    useEffect(() => {
        if (!open) { setNotice(null); setRenaming(null); }
    }, [open]);

    const inUseId = useMemo(() => {
        const page = projectPage({ pageWidth, pageHeight, pageSizeUnit });
        return resolveProfile({ chosenId, profiles, page }).profile?.id ?? null;
    }, [chosenId, profiles, pageWidth, pageHeight, pageSizeUnit]);

    const openWizard = (request: Parameters<ReturnType<typeof useTwoSidedWizardStore.getState>["open"]>[0]) => {
        onClose();
        useTwoSidedWizardStore.getState().open(request);
    };

    const runImport = async (file: File, choice?: "keep-both" | "replace") => {
        setImporting(true);
        try {
            const result = await usePrinterProfilesStore.getState().importFile(file, choice);
            setNotice({ ...importNotice(result, file.name), ...(result.status === "clash" ? { file } : {}) });
        } catch (e) {
            console.error("Profile import failed:", e);
            setNotice({ kind: "refused", title: S.result.failedTitleFile(file.name), body: S.result.unreadable });
        } finally {
            setImporting(false);
        }
    };
    const onFile = (file: File | undefined) => {
        if (file) void runImport(file);
    };
    const resolveClash = (choice: "keep-both" | "replace") => {
        if (notice?.kind === "clash" && notice.file) void runImport(notice.file, choice);
    };

    const confirmDelete = async () => {
        if (!deleting) return;
        const id = deleting.id;
        setDeleting(null);
        setNotice(null);
        await usePrinterProfilesStore.getState().remove(id);
        // twoSidedProfileId stays on purpose: the project prints without correction until another profile is chosen
        if (useSettingsStore.getState().twoSidedProfileCopy?.id === id) useSettingsStore.setState({ twoSidedProfileCopy: null });
    };

    const menuFor = (p: PrinterProfile): MenuItem[] => {
        const incomplete = p.status === "incomplete";
        const items: MenuItem[] = incomplete
            ? [{ id: "continue", label: S.menu.continue, icon: <Play className="size-4" />, onSelect: () => openWizard({ kind: "resume", profileId: p.id }) }]
            : [
                {
                    id: "use", label: S.menu.use, icon: <CircleCheck className="size-4" />, disabled: p.id === inUseId,
                    onSelect: () => useSettingsStore.getState().setTwoSidedProfileId(p.id),
                },
                { id: "recalibrate", label: S.menu.recalibrate, icon: <RotateCcw className="size-4" />, onSelect: () => openWizard({ kind: "recalibrate", profileId: p.id }) },
            ];
        items.push(
            { id: "rename", label: S.menu.rename, icon: <Pencil className="size-4" />, onSelect: () => setRenaming(p.id) },
            {
                id: "save", label: S.menu.save, icon: <Download className="size-4" />,
                onSelect: () => {
                    const saved = usePrinterProfilesStore.getState().exportToFile(p.id);
                    if (saved) setNotice({ kind: "saved", title: S.saved(saved.fileName) });
                },
            },
            { id: "delete", label: S.menu.delete, icon: <Trash2 className="size-4" />, danger: true, separated: true, onSelect: () => setDeleting(p) },
        );
        return items;
    };

    return (
        <>
            <Dialog open={open && !deleting} onClose={onClose} labelledBy={titleId} describedBy={leadId} fullOnPhone>
                <div className="flex shrink-0 items-center justify-between border-b border-gray-200 py-3.5 pr-4 pl-6 max-sm:py-2 max-sm:pr-2 max-sm:pl-4 dark:border-gray-600">
                    <h2 id={titleId} className="text-lg font-semibold text-gray-900 dark:text-white">{S.title}</h2>
                    <button type="button" aria-label={S.close} onClick={onClose} className={`no-active-translate flex size-9 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 hover:text-gray-900 max-sm:size-11 dark:text-gray-300 dark:hover:bg-gray-600 dark:hover:text-white ${focusRing}`}>
                        <X className="size-5" aria-hidden="true" />
                    </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 max-sm:px-4 max-sm:py-4">
                    <p id={leadId} className="text-[15px] text-gray-700 dark:text-gray-200">{S.lead}</p>

                    <div aria-live="polite">
                        {notice && (
                            <div className="mt-4">
                                <NoticeBox notice={notice} busy={importing} onKeepBoth={() => resolveClash("keep-both")} onReplace={() => resolveClash("replace")} onDismiss={() => setNotice(null)} />
                            </div>
                        )}
                    </div>

                    {profiles.length === 0 ? (
                        <EmptyList />
                    ) : (
                        <ul className="mt-4 rounded-xl border border-gray-300 dark:border-gray-600">
                            {profiles.map((p) => (
                                <ProfileRow
                                    key={p.id}
                                    profile={p}
                                    inUse={p.id === inUseId}
                                    renaming={renaming === p.id}
                                    onRenamed={() => setRenaming(null)}
                                    menu={menuFor(p)}
                                />
                            ))}
                        </ul>
                    )}
                    {profiles.length > 0 && <p className="mt-3 text-xs text-gray-600 dark:text-gray-300">{S.note}</p>}
                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-gray-200 px-6 py-3.5 max-sm:flex-nowrap max-sm:px-4 max-sm:py-3 dark:border-gray-600">
                    <input
                        ref={fileRef}
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        tabIndex={-1}
                        aria-hidden="true"
                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; onFile(f); }}
                    />
                    <button type="button" className={`${neutralButton()} max-sm:min-h-11 max-sm:flex-1 max-sm:px-3`} disabled={importing} onClick={() => fileRef.current?.click()}>
                        <Upload className="size-4" aria-hidden="true" />
                        {importing ? S.importing : S.import}
                    </button>
                    <button type="button" className={`${primaryButton()} max-sm:min-h-11 max-sm:flex-1 max-sm:px-3`} onClick={() => openWizard({ kind: "new" })}>{S.newProfile}</button>
                </div>
            </Dialog>

            <DeleteDialog profile={deleting} onCancel={() => setDeleting(null)} onConfirm={() => { void confirmDelete(); }} />
        </>
    );
}

function NoticeBox({ notice, busy, onKeepBoth, onReplace, onDismiss }: {
    notice: Notice;
    busy: boolean;
    onKeepBoth: () => void;
    onReplace: () => void;
    onDismiss: () => void;
}) {
    const dismiss = (
        <button type="button" aria-label={S.result.dismiss} onClick={onDismiss} className={`no-active-translate -mt-1 -mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-black/5 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-white ${focusRing}`}>
            <X className="size-4" aria-hidden="true" />
        </button>
    );
    if (notice.kind === "saved") {
        return (
            <div className="flex items-start gap-2.5 rounded-[10px] border border-gray-300 bg-gray-50 px-3.5 py-2.5 text-sm dark:border-gray-600 dark:bg-gray-800">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-700 dark:text-green-400" aria-hidden="true" />
                <p className="min-w-0 flex-1 break-words text-gray-900 dark:text-white">{notice.title}</p>
                {dismiss}
            </div>
        );
    }
    if (notice.kind === "clash") {
        return (
            <ClashNotice notice={notice} busy={busy} dismiss={dismiss} onKeepBoth={onKeepBoth} onReplace={onReplace} onDismiss={onDismiss} />
        );
    }
    return (
        <Callout tone={notice.kind === "done" ? "ok" : "warn"} title={<span className="flex items-start justify-between gap-2"><span className="min-w-0 break-words">{notice.title}</span>{dismiss}</span>}>
            <p>{notice.body}</p>
        </Callout>
    );
}

function ClashNotice({ notice, busy, dismiss, onKeepBoth, onReplace, onDismiss }: {
    notice: { title: string; body: string };
    busy: boolean;
    dismiss: ReactNode;
    onKeepBoth: () => void;
    onReplace: () => void;
    onDismiss: () => void;
}) {
    const keepRef = useRef<HTMLButtonElement>(null);
    // The button is disabled, so not focusable, while the file is still being read
    useEffect(() => { if (!busy) keepRef.current?.focus(); }, [busy]);
    return (
        <Callout
            tone="warn"
            title={<span className="flex items-start justify-between gap-2"><span>{notice.title}</span>{dismiss}</span>}
            actions={
                <div className="flex flex-wrap gap-2">
                    <button ref={keepRef} type="button" className={neutralButton("sm")} disabled={busy} onClick={onKeepBoth}>{S.result.keepBoth}</button>
                    <button type="button" className={dangerOutlineButton("sm")} disabled={busy} onClick={onReplace}>{S.result.replace}</button>
                    <button type="button" className={ghostButton("sm")} onClick={onDismiss}>{S.result.cancel}</button>
                </div>
            }
        >
            <p>{notice.body}</p>
        </Callout>
    );
}

function EmptyList() {
    return (
        <div className="mt-4 flex flex-col items-center rounded-xl border border-dashed border-gray-300 px-6 py-9 text-center dark:border-gray-500">
            <span className="flex size-12 items-center justify-center rounded-xl bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300" aria-hidden="true">
                <Printer className="size-6" />
            </span>
            <p className="mt-3 text-sm font-semibold text-gray-900 dark:text-white">{S.emptyTitle}</p>
            <p className="mt-1 max-w-sm text-sm text-gray-600 dark:text-gray-300">{S.empty}</p>
        </div>
    );
}

function ProfileRow({ profile, inUse, renaming, onRenamed, menu }: {
    profile: PrinterProfile;
    inUse: boolean;
    renaming: boolean;
    onRenamed: () => void;
    menu: MenuItem[];
}) {
    const status = profileStatus(profile);
    const name = profile.name || S.unnamed;
    const pill = inUse
        ? <Pill>{S.pill.inUse}</Pill>
        : profile.status === "incomplete"
            ? <Pill tone="warn">{S.pill.notSet}</Pill>
            : profile.status === "measured" || profile.editedByHand
                ? <Pill>{S.pill.notChecked}</Pill>
                : null;
    return (
        <li className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto_2.25rem] items-center gap-3.5 border-b border-gray-200 py-3.5 pr-3 pl-4 last:border-b-0 max-sm:grid-cols-[minmax(0,1fr)_2.75rem] max-sm:gap-x-2 max-sm:gap-y-1.5 max-sm:py-3 max-sm:pr-1.5 max-sm:pl-3 dark:border-gray-600">
            <span className="flex size-10 items-center justify-center rounded-[10px] bg-gray-50 text-gray-600 max-sm:hidden dark:bg-gray-800 dark:text-gray-300" aria-hidden="true">
                <Printer className="size-5" />
            </span>
            <div className="min-w-0">
                {renaming ? (
                    <RenameForm profile={profile} onDone={() => { onRenamed(); requestAnimationFrame(() => document.getElementById(`profile-menu-${profile.id}`)?.focus()); }} />
                ) : (
                    <>
                        <p className="text-sm font-semibold break-words text-gray-900 sm:truncate dark:text-white">{name}</p>
                        <p className="mt-px text-xs text-gray-600 sm:truncate dark:text-gray-300">{S.meta(profilePaperName(profile), modeName(profile.duplex), status.text)}</p>
                    </>
                )}
            </div>
            <span className={`max-sm:col-start-1 max-sm:row-start-2 max-sm:justify-self-start max-sm:empty:hidden ${renaming ? "invisible max-sm:hidden" : ""}`}>{pill}</span>
            <div className="max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1 max-sm:self-center">
                <ActionMenu label={S.menu.button(name)} items={menu} buttonId={`profile-menu-${profile.id}`} buttonClassName="max-sm:size-11" />
            </div>
        </li>
    );
}

function RenameForm({ profile, onDone }: { profile: PrinterProfile; onDone: () => void }) {
    const [value, setValue] = useState(profile.name);
    const inputId = useId();
    const inputRef = useRef<HTMLInputElement>(null);
    useEffect(() => { inputRef.current?.focus(); inputRef.current?.select(); }, []);
    const save = async () => {
        if (value.trim() && value.trim() !== profile.name) await usePrinterProfilesStore.getState().rename(profile.id, value);
        onDone();
    };
    const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onDone(); }
    };
    return (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <label htmlFor={inputId} className="sr-only">{S.rename.label}</label>
            <input
                id={inputId}
                ref={inputRef}
                value={value}
                maxLength={80}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={onKey}
                className="h-9 min-w-0 flex-1 rounded-lg border border-gray-300 bg-gray-50 px-3 text-sm text-gray-900 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none max-sm:h-11 max-sm:basis-full max-sm:text-base dark:border-gray-600 dark:bg-gray-800 dark:text-white"
            />
            <button type="submit" className={`${neutralButton("sm")} max-sm:min-h-11 max-sm:flex-1`} disabled={!value.trim()}>{S.rename.save}</button>
            <button type="button" className={`${ghostButton("sm")} max-sm:min-h-11`} onClick={onDone}>{S.rename.cancel}</button>
        </form>
    );
}

function DeleteDialog({ profile, onCancel, onConfirm }: { profile: PrinterProfile | null; onCancel: () => void; onConfirm: () => void }) {
    const titleId = useId();
    const bodyId = useId();
    const cancelRef = useRef<HTMLButtonElement>(null);
    return (
        <Dialog open={!!profile} onClose={onCancel} labelledBy={titleId} describedBy={bodyId} role="alertdialog" initialFocus={cancelRef} widthClass="max-w-[460px]">
            <div className="flex gap-3 p-6 max-sm:p-5">
                <Trash2 className="mt-0.5 size-6 shrink-0 text-red-700 dark:text-red-400" aria-hidden="true" />
                <div className="min-w-0">
                    <h2 id={titleId} className="text-lg font-semibold break-words text-gray-900 dark:text-white">{S.delete.title(profile?.name || S.unnamed)}</h2>
                    <p id={bodyId} className="mt-1.5 text-sm text-gray-700 dark:text-gray-200">{S.delete.body}</p>
                </div>
            </div>
            <div className="flex justify-end gap-3 border-t border-gray-200 px-6 py-3.5 max-sm:px-4 dark:border-gray-600">
                <button ref={cancelRef} type="button" className={`${neutralButton()} max-sm:min-h-11 max-sm:flex-1`} onClick={onCancel}>{S.delete.cancel}</button>
                <button type="button" className={`${dangerButton()} max-sm:min-h-11 max-sm:flex-1`} onClick={onConfirm}>{S.delete.confirm}</button>
            </div>
        </Dialog>
    );
}
