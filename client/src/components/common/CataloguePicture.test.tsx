import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gameModule, games } from "@/games/registry";
import type { Printing } from "@/games/types";
import { addIdentityForTests } from "@/games/descriptions";
import { inventedModule } from "@/games/invented/smallCatalogue.testutil";
import { setServerStatusForTests } from "@/store/serverStatus";
import { CataloguePicture } from "./CataloguePicture";

type PictureProps = { url: string; fallbackUrl?: string; sideways?: boolean; onLoaded?: () => void; onFailed?: () => void };
let shown: PictureProps;
vi.mock("./CardImageSvg", () => ({
    CardImageSvg: (props: PictureProps) => {
        shown = props;
        return <img src={props.url} alt="" />;
    },
}));

const withSmall = games().find((game) => game.sources[0]?.tileWidthPx)!;
const withoutSmall = games().find((game) => game.sources[0] && !game.sources[0].tileWidthPx)!;
const printOf = (game: typeof withSmall, id: string): Printing => ({
    ref: { game: game.id, source: game.sources[0].id, id }, name: "Some Card", set: "abc", number: id, lang: "en",
    pictures: [{ full: `https://example.org/${id}/full`, thumb: `https://example.org/${id}/small` }], attributes: {},
});

/** Pictures asked for off screen, to be put in place once they are there */
let asked: { src: string; onload: (() => void) | null }[];

