import { useId, useState } from "react";
import { Download, RotateCcw, Wrench } from "lucide-react";
import { OnDemand } from "@/components/common/OnDemand";
import { tellIfPartMissing } from "@/helpers/missingPart";
import { useSettingsStore } from "@/store/settings";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { withHandCheck, withHandCorrection, withMeasuredCorrection } from "@/helpers/duplex/profile";
import type { Correction, PrinterProfile } from "@/helpers/duplex/types";
import type { PageSize } from "@/helpers/duplex/model";
import { triggerDownload } from "@/helpers/pdf/pdfOutput";
import { LazyPerCardOffsetModal, preloadPerCardOffsetModal } from "../lazyParts";
import { NumberField } from "../common/NumberField";
import { Callout, SwitchRow } from "../common/ui";
import { ghostButton, hintClass, linkButton, neutralButton } from "../common/styles";
import { inches, isInchPaper } from "../common/format";
import { adjustedPositions } from "./panelState";
import { fineStrings as S } from "./strings";

const groupHeading = "text-[11px] font-semibold tracking-wider text-gray-600 uppercase dark:text-gray-300";

const FIELDS: Array<{ key: keyof Correction; label: string; step: number; min: number; max: number; length: boolean }> = [
    { key: "shiftXmm", label: S.across, step: 0.1, min: -10, max: 10, length: true },
    { key: "shiftYmm", label: S.down, step: 0.1, min: -10, max: 10, length: true },
    { key: "turnDeg", label: S.turn, step: 0.05, min: -2, max: 2, length: false },
    { key: "sizeXpct", label: S.sizeX, step: 0.05, min: -3, max: 3, length: false },
    { key: "sizeYpct", label: S.sizeY, step: 0.05, min: -3, max: 3, length: false },
];

export function FineTuneBody({ profile, page, projectOnly }: { profile: PrinterProfile | null; page: PageSize; projectOnly: boolean }) {
    return (
        <>
            {!projectOnly && (profile ? <ProfileValues profile={profile} page={page} /> : <p className={hintClass}>{S.noProfile}</p>)}
            <ProjectOffsets page={page} first={projectOnly} />
        </>
    );
}

function ProfileValues({ profile, page }: { profile: PrinterProfile; page: PageSize }) {
    const update = usePrinterProfilesStore((s) => s.update);
    const hintId = useId();
    const inch = isInchPaper(page);
    const set = (key: keyof Correction, v: number) => {
        void update(profile.id, (p) => withHandCorrection(p, { ...p.correction, [key]: v }));
    };
    return (
        <section aria-labelledby={`${hintId}-h`} className="flex flex-col gap-3">
            <div>
                <h4 id={`${hintId}-h`} className={groupHeading}>{S.profileHeading}</h4>
                <p id={hintId} className={`mt-0.5 ${hintClass}`}>{S.hint}</p>
            </div>
            <div className="grid grid-cols-2 gap-x-2.5 gap-y-3">
                {FIELDS.map((f) => (
                    <div key={f.key} className={f.key === "turnDeg" ? "col-span-2 max-w-[calc(50%-0.3125rem)]" : ""}>
                        <NumberField
                            label={f.label}
                            value={profile.correction[f.key]}
                            onCommit={(v) => set(f.key, v)}
                            step={f.step}
                            min={f.min}
                            max={f.max}
                            describedBy={hintId}
                            note={inch && f.length ? S.inchHint(inches(profile.correction[f.key])) : undefined}
                            increaseLabel={S.stepUp(f.label)}
                            decreaseLabel={S.stepDown(f.label)}
                        />
                    </div>
                ))}
            </div>
            {profile.editedByHand && <EditedNote profile={profile} />}
        </section>
    );
}

