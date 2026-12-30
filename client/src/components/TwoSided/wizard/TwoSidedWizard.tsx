/**
 * The guided setup of two-sided printing, shown while the twoSidedWizard store has a request.
 * Closing keeps the draft (a profile with status "incomplete"), which can be resumed later.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { createDraftProfile, paperKey, profileMatchesPage, profilePage, recalibrationDraft } from "@/helpers/duplex/profile";
import type { PrinterProfile } from "@/helpers/duplex/types";
import { usePrinterProfilesStore } from "@/store/printerProfiles";
import { useSettingsStore } from "@/store/settings";
import { useTwoSidedWizardStore, type TwoSidedWizardRequest } from "@/store/twoSidedWizard";
import { answersOf, back, patch, readCount, readingsCheck, resumeView, stepOf, usesPins } from "./flow";
import { isInchPaper, modeLabel, paperName } from "./format";
import { S } from "./strings";
import { CheckStep } from "./steps/CheckStep";
import { PaperStep } from "./steps/PaperStep";
import { PrinterStep } from "./steps/PrinterStep";
import { PrintStep } from "./steps/PrintStep";
import { ReadStep } from "./steps/ReadStep";
import { ResultStep } from "./steps/ResultStep";
import { SaveStep } from "./steps/SaveStep";
import { VerifyStep } from "./steps/VerifyStep";
import { WelcomeStep } from "./steps/WelcomeStep";
import { useDraft } from "./useDraft";
import { useCoarsePointer } from "./useCoarsePointer";
import { useProjectPage } from "./useProjectPage";
import { WizardContext, type WizardApi } from "./wizardContext";
import { WizardFrame } from "./WizardFrame";

/** React key: a different request remounts the setup. */
function sessionKey(r: TwoSidedWizardRequest): string {
    return r.kind === "new" ? "new" : `${r.kind}:${r.profileId}`;
}

export function TwoSidedWizard() {
    const request = useTwoSidedWizardStore((s) => s.request);
    const close = useTwoSidedWizardStore((s) => s.close);
    if (!request) return null;
    return <Session key={sessionKey(request)} request={request} onClose={close} />;
}

/** The line under each step in the rail. */
function railDescs(p: PrinterProfile, step: number): Array<string | null> {
    const a = answersOf(p);
    const page = profilePage(p);
    const fineCount = usesPins(p) ? a.pinTries.length : p.measurement.fine.length;
    const result = p.setup?.result;
    let verify: string;
    if (step > 6) verify = result === "checked-best" ? S.railVerifyBest : S.railVerifyDone;
    else if (step === 6 && a.sub === "stuck") verify = S.railVerifyTry(fineCount);
    else if (fineCount > 0 || (step === 6 && (a.sub === "fine" || a.sub === "pin"))) verify = S.railVerifyTry(fineCount + 1);
    else verify = usesPins(p) ? S.railVerifyPin : S.railVerify;
    const complete = readingsCheck(p).complete;
    return [
        step === 1 ? null : modeLabel(p.duplex, p.duplex.mode !== "manual" || a.feedChosen),
        step === 2 ? null : (p.paper.reading === "pin" ? S.railPaperPin : S.railPaperLight)(paperName(page)),
        step === 3 && a.sub === "reinsert" ? S.railPrintBack : a.preShift ? S.railPrintShifted : S.railPrint,
        S.railCheck,
        complete ? S.railReadDone : S.railRead(readCount(p.measurement.readings)),
        verify,
        null,
    ];
}

type Loaded = { draft: PrinterProfile | null; welcome: boolean; persist: boolean };