describe("a printing's picture on a tile", () => {
    beforeEach(() => {
        asked = [];
        vi.stubGlobal("Image", class { src = ""; onload: (() => void) | null = null; constructor() { asked.push(this); } });
        vi.stubGlobal("devicePixelRatio", 1);
        // As wide as the small pictures of the game tried: enough on a plain screen, stretched on a dense one
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(withSmall.sources[0].tileWidthPx!);
    });
    afterEach(() => vi.unstubAllGlobals());

    it("is the small one for a source that has small ones for tiles, and the full one is not asked for", () => {
        render(<CataloguePicture module={gameModule(withSmall.id)} print={printOf(withSmall, "1")} face={0} id="t" />);
        expect(shown).toMatchObject({ url: "https://example.org/1/small", fallbackUrl: "https://example.org/1/full" });
        act(() => shown.onLoaded!());
        expect(asked).toEqual([]);
        expect(shown.url).toBe("https://example.org/1/small");
    });

    it("is the full one, as ever, for a source that has none", () => {
        render(<CataloguePicture module={gameModule(withoutSmall.id)} print={printOf(withoutSmall, "1")} face={0} id="t" />);
        expect(shown).toMatchObject({ url: "https://example.org/1/full", fallbackUrl: undefined });
    });

    it("where the small one would be stretched, the full one takes its place once it is there, not before", () => {
        vi.stubGlobal("devicePixelRatio", 2);
        render(<CataloguePicture module={gameModule(withSmall.id)} print={printOf(withSmall, "1")} face={0} id="t" />);
        expect(asked).toEqual([]);
        act(() => shown.onLoaded!());
        expect(asked.map((picture) => picture.src)).toEqual(["https://example.org/1/full"]);
        expect(shown.url).toBe("https://example.org/1/small");
        act(() => asked[0].onload!());
        expect(shown.url).toBe("https://example.org/1/full");
    });

    it("says which printing is on its way while it is, and nothing over the picture once it is there", () => {
        render(<CataloguePicture module={gameModule(withSmall.id)} print={printOf(withSmall, "25")} face={0} id="t" />);
        expect(screen.getByTestId("tile-waiting")).toHaveTextContent("Some CardABC · 25");
        act(() => shown.onLoaded!());
        expect(screen.queryByTestId("tile-waiting")).toBeNull();
    });

    it("says so when the picture cannot be had", () => {
        render(<CataloguePicture module={gameModule(withSmall.id)} print={printOf(withSmall, "25")} face={0} id="t" />);
        act(() => shown.onFailed!());
        expect(screen.getByTestId("tile-waiting")).toHaveTextContent("Picture not available");
    });

    it("says so, and does not wait, when the source has none", () => {
        const [source] = withSmall.sources;
        const module = { ...withSmall, sources: [{ ...source, pictureUrl: () => null }] };
        const { container } = render(<CataloguePicture module={module} print={printOf(withSmall, "25")} face={0} id="t" />);
        expect(screen.getByTestId("tile-waiting")).toHaveTextContent("Picture not available");
        expect(container.querySelector(".animate-spin")).toBeNull();
    });

    it("nothing known of one printing's picture is taken for another's in the same place", () => {
        const view = render(<CataloguePicture module={gameModule(withSmall.id)} print={printOf(withSmall, "1")} face={0} id="t" />);
        act(() => shown.onLoaded!());
        view.rerender(<CataloguePicture module={gameModule(withSmall.id)} print={printOf(withSmall, "2")} face={0} id="t" />);
        expect(shown.url).toBe("https://example.org/2/small");
        expect(screen.getByTestId("tile-waiting")).toHaveTextContent("ABC · 2");
    });

    describe("of a source behind the relay, with other addresses and landscape files", () => {
        const PICTURE = "https://pictures.lantern-tide.example/cards/HB1-020.webp";
        const print: Printing = {
            ref: { game: inventedModule.id, source: inventedModule.sources[0].id, id: "HB1-020" }, name: "Keeper", set: "HB1", number: "020", lang: "en",
            pictures: [{ full: PICTURE }, { full: PICTURE.replace(".webp", "_back.webp") }], landscape: [true, false], attributes: {},
        };
        let remove: () => void;
        beforeEach(() => {
            remove = addIdentityForTests(inventedModule);
            setServerStatusForTests("available");
        });
        afterEach(() => {
            remove();
            setServerStatusForTests("checking");
        });

        it("is told by its own address, with the first of the others behind it, and each face as it is read", () => {
            render(<CataloguePicture module={inventedModule} print={print} face={0} id="t" />);
            expect(shown).toMatchObject({ url: PICTURE, fallbackUrl: "https://mirror.lantern-tide.example/HB1-020.webp", sideways: true });
            render(<CataloguePicture module={inventedModule} print={print} face={1} id="t" />);
            expect(shown).toMatchObject({ url: PICTURE.replace(".webp", "_back.webp"), sideways: false });
            render(<CataloguePicture module={inventedModule} print={print} face={0} id="t" preparedUrl="blob:mine" />);
            expect(shown).toMatchObject({ url: "blob:mine", fallbackUrl: undefined, sideways: undefined });
        });

        it("the full picture that takes a small one's place is loaded through the relay", () => {
            vi.stubGlobal("devicePixelRatio", 2);
            const [source] = inventedModule.sources;
            const module = { ...inventedModule, sources: [{ ...source, tileWidthPx: 200, pictureUrl: (_: Printing, size: "thumb" | "full") => (size === "full" ? PICTURE : PICTURE.replace("HB1-020", "HB1-021")) }] };
            render(<CataloguePicture module={module} print={print} face={0} id="t" />);
            expect(shown).toMatchObject({ url: PICTURE.replace("HB1-020", "HB1-021"), fallbackUrl: PICTURE });
            act(() => shown.onLoaded!());
            expect(asked.map((picture) => picture.src)).toEqual([`/api/relay?url=${encodeURIComponent(PICTURE)}`]);
            act(() => asked[0].onload!());
            expect(shown).toMatchObject({ url: PICTURE, fallbackUrl: "https://mirror.lantern-tide.example/HB1-020.webp" });
        });
    });

    it("the card's own prepared picture is shown as it is", () => {
        render(<CataloguePicture module={gameModule(withSmall.id)} print={printOf(withSmall, "1")} face={0} id="t" preparedUrl="blob:mine" />);
        expect(shown).toMatchObject({ url: "blob:mine", fallbackUrl: undefined });
    });
});
