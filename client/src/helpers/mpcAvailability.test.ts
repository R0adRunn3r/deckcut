import { describe, it, expect } from "vitest";
import { hasMpcCards, isMpcCard, showMpcOptions } from "./mpcAvailability";
import { ImageSource } from "../../../shared/types";

describe("MPC option visibility", () => {
    it("recognises cards whose image comes from MPC Autofill", () => {
        expect(isMpcCard({ source: ImageSource.MPC })).toBe(true);
        expect(isMpcCard({ source: ImageSource.Scryfall })).toBe(false);
        expect(isMpcCard({})).toBe(false);
        expect(hasMpcCards([{ source: ImageSource.Scryfall }, { source: ImageSource.MPC }])).toBe(true);
        expect(hasMpcCards([{ source: ImageSource.UploadLibrary }])).toBe(false);
        expect(hasMpcCards([])).toBe(false);
    });

    it("shows MPC options with a server, or without one when the project has MPC cards", () => {
        expect(showMpcOptions(true, false)).toBe(true);
        expect(showMpcOptions(true, true)).toBe(true);
        expect(showMpcOptions(false, true)).toBe(true);
        expect(showMpcOptions(false, false)).toBe(false);
    });
});
