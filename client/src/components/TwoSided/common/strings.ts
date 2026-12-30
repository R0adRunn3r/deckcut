/** Strings shared by the two-sided printing panel, the export panel and the printer profiles dialog. */
export const commonStrings = {
    mode: {
        autoLong: "Automatic, long edge",
        autoShort: "Automatic, short edge",
        manualFront: "Manual, front tray",
        manualRear: "Manual, rear slot",
    },
    status: {
        checked: (date: string) => `Checked ${date}`,
        /** Saved after three check sheets, none of which fully lined up */
        checkedBest: (date: string) => (date ? `Best of three checks, ${date}` : "Best of three checks"),
        measured: "Measured, not checked",
        none: "Not set up",
        edited: "Changed by hand, not checked",
        stopped: (n: number) => `Setup stopped at step ${n}`,
    },
    /** Short forms for one-line places (pills, the export row) */
    short: {
        checked: "Checked",
        checkedBest: "Best of three",
        notChecked: "Not checked",
        notSet: "Not set up",
        edited: "Changed by hand",
    },
    customPaper: (w: string, h: string) => `${w} x ${h} mm`,
    landscape: (name: string) => `${name} landscape`,
    inches: (v: string) => `${v} in`,
};
