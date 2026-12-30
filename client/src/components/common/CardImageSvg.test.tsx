import { act, fireEvent, render } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addIdentityForTests } from "@/games/descriptions";
import { inventedIdentity } from "@/games/invented/description.testutil";
import { setServerStatusForTests } from "@/store/serverStatus";
import { useSettingsStore } from "@/store/settings";
import { CardImageSvg } from "./CardImageSvg";

const PLAIN = "https://cards.scryfall.io/png/front/a/b/abc.png";
const PICTURE = "https://pictures.lantern-tide.example/cards/HB1-010.webp";
const relayed = (address: string) => `/api/relay?url=${encodeURIComponent(address)}`;

/** Pictures loaded off screen to learn their size */
let probes: { src: string; naturalWidth: number; naturalHeight: number; onload: (() => void) | null }[];
const measured = (width: number, height: number) => act(() => {
    const probe = probes.at(-1)!;
    Object.assign(probe, { naturalWidth: width, naturalHeight: height });
    probe.onload!();
});
const imageOf = (container: HTMLElement) => container.querySelector("image")!;
const boxOf = (image: Element) => ["width", "height", "transform"].map((name) => image.getAttribute(name));

let remove: () => void;
beforeAll(() => { remove = addIdentityForTests(inventedIdentity); });
afterAll(() => remove());

describe("a card's picture on a tile", () => {
    beforeEach(() => {
        probes = [];
        vi.stubGlobal("Image", class { src = ""; naturalWidth = 0; naturalHeight = 0; onload: (() => void) | null = null; constructor() { probes.push(this); } });
        setServerStatusForTests("available");
        useSettingsStore.setState({ cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, pictureFit: "fill" });
    });
    afterEach(() => {
        setServerStatusForTests("checking");
        vi.unstubAllGlobals();
    });

    it("of a source that needs no relay and turns nothing is shown from its own address, as ever, and loaded once", () => {
        const { container } = render(<CardImageSvg url={PLAIN} id="t" lazy={false} sideways />);
        const image = imageOf(container);
        expect(image.getAttribute("href")).toBe(PLAIN);
        expect(boxOf(image)).toEqual(["63", "88", null]);
        expect(image.getAttribute("clip-path")).toBe("url(#clip-t)");
        expect(image.parentElement!.tagName).toBe("svg");
        expect(probes).toEqual([]);
    });

    it("of a source behind the relay is shown through it, once it is known whether there is one", () => {
        setServerStatusForTests("checking");
        const failed = vi.fn();
        const { container } = render(<CardImageSvg url={PICTURE} id="t" lazy={false} onFailed={failed} />);
        expect(imageOf(container)).toBeNull();
        expect(failed).not.toHaveBeenCalled();
        act(() => setServerStatusForTests("available"));
        expect(imageOf(container).getAttribute("href")).toBe(relayed(PICTURE));
        expect(failed).not.toHaveBeenCalled();
    });

    it("says so, once, and asks nobody when there is none", () => {
        setServerStatusForTests("unavailable");
        const failed = vi.fn();
        const view = render(<CardImageSvg url={PICTURE} id="t" lazy={false} onFailed={() => failed()} />);
        view.rerender(<CardImageSvg url={PICTURE} id="t" lazy={false} onFailed={() => failed()} />);
        expect(imageOf(view.container)).toBeNull();
        expect(probes).toEqual([]);
        expect(failed).toHaveBeenCalledTimes(1);
    });

    it("of a card read sideways lies turned from the start, inside a clip that stays upright", () => {
        const { container } = render(<CardImageSvg url={PICTURE} id="t" lazy={false} sideways />);
        const image = imageOf(container);
        // Drawn 88 wide and 63 high, then turned clockwise: its top edge is the card's right edge
        expect(boxOf(image)).toEqual(["88", "63", "translate(63 0) rotate(90)"]);
        expect(image.getAttribute("clip-path")).toBeNull();
        expect(image.parentElement!.getAttribute("clip-path")).toBe("url(#clip-t)");
        measured(880, 630);
        expect(imageOf(container)).toBe(image);
        expect(boxOf(image)).toEqual(["88", "63", "translate(63 0) rotate(90)"]);
    });

    it("goes by the file once it is there: one saved upright is not turned, one saved lying down is", () => {
        const upright = render(<CardImageSvg url={PICTURE} id="a" lazy={false} sideways />);
        measured(630, 880);
        expect(boxOf(imageOf(upright.container))).toEqual(["63", "88", null]);
        const lying = render(<CardImageSvg url={PICTURE} id="b" lazy={false} />);
        expect(boxOf(imageOf(lying.container))).toEqual(["63", "88", null]);
        measured(880, 630);
        expect(boxOf(imageOf(lying.container))).toEqual(["88", "63", "translate(63 0) rotate(90)"]);
    });

    it("shown and measured at the same moment, it is turned all the same", () => {
        const { container } = render(<CardImageSvg url={PICTURE} id="t" lazy={false} sideways />);
        act(() => {
            fireEvent.load(imageOf(container));
            Object.assign(probes[0], { naturalWidth: 880, naturalHeight: 630 }).onload!();
        });
        expect(boxOf(imageOf(container))).toEqual(["88", "63", "translate(63 0) rotate(90)"]);
    });

    it("on a landscape card, an upright one is turned the other way", () => {
        useSettingsStore.setState({ cardWidthMm: 88, cardHeightMm: 63 });
        const { container } = render(<CardImageSvg url={PICTURE} id="t" lazy={false} sideways={false} />);
        expect(boxOf(imageOf(container))).toEqual(["63", "88", "translate(0 63) rotate(-90)"]);
    });

    it("is of the card's shape once turned: not taken for a picture of another shape", () => {
        useSettingsStore.setState({ pictureFit: "whole" });
        const { container } = render(<CardImageSvg url={PICTURE} id="t" lazy={false} sideways />);
        measured(880, 630);
        expect(imageOf(container).getAttribute("preserveAspectRatio")).toBe("xMidYMid slice");
        const plain = render(<CardImageSvg url={PLAIN} id="p" lazy={false} />);
        measured(880, 630);
        expect(imageOf(plain.container).getAttribute("preserveAspectRatio")).toBe("xMidYMid meet");
    });
});
