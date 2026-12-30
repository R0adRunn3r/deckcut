#!/usr/bin/env node
/**
 * Generates every Deckcut brand asset from the vector definitions below.
 * Usage: node scripts/generate-brand-assets.mjs
 */
import { createCanvas, loadImage } from 'canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const CORAL = '#F2542D';
const AMBER = '#F9A11B';
const INK = '#14161C';
const PANEL = '#1C1F29';

// The mark: a 40x56 card with 6px corners, cut from (0,36) to (40,20), the halves
// moved apart by (2,3). Bounding box: x -2..42, y -3..59 (44 x 62).
const MARK_W = 44;
const MARK_H = 62;
const UPPER = 'M6,0 H34 Q40,0 40,6 V20 L0,36 V6 Q0,0 6,0 Z';
const LOWER = 'M0,36 L40,20 V50 Q40,56 34,56 H6 Q0,56 0,50 Z';

/** Mark with its bounding box moved to (x, y) and scaled by s. */
function mark({ x = 0, y = 0, s = 1, upper = CORAL, lower = AMBER } = {}) {
    return `<g transform="translate(${x} ${y}) scale(${s}) translate(2 3)">` +
        `<path d="${UPPER}" transform="translate(-2 -3)" fill="${upper}"/>` +
        `<path d="${LOWER}" transform="translate(2 3)" fill="${lower}"/>` +
        `</g>`;
}

// The wordmark, drawn with strokes so no font file is needed: bowls of radius 20 centred on
// y=50, baseline 70, ascenders up to y=8, stroke 11. Bounding box: x -5.5..349.5, y 2.5..75.5
const WORD_X0 = -5.5;
const WORD_Y0 = 2.5;
const WORD_W = 355;
const WORD_H = 73;
const DECK = [
    'M40,8 V70 M40,50 A20,20 0 1 0 0,50 A20,20 0 1 0 40,50',            // d
    'M60,50 H100 A20,20 0 1 0 92.86,65.32',                              // e
    'M152.86,34.68 A20,20 0 1 0 152.86,65.32',                           // c
    'M170,8 V70 M170,54 L190,30 M178,45 L193,70',                        // k
].join(' ');
const CUT = [
    'M243.86,34.68 A20,20 0 1 0 243.86,65.32',                           // c
    'M262,30 V50 A20,20 0 0 0 302,50 V30 M302,30 V70',                   // u
    'M330,14 V56 A14,14 0 0 0 344,70 M320,30 H344',                      // t
].join(' ');

function wordmark({ x = 0, y = 0, s = 1, deck = CORAL, cut = AMBER } = {}) {
    const stroke = 'fill="none" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"';
    return `<g transform="translate(${x} ${y}) scale(${s}) translate(${-WORD_X0} ${-WORD_Y0})">` +
        `<path d="${DECK}" stroke="${deck}" ${stroke}/>` +
        `<path d="${CUT}" stroke="${cut}" ${stroke}/>` +
        `</g>`;
}

const svg = (w, h, body) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;

/** Mark centred in a w x h box, filling `fill` of the box height. */
function centredMark(w, h, fill, colors = {}) {
    const s = (h * fill) / MARK_H;
    return mark({ x: (w - MARK_W * s) / 2, y: (h - MARK_H * s) / 2, s, ...colors });
}

const logoSvg = svg(64, 64, centredMark(64, 64, 0.94));

const logoRoundSvg = svg(64, 64,
    `<circle cx="32" cy="32" r="32" fill="${INK}"/>` + centredMark(64, 64, 0.6));

const appIconSvg = (size) => svg(size, size,
    `<rect width="${size}" height="${size}" rx="${size * 0.22}" fill="${INK}"/>` +
    centredMark(size, size, 0.62));

function fullLogoSvg() {
    const W = 1500, H = 400, markH = 300;
    const ms = markH / MARK_H;
    const ws = 2.85;
    const gap = 70;
    const total = MARK_W * ms + gap + WORD_W * ws;
    const x0 = (W - total) / 2;
    return svg(W, H,
        mark({ x: x0, y: (H - markH) / 2, s: ms }) +
        wordmark({ x: x0 + MARK_W * ms + gap, y: (H - WORD_H * ws) / 2 + 20, s: ws }));
}

