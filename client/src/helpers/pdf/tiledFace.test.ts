import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { FS_COMPOSE, TILE_PX, BLEED_WORKING_DPI, tiledAdjustmentShader } from "./tiledFace";
import { FS_CARD_CANVAS } from "../cardCanvasWorker";

describe("tiled rendering shaders", () => {
    it("routes every read of the adjustment shader's input through the tile window", () => {
        const tiled = tiledAdjustmentShader(FS_CARD_CANVAS);
        expect(tiled).not.toMatch(/texture\(u_baseTexture,(?!\s*vec2\(\(px)/);
        expect(tiled.match(/sampleBase\(/g)!.length).toBe((FS_CARD_CANVAS.match(/texture\(u_baseTexture,/g) ?? []).length + 1);
        expect(tiled).toContain("uniform vec4 u_tileMap;");
        expect(tiled.startsWith("#version 300 es")).toBe(true);
    });
    it("refuses a shader it does not know how to window", () => {
        expect(() => tiledAdjustmentShader("void main() {}")).toThrow();
    });
    it("composes from full-resolution source pixels and the working-resolution fill", () => {
        expect(FS_COMPOSE).toContain("uniform sampler2D u_src;");
        expect(FS_COMPOSE).toContain("uniform sampler2D u_fill;");
        // The same darkening functions as the whole-card shaders
        expect(FS_COMPOSE).toContain("applyEdgeContrast");
        expect(TILE_PX).toBeLessThanOrEqual(4096);
        expect(BLEED_WORKING_DPI).toBe(1200);
    });
});

describe("crops that reach WebGL", () => {
    // Firefox uploads an ImageBitmap made with a crop rectangle to a texture as
    // the whole image: every tile of a high-resolution export showed the whole
    // card and trims did nothing. Crops go through cropBitmap (a canvas copy).
    it("never come from createImageBitmap(image, sx, sy, sw, sh)", () => {
        // The client's sources, wherever vitest was started
        const root = [join(process.cwd(), "src"), join(process.cwd(), "client", "src")].find((p) => existsSync(join(p, "helpers", "pdf")))!;
        const offenders: string[] = [];
        const walk = (dir: string) => {
            for (const name of readdirSync(dir)) {
                const path = join(dir, name);
                if (statSync(path).isDirectory()) {
                    if (name !== "dev" && name !== "node_modules") walk(path);
                } else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) {
                    const text = readFileSync(path, "utf8");
                    for (const m of text.matchAll(/createImageBitmap\(([^()]|\([^()]*\))*\)/g)) {
                        // Four numbers after the source: a crop rectangle
                        const args = m[0].slice("createImageBitmap(".length, -1).split(",").map((a) => a.trim());
                        if (args.length >= 5 && !args[1].startsWith("{")) offenders.push(`${path}: ${m[0]}`);
                    }
                }
            }
        };
        walk(root);
        expect(offenders).toEqual([]);
    });
});
