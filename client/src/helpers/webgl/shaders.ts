import { DARKEN_UNIFORMS_GLSL, DARKEN_FUNCTIONS_GLSL } from '../../shaders/darkenEffects';
import { MIRROR_BLEND_MM, SOFT_BLUR_GROWTH, SOFT_BLUR_MAX_MM } from '../bleedFill';
import { OPAQUE } from '../pictureEdges';

const glslFloat = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);

/**
 * The bleed fill types beyond extend. bleedFill.ts holds the same functions in TypeScript
 * (reflectIntoBox, insideRoundedBy, mirrorWeight, softBlurRadiusMm): keep them in step.
 * The including shader must provide u_imageSize, u_cornerRadius, pictureAt(content position),
 * pictureAtLod(content position, level) and pictureScale() (output pixels per picture pixel).
 */
export const BLEED_FILL_GLSL = `
uniform int u_fillType;        // 0 extend, 1 mirror, 2 mirror-soft, 3 solid
uniform vec3 u_fillColor;      // solid colour (0..1)
uniform int u_fillExact;       // 1: a chosen solid colour, printed exactly (no darkening on it)
uniform float u_pxPerMm;       // output pixels per millimetre

const float MIRROR_BLEND_MM = ${glslFloat(MIRROR_BLEND_MM)};
const float SOFT_GROWTH = ${glslFloat(SOFT_BLUR_GROWTH)};
const float SOFT_MAX_MM = ${glslFloat(SOFT_BLUR_MAX_MM)};
const int SOFT_TAPS = 32;

// A point d outside an edge of the picture maps to d inside it (both ways at a corner)
vec2 reflectIntoPicture(vec2 c) {
    vec2 m = c;
    if (m.x < 0.0) m.x = -m.x; else if (m.x > u_imageSize.x) m.x = 2.0 * u_imageSize.x - m.x;
    if (m.y < 0.0) m.y = -m.y; else if (m.y > u_imageSize.y) m.y = 2.0 * u_imageSize.y - m.y;
    // Further than the picture is wide (the gap beside a picture fitted whole): reflected again and again
    if (m.x < 0.0 || m.x > u_imageSize.x) m.x = u_imageSize.x - abs(mod(c.x, 2.0 * u_imageSize.x) - u_imageSize.x);
    if (m.y < 0.0 || m.y > u_imageSize.y) m.y = u_imageSize.y - abs(mod(c.y, 2.0 * u_imageSize.y) - u_imageSize.y);
    return clamp(m, vec2(0.0), u_imageSize);
}

// How far inside the rounded shape (corner zone of radius u_cornerRadius); large away from corners
float insideRoundedBy(vec2 c) {
    float r = u_cornerRadius;
    if ((c.x < r || c.x > u_imageSize.x - r) && (c.y < r || c.y > u_imageSize.y - r)) {
        float cx = c.x < r ? r : u_imageSize.x - r;
        float cy = c.y < r ? r : u_imageSize.y - r;
        return r - distance(c, vec2(cx, cy));
    }
    return 1.0e6;
}

// Share of the mirrored colour: none in a corner zone or on a transparent pixel, a smooth ramp at the join
float mirrorWeight(vec2 m, float alpha) {
    float t = clamp(insideRoundedBy(m) / max(1.0e-3, MIRROR_BLEND_MM * u_pxPerMm), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t) * clamp(alpha, 0.0, 1.0);
}

vec3 bleedFillColor(vec2 c, vec3 extendRgb) {
    if (u_fillType == 3) return u_fillColor;
    vec2 m = reflectIntoPicture(c);
    if (u_fillType == 1) {
        vec4 s = pictureAt(m);
        return mix(extendRgb, s.rgb, mirrorWeight(m, s.a));
    }
    // mirror-soft: zero blur on the edge, growing outwards, sized in millimetres
    vec2 outside = max(-c, vec2(0.0)) + max(c - u_imageSize, vec2(0.0));
    float radius = min(SOFT_GROWTH * length(outside), SOFT_MAX_MM * u_pxPerMm);
    if (radius < 0.5) {
        vec4 s = pictureAt(m);
        return mix(extendRgb, s.rgb, mirrorWeight(m, s.a));
    }
    // Spacing of the taps in picture pixels picks the mip level, so the blur is smooth at any resolution
    float spacing = 2.0 * radius / sqrt(float(SOFT_TAPS)) / pictureScale();
    float lod = log2(max(1.0, spacing));
    vec3 acc = vec3(0.0);
    float wsum = 0.0;
    for (int i = 0; i < SOFT_TAPS; i++) {
        float f = (float(i) + 0.5) / float(SOFT_TAPS);
        float rr = radius * sqrt(f);
        float a = float(i) * 2.39996323;
        vec2 q = reflectIntoPicture(m + rr * vec2(cos(a), sin(a)));
        vec4 s = pictureAtLod(q, lod);
        float w = exp(-2.0 * f);
        acc += w * mix(extendRgb, s.rgb, mirrorWeight(q, s.a));
        wsum += w;
    }
    return acc / wsum;
}
`;

