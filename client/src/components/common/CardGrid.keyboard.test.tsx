import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CardGrid } from "./CardGrid";

const onPick = vi.fn();
const onControl = vi.fn();

/** Seven tiles, three in a row (the layout jsdom does not do is given by offsetTop) */
function Tiles({ names = ["a", "b", "c", "d", "e", "f", "g"], chosen }: { names?: string[]; chosen?: string }) {
    return (
        <CardGrid>
            {names.map((name) => (
                <div key={name} data-tile="" role="button" tabIndex={-1} aria-pressed={name === chosen} aria-label={name} onClick={() => onPick(name)}>
                    <button data-tile-control="" tabIndex={-1} onClick={(e) => { e.stopPropagation(); onControl(name); }}>{`flip ${name}`}</button>
                </div>
            ))}
        </CardGrid>
    );
}
const tile = (name: string) => screen.getByRole("button", { name, exact: true } as never);
const stops = () => Array.from(document.querySelectorAll<HTMLElement>("[tabindex='0']")).map((element) => element.getAttribute("aria-label") ?? element.textContent);
const press = (key: string, more = {}) => fireEvent.keyDown(document.activeElement!, { key, ...more });
const at = () => document.activeElement?.getAttribute("aria-label");

describe("a grid of tiles and the keyboard", () => {
    beforeEach(() => {
        onPick.mockReset();
        onControl.mockReset();
        vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
            return Math.floor("abcdefg".indexOf(this.getAttribute("aria-label") ?? "a") / 3) * 100;
        });
    });

    it("is one stop of the Tab key, with the controls of that tile: the chosen tile, else the first", () => {
        const view = render(<Tiles chosen="c" />);
        expect(stops()).toEqual(["c", "flip c"]);
        view.unmount();
        render(<Tiles />);
        expect(stops()).toEqual(["a", "flip a"]);
    });

    it("is walked with the arrows, Home and End, and the Tab key comes back to where it was left", () => {
        render(<Tiles />);
        tile("a").focus();
        const walk: [string, string][] = [
            ["ArrowRight", "b"], ["ArrowDown", "e"], ["ArrowLeft", "d"], ["ArrowDown", "g"], ["ArrowDown", "g"], ["ArrowRight", "g"],
            ["Home", "a"], ["ArrowUp", "a"], ["ArrowLeft", "a"], ["End", "g"], ["ArrowUp", "d"], ["ArrowRight", "e"], ["ArrowRight", "f"],
            // Under the last tile of the second row there is none: the last one of the grid
            ["ArrowDown", "g"],
        ];
        for (const [key, to] of walk) {
            press(key);
            expect([key, at()]).toEqual([key, to]);
        }
        expect(stops()).toEqual(["g", "flip g"]);
    });

    it("Enter and Space choose the tile; keys pressed in a control of it are the control's", () => {
        render(<Tiles />);
        tile("b").focus();
        press("Enter");
        press(" ");
        expect(onPick.mock.calls).toEqual([["b"], ["b"]]);
        screen.getByText("flip b").focus();
        press("ArrowRight");
        press("Enter");
        expect(document.activeElement).toBe(screen.getByText("flip b"));
        expect(onPick).toHaveBeenCalledTimes(2);
    });

    it("leaves key combinations alone (Ctrl with an arrow goes to the next card)", () => {
        render(<Tiles />);
        tile("b").focus();
        expect(press("ArrowRight", { ctrlKey: true })).toBe(true);
        expect(at()).toBe("b");
    });

    it("keeps a stop when the tile that was one is filtered away", () => {
        const view = render(<><Tiles /><button>Elsewhere</button></>);
        tile("b").focus();
        screen.getByText("Elsewhere").focus();
        view.rerender(<><Tiles names={["d", "e"]} /><button>Elsewhere</button></>);
        expect(stops()).toEqual(["d", "flip d"]);
        // The keyboard was not on it any more: it stays where it is
        expect(document.activeElement).toBe(screen.getByText("Elsewhere"));
    });

    it("when the tile the keyboard is on goes away, the chosen one takes it, else the one in its place, else the last", () => {
        for (const [names, chosen, from, to] of [
            [["d", "e", "f"], "f", "b", "f"],
            [["d", "e", "f"], undefined, "b", "e"],
            [["d", "e"], undefined, "g", "e"],
        ] as const) {
            const view = render(<Tiles />);
            tile(from).focus();
            view.rerender(<Tiles names={[...names]} chosen={chosen} />);
            expect(at()).toBe(to);
            view.unmount();
        }
    });
});