function EditedNote({ profile }: { profile: PrinterProfile }) {
    const update = usePrinterProfilesStore((s) => s.update);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const download = async () => {
        setBusy(true);
        setFailed(false);
        try {
            const { buildCheckSheet } = await import("@/helpers/duplex/sheets");
            const sheet = await buildCheckSheet({
                widthMm: profile.paper.widthMm,
                heightMm: profile.paper.heightMm,
                flip: profile.duplex.mode === "manual" ? "long" : profile.duplex.flip,
                correction: profile.correction,
            });
            triggerDownload(sheet.blob, sheet.fileName);
        } catch (e) {
            console.error("Check sheet failed:", e);
            if (!tellIfPartMissing(e)) setFailed(true);
        } finally {
            setBusy(false);
        }
    };
    return (
        <Callout
            tone="warn"
            role="status"
            title={S.editedTitle}
            actions={
                <>
                    <button type="button" className={`${neutralButton("sm")} w-full`} onClick={() => { void download(); }} disabled={busy}>
                        <Download className="size-3.5" aria-hidden="true" />
                        {busy ? S.downloading : S.downloadCheck}
                    </button>
                    <p className="text-[13px] text-gray-700 dark:text-gray-200">
                        {S.linedUp}{" "}
                        <button type="button" className={linkButton} onClick={() => { void update(profile.id, withHandCheck); }}>{S.markChecked}</button>
                    </p>
                    {profile.measuredCorrection && (
                        <button type="button" className={`${ghostButton()} -ml-3 self-start`} onClick={() => { void update(profile.id, withMeasuredCorrection); }}>
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                            {S.backToMeasured}
                        </button>
                    )}
                </>
            }
        >
            <p>{S.editedBody}</p>
            {failed && <p className="mt-1 font-medium">{S.checkFailed}</p>}
        </Callout>
    );
}

/** This project's back offsets; they also apply to "Backs only" exports. */
function ProjectOffsets({ page, first }: { page: PageSize; first: boolean }) {
    const own = useSettingsStore((s) => s.useCustomBackOffset);
    const setOwn = useSettingsStore((s) => s.setUseCustomBackOffset);
    const x = useSettingsStore((s) => s.cardBackPositionX);
    const y = useSettingsStore((s) => s.cardBackPositionY);
    const setX = useSettingsStore((s) => s.setCardBackPositionX);
    const setY = useSettingsStore((s) => s.setCardBackPositionY);
    const offsets = useSettingsStore((s) => s.perCardBackOffsets);
    const [slotsOpen, setSlotsOpen] = useState(false);
    const inch = isInchPaper(page);
    const adjusted = adjustedPositions(offsets);
    const headingId = useId();
    return (
        <section aria-labelledby={headingId} className={`flex flex-col gap-3 ${first ? "" : "border-t border-gray-200 pt-3.5 dark:border-gray-600"}`}>
            <h4 id={headingId} className={groupHeading}>{S.projectHeading}</h4>
            <SwitchRow checked={own} onChange={setOwn} label={S.ownPosition} hint={own ? S.ownPositionOn : S.ownPositionOff} />
            {own && (
                <div className="grid grid-cols-2 gap-x-2.5">
                    <NumberField
                        label={S.backAcross}
                        value={x}
                        onCommit={setX}
                        step={0.1}
                        min={-50}
                        max={50}
                        note={inch ? S.inchHint(inches(x)) : undefined}
                        increaseLabel={S.stepUp(S.backAcross)}
                        decreaseLabel={S.stepDown(S.backAcross)}
                    />
                    <NumberField
                        label={S.backDown}
                        value={y}
                        onCommit={setY}
                        step={0.1}
                        min={-50}
                        max={50}
                        note={inch ? S.inchHint(inches(y)) : undefined}
                        increaseLabel={S.stepUp(S.backDown)}
                        decreaseLabel={S.stepDown(S.backDown)}
                    />
                </div>
            )}
            <div>
                <button
                    type="button"
                    className={`${neutralButton("sm")} w-full`}
                    onPointerEnter={() => { void preloadPerCardOffsetModal(); }}
                    onFocus={() => { void preloadPerCardOffsetModal(); }}
                    onClick={() => setSlotsOpen(true)}
                >
                    <Wrench className="size-3.5" aria-hidden="true" />
                    {S.perSlot}
                </button>
                {adjusted > 0 && <p className={`mt-1.5 ${hintClass}`}>{S.perSlotCount(adjusted)}</p>}
            </div>
            {slotsOpen && (
                <OnDemand onMissing={() => setSlotsOpen(false)}>
                    <LazyPerCardOffsetModal isOpen onClose={() => setSlotsOpen(false)} />
                </OnDemand>
            )}
        </section>
    );
}
