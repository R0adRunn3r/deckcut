import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { games } from "./registry";

describe("the page's text for visitors without JavaScript and for crawlers", () => {
    const html = fs.readFileSync(path.resolve(__dirname, "../../index.html"), "utf-8");
    const about = html.slice(html.indexOf('<main class="about">'), html.indexOf("</main>"));

    it("names every game whose cards can be searched", () => {
        expect(about).not.toBe("");
        for (const game of games().filter(({ kind }) => kind === "catalogue")) expect(about, game.name).toContain(game.name);
    });

    it("is inside the element the app replaces when it starts", () => {
        expect(html.indexOf('<div id="root">')).toBeLessThan(html.indexOf('<main class="about">'));
        expect(html).toMatch(/<\/main>\s*<\/div>\s*<script type="module" src="\/src\/main\.tsx">/);
    });
});
