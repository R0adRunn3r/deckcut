import { describe, expect, it } from "vitest";
import { cachedProgram, cachedProgramCount, programCacheStats } from "./programCache";

/** A WebGL2 context reduced to compiling, linking, uniforms and loss. */
function fakeGl() {
    const K = {
        VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4, ACTIVE_UNIFORMS: 5,
        FLOAT: 0x1406, FLOAT_VEC2: 0x8b50, FLOAT_VEC3: 0x8b51, FLOAT_VEC4: 0x8b52, INT: 0x1404, INT_VEC2: 0x8b53, INT_VEC3: 0x8b54, INT_VEC4: 0x8b55,
        BOOL: 0x8b56, BOOL_VEC2: 0x8b57, BOOL_VEC3: 0x8b58, BOOL_VEC4: 0x8b59, FLOAT_MAT2: 0x8b5a, FLOAT_MAT3: 0x8b5b, FLOAT_MAT4: 0x8b5c, SAMPLER_2D: 0x8b5e,
        UNSIGNED_INT: 0x1405, UNSIGNED_INT_VEC2: 0x8dc6, UNSIGNED_INT_VEC3: 0x8dc7, UNSIGNED_INT_VEC4: 0x8dc8,
    };
    // Every program has these uniforms; values are kept per program, as in WebGL
    const declared = [
        { name: "u_f", type: K.FLOAT, size: 1 }, { name: "u_v2", type: K.FLOAT_VEC2, size: 1 }, { name: "u_v4[0]", type: K.FLOAT_VEC4, size: 3 },
        { name: "u_i", type: K.INT, size: 1 }, { name: "u_b", type: K.BOOL, size: 1 }, { name: "u_tex", type: K.SAMPLER_2D, size: 1 },
        { name: "u_m", type: K.FLOAT_MAT3, size: 1 }, { name: "u_iv", type: K.INT_VEC3, size: 1 },
    ];
    let lost = false, compiles = 0, current: { values: Map<string, number[]> } | null = null;
    const listeners: Record<string, (() => void)[]> = {};
    const set = (loc: { name: string }, v: ArrayLike<number>) => current!.values.set(loc.name, Array.from(v));
    const gl = {
        ...K,
        canvas: { addEventListener: (t: string, f: () => void) => { (listeners[t] ??= []).push(f); } },
        isContextLost: () => lost,
        createShader: () => ({}), shaderSource: () => undefined, compileShader: () => { compiles++; }, getShaderParameter: () => true, deleteShader: () => undefined,
        createProgram: () => ({ values: new Map<string, number[]>() }), attachShader: () => undefined, linkProgram: () => undefined, getProgramParameter: (_p: unknown, k: number) => (k === K.ACTIVE_UNIFORMS ? declared.length : true),
        getActiveUniform: (_p: unknown, i: number) => declared[i],
        getUniformLocation: (_p: unknown, name: string) => ({ name }),
        useProgram: (p: { values: Map<string, number[]> }) => { current = p; },
        uniform1fv: set, uniform2fv: set, uniform3fv: set, uniform4fv: set, uniform1iv: set, uniform2iv: set, uniform3iv: set, uniform4iv: set,
        uniform1uiv: set, uniform2uiv: set, uniform3uiv: set, uniform4uiv: set,
        uniformMatrix2fv: (l: { name: string }, _t: boolean, v: ArrayLike<number>) => set(l, v), uniformMatrix3fv: (l: { name: string }, _t: boolean, v: ArrayLike<number>) => set(l, v),
        uniformMatrix4fv: (l: { name: string }, _t: boolean, v: ArrayLike<number>) => set(l, v),
    };
    return {
        gl: gl as unknown as WebGL2RenderingContext,
        compiles: () => compiles,
        lose: () => { lost = true; listeners.webglcontextlost?.forEach((f) => f()); },
        restore: () => { lost = false; },
        current: () => current!,
    };
}

describe("program cache", () => {
    it("compiles a program once per context and sources, and gives it back", () => {
        const f = fakeGl(), g = fakeGl();
        const a = cachedProgram(f.gl, "vs", "fs-a");
        expect(cachedProgram(f.gl, "vs", "fs-a")).toBe(a);
        expect(f.compiles()).toBe(2);
        // Other sources (a source built from settings, say): another program
        expect(cachedProgram(f.gl, "vs", "fs-b")).not.toBe(a);
        // Another context: its own
        expect(cachedProgram(g.gl, "vs", "fs-a")).not.toBe(a);
        // Many renders later nothing has grown
        for (let i = 0; i < 500; i++) cachedProgram(f.gl, "vs", i % 2 ? "fs-a" : "fs-b");
        expect(cachedProgramCount(f.gl)).toBe(2);
        expect(f.compiles()).toBe(4);
    });

    it("hands the program back current with every uniform at zero, whatever the last render set", () => {
        const f = fakeGl();
        const p = cachedProgram(f.gl, "vs", "fs") as unknown as { values: Map<string, number[]> };
        // The previous card's values
        for (const k of p.values.keys()) p.values.set(k, p.values.get(k)!.map(() => 7));
        expect(cachedProgram(f.gl, "vs", "fs")).toBe(p as unknown as WebGLProgram);
        expect(f.current()).toBe(p);
        expect(Object.fromEntries(p.values)).toEqual({
            u_f: [0], u_v2: [0, 0], "u_v4[0]": Array(12).fill(0), u_i: [0], u_b: [0], u_tex: [0], u_m: Array(9).fill(0), u_iv: [0, 0, 0],
        });
    });

    it("drops the programs of a lost context and builds them again on the next render", () => {
        const f = fakeGl();
        const before = programCacheStats.compiled;
        const a = cachedProgram(f.gl, "vs", "fs");
        f.lose();
        expect(cachedProgramCount(f.gl)).toBe(0);
        f.restore();
        const b = cachedProgram(f.gl, "vs", "fs");
        expect(b).not.toBe(a);
        expect(programCacheStats.compiled - before).toBe(2);
        // Lost without an event: noticed when the next render asks
        const g = fakeGl();
        const c = cachedProgram(g.gl, "vs", "fs");
        Object.assign(g.gl, { isContextLost: () => true });
        expect(cachedProgram(g.gl, "vs", "fs")).not.toBe(c);
    });
});
