export const exportStrings = {
    sub: { oneFile: "Fronts and backs, 1 file", twoFiles: "Fronts and backs, 2 files" },
    reminder: {
        long: "Print on both sides, flip on the long edge, at Actual size.",
        short: "Print on both sides, flip on the short edge, at Actual size.",
        manual: "Two files: print the fronts, put the pile back, print the backs.",
    },
    change: "Change",
    uncal: {
        title: "Printer not set up",
        body: "Backs may land a few millimetres off.",
        cta: "Set up now",
    },
    /** The device has a profile for this page, but none is chosen */
    unchosen: { title: "No printer profile chosen", body: "Backs print without correction." },
    mismatch: (profilePaper: string) => `Measured on ${profilePaper}, so backs print without correction.`,
    elsewhere: "Not on this device, so backs print without correction.",
    deleted: { title: "Profile deleted", body: "Backs print without correction until you choose another profile." },
    inSetup: { title: "Setup not finished", body: "Backs print without correction until the setup is saved.", cta: "Continue setup" },

    done: {
        two: "2 PDFs saved",
        files: (fronts: string, backs: string, n: number) => `${fronts}, ${backs}, ${n === 1 ? "1 sheet" : `${n} sheets`}`,
    },
    howto: {
        title: "How to print",
        step1: { before: "Print ", after: " at Actual size." },
        step2: {
            front: { before: "Put the pile back in the front tray ", bold: "printed side up", after: ", arrows pointing into the printer." },
            rear: { before: "Put the pile back in the rear slot ", bold: "printed side facing away from you", after: ", arrows pointing down." },
            /** n: 1, or the last sheet when the backs file is in reverse order */
            first: (n: number) => ` Sheet ${n} goes in first.`,
        },
        step3: { before: "Print ", after: "." },
        note: "Sheet numbers are printed in the margin, so you can check the order.",
        /** For printers that stack the pile in the opposite order */
        order: {
            question: (n: number, feed: "front" | "rear") => feed === "front"
                ? `Sheet ${n} on top when you put the pile back?`
                : `Sheet ${n} nearest to you when you put the pile back?`,
            explain: (n: number) => `Your printer stacks the other way round. Deckcut can write the backs starting from sheet ${n}, so you don't have to sort the pile.`,
            write: (n: number) => `Start the backs from sheet ${n}`,
            saved: (n: number, name: string) => `Saved in ${name}: the backs will start from sheet ${n}.`,
            again: "Export again",
            undo: "Undo",
            againHint: (n: number) => `This backs file still starts from sheet ${n}. Export again to get the new one.`,
        },
    },
};
