import { useState, type ReactNode } from "react";
import { Select } from "flowbite-react";
import { RotateCcw } from "lucide-react";
import { useSettingsStore } from "@/store/settings";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { useTwoSidedWizardStore } from "@/store/twoSidedWizard";
import { profileMatchesPage, serializeProfile } from "@/helpers/duplex/profile";
import type { PageSize } from "@/helpers/duplex/model";
import type { PrinterProfile } from "@/helpers/duplex/types";
import { Callout, StatusText } from "../common/ui";
import { ghostButton, hintClass, labelClass, neutralButton, primaryButton } from "../common/styles";
import { modeName, paperName, profilePaperName, profileStatus } from "../common/format";
import type { PanelState, Remedy } from "./panelState";
import { setupStep } from "./panelState";
import { openNewSetup, runRemedy, useTwoSidedSessionStore } from "./usePanelState";
import { panelStrings as S } from "./strings";
import { preloadProfilesDialog } from "../lazyParts";

export const PROFILE_PICKER_ID = "two-sided-profile";
const RECALIBRATE_ID = "two-sided-recalibrate";

type Props = { state: PanelState & { page: PageSize; ackKey: string }; onOpenProfiles: () => void };

/** The profile picker, and the chosen profile's status or the reason it cannot be used. */
export function ProfileBlock({ state, onOpenProfiles }: Props) {
    const { view, page, remedy } = state;
    const acknowledge = () => {
        useTwoSidedSessionStore.getState().acknowledge(state.ackKey);
        // The focused button disappears with the note, so move the focus
        requestAnimationFrame(() => document.getElementById(PROFILE_PICKER_ID)?.focus());
    };
    const paper = paperName(page);

    const picker = state.options.length > 0 && (
        <ProfilePicker
            options={state.options}
            value={state.selectedId}
            page={page}
            placeholder={view.kind === "otherPaper" ? S.profile.noneForPaper(paper) : S.profile.choose}
        />
    );
    const preload = () => { void preloadProfilesDialog(); };
    const profilesButton = (
        <button type="button" className={neutralButton("sm")} onPointerEnter={preload} onFocus={preload} onClick={onOpenProfiles}>{S.profile.list}</button>
    );
    const twoButtons = (second: ReactNode) => (
        <div className="grid grid-cols-2 gap-2">
            {profilesButton}
            {second}
        </div>
    );
    // Shown after "Print without correction"; stacked when the label holds a profile name, which can be long
    const quietRemedy = remedy.kind === "use" ? (
        <div className="flex flex-col gap-2">
            <RemedyButton remedy={remedy} paper={paper} look="neutral" />
            <RemedyNote remedy={remedy} paper={paper} />
            {profilesButton}
        </div>
    ) : (
        <>
            {twoButtons(<RemedyButton remedy={remedy} paper={paper} look="neutral" />)}
            <RemedyNote remedy={remedy} paper={paper} />
        </>
    );
    const remedyActions = (
        <>
            <RemedyButton remedy={remedy} paper={paper} look="primary" />
            <RemedyNote remedy={remedy} paper={paper} />
        </>
    );

    switch (view.kind) {
        case "ready": {
            const status = profileStatus(view.profile);
            const recal = view.recalibration;
            return (
                <div className="flex flex-col gap-2.5">
                    {picker}
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <StatusText tone={status.tone}>{status.text}</StatusText>
                        <span className={hintClass}>{modeName(view.profile.duplex)}</span>
                    </div>
                    {recal && <p className={hintClass}>{S.progress.recalibrating(setupStep(recal))}</p>}
                    {twoButtons(recal ? (
                        <button type="button" className={neutralButton("sm")} onClick={() => useTwoSidedWizardStore.getState().open({ kind: "resume", profileId: recal.id })}>
                            {S.progress.cta}
                        </button>
                    ) : (
                        <button id={RECALIBRATE_ID} type="button" className={neutralButton("sm")} onClick={() => useTwoSidedWizardStore.getState().open({ kind: "recalibrate", profileId: view.profile.id })}>
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                            {S.profile.recalibrate}
                        </button>
                    ))}
                    {recal && (
                        <div className="flex flex-col items-start">
                            <button
                                type="button"
                                aria-describedby={`${RECALIBRATE_ID}-note`}
                                className={`${ghostButton()} -ml-3`}
                                onClick={() => {
                                    // Removes only the unfinished draft; the profile itself is untouched
                                    void usePrinterProfilesStore.getState().remove(recal.id).then(() => {
                                        requestAnimationFrame(() => document.getElementById(RECALIBRATE_ID)?.focus());
                                    });
                                }}
                            >
                                {S.progress.stopRecalibrating}
                            </button>
                            <p id={`${RECALIBRATE_ID}-note`} className={hintClass}>{S.progress.stopRecalibratingNote(view.profile.name)}</p>
                        </div>
                    )}
                </div>
            );
        }

        case "mismatch":
        case "otherPaper": {
            const papers = [...new Set(state.options.map(profilePaperName))];
            const body = view.kind === "mismatch"
                ? S.mismatch.body(profilePaperName(view.profile))
                : papers.length === 1 ? S.mismatch.body(papers[0]) : S.mismatch.bodyMany(joinAnd(papers));
            const compact = view.kind === "mismatch" ? S.mismatch.compact(profilePaperName(view.profile)) : S.mismatch.compactNone(paper);
            return (
                <div className="flex flex-col gap-2.5">
                    {picker}
                    {state.acknowledged ? (
                        <>
                            <StatusText tone="warn">{compact}</StatusText>
                            {quietRemedy}
                        </>
                    ) : (
                        <Callout
                            tone="warn"
                            role="status"
                            title={S.mismatch.title(paper)}
                            actions={<>
                                {remedyActions}
                                <button type="button" className={neutralButton("sm")} onClick={acknowledge}>{S.mismatch.skip}</button>
                            </>}
                        >
                            <p>{body}</p>
                            {remedy.kind === "use" && <p className="mt-1">{S.remedy.have(paper)}</p>}
                        </Callout>
                    )}
                </div>
            );
        }

        case "choose":
            return (
                <div className="flex flex-col gap-2.5">
                    {picker}
                    <p className={hintClass}>{S.profile.chooseHint}</p>
                    {remedyActions}
                    {twoButtons(<button type="button" className={neutralButton("sm")} onClick={openNewSetup}>{S.profile.newProfile}</button>)}
                </div>
            );

        case "unset":
            return (
                <div className="flex flex-col gap-2.5">
                    {picker || <span className={labelClass}>{S.profile.label}</span>}
                    <div>
                        <StatusText tone="warn">{S.profile.notSet}</StatusText>
                        <p className={`mt-0.5 ${hintClass}`}>{S.profile.notSetUpBody}</p>
                    </div>
                    {state.options.length > 0
                        ? twoButtons(<button type="button" className={neutralButton("sm")} onClick={openNewSetup}>{S.profile.newProfile}</button>)
                        : <button type="button" className={`${neutralButton("sm")} w-full`} onClick={openNewSetup}>{S.profile.setUp}</button>}
                </div>
            );

        case "elsewhere":
            return <ElsewhereBlock copy={view.copy} acknowledged={state.acknowledged} onAcknowledge={acknowledge} picker={picker} />;

        case "deleted":
            return (
                <div className="flex flex-col gap-2.5">
                    {picker}
                    <Callout tone="warn" role="status" title={S.deleted.title} actions={remedyActions}>
                        <p>{S.deleted.body}</p>
                    </Callout>
                </div>
            );

        default:
            return null;
    }
}