/**
 * The picture's own transparent corners (pictureEdges.ts cornersOf), by quarter of the picture.
 * - Filled: transparent pixels take the nearest opaque colour. The corner is bounded by its reach
 *   from both sides together, so a transparent window near it is not filled.
 * - Kept clear: the picture is unchanged in that quarter, rounded-corner zone included.
 * With u_keepsClear the generated bleed is as opaque as the edge it continues.
 * The including shader must provide u_imageSize.
 */
export const OWN_CORNER_GLSL = `
uniform vec3 u_ownCorners[4];  // the quarters by x, then y: how far the corner is filled along a side and from both sides together (output pixels; 0: not at all), and 1 where it is kept clear
uniform int u_keepsClear;      // 1: the picture's clear areas are kept, and what is generated beside them is clear

vec3 ownCornerAt(vec2 c) {
    return u_ownCorners[(c.x < 0.5 * u_imageSize.x ? 0 : 1) + (c.y < 0.5 * u_imageSize.y ? 0 : 2)];
}
bool inFilledCorner(vec2 c) {
    vec3 corner = ownCornerAt(c);
    vec2 d = min(c, u_imageSize - c);
    return max(d.x, d.y) < corner.x && d.x + d.y < corner.y;
}
bool besideClearCorner(vec2 c) { return ownCornerAt(c).z > 0.5; }
// The place of the picture nearest to one outside it
vec2 ontoPicture(vec2 c) { return clamp(c, vec2(0.5), u_imageSize - 0.5); }
// The edge of the picture, for what continues it: opaque where what is missing cannot be seen (../pictureEdges.ts OPAQUE)
vec4 continued(vec4 edge) { return edge.a * 255.0 >= ${glslFloat(OPAQUE)} ? vec4(edge.rgb, 1.0) : edge; }`;

/**
 * Un-premultiplies a sample of an ImageBitmap's texture: ImageBitmaps are uploaded premultiplied
 * whatever UNPACK_PREMULTIPLY_ALPHA_WEBGL says. Other textures here have plain alpha.
 */
export const PLAIN_ALPHA_GLSL = `
vec4 plainAlpha(vec4 s) { return s.a > 0.0 && s.a < 1.0 ? vec4(s.rgb / s.a, s.a) : s; }`;

export const VS_QUAD = `#version 300 es
in vec2 a_position;
out vec2 v_uv;

void main() {
    v_uv = a_position * 0.5 + 0.5;
    // Flip Y in position to invert the rendering on the framebuffer
    gl_Position = vec4(a_position.x, a_position.y, 0.0, 1.0);
}
`;