// 2.74 x 3.74 in at 1200 DPI (63x88 mm card plus 1/8 in bleed). The background is
// point-symmetric and the mark has one colour, so the back looks the same upside down.
function cardbackSvg() {
    const W = 3288, H = 4488, inset = 330;
    const dot = (cx, cy) => `<circle cx="${cx}" cy="${cy}" r="34" fill="${CORAL}"/>`;
    const d = inset + 150;
    return svg(W, H,
        `<rect width="${W}" height="${H}" fill="${INK}"/>` +
        `<rect x="${inset}" y="${inset}" width="${W - 2 * inset}" height="${H - 2 * inset}" rx="150" fill="${PANEL}" stroke="${CORAL}" stroke-width="22"/>` +
        `<rect x="${inset + 70}" y="${inset + 70}" width="${W - 2 * inset - 140}" height="${H - 2 * inset - 140}" rx="100" fill="none" stroke="${AMBER}" stroke-width="6" stroke-opacity="0.55"/>` +
        dot(d, d) + dot(W - d, d) + dot(d, H - d) + dot(W - d, H - d) +
        centredMark(W, H, 0.36, { upper: CORAL, lower: CORAL }));
}

// Open Graph image, shown when a link to the site is shared
function sharePictureSvg() {
    const W = 1200, H = 630, markH = 190;
    const ms = markH / MARK_H;
    const ws = 1.8;
    const gap = 46;
    const total = MARK_W * ms + gap + WORD_W * ws;
    const x0 = (W - total) / 2;
    const y0 = 150;
    return svg(W, H,
        `<rect width="${W}" height="${H}" fill="${INK}"/>` +
        `<rect x="40" y="40" width="${W - 80}" height="${H - 80}" rx="36" fill="${PANEL}"/>` +
        mark({ x: x0, y: y0, s: ms }) +
        wordmark({ x: x0 + MARK_W * ms + gap, y: y0 + (markH - WORD_H * ws) / 2 + 12, s: ws }) +
        `<text x="${W / 2}" y="455" text-anchor="middle" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="46" font-weight="600" fill="#F3F4F6">Print-ready card sheets for any game</text>` +
        `<text x="${W / 2}" y="515" text-anchor="middle" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="28" fill="#9CA3AF">Free · no account · in your browser</text>`);
}

async function png(svgText, w, h) {
    const image = await loadImage(Buffer.from(svgText));
    const canvas = createCanvas(w, h);
    canvas.getContext('2d').drawImage(image, 0, 0, w, h);
    return canvas.toBuffer('image/png');
}

/** Packs PNG images into a .ico file (PNG-compressed entries). */
function ico(images) {
    const header = Buffer.alloc(6);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(images.length, 4);
    const entries = [];
    let offset = 6 + 16 * images.length;
    for (const { size, data } of images) {
        const entry = Buffer.alloc(16);
        entry.writeUInt8(size === 256 ? 0 : size, 0);
        entry.writeUInt8(size === 256 ? 0 : size, 1);
        entry.writeUInt16LE(1, 4);
        entry.writeUInt16LE(32, 6);
        entry.writeUInt32LE(data.length, 8);
        entry.writeUInt32LE(offset, 12);
        entries.push(entry);
        offset += data.length;
    }
    return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

function write(relPath, data) {
    const file = join(root, relPath);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
    console.log(`wrote ${relPath} (${data.length} bytes)`);
}

write('client/public/logo.svg', logoSvg);
write('client/src/assets/logo.svg', logoSvg);
write('client/public/logo-round.svg', logoRoundSvg);

const tabIcon = (size) => png(svg(256, 256, centredMark(256, 256, 0.94)), size, size);
write('client/public/favicon.svg', logoSvg);
write('client/public/favicon-32x32.png', await tabIcon(32));
write('client/public/favicon.ico', ico([
    { size: 16, data: await tabIcon(16) },
    { size: 32, data: await tabIcon(32) },
    { size: 48, data: await tabIcon(48) },
]));
// iOS needs an opaque square: the system rounds the corners itself
write('client/public/apple-touch-icon.png', await png(
    svg(180, 180, `<rect width="180" height="180" fill="${INK}"/>` + centredMark(180, 180, 0.62)), 180, 180));
// Safari pinned tabs accept a single colour only
write('client/public/mask-icon.svg', svg(64, 64, centredMark(64, 64, 0.94, { upper: '#000', lower: '#000' })));
write('client/public/pwa-192x192.png', await png(appIconSvg(192), 192, 192));
write('client/public/pwa-512x512.png', await png(appIconSvg(512), 512, 512));
write('client/src/assets/fullLogo.png', await png(fullLogoSvg(), 1500, 400));
write('client/public/cardbacks/deckcut.png', await png(cardbackSvg(), 3288, 4488));
write('client/public/og-image.png', await png(sharePictureSvg(), 1200, 630));