function Session({ request, onClose }: { request: TwoSidedWizardRequest; onClose: () => void }) {
    const [loaded, setLoaded] = useState<Loaded | null>(null);

    useEffect(() => {
        let alive = true;
        (async () => {
            const store = usePrinterProfilesStore.getState();
            await store.ensureLoaded();
            if (!alive) return;
            const st = usePrinterProfilesStore.getState();
            const fresh: Loaded = { draft: null, welcome: true, persist: false };
            if (request.kind === "new") {
                setLoaded(fresh);
                return;
            }
            const p = st.get(request.profileId);
            if (!p) {
                setLoaded(fresh);
                return;
            }
            if (p.status === "incomplete") {
                setLoaded({ draft: resumeView(p), welcome: false, persist: false });
                return;
            }
            // Reuse a recalibration already started for this profile
            const started = st.profiles.find((q) => q.status === "incomplete" && q.setup?.replaces === p.id);
            if (started) {
                setLoaded({ draft: resumeView(started), welcome: false, persist: false });
                return;
            }
            const d = recalibrationDraft(p);
            setLoaded({ draft: patch(d, { feedChosen: p.duplex.mode === "manual" }), welcome: false, persist: true });
        })();
        return () => {
            alive = false;
        };
    }, [request]);

    if (!loaded) return null;
    return <Wizard initial={loaded} onClose={onClose} />;
}

function Wizard({ initial, onClose }: { initial: Loaded; onClose: () => void }) {
    const { draft, change, replace, flush } = useDraft(initial.draft);
    const [welcome, setWelcome] = useState(initial.welcome || !initial.draft);
    const projectPage = useProjectPage();
    const setTwoSided = useSettingsStore((s) => s.setTwoSidedPrinting);
    const setProfileId = useSettingsStore((s) => s.setTwoSidedProfileId);
    const touch = useCoarsePointer();

    // Store a new recalibration draft at once, so that the panel shows it as in progress
    useEffect(() => {
        if (initial.persist && initial.draft) replace(initial.draft);
    }, [initial, replace]);

    const close = useCallback(() => {
        void flush();
        onClose();
    }, [flush, onClose]);

    const start = useCallback(() => {
        if (!draft) {
            replace(createDraftProfile({ widthMm: projectPage.widthMm, heightMm: projectPage.heightMm, step: 1 }));
        }
        setWelcome(false);
    }, [draft, replace, projectPage]);

    const finish = useCallback(async (name: string, useDefault: boolean) => {
        if (!draft) return false;
        try {
            await flush();
            const store = usePrinterProfilesStore.getState();
            const saved = await store.finishDraft(draft.id, name, { defaultForPaper: useDefault });
            if (!saved) return false;
            if (!useDefault && saved.defaultFor.includes(paperKey(saved.paper.widthMm, saved.paper.heightMm))) {
                await store.setDefaultFor(saved.id, null);
            }
            setTwoSided(true);
            if (profileMatchesPage(saved, projectPage)) setProfileId(saved.id);
            onClose();
            return true;
        } catch (err) {
            console.error("Two-sided setup: could not save the profile", err);
            return false;
        }
    }, [draft, flush, setTwoSided, setProfileId, projectPage, onClose]);

    const goBack = useCallback(() => {
        if (!draft) return;
        const target = back(draft);
        if (target === "welcome") setWelcome(true);
        else if (target) replace(target);
    }, [draft, replace]);

    const page = draft ? profilePage(draft) : projectPage;
    const api: WizardApi | null = useMemo(() => (draft ? {
        draft,
        answers: answersOf(draft),
        change,
        projectPage,
        page,
        inch: isInchPaper(page),
        touch,
        recal: !!draft.setup?.replaces,
        toWelcome: () => setWelcome(true),
        goBack,
        close,
        finish,
    } : null), [draft, change, projectPage, page, touch, goBack, close, finish]);

    const step = draft ? stepOf(draft) : 1;
    const sub = draft ? answersOf(draft).sub : "main";
    const intro = welcome || !draft;
    const viewKey = intro ? "welcome" : `${step}-${sub}`;
    const descs = useMemo(() => (draft ? railDescs(draft, step) : []), [draft, step]);

    let body;
    if (intro) body = <WelcomeStep onStart={start} onClose={close} />;
    else if (step === 1) body = <PrinterStep />;
    else if (step === 2) body = <PaperStep />;
    else if (step === 3) body = <PrintStep />;
    else if (step === 4) body = <CheckStep />;
    else if (step === 5) body = sub === "result" ? <ResultStep /> : <ReadStep />;
    else if (step === 6) body = <VerifyStep />;
    else body = <SaveStep />;

    return (
        <WizardFrame intro={intro} step={step} descs={descs} viewKey={viewKey} askOnEscape={!!draft} onClose={close}>
            <WizardContext.Provider value={api}>{body}</WizardContext.Provider>
        </WizardFrame>
    );
}
