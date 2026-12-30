import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@/db";
import { usePrinterProfilesStore } from "./printerProfiles";
import { useSettingsStore, migrateLegacySettings, migrateTwoSidedSettings } from "./settings";
import { recalibrationDraft, serializeProfile, withReadings } from "@/helpers/duplex/profile";
import type { SiteReadings } from "@/helpers/duplex/types";

const READ: SiteReadings = { A: [1.5, -1.0], B: [2.0, -0.5], C: [1.0, -1.5] };

async function reset() {
    await db.printerProfiles.clear();
    usePrinterProfilesStore.setState({ profiles: [], loaded: false });
    useSettingsStore.setState({ twoSidedProfileId: null, twoSidedProfileCopy: null });
}

describe("printer profiles store", () => {
    beforeEach(reset);

    it("keeps a setup in progress across a reload, then saves it as the default for its paper", async () => {
        const store = usePrinterProfilesStore.getState();
        const draft = await store.createDraft({ widthMm: 210, heightMm: 297, step: 1 });
        await store.setStep(draft.id, 5, { lastSite: "B" });
        await store.update(draft.id, (p) => withReadings(p, READ));
        // Reload: a fresh store reads the table
        usePrinterProfilesStore.setState({ profiles: [], loaded: false });
        await usePrinterProfilesStore.getState().ensureLoaded();
        const back = usePrinterProfilesStore.getState().get(draft.id)!;
        expect(back.status).toBe("incomplete");
        expect(back.setup).toEqual({ step: 5, answers: { lastSite: "B" }, result: "measured" });
        const saved = await usePrinterProfilesStore.getState().finishDraft(draft.id, "Office laser", { defaultForPaper: true });
        expect(saved).toMatchObject({ name: "Office laser", status: "measured", defaultFor: ["A4"] });
        expect(saved!.setup).toBeUndefined();
        expect((await db.printerProfiles.get(draft.id))!.defaultFor).toEqual(["A4"]);
    });

    it("one default per paper; rename; delete", async () => {
        const store = usePrinterProfilesStore.getState();
        const a = await store.createDraft({ widthMm: 210, heightMm: 297 });
        const b = await store.createDraft({ widthMm: 210, heightMm: 297 });
        await store.setDefaultFor(a.id, "A4");
        await store.setDefaultFor(b.id, "A4");
        expect(usePrinterProfilesStore.getState().get(a.id)!.defaultFor).toEqual([]);
        expect(usePrinterProfilesStore.getState().get(b.id)!.defaultFor).toEqual(["A4"]);
        await store.rename(a.id, "  Inkjet  ");
        expect(usePrinterProfilesStore.getState().get(a.id)!.name).toBe("Inkjet");
        await store.remove(a.id);
        expect(usePrinterProfilesStore.getState().profiles.map((p) => p.id)).toEqual([b.id]);
        expect(await db.printerProfiles.get(a.id)).toBeUndefined();
    });

    it("calibrate again: the new measurement takes the old profile's place and id", async () => {
        const store = usePrinterProfilesStore.getState();
        const first = await store.createDraft({ widthMm: 215.9, heightMm: 279.4 });
        const old = (await store.finishDraft(first.id, "Laser"))!;
        await store.setDefaultFor(old.id, "Letter");
        const draft = await store.save(recalibrationDraft(usePrinterProfilesStore.getState().get(old.id)!));
        await store.update(draft.id, (p) => withReadings(p, READ));
        const done = (await store.finishDraft(draft.id, "Laser"))!;
        expect(done.id).toBe(old.id);
        expect(done.status).toBe("measured");
        expect(done.defaultFor).toEqual(["Letter"]);
        expect(usePrinterProfilesStore.getState().profiles).toHaveLength(1);
    });

    it("imports a profile file: added, name clash (keep both or replace), and refusals", async () => {
        const store = usePrinterProfilesStore.getState();
        const mine = (await store.finishDraft((await store.createDraft({ widthMm: 210, heightMm: 297 })).id, "Brother"))!;
        await store.setDefaultFor(mine.id, "A4");
        const theirs = { ...mine, id: "their-id", name: "Brother", defaultFor: ["A4"], correction: { ...mine.correction, shiftXmm: 2 } };
        const text = serializeProfile(theirs);

        const clash = await store.importText(text);
        expect(clash.status).toBe("clash");

        const both = await store.importText(text, "keep-both");
        expect(both.status).toBe("added");
        if (both.status !== "added") throw new Error();
        expect(both.profile.name).toBe("Brother (2)");
        expect(both.profile.id).toBe("their-id");
        // The default for A4 stays with the profile that had it
        expect(both.profile.defaultFor).toEqual([]);

        const replaced = await store.importText(serializeProfile({ ...theirs, id: "third" }), "replace");
        expect(replaced.status).toBe("replaced");
        if (replaced.status !== "replaced") throw new Error();
        expect(replaced.profile.id).toBe(mine.id);
        expect(replaced.profile.correction.shiftXmm).toBe(2);
        expect(replaced.profile.defaultFor).toEqual(["A4"]);

        expect(await store.importText("{}")).toEqual({ status: "error", error: "not-a-profile" });
        expect(await store.importText(text.replace('"version": 1', '"version": 3'))).toEqual({ status: "error", error: "newer-version" });
        const file = new Blob([serializeProfile({ ...theirs, id: "fresh", name: "Canon" })], { type: "application/json" });
        expect((await store.importFile(file)).status).toBe("added");
    });

    it("saves a profile as a file", async () => {
        const store = usePrinterProfilesStore.getState();
        const p = (await store.finishDraft((await store.createDraft({ widthMm: 210, heightMm: 297 })).id, "Office, plain A4"))!;
        const file = store.profileFile(p.id)!;
        expect(file.fileName).toBe("Office, plain A4.deckcut-printer.json");
        expect(JSON.parse(file.text)).toMatchObject({ format: "deckcut-printer-profile", version: 1, name: "Office, plain A4" });
        const create = vi.fn(() => "blob:x");
        URL.createObjectURL = create;
        URL.revokeObjectURL = vi.fn();
        expect(store.exportToFile(p.id)).toEqual({ fileName: file.fileName });
        expect(create).toHaveBeenCalled();
    });
});