export const FS_INIT = `#version 300 es
precision highp float;

uniform sampler2D u_image;
uniform vec2 u_resolution;
uniform vec2 u_imageSize;      // Content area size (targetCardWidth x targetCardHeight)
uniform vec2 u_offset;         // Content area position (bleed, bleed)
uniform float u_cornerRadius;  // The radius of the corners in pixels
uniform vec2 u_srcImageSize;   // Source image dimensions
uniform vec2 u_srcOffset;      // Source crop offset (in source pixels)
uniform vec2 u_scale;          // Scale factor (drawWidth/srcWidth, drawHeight/srcHeight)
uniform int u_usePicture;      // 1: read the picture at print resolution (u_picture, aligned with the render)
uniform sampler2D u_picture;

in vec2 v_uv;
out vec4 outColor;

void main() {
    // Calculate pixel coordinate in the output buffer
    vec2 pixelCoord = v_uv * u_resolution;

    // Calculate coordinate relative to the content area
    vec2 contentCoord = pixelCoord - u_offset;

    // Check if we are inside the content area bounds
    if (contentCoord.x >= 0.0 && contentCoord.x < u_imageSize.x &&
        contentCoord.y >= 0.0 && contentCoord.y < u_imageSize.y) {
        
        // Convert content coordinate to source image UV with scaling and cropping
        // contentCoord is in target pixels, we need to map to source pixels
        // First, convert to "scaled image" coords, then add crop offset
        vec2 scaledCoord = contentCoord;
        // Add the crop offset (in scaled pixels) and convert to source image pixels
        vec2 srcCoord = (scaledCoord / u_scale) + u_srcOffset;
        
        // Normalize to UV and flip Y for WebGL
        vec2 imageUV = vec2(srcCoord.x / u_srcImageSize.x, 1.0 - srcCoord.y / u_srcImageSize.y);
        
        vec4 color = u_usePicture == 1 ? textureLod(u_picture, v_uv, 0.0) : texture(u_image, imageUV);

        // Check if the pixel is inside the "true" rounded card area
        bool isInside = true;
        float r = u_cornerRadius;
        
        // Only need to check distance if we are in one of the 4 outer corner zones
        if (contentCoord.x < r || contentCoord.x > u_imageSize.x - r) {
            if (contentCoord.y < r || contentCoord.y > u_imageSize.y - r) {
                
                // Which corner center are we measuring from?
                float cx = contentCoord.x < r ? r : u_imageSize.x - r;
                float cy = contentCoord.y < r ? r : u_imageSize.y - r;
                
                vec2 center = vec2(cx, cy);
                float dist = distance(contentCoord, center);
                
                // If distance is explicitly greater than radius, it's outside the curve
                if (dist > r) {
                    isInside = false;
                }
            }
        }

        // If opaque enough AND it is not part of the physical exterior corner, output the seed
        if (color.a == 1.0 && isInside) { // Threshold for "seed"
            outColor = vec4(pixelCoord.x, pixelCoord.y, 0.0, 1.0);
            return;
        }
    }

    // No seed
    outColor = vec4(-1.0, -1.0, 0.0, 0.0);
}
`;

export const FS_STEP = `#version 300 es
precision highp float;

uniform sampler2D u_seeds;
uniform vec2 u_resolution;
uniform float u_step;

in vec2 v_uv;
out vec4 outColor;

void main() {
    vec2 pixelCoord = v_uv * u_resolution;
    
    float bestDist = 99999999.0;
    vec2 bestSeed = vec2(-1.0);

    // Check 3x3 neighbors
    for (float y = -1.0; y <= 1.0; y += 1.0) {
        for (float x = -1.0; x <= 1.0; x += 1.0) {
            vec2 neighborCoord = pixelCoord + vec2(x, y) * u_step;

            // Bounds check
            if (neighborCoord.x >= 0.0 && neighborCoord.x < u_resolution.x &&
                neighborCoord.y >= 0.0 && neighborCoord.y < u_resolution.y) {
                
                vec2 neighborUV = neighborCoord / u_resolution;
                vec4 seedData = texture(u_seeds, neighborUV);
                
                if (seedData.r >= 0.0) { // Valid seed
                    vec2 seed = seedData.rg;
                    float dist = distance(pixelCoord, seed);
                    
                    if (dist < bestDist) {
                        bestDist = dist;
                        bestSeed = seed;
                    }
                }
            }
        }
    }

    if (bestSeed.x >= 0.0) {
        outColor = vec4(bestSeed, 0.0, 1.0);
    } else {
        outColor = vec4(-1.0, -1.0, 0.0, 0.0);
    }
}
`;

