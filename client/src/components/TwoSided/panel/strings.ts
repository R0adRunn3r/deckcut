export const panelStrings = {
    title: "Two-Sided Printing",
    badge: "New",
    switchLabel: "Print backs on the other side",
    switchHint: "Fronts and backs in one PDF, lined up for your printer.",

    setup: {
        title: "Set up your printer",
        body: "Printers move the back a little. One test sheet measures it, in about 10 minutes.",
        cta: "Set up two-sided printing",
        skip: "Print without setting up",
    },

    progress: {
        title: "Setup in progress",
        count: (n: number) => `${n} of 7`,
        next: (step: number, manual: boolean): string => {
            switch (step) {
                case 0:
                case 1: return "Next: tell Deckcut how your printer prints on both sides.";
                case 2: return "Next: choose the paper you print cards on.";
                case 3: return manual
                    ? "Next: print the test sheet, then put it back in for its back. Keep two sheets of your paper at hand."
                    : "Next: print the test sheet. Keep two sheets of your paper at hand.";
                case 4: return "Next: check the size and the back of the test sheet. Keep it and a bank card at hand.";
                case 5: return "Next: read the marks on the test sheet. Keep it at hand.";
                case 6: return "Next: print the check sheet and hold it against a lamp. Keep a sheet of your paper at hand.";
                default: return "Next: name the profile and save it.";
            }
        },
        cta: "Continue setup",
        restart: "Start over",
        recalibrating: (n: number) => `Calibrating again, ${n} of 7`,
        stopRecalibrating: "Stop calibrating",
        stopRecalibratingNote: (name: string) => `${name} stays exactly as it was until you save a new calibration.`,
        continueShort: "Continue",
    },

    profile: {
        label: "Printer profile",
        list: "Profiles",
        recalibrate: "Calibrate again",
        /** Picker placeholders */
        choose: "Choose a profile",
        noneForPaper: (paper: string) => `No profile for ${paper}`,
        otherPaperGroup: "Other paper",
        paperGroup: (paper: string) => `For ${paper}`,
        chooseHint: "Choose the printer you print this project on.",
        notSet: "Not set up",
        notSetUpBody: "Backs may land a few millimetres off.",
        setUp: "Set up two-sided printing",
        newProfile: "New profile",
    },

    mismatch: {
        title: (paper: string) => `This project prints on ${paper}`,
        body: (profilePaper: string) => `Your profile was measured on ${profilePaper}, so it would move the backs by the wrong amount.`,
        /** Several profiles, all on other papers */
        bodyMany: (papers: string) => `Your profiles were measured on ${papers}, so they would move the backs by the wrong amount.`,
        cta: (paper: string) => `Set up for ${paper}`,
        skip: "Print without correction",
        /** After "Print without correction" */
        compact: (profilePaper: string) => `Measured on ${profilePaper}: backs print without correction.`,
        compactNone: (paper: string) => `No profile for ${paper}: backs print without correction.`,
    },

    /** Offered when the project has no usable profile */
    remedy: {
        use: (name: string) => `Use ${name}`,
        have: (paper: string) => `This device has a profile measured on ${paper}.`,
        others: (n: number, paper: string) => (n === 1
            ? `1 more profile for ${paper} is in the list.`
            : `${n} more profiles for ${paper} are in the list.`),
        continue: (n: number) => `Continue setup, ${n} of 7`,
        inProgress: (paper: string, n: number) => `A setup for ${paper} is in progress, ${n} of 7.`,
    },

    /** The project names a profile this device does not have */
    elsewhere: {
        title: (name: string) => `${name} is not on this device`,
        body: "This project was set up with it.",
        otherPrinter: "Profiles fit one printer. On another printer, check it with the check sheet first.",
        add: "Add to this device",
        skip: "Print without correction",
        compact: (name: string) => `${name} is not on this device: backs print without correction.`,
        added: (name: string) => `${name} is on this device now.`,
    },
    deleted: {
        title: "This project's profile was deleted",
        body: "Backs print without correction until you choose another profile.",
    },

    backs: {
        label: "Card backs",
        own: "Each card's own back",
        one: "One back for all",
        blank: "Blank",
    },
    guides: {
        label: "Cut guides on",
        fronts: "Fronts",
        backs: "Backs",
        both: "Both",
        hintFronts: "You cut along the fronts. The backs stay clean.",
        hintBacks: "You cut along the backs: they come out exact, the fronts take any small shift.",
        hintBoth: "Guides on both sides. Cut along the side that matters most.",
        where: "To change or remove them, open",
        whereLink: "Guides",
        off: "Cut guides are off, so neither side gets any. Turn them on in",
    },
    /** Shown when cards print with less than 1 mm of bleed */
    bleedAdvice: {
        off: "Bleed is off.",
        someOff: "Some cards print without bleed.",
        low: (mm: string) => `Bleed is ${mm}.`,
        someLow: (mm: string) => `Some cards have only ${mm} of bleed.`,
        why: (oneMm: string) => `With ${oneMm} or more, each picture runs a little past the cut, so a back that lands slightly off still fills its card. Set it in`,
        link: "Bleed",
    },
};

export const fineStrings = {
    title: "Fine-tune by hand",
    profileHeading: "Printer correction",
    across: "Shift across (mm)",
    down: "Shift down (mm)",
    turn: "Turn (degrees)",
    sizeX: "Size across (%)",
    sizeY: "Size down (%)",
    hint: "Positive values move the back right and down, and turn it clockwise. Changes are saved in the profile.",
    inchHint: (v: string) => `= ${v}`,
    range: (min: string, max: string) => `From ${min} to ${max}`,
    stepUp: (label: string) => `Increase ${label}`,
    stepDown: (label: string) => `Decrease ${label}`,
    editedTitle: "Changed by hand, not checked",
    editedBody: "Print a check sheet with these values and hold it against a lamp: every cross should sit in the middle of its circle.",
    downloadCheck: "Download check sheet",
    downloading: "Preparing",
    linedUp: "Lined up on the check sheet?",
    markChecked: "Mark as checked",
    backToMeasured: "Back to the measured values",
    checkFailed: "The check sheet could not be made for this paper.",
    noProfile: "No printer profile is in use, so only the offsets of this project move the backs.",

    projectHeading: "This project only",
    ownPosition: "Own position for the backs",
    ownPositionOff: "Every back sits behind its front.",
    ownPositionOn: "The backs' grid sits this far from the middle of the page, right and down as you look at the back.",
    backAcross: "Across (mm)",
    backDown: "Down (mm)",
    perSlot: "Adjust single positions",
    perSlotCount: (n: number) => (n === 1 ? "1 position adjusted" : `${n} positions adjusted`),

    /** Shown in the Card section */
    movedBefore: "The back offsets are in ",
    movedLink: "Two-Sided Printing",
    movedAfter: ", under Fine-tune by hand.",
};