function RemedyButton({ remedy, paper, look }: { remedy: Remedy; paper: string; look: "primary" | "neutral" }) {
    const label = remedy.kind === "use"
        ? S.remedy.use(remedy.profile.name)
        : remedy.kind === "continue" ? S.remedy.continue(remedy.step) : S.mismatch.cta(paper);
    return (
        <button type="button" className={`${look === "primary" ? primaryButton("sm") : neutralButton("sm")} text-center [overflow-wrap:anywhere]`} onClick={() => runRemedy(remedy)}>
            {label}
        </button>
    );
}

function RemedyNote({ remedy, paper }: { remedy: Remedy; paper: string }) {
    if (remedy.kind === "use" && remedy.others > 0) return <p className={hintClass}>{S.remedy.others(remedy.others, paper)}</p>;
    if (remedy.kind === "continue") return <p className={hintClass}>{S.remedy.inProgress(paper, remedy.step)}</p>;
    return null;
}

function joinAnd(items: string[]): string {
    return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function ProfilePicker({ options, value, page, placeholder }: { options: PrinterProfile[]; value: string; page: PageSize; placeholder: string }) {
    const setChosen = useSettingsStore((s) => s.setTwoSidedProfileId);
    const here = options.filter((o) => profileMatchesPage(o, page));
    const others = options.filter((o) => !profileMatchesPage(o, page));
    const option = (p: PrinterProfile) => <option key={p.id} value={p.id}>{p.name || p.id}</option>;
    return (
        <div>
            <label htmlFor={PROFILE_PICKER_ID} className={labelClass}>{S.profile.label}</label>
            <Select id={PROFILE_PICKER_ID} className="mt-1.5" value={value} onChange={(e) => { if (e.target.value) setChosen(e.target.value); }}>
                {!value && <option value="" disabled>{placeholder}</option>}
                {here.length > 0 && others.length > 0 ? (
                    <>
                        <optgroup label={S.profile.paperGroup(paperName(page))}>{here.map(option)}</optgroup>
                        <optgroup label={S.profile.otherPaperGroup}>{others.map(option)}</optgroup>
                    </>
                ) : options.map(option)}
            </Select>
        </div>
    );
}

/** The project's profile is not on this device: offers to add the copy stored in the project. */
function ElsewhereBlock({ copy, acknowledged, onAcknowledge, picker }: { copy: PrinterProfile; acknowledged: boolean; onAcknowledge: () => void; picker: ReactNode }) {
    const [busy, setBusy] = useState(false);
    const add = async () => {
        setBusy(true);
        try {
            const store = usePrinterProfilesStore.getState();
            let result = await store.importText(serializeProfile(copy));
            // The name is taken on this device: keep both, and point the project at the imported one
            if (result.status === "clash") result = await store.importText(serializeProfile(copy), "keep-both");
            if (result.status === "added" || result.status === "replaced") useSettingsStore.getState().setTwoSidedProfileId(result.profile.id);
        } finally {
            setBusy(false);
        }
    };
    const name = copy.name || S.profile.label;
    return (
        <div className="flex flex-col gap-2.5">
            {acknowledged ? (
                <>
                    {picker}
                    <StatusText tone="warn">{S.elsewhere.compact(name)}</StatusText>
                    <button type="button" className={`${neutralButton("sm")} w-full`} disabled={busy} onClick={() => { void add(); }}>{S.elsewhere.add}</button>
                </>
            ) : (
                <>
                    <Callout
                        tone="info"
                        role="status"
                        title={S.elsewhere.title(name)}
                        actions={<>
                            <button type="button" className={primaryButton("sm")} disabled={busy} onClick={() => { void add(); }}>{S.elsewhere.add}</button>
                            <button type="button" className={neutralButton("sm")} onClick={onAcknowledge}>{S.elsewhere.skip}</button>
                        </>}
                    >
                        <p>{S.elsewhere.body} {S.elsewhere.otherPrinter}</p>
                    </Callout>
                    {picker}
                </>
            )}
        </div>
    );
}
