import { describe, it, expect } from "vitest";
import { createDraftProfile } from "@/helpers/duplex/profile";
import { importNotice } from "./importNotice";

const p = { ...createDraftProfile({ widthMm: 210, heightMm: 297 }), name: "Office laser" };

describe("import results", () => {
    it("added and replaced, with the one-printer reminder", () => {
        expect(importNotice({ status: "added", profile: p })).toEqual({
            kind: "done", title: "Profile added: Office laser.", profileId: p.id,
            body: "Profiles fit one printer. On another printer, check it with the check sheet first.",
        });
        expect(importNotice({ status: "replaced", profile: p }).title).toBe("Profile replaced: Office laser.");
    });

    it("a name already in use asks Keep both or Replace; the same profile again is named as such", () => {
        expect(importNotice({ status: "clash", existing: p, incoming: { ...p, id: "other" } })).toMatchObject({
            kind: "clash", title: "You already have a profile called Office laser.",
        });
        expect(importNotice({ status: "clash", existing: { ...p, name: "Renamed" }, incoming: p }).title)
            .toBe("You already have this profile, called Renamed.");
    });

    it("refusals say why, and name the file", () => {
        expect(importNotice({ status: "error", error: "not-a-profile" }, "photo.json")).toEqual({
            kind: "refused", title: "Not imported: photo.json", body: "This file is not a Deckcut printer profile.",
        });
        expect(importNotice({ status: "error", error: "newer-version" }).body).toBe("This profile comes from a newer Deckcut. Update Deckcut to use it.");
        expect(importNotice({ status: "error", error: "damaged" }).body).toMatch(/damaged/);
        expect(importNotice({ status: "error", error: "damaged" }).title).toBe("Not imported");
    });
});
