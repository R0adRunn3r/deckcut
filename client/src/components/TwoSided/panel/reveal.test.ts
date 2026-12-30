// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { waitFor } from "@testing-library/react";

const prefs = vi.hoisted(() => ({
    preferences: {
        isSettingsPanelCollapsed: true,
        settingsPanelState: { order: ["layout", "card"], collapsed: { card: true } as Record<string, boolean> },
    },
    setIsSettingsPanelCollapsed: vi.fn(async () => {}),
    setSettingsPanelState: vi.fn(async () => {}),
}));
vi.mock("@/store/userPreferences", () => ({ useUserPreferencesStore: { getState: () => prefs } }));

import { revealSettingsSection, SHOW_SETTINGS_EVENT } from "./reveal";

describe("revealSettingsSection", () => {
    beforeEach(() => {
        prefs.setIsSettingsPanelCollapsed.mockClear();
        prefs.setSettingsPanelState.mockClear();
        Element.prototype.scrollIntoView = vi.fn();
    });
    afterEach(() => {
        document.body.innerHTML = "";
    });

    it("brings the settings column forward, unfolds it, then opens the section", async () => {
        const shown = vi.fn();
        window.addEventListener(SHOW_SETTINGS_EVENT, shown);
        let unfolded = false;
        prefs.setIsSettingsPanelCollapsed.mockImplementationOnce(async () => { await new Promise((r) => setTimeout(r, 20)); unfolded = true; });
        let openedAfterUnfold: boolean | null = null;
        prefs.setSettingsPanelState.mockImplementationOnce(async () => { openedAfterUnfold = unfolded; });
        revealSettingsSection("card");
        window.removeEventListener(SHOW_SETTINGS_EVENT, shown);
        expect(shown).toHaveBeenCalledTimes(1);
        expect(prefs.setIsSettingsPanelCollapsed).toHaveBeenCalledWith(false);
        await waitFor(() => expect(prefs.setSettingsPanelState).toHaveBeenCalledWith(expect.objectContaining({ collapsed: { card: false } })));
        // Each preference write starts from the last one's result: the second never undoes the first
        expect(openedAfterUnfold).toBe(true);
    });

    it("scrolls to the section and focuses what the selector finds there, once it has appeared", async () => {
        document.body.innerHTML = `<div id="settings-panel-card"><button id="first">Header</button></div>`;
        revealSettingsSection("card", "[data-picture-fit] input:checked");
        // The choice appears a little later (its count is read from the database)
        setTimeout(() => {
            document.getElementById("settings-panel-card")!.insertAdjacentHTML("beforeend",
                `<div data-picture-fit><input type="radio" name="f" id="fill"><input type="radio" name="f" id="whole" checked></div>`);
        }, 150);
        await waitFor(() => expect(document.activeElement?.id).toBe("whole"), { timeout: 2000 });
        expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    });

    it("falls back to the section's first button when there is nothing to focus", async () => {
        document.body.innerHTML = `<div id="settings-panel-guides"><button id="first">Header</button></div>`;
        revealSettingsSection("guides");
        await waitFor(() => expect(document.activeElement?.id).toBe("first"), { timeout: 2000 });
    });
});
