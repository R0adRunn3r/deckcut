/**
 * Shader programs compiled once per WebGL context, keyed by their sources. Compiling the bleed
 * programs takes Firefox about 120 ms per card.
 */
import { createProgram, createShader } from "./webglUtils";

interface UniformSlot { loc: WebGLUniformLocation; type: number; size: number }
interface Entry { program: WebGLProgram; uniforms: UniformSlot[] }

const byContext = new WeakMap<WebGL2RenderingContext, Map<string, Entry>>();

/** For tests. */
export const programCacheStats = { compiled: 0 };

function entries(gl: WebGL2RenderingContext): Map<string, Entry> {
    let map = byContext.get(gl);
    if (map && gl.isContextLost()) {
        byContext.delete(gl);
        map = undefined;
    }
    if (!map) {
        const made = new Map<string, Entry>();
        byContext.set(gl, made);
        map = made;
        // A lost context loses its programs
        (gl.canvas as unknown as EventTarget | null)?.addEventListener?.("webglcontextlost", () => {
            if (byContext.get(gl) === made) byContext.delete(gl);
        });
    }
    return map;
}

function uniformsOf(gl: WebGL2RenderingContext, program: WebGLProgram): UniformSlot[] {
    const out: UniformSlot[] = [];
    const n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(program, i);
        if (!info) continue;
        const loc = gl.getUniformLocation(program, info.name);
        // Uniforms in blocks have no location
        if (loc) out.push({ loc, type: info.type, size: info.size });
    }
    return out;
}

/** Sets every uniform of the current program to zero, its value in a freshly linked program. */
function zeroUniforms(gl: WebGL2RenderingContext, uniforms: UniformSlot[]): void {
    for (const { loc, type, size } of uniforms) {
        switch (type) {
            case gl.FLOAT: gl.uniform1fv(loc, new Float32Array(size)); break;
            case gl.FLOAT_VEC2: gl.uniform2fv(loc, new Float32Array(2 * size)); break;
            case gl.FLOAT_VEC3: gl.uniform3fv(loc, new Float32Array(3 * size)); break;
            case gl.FLOAT_VEC4: gl.uniform4fv(loc, new Float32Array(4 * size)); break;
            case gl.INT_VEC2: case gl.BOOL_VEC2: gl.uniform2iv(loc, new Int32Array(2 * size)); break;
            case gl.INT_VEC3: case gl.BOOL_VEC3: gl.uniform3iv(loc, new Int32Array(3 * size)); break;
            case gl.INT_VEC4: case gl.BOOL_VEC4: gl.uniform4iv(loc, new Int32Array(4 * size)); break;
            case gl.UNSIGNED_INT: gl.uniform1uiv(loc, new Uint32Array(size)); break;
            case gl.UNSIGNED_INT_VEC2: gl.uniform2uiv(loc, new Uint32Array(2 * size)); break;
            case gl.UNSIGNED_INT_VEC3: gl.uniform3uiv(loc, new Uint32Array(3 * size)); break;
            case gl.UNSIGNED_INT_VEC4: gl.uniform4uiv(loc, new Uint32Array(4 * size)); break;
            case gl.FLOAT_MAT2: gl.uniformMatrix2fv(loc, false, new Float32Array(4 * size)); break;
            case gl.FLOAT_MAT3: gl.uniformMatrix3fv(loc, false, new Float32Array(9 * size)); break;
            case gl.FLOAT_MAT4: gl.uniformMatrix4fv(loc, false, new Float32Array(16 * size)); break;
            // int, bool and every sampler type
            default: gl.uniform1iv(loc, new Int32Array(size)); break;
        }
    }
}

/**
 * The program for these sources, made current, with every uniform reset to zero so that nothing is
 * left from the previous render. The caller must not delete it.
 */
export function cachedProgram(gl: WebGL2RenderingContext, vsSource: string, fsSource: string): WebGLProgram {
    const map = entries(gl);
    const key = `${vsSource}\u0000${fsSource}`;
    let e = map.get(key);
    if (!e) {
        const vs = createShader(gl, gl.VERTEX_SHADER, vsSource);
        let fs: WebGLShader;
        try {
            fs = createShader(gl, gl.FRAGMENT_SHADER, fsSource);
        } catch (err) {
            gl.deleteShader(vs);
            throw err;
        }
        try {
            const program = createProgram(gl, vs, fs);
            e = { program, uniforms: uniformsOf(gl, program) };
        } finally {
            gl.deleteShader(vs);
            gl.deleteShader(fs);
        }
        map.set(key, e);
        programCacheStats.compiled++;
    }
    gl.useProgram(e.program);
    zeroUniforms(gl, e.uniforms);
    return e.program;
}

/** For tests. */
export function cachedProgramCount(gl: WebGL2RenderingContext): number {
    return byContext.get(gl)?.size ?? 0;
}