export const FS_FINAL = `#version 300 es
precision highp float;

uniform sampler2D u_seeds;
uniform sampler2D u_image;
uniform vec2 u_resolution;
uniform vec2 u_imageSize;      // Content area size (targetCardWidth x targetCardHeight)
uniform vec2 u_offset;         // Content area position (bleed, bleed)
uniform vec2 u_srcImageSize;   // Source image dimensions
uniform vec2 u_srcOffset;      // Source crop offset (in source pixels)
uniform vec2 u_scale;          // Scale factor (drawWidth/srcWidth, drawHeight/srcHeight)
uniform float u_cornerRadius;  // Corner zone (pixels) that is always filled, as in FS_INIT
uniform sampler2D u_imageMip;  // the source with mipmaps (mirror-soft)
uniform int u_usePicture;      // 1: read the picture at print resolution (u_picture, aligned with the render, with mipmaps)
uniform sampler2D u_picture;

// Shared Darken Parameters
${DARKEN_UNIFORMS_GLSL}


in vec2 v_uv;
out vec4 outColor;

${OWN_CORNER_GLSL}

// True inside the content area except the rounded-corner zones the bleed fills
// and the picture's own see-through corners that are filled
bool keepsOwnAlpha(vec2 contentCoord) {
    if (contentCoord.x < 0.0 || contentCoord.y < 0.0 ||
        contentCoord.x >= u_imageSize.x || contentCoord.y >= u_imageSize.y) {
        return false;
    }
    if (inFilledCorner(contentCoord)) return false;
    if (besideClearCorner(contentCoord)) return true;
    float r = u_cornerRadius;
    if ((contentCoord.x < r || contentCoord.x > u_imageSize.x - r) &&
        (contentCoord.y < r || contentCoord.y > u_imageSize.y - r)) {
        float cx = contentCoord.x < r ? r : u_imageSize.x - r;
        float cy = contentCoord.y < r ? r : u_imageSize.y - r;
        if (distance(contentCoord, vec2(cx, cy)) > r) {
            return false;
        }
    }
    return true;
}

// Helper function to convert content coordinate to source image UV
vec2 contentToSourceUV(vec2 contentCoord) {
    // Convert content coordinate to source image coords with scaling and cropping
    vec2 srcCoord = (contentCoord / u_scale) + u_srcOffset;
    // Normalize to UV and flip Y for WebGL
    return vec2(srcCoord.x / u_srcImageSize.x, 1.0 - srcCoord.y / u_srcImageSize.y);
}

${PLAIN_ALPHA_GLSL}

// The picture at a content position: the source, or the picture at print resolution
vec4 pictureAt(vec2 contentCoord) {
    if (u_usePicture == 1) return textureLod(u_picture, (contentCoord + u_offset) / u_resolution, 0.0);
    return plainAlpha(texture(u_image, contentToSourceUV(contentCoord)));
}
vec4 pictureAtLod(vec2 contentCoord, float lod) {
    if (u_usePicture == 1) return textureLod(u_picture, (contentCoord + u_offset) / u_resolution, lod);
    return plainAlpha(textureLod(u_imageMip, contentToSourceUV(contentCoord), lod));
}
float pictureScale() {
    return u_usePicture == 1 ? 1.0 : min(u_scale.x, u_scale.y);
}

// === Darkening Functions (Shared) ===
${DARKEN_FUNCTIONS_GLSL}

${BLEED_FILL_GLSL}

void main() {
    vec2 pixelCoord = v_uv * u_resolution;

    // Calculate coordinate relative to the content area
    vec2 contentCoord = pixelCoord - u_offset;

    // Check if we are inside the content area bounds
    bool insideContent = contentCoord.x >= 0.0 && contentCoord.x < u_imageSize.x &&
                         contentCoord.y >= 0.0 && contentCoord.y < u_imageSize.y;


    vec4 seedData = texture(u_seeds, v_uv);

    // The picture itself here, or at its edge beside what is outside it: what it shows where it is
    // partly see-through, and all there is to go by when nothing in it is opaque
    bool noSeed = seedData.r < 0.0;
    bool ownAlpha = keepsOwnAlpha(contentCoord);
    vec2 ownUV = insideContent && u_usePicture == 1 ? v_uv
        : u_usePicture == 1 ? (ontoPicture(contentCoord) + u_offset) / u_resolution
        : contentToSourceUV(insideContent ? contentCoord : ontoPicture(contentCoord));
    vec4 own = vec4(0.0);
    if (ownAlpha || noSeed || u_keepsClear == 1) {
        own = u_usePicture == 1 ? textureLod(u_picture, ownUV, 0.0) : plainAlpha(texture(u_image, ownUV));
        if (noSeed && own.a == 0.0) {
            outColor = vec4(0.0);
            return;
        }
    }

    vec2 seedCoord = noSeed ? pixelCoord : seedData.rg;

    // Convert seed coord (in output space) back to content coordinate, then to source UV
    vec2 seedContentCoord = seedCoord - u_offset;
    vec2 imageUV = contentToSourceUV(seedContentCoord);

    // Sample original image (or the picture at print resolution, at the seed)
    vec4 color = u_usePicture == 1 ? textureLod(u_picture, seedCoord / u_resolution, 0.0) : texture(u_image, imageUV);
    // A partly see-through pixel of the picture keeps its own colour; so does all it shows beside a clear corner
    if (noSeed || (ownAlpha && own.a > 0.0 && (own.a < 1.0 || besideClearCorner(contentCoord)))) color.rgb = own.rgb;

    // Beside a picture whose clear areas are kept the bleed goes on as its edge is
    bool continuesEdge = u_keepsClear == 1 && !insideContent && keepsOwnAlpha(ontoPicture(contentCoord));
    if (!insideContent) own = continued(own);
    if (continuesEdge) {
        // (a condition of its own: joined to the one above, compilers round the picture's coordinates another way)
        if (own.a > 0.0 && own.a < 1.0) color.rgb = own.rgb;
    }

    // Outside the picture the bleed fill type decides (extend keeps the nearest colour).
    // Darkening then applies as it does to the card's own edge, except to a
    // solid colour the user chose: that prints exactly as chosen
    bool exactColor = false;
    if (!insideContent && u_fillType != 0) {
        color.rgb = bleedFillColor(contentCoord, color.rgb);
        exactColor = u_fillType == 3 && u_fillExact == 1;
    }

    // Apply darkening based on mode
    if (exactColor) {
        // A chosen colour: no darkening
    } else if (u_darkenMode == 1) {
        // Darken All (Legacy) - simple threshold
        color.rgb = applyDarkenAll(color.rgb);
    } else if (u_darkenMode == 2) {
        // Contrast Edges - adaptive edge-only contrast
        color.rgb = applyEdgeContrast(color.rgb, pixelCoord);
    } else if (u_darkenMode == 3) {
        // Contrast Full - adaptive contrast on entire card
        color.rgb = applyFullContrast(color.rgb);
    }
    // Mode 0 (None) - no processing

    // The bleed and the rounded-corner zones are opaque: they take the colour of
    // the nearest opaque pixel. Inside the card the image keeps its own
    // transparency (uploads with see-through areas stay see-through), and where
    // that is kept so does the bleed beside it. Under what is clear lies the
    // nearest opaque colour, so that encoding it leaves no fringe.
    outColor = vec4(color.rgb, ownAlpha || continuesEdge ? own.a : 1.0);
}
`;

