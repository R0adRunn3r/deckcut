/** Links to settings sections: open the section, scroll to it and move the focus there. */
import { useUserPreferencesStore } from "@/store/userPreferences";

export const PANEL_ELEMENT_ID = "settings-panel-twoSided";

/** Dispatched on window; on a phone the page then switches to its Settings tab. */
export const SHOW_SETTINGS_EVENT = "deckcut:show-settings";

function open(id: string): Promise<void> {
    const prefs = useUserPreferencesStore.getState();
    const st = prefs.preferences?.settingsPanelState;
    if (st?.collapsed?.[id]) return prefs.setSettingsPanelState({ ...st, collapsed: { ...st.collapsed, [id]: false } });
    return Promise.resolve();
}

function showSettingsColumn(): Promise<void> {
    window.dispatchEvent(new CustomEvent(SHOW_SETTINGS_EVENT));
    const prefs = useUserPreferencesStore.getState();
    if (prefs.preferences?.isSettingsPanelCollapsed) return prefs.setIsSettingsPanelCollapsed(false);
    return Promise.resolve();
}

/** Scrolls a section to the top of its column, below the column's sticky header. */
function scrollToSection(el: HTMLElement): void {
    let column: HTMLElement | null = el.parentElement;
    while (column && !/(auto|scroll)/.test(getComputedStyle(column).overflowY)) column = column.parentElement;
    const header = column ? Array.from(column.querySelectorAll<HTMLElement>(".sticky")).find((h) => !el.contains(h)) : undefined;
    el.style.scrollMarginTop = header ? `${header.offsetHeight}px` : "";
    el.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** Polls `find` for about a second, then calls `then` with the result or `otherwise`. */
function whenFound<T>(find: () => T | null, then: (found: T) => void, otherwise?: () => void, tries = 25): void {
    const found = find();
    if (found) then(found);
    else if (tries > 0) setTimeout(() => whenFound(find, then, otherwise, tries - 1), 40);
    else otherwise?.();
}

/** Focuses the element matching `focusSelector` in the section, else the section's first button. */
export function revealSettingsSection(id: string, focusSelector?: string): void {
    // Sequential: each write starts from the current preferences, so parallel writes would overwrite each other
    void showSettingsColumn().then(() => open(id)).then(() => {
        // The section must have opened before the scroll position is computed
        setTimeout(() => {
            whenFound(() => document.getElementById(`settings-panel-${id}`), (el) => {
                scrollToSection(el);
                const firstButton = () => el.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
                if (!focusSelector) firstButton();
                else whenFound(() => el.querySelector<HTMLElement>(focusSelector), (target) => target.focus({ preventScroll: true }), firstButton);
            });
        }, 60);
    });
}

export function revealTwoSidedPanel(focusId = "two-sided-profile"): void {
    void open("twoSided");
    setTimeout(() => {
        const el = document.getElementById(PANEL_ELEMENT_ID);
        if (el) scrollToSection(el);
        const target = document.getElementById(focusId) ?? document.getElementById("two-sided-switch");
        target?.focus({ preventScroll: true });
    }, 60);
}