describe("two-sided project settings", () => {
    beforeEach(reset);

    it("old projects with the duplex export mode turn the switch on", () => {
        expect(migrateLegacySettings({ exportMode: "duplex", columns: 3 })).toMatchObject({ exportMode: "fronts", twoSidedPrinting: true, columns: 3 });
        expect(migrateLegacySettings({ exportMode: "backs" })).toMatchObject({ exportMode: "backs" });
        expect(migrateTwoSidedSettings({ exportMode: "fronts" })).toEqual({ exportMode: "fronts" });
        useSettingsStore.getState().setAllSettings({ exportMode: "duplex" });
        expect(useSettingsStore.getState()).toMatchObject({ exportMode: "fronts", twoSidedPrinting: true });
    });

    it("the project carries a copy of its profile, kept in step with the device's profile", async () => {
        const store = usePrinterProfilesStore.getState();
        const p = (await store.finishDraft((await store.createDraft({ widthMm: 210, heightMm: 297 })).id, "Laser"))!;
        useSettingsStore.getState().setTwoSidedProfileId(p.id);
        expect(useSettingsStore.getState().twoSidedProfileCopy?.name).toBe("Laser");
        // The copy is told from the profile by when each was changed, to the millisecond
        await new Promise((resolve) => setTimeout(resolve, 5));
        await store.rename(p.id, "Laser, card 300 g");
        expect(useSettingsStore.getState().twoSidedProfileCopy?.name).toBe("Laser, card 300 g");
        // Deleted on this device: the project keeps its copy
        await store.remove(p.id);
        expect(useSettingsStore.getState().twoSidedProfileCopy?.id).toBe(p.id);
        useSettingsStore.getState().setTwoSidedProfileId(null);
        expect(useSettingsStore.getState().twoSidedProfileCopy).toBeNull();
    });

    it("back options have setters", () => {
        const s = useSettingsStore.getState();
        s.setTwoSidedPrinting(true);
        s.setTwoSidedBacks("same");
        s.setTwoSidedBackGuides("show");
        expect(useSettingsStore.getState()).toMatchObject({ twoSidedPrinting: true, twoSidedBacks: "same", twoSidedBackGuides: "show" });
        s.setTwoSidedPrinting(false);
    });
});