/** For images with built-in bleed: resizes and darkens like FS_FINAL, without the jump flood passes. */
export const FS_DIRECT = `#version 300 es
precision highp float;

uniform sampler2D u_image;
uniform vec2 u_resolution;
uniform int u_usePicture;      // 1: read the picture at print resolution (u_picture, aligned with the render)
uniform sampler2D u_picture;

// Shared Darken Parameters
${DARKEN_UNIFORMS_GLSL}

in vec2 v_uv;
out vec4 outColor;

${PLAIN_ALPHA_GLSL}

// === Darkening Functions (Shared) ===
${DARKEN_FUNCTIONS_GLSL}

void main() {
    vec2 pixelCoord = v_uv * u_resolution;
    
    // Sample image directly (flip Y for WebGL)
    vec2 imageUV = vec2(v_uv.x, 1.0 - v_uv.y);
    vec4 color = u_usePicture == 1 ? textureLod(u_picture, v_uv, 0.0) : plainAlpha(texture(u_image, imageUV));
    
    // Apply darkening based on mode
    if (u_darkenMode == 1) {
        color.rgb = applyDarkenAll(color.rgb);
    } else if (u_darkenMode == 2) {
        color.rgb = applyEdgeContrast(color.rgb, pixelCoord);
    } else if (u_darkenMode == 3) {
        color.rgb = applyFullContrast(color.rgb);
    }

    // Keep the image's own transparency
    outColor = color;
}
`;
