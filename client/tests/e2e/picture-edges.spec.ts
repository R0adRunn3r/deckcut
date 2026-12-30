import { test, expect } from '@playwright/test';
import { openApp, waitForCardCount } from './test-helpers';

/**
 * What prints at the edges and corners of a picture whose file is see-through
 * there (helpers/pictureEdges.ts), from the render of the export and from the
 * worker that prepares pictures for the page: the paper must never show
 * through at the cut, nor in the picture's own corners. The
 * pictures are blue in the middle with a red border, so a corner or a line
 * filled from the picture is red.
 */

const STANDARD = { cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5 };
const JAPANESE = { cardWidthMm: 59, cardHeightMm: 86, cardCornerRadiusMm: 3 };
const SHARP = 'lanczos-sharp';

interface Render {
    name: string;
    picture: 'soft' | 'rounded' | 'widely rounded' | 'soft and rounded' | 'square';
    settings: { cardWidthMm: number; cardHeightMm: number; cardCornerRadiusMm: number; dpi: number; resampleFilter?: string; pictureFit?: 'whole'; bleedFill?: string };
    bleedMm: number;
    /** The card's own choice of no bleed */
    withoutBleed?: true;
}

const whole = { ...JAPANESE, pictureFit: 'whole' as const };
/** Cards with no rounded-corner zone, which is always filled */
const SQUARE = { ...STANDARD, cardCornerRadiusMm: 0 };
const RENDERS: Render[] = [
    { name: 'soft edges, filling the card', picture: 'soft', settings: { ...STANDARD, dpi: 300, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'soft edges, by the video card\'s own filter', picture: 'soft', settings: { ...STANDARD, dpi: 300 }, bleedMm: 1 },
    { name: 'soft edges, without bleed', picture: 'soft', settings: { ...STANDARD, dpi: 300, resampleFilter: SHARP }, bleedMm: 0 },
    { name: 'soft edges, mirrored bleed', picture: 'soft', settings: { ...STANDARD, dpi: 300, resampleFilter: SHARP, bleedFill: 'mirror' }, bleedMm: 3 },
    { name: 'soft edges, in tiles', picture: 'soft', settings: { ...STANDARD, dpi: 1500, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'rounded corners, whole', picture: 'rounded', settings: { ...whole, dpi: 300, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'rounded corners, whole, by the video card\'s own filter', picture: 'rounded', settings: { ...whole, dpi: 300 }, bleedMm: 1 },
    { name: 'rounded corners, whole, mirrored bleed', picture: 'rounded', settings: { ...whole, dpi: 300, resampleFilter: SHARP, bleedFill: 'mirror' }, bleedMm: 1 },
    { name: 'rounded corners, whole, in tiles', picture: 'rounded', settings: { ...whole, dpi: 1500, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'rounded corners, whole, in tiles by the video card\'s own filter', picture: 'rounded', settings: { ...whole, dpi: 1500 }, bleedMm: 1 },
    { name: 'rounded corners, whole, on a card with square corners', picture: 'rounded', settings: { ...whole, cardCornerRadiusMm: 0, dpi: 300, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'rounded corners, whole, on a much larger card', picture: 'rounded', settings: { ...whole, cardWidthMm: 150, cardHeightMm: 190, dpi: 300, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'soft edges and rounded corners, whole', picture: 'soft and rounded', settings: { ...whole, dpi: 300, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'rounded corners, filling a card with square corners', picture: 'rounded', settings: { ...SQUARE, dpi: 300, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'rounded corners, filling a card with square corners, by the video card\'s own filter', picture: 'rounded', settings: { ...SQUARE, dpi: 300 }, bleedMm: 1 },
    { name: 'rounded corners, filling a card with square corners, mirrored bleed', picture: 'rounded', settings: { ...SQUARE, dpi: 300, resampleFilter: SHARP, bleedFill: 'mirror' }, bleedMm: 3 },
    { name: 'rounded corners, filling a card with square corners, in tiles', picture: 'rounded', settings: { ...SQUARE, dpi: 1500, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'rounded corners, filling a card with square corners, in tiles by the video card\'s own filter', picture: 'rounded', settings: { ...SQUARE, dpi: 1500 }, bleedMm: 1 },
    { name: 'rounded corners, filling a card whose corners are less rounded', picture: 'rounded', settings: { ...STANDARD, cardCornerRadiusMm: 0.2, dpi: 300, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'rounded corners, filling a card of another shape with square corners', picture: 'rounded', settings: { ...JAPANESE, cardCornerRadiusMm: 0, dpi: 300, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'corners rounded further than the zone that is always filled', picture: 'widely rounded', settings: { ...STANDARD, dpi: 300, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'corners rounded further than the zone, by the video card\'s own filter', picture: 'widely rounded', settings: { ...STANDARD, dpi: 300 }, bleedMm: 1 },
    { name: 'corners rounded further than the zone, in tiles', picture: 'widely rounded', settings: { ...STANDARD, dpi: 1500, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'corners rounded further than the zone of a card with small corners', picture: 'widely rounded', settings: { ...JAPANESE, cardCornerRadiusMm: 1.5, dpi: 300, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'corners rounded further than the zone, without bleed', picture: 'widely rounded', settings: { ...STANDARD, dpi: 300, resampleFilter: SHARP }, bleedMm: 0 },
    { name: 'rounded corners, without bleed', picture: 'rounded', settings: { ...STANDARD, dpi: 300, resampleFilter: SHARP }, bleedMm: 0 },
    { name: 'rounded corners, without bleed, by the video card\'s own filter', picture: 'rounded', settings: { ...STANDARD, dpi: 300 }, bleedMm: 0 },
    { name: 'rounded corners, without bleed, in tiles', picture: 'rounded', settings: { ...STANDARD, dpi: 1500, resampleFilter: SHARP }, bleedMm: 0 },
    { name: 'rounded corners, without bleed by the card\'s own choice', picture: 'rounded', settings: { ...STANDARD, dpi: 300, resampleFilter: SHARP }, bleedMm: 0, withoutBleed: true },
    { name: 'rounded corners, without bleed by the card\'s own choice, on a card with square corners', picture: 'rounded', settings: { ...SQUARE, dpi: 300, resampleFilter: SHARP }, bleedMm: 0, withoutBleed: true },
    { name: 'soft edges and rounded corners, without bleed', picture: 'soft and rounded', settings: { ...SQUARE, dpi: 300, resampleFilter: SHARP }, bleedMm: 0 },
    { name: 'square corners, filling a card with square corners', picture: 'square', settings: { ...SQUARE, dpi: 300, resampleFilter: SHARP }, bleedMm: 1 },
    { name: 'square corners, without bleed on a card with square corners', picture: 'square', settings: { ...SQUARE, dpi: 300, resampleFilter: SHARP }, bleedMm: 0 },
    { name: 'square corners, whole', picture: 'square', settings: { ...whole, dpi: 300, resampleFilter: SHARP }, bleedMm: 1 },
];

test('no paper shows at the cut, nor in the corners of the picture', async ({ page }) => {
    await page.goto('/');
    // It looks inside files of the source, which only a development server serves: a built app has them bundled
    const module = await page.request.get('/src/helpers/pdf/cardRender.ts');
    test.skip(!(module.headers()['content-type'] ?? '').includes('javascript'), 'needs the development server: a built app does not serve its source files');
    const results = await page.evaluate(async (renders) => {
        const { renderCardFace } = await import('/src/helpers/pdf/cardRender.ts');
        // A worker of its own: the app stops the ones it shares whenever its settings are read
        const worker = new Worker('/src/helpers/bleed.webgl.worker.ts?worker_file&type=module', { type: 'module' });
        const prepare = (message: object) => new Promise<{ exportBlob?: Blob; error?: string }>((resolve, reject) => {
            worker.onmessage = (e) => resolve(e.data);
            worker.onerror = () => reject(new Error('the worker failed'));
            worker.postMessage(message);
        });

        const drawn = async (kind: string): Promise<Blob> => {
            const w = 500, h = 698, canvas = new OffscreenCanvas(w, h);
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = 'rgb(220,30,30)';
            ctx.beginPath();
            // 2.8 mm of a standard card, or 5.5: the zone reaches 2 mm further than the card's own corners
            if (kind.includes('rounded')) ctx.roundRect(0, 0, w, h, kind.startsWith('widely') ? 44 : 22);
            else ctx.rect(0, 0, w, h);
            ctx.fill();
            ctx.fillStyle = 'rgb(30,40,200)';
            ctx.fillRect(60, 60, w - 120, h - 120);
            if (kind === 'square') {
                // Something of its own in each corner
                ctx.fillStyle = 'rgb(20,160,40)';
                for (const [x, y] of [[0, 0], [w - 12, 0], [0, h - 12], [w - 12, h - 12]]) ctx.fillRect(x, y, 12, 12);
            }
            if (kind.includes('soft')) {
                ctx.globalCompositeOperation = 'destination-out';
                ctx.fillStyle = 'rgba(0,0,0,0.5)';
                ctx.fillRect(0, 0, w, 1); ctx.fillRect(0, h - 1, w, 1); ctx.fillRect(0, 1, 1, h - 2); ctx.fillRect(w - 1, 1, 1, h - 2);
            }
            return canvas.convertToBlob({ type: 'image/png' });
        };

        /** Pixels that are not opaque, and what each corner of the picture (not of the card) shows. */
        const look = (canvas: OffscreenCanvas, r: (typeof renders)[number]) => {
            const { width, height } = canvas;
            const data = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height).data;
            let seeThrough = 0, neither = 0;
            for (let i = 0; i < data.length; i += 4) {
                if (data[i + 3] < 255) seeThrough++;
                // Paler or darker than anything in the picture
                if (Math.min(data[i], data[i + 1], data[i + 2]) > 60 || Math.max(data[i], data[i + 1], data[i + 2]) < 100) neither++;
            }
            const perMm = r.settings.dpi / 25.4, { cardWidthMm: cw, cardHeightMm: ch } = r.settings;
            const scale = (r.settings.pictureFit === 'whole' ? Math.min : Math.max)(cw / 500, ch / 698);
            const [pw, ph] = [500 * scale, 698 * scale];
            const [x0, y0] = [(width / perMm - pw) / 2 + 0.4, (height / perMm - ph) / 2 + 0.4];
            const at = (x: number, y: number) => { const i = 4 * (Math.floor(y * perMm) * width + Math.floor(x * perMm)); return [data[i], data[i + 1], data[i + 2], data[i + 3]]; };
            const corners = [at(x0, y0), at(x0 + pw - 0.8, y0), at(x0, y0 + ph - 0.8), at(x0 + pw - 0.8, y0 + ph - 0.8)];
            return { seeThrough, neither, corners };
        };

        const out: { name: string; from: string; seeThrough: number; neither: number; corners: number[][] }[] = [];
        for (const r of renders) {
            const blob = await drawn(r.picture);
            const px = (mm: number) => Math.round(((mm + 2 * r.bleedMm) / 25.4) * r.settings.dpi);
            const job = {
                card: { uuid: r.name, name: r.name, order: 0, isUserUpload: true, imageId: r.name, hasBuiltInBleed: false, ...(r.withoutBleed && { bleedMode: 'none' }) },
                image: { originalBlob: blob },
                settings: {
                    bleedEdge: r.bleedMm > 0, bleedEdgeWidthMm: r.bleedMm, withBleedSourceAmount: 3.175, darkenMode: 'none',
                    sourceSettings: { withBleedTargetMode: 'global', withBleedTargetAmount: 3.175, noBleedTargetMode: 'global', noBleedTargetAmount: 1 }, ...r.settings,
                },
                targetBleedMm: r.bleedMm, width: px(r.settings.cardWidthMm), height: px(r.settings.cardHeightMm), encoding: { kind: 'lossless' },
            };
            const canvas = await renderCardFace(job as unknown as Parameters<typeof renderCardFace>[0]);
            out.push({ name: r.name, from: 'export', ...look(canvas, r) });
            // The page prepares pictures in one piece only
            if (r.settings.dpi > 1200) continue;
            const url = URL.createObjectURL(blob);
            const answer = await prepare({
                uuid: r.name, url, unit: 'mm', apiBase: '', serverAvailable: false, bleedEdgeWidth: r.bleedMm, hasBuiltInBleed: false, bleedMode: r.withoutBleed ? 'none' : 'generate', existingBleedMm: 0,
                darkenMode: 0, fill: { type: r.settings.bleedFill ?? 'extend', color: null }, resample: r.settings.resampleFilter, ...r.settings,
            });
            URL.revokeObjectURL(url);
            if (!answer.exportBlob) throw new Error(`${r.name}: ${answer.error ?? 'nothing prepared'}`);
            const prepared = await createImageBitmap(answer.exportBlob);
            const copy = new OffscreenCanvas(prepared.width, prepared.height);
            copy.getContext('2d', { willReadFrequently: true })!.drawImage(prepared, 0, 0);
            out.push({ name: r.name, from: 'page', ...look(copy, r) });
        }
        worker.terminate();
        return out;
    }, RENDERS);

    expect(results).toHaveLength(RENDERS.length + RENDERS.filter((r) => r.settings.dpi <= 1200).length);
    for (const { name, from, seeThrough, neither, corners } of results) {
        expect.soft(seeThrough, `see-through pixels: ${name} (${from})`).toBe(0);
        expect.soft(neither, `pixels of no colour of the picture: ${name} (${from})`).toBe(0);
        // The border's red; the picture with opaque corners keeps what it has there
        const [r, g, b] = name.startsWith('square') ? [20, 160, 40] : [220, 30, 30];
        for (const corner of corners) {
            expect.soft(Math.max(Math.abs(corner[0] - r), Math.abs(corner[1] - g), Math.abs(corner[2] - b)), `a corner of the picture: ${name} (${from}) shows ${corner}`).toBeLessThanOrEqual(12);
        }
    }
});

test('a picture the page prepared by earlier rules, with a soft edge, is drawn again from its source, or used as it is when there is none', async ({ page }) => {
    await page.goto('/');
    const module = await page.request.get('/src/helpers/pdf/cardRender.ts');
    test.skip(!(module.headers()['content-type'] ?? '').includes('javascript'), 'needs the development server: a built app does not serve its source files');
    const seeThrough = await page.evaluate(async (settings) => {
        const { renderCardFace } = await import('/src/helpers/pdf/cardRender.ts');
        const [width, height] = [768, 1063];
        const file = async (w: number, h: number, inset: number) => {
            const canvas = new OffscreenCanvas(w, h);
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = 'rgb(220,30,30)';
            ctx.fillRect(0, 0, w, h);
            ctx.globalCompositeOperation = 'destination-out';
            ctx.fillStyle = 'rgba(0,0,0,0.5)';
            ctx.fillRect(inset, inset, w - 2 * inset, 3);
            return canvas.convertToBlob({ type: 'image/png' });
        };
        // As the page keeps it: the card with 1 mm of bleed, three rows half opaque just inside the cut
        const exportBlob = await file(width, height, 12);
        const shown = new OffscreenCanvas(width, height);
        shown.getContext('2d')!.drawImage(await createImageBitmap(exportBlob), 0, 0);
        const prepared = {
            exportBlob, displayBlob: await shown.convertToBlob({ type: 'image/webp', quality: 0.95 }), exportDpi: 300, exportBleedWidth: 1, generatedHasBuiltInBleed: false, generatedBleedMode: 'generate',
            generatedBleedFill: 'extend', generatedResample: 'lanczos-sharp', generatedCardKey: '', sourceWidth: 500, sourceHeight: 698,
        };
        const count = async (image: object) => {
            const job = {
                card: { uuid: 'p', name: 'p', order: 0, isUserUpload: true, imageId: 'p', hasBuiltInBleed: false }, image: { ...prepared, ...image },
                settings: {
                    dpi: 300, bleedEdge: true, bleedEdgeWidthMm: 1, withBleedSourceAmount: 3.175, darkenMode: 'none', resampleFilter: 'lanczos-sharp',
                    sourceSettings: { withBleedTargetMode: 'global', withBleedTargetAmount: 3.175, noBleedTargetMode: 'global', noBleedTargetAmount: 1 }, ...settings,
                },
                targetBleedMm: 1, width, height, encoding: { kind: 'lossless' },
            };
            const face = await renderCardFace(job as unknown as Parameters<typeof renderCardFace>[0]);
            const data = face.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height).data;
            let n = 0;
            for (let i = 3; i < data.length; i += 4) if (data[i] < 255) n++;
            return n;
        };
        const originalBlob = await file(500, 698, 0);
        const { EDGE_RULES } = await import('/src/helpers/pictureEdges.ts');
        return {
            withSource: await count({ originalBlob }), without: await count({ sourceUrl: '/no-such-picture.png' }),
            // Made by the rules of now, what is see-through in it is the picture's own
            byRulesOfNow: await count({ originalBlob, generatedEdges: EDGE_RULES }),
        };
    }, STANDARD);
    expect(seeThrough).toEqual({ withSource: 0, without: (768 - 24) * 3, byRulesOfNow: (768 - 24) * 3 });
});

test('a project whose pictures were prepared by earlier rules has the see-through ones prepared again when it is opened, and no other', async ({ page }) => {
    // The records are changed through the app's own database, which only a development server serves
    const module = await page.request.get('/src/db.ts');
    test.skip(!(module.headers()['content-type'] ?? '').includes('javascript'), 'needs the development server: a built app does not serve its source files');
    await openApp(page);
    const files = await page.evaluate(async () => {
        const file = async (soft: boolean) => {
            const canvas = new OffscreenCanvas(500, 698);
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = soft ? 'rgb(220,30,30)' : 'rgb(30,40,200)';
            ctx.fillRect(0, 0, 500, 698);
            if (soft) ctx.clearRect(0, 0, 500, 1);
            const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
            return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
        };
        return { soft: await file(true), solid: await file(false) };
    });
    await page.locator('input#upload-images-unified').setInputFiles(Object.entries(files).map(([name, data]) => ({ name: `${name}.png`, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') })));
    await waitForCardCount(page, 2);

    /** The two pictures' records: by which rules they were prepared, how many pixels of the display version are see-through, and the mark this test leaves */
    const records = () => page.evaluate(async () => {
        const { db } = await import('/src/db.ts');
        const out: Record<string, { rules?: number; seeThrough: number; marked: boolean } | undefined> = {};
        for (const card of await db.cards.toArray()) {
            const image = card.linkedFrontId || !card.imageId ? undefined : await db.images.get(card.imageId);
            if (!image?.displayBlob) continue;
            const shown = await createImageBitmap(image.displayBlob);
            const ctx = new OffscreenCanvas(shown.width, shown.height).getContext('2d')!;
            ctx.drawImage(shown, 0, 0);
            const { data } = ctx.getImageData(0, 0, shown.width, shown.height);
            let seeThrough = 0;
            for (let i = 3; i < data.length; i += 4) if (data[i] < 255) seeThrough++;
            out[card.name] = { rules: image.generatedEdges, seeThrough, marked: image.darknessFactor === 0.125 };
        }
        return out;
    });
    const now = { rules: 2, seeThrough: 0, marked: false };
    await expect.poll(records, { timeout: 60_000 }).toEqual({ soft: now, solid: now });

    // As earlier rules left them: no word of the rules, and the soft edge as it is in the file
    await page.evaluate(async () => {
        const { db } = await import('/src/db.ts');
        for (const card of await db.cards.toArray()) {
            const image = card.imageId && !card.linkedFrontId ? await db.images.get(card.imageId) : undefined;
            if (!image?.displayBlob) continue;
            const shown = await createImageBitmap(image.displayBlob);
            const canvas = new OffscreenCanvas(shown.width, shown.height);
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(shown, 0, 0);
            if (card.name === 'soft') ctx.clearRect(12, 12, shown.width - 24, 1);
            const { generatedEdges: _, ...record } = image;
            await db.images.put({ ...record, displayBlob: await canvas.convertToBlob({ type: 'image/webp', quality: 0.95 }), darknessFactor: 0.125 });
        }
    });
    const before = await records();
    expect(before.soft!.seeThrough).toBeGreaterThan(700);
    expect(before.solid).toEqual({ rules: undefined, seeThrough: 0, marked: true });

    await openApp(page);
    await expect.poll(async () => (await records()).soft, { timeout: 60_000 }).toEqual(now);
    expect((await records()).solid).toEqual(before.solid);
});

/** What a place of a printed face shows; in millimetres from the card's top left corner, so negative in the bleed */
type Shows = [x: number, y: number, what: 'clear' | 'red' | 'blue' | 'half red' | 'half blue' | 'blue, all but opaque'];
const RED_BLEED: Shows[] = [[31.5, -0.5, 'red'], [-0.5, 44, 'red']];
/** Inside the zone filled on a card with 2.5 mm corners but inside its cut, at the corner itself, and in the bleed beside it */
const AT_THE_CORNER: [number, number][] = [[0.95, 0.95], [0.2, 0.2], [-0.5, -0.5], [62.05, 87.05], [0.5, 87.5]];
const corner = (what: Shows[2]): Shows[] => AT_THE_CORNER.map(([x, y]) => [x, y, what]);

/** Pictures of 630 x 880 pixels, ten a millimetre, red where nothing else is said. The shapes are the person's: a source's pictures are cards */
const ON_PURPOSE: { picture: string; own: Shows[]; ofASource: Shows[] }[] = [
    { picture: 'corners rounded by 10 mm', own: [...corner('clear'), ...RED_BLEED, [2.2, 2.2, 'clear'], [4, 4, 'red'], [6, -0.5, 'clear']], ofASource: [...corner('red'), ...RED_BLEED, [2.2, 2.2, 'red'], [6, -0.5, 'red']] },
    { picture: 'corners cut off at 12 mm', own: [...corner('clear'), ...RED_BLEED, [5, 5, 'clear'], [7, 7, 'red']], ofASource: [...corner('red'), [5, 5, 'red'], ...RED_BLEED] },
    { picture: 'square notches of 8 mm', own: [...corner('clear'), ...RED_BLEED, [7, 7, 'clear'], [8.5, 8.5, 'red'], [7, -0.5, 'clear'], [9, -0.5, 'red']], ofASource: [...corner('red'), [7, 7, 'red'], ...RED_BLEED] },
    { picture: 'corners rounded by 6 mm', own: [...corner('red'), ...RED_BLEED], ofASource: [...corner('red'), ...RED_BLEED] },
    { picture: 'a round token', own: [...corner('clear'), [31.5, 10, 'clear'], [31.5, 44, 'red'], [31.5, -0.5, 'clear']], ofASource: [...corner('red'), [31.5, 10, 'clear'], [31.5, 44, 'red'], ...RED_BLEED] },
    { picture: 'a clear margin of 5 mm', own: [...corner('clear'), [2.5, 44, 'clear'], [6, 44, 'red'], [-0.5, 44, 'clear']], ofASource: [...corner('red'), [2.5, 44, 'clear'], [6, 44, 'red'], ...RED_BLEED] },
    { picture: 'a notch of 8 mm in one side', own: [...corner('red'), [31.5, 4, 'clear'], [31.5, 10, 'red'], [31.5, -0.5, 'clear'], [20, -0.5, 'red'], [31.5, 88.5, 'red']], ofASource: [...corner('red'), [31.5, 4, 'clear'], [31.5, 10, 'red'], ...RED_BLEED] },
    { picture: 'corners rounded by 3 mm, a scan', own: [...corner('red'), ...RED_BLEED, [3, -0.5, 'red']], ofASource: [...corner('red'), ...RED_BLEED, [3, -0.5, 'red']] },
    { picture: 'a window', own: [...corner('red'), ...RED_BLEED, [31.5, 30, 'clear'], [31.5, 70, 'red']], ofASource: [...corner('red'), [31.5, 30, 'clear'], [31.5, 70, 'red']] },
    { picture: 'a blue area at 254 of 255', own: [...corner('red'), ...RED_BLEED, [31.5, 30, 'blue, all but opaque'], [10.4, 12.4, 'blue, all but opaque'], [31.5, 70, 'red']], ofASource: [[31.5, 30, 'blue, all but opaque']] },
    { picture: 'a blue area at half opacity', own: [...corner('red'), ...RED_BLEED, [31.5, 30, 'half blue'], [10.4, 12.4, 'half blue'], [31.5, 70, 'red']], ofASource: [[31.5, 30, 'half blue']] },
    { picture: 'half see-through all over, half of it blue', own: [[31.5, 30, 'half blue'], [31.5, 70, 'half red'], [31.5, -0.5, 'half red'], [0.2, 0.2, 'half red']], ofASource: [[31.5, 30, 'half blue'], [31.5, 70, 'half red'], [31.5, -0.5, 'red']] },
];

test('what is see-through on purpose stays so, in its own colours; a source\'s pictures, and all when they are not kept clear, have such corners and the bleed filled', async ({ page }) => {
    await page.goto('/');
    const module = await page.request.get('/src/helpers/pdf/cardRender.ts');
    test.skip(!(module.headers()['content-type'] ?? '').includes('javascript'), 'needs the development server: a built app does not serve its source files');
    const seen = await page.evaluate(async ({ cases, standard }) => {
        const { renderCardFace } = await import('/src/helpers/pdf/cardRender.ts');
        const worker = new Worker('/src/helpers/bleed.webgl.worker.ts?worker_file&type=module', { type: 'module' });
        const prepare = (message: object) => new Promise<{ exportBlob?: Blob; error?: string }>((resolve, reject) => {
            worker.onmessage = (e) => resolve(e.data);
            worker.onerror = () => reject(new Error('the worker failed'));
            worker.postMessage(message);
        });
        const drawn = (kind: string): Promise<Blob> => {
            const w = 630, h = 880, canvas = new OffscreenCanvas(w, h);
            const ctx = canvas.getContext('2d')!;
            const [red, blue] = ['rgb(200,40,40)', 'rgb(30,40,200)'];
            ctx.fillStyle = red;
            ctx.beginPath();
            const far = Number(/(\d+) mm/.exec(kind)?.[1] ?? 0) * 10;
            if (kind.includes('rounded')) ctx.roundRect(0, 0, w, h, far);
            else if (kind.includes('cut off')) for (const [x, y] of [[far, 0], [w - far, 0], [w, far], [w, h - far], [w - far, h], [far, h], [0, h - far], [0, far]]) ctx.lineTo(x, y);
            else if (kind.includes('in one side')) { ctx.rect(0, 0, w, h); ctx.rect(275, 0, 80, far); }
            else if (kind.includes('notches')) { ctx.rect(far, 0, w - 2 * far, h); ctx.rect(0, far, w, h - 2 * far); }
            else if (kind.includes('token')) ctx.arc(w / 2, h / 2, 290, 0, Math.PI * 2);
            else if (kind.includes('margin')) ctx.rect(far, far, w - 2 * far, h - 2 * far);
            else ctx.rect(0, 0, w, h);
            ctx.fill(kind.includes('in one side') ? 'evenodd' : 'nonzero');
            const area: [number, number, number, number] = [100, 120, 430, 380];
            if (kind.includes('window') || kind.includes('blue')) ctx.clearRect(...area);
            if (kind.includes('blue')) {
                ctx.fillStyle = kind.includes('254') ? 'rgba(30,40,200,0.996)' : kind.includes('area at half') ? 'rgba(30,40,200,0.5)' : blue;
                ctx.fillRect(...area);
            }
            if (kind.includes('all over')) {
                ctx.globalCompositeOperation = 'destination-in';
                ctx.fillStyle = 'rgba(0,0,0,0.5)';
                ctx.fillRect(0, 0, w, h);
            }
            return canvas.convertToBlob({ type: 'image/png' });
        };
        const out: { name: string; shows: number[][] }[] = [];
        for (const { picture, own, ofASource } of cases) {
            const blob = await drawn(picture);
            for (const [whose, places, keepTransparency] of [['of the person\'s own', own, true], ['of the person\'s own, not kept clear', ofASource, false], ['of a source', ofASource, true]] as const) {
                const card = { uuid: 'c', name: 'c', order: 0, hasBuiltInBleed: false, isUserUpload: whose !== 'of a source', imageId: whose === 'of a source' ? 'https://cards.scryfall.io/png/front/a/b/abc.png' : 'upload' };
                const at = (canvas: OffscreenCanvas, dpi: number) => {
                    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
                    return places.map(([x, y]) => [...ctx.getImageData(Math.floor(((x + 1) / 25.4) * dpi), Math.floor(((y + 1) / 25.4) * dpi), 1, 1).data]);
                };
                for (const [how, dpi, resampleFilter] of [['export', 300, 'lanczos-sharp'], ['export, by the video card\'s own filter', 300, undefined], ['export, in tiles', 1500, 'lanczos-sharp'], ['export, in tiles by the video card\'s own filter', 1500, undefined]] as const) {
                    const px = (mm: number) => Math.round(((mm + 2) / 25.4) * dpi);
                    const job = {
                        card, image: { originalBlob: blob }, targetBleedMm: 1, width: px(63), height: px(88), encoding: { kind: 'lossless' },
                        settings: {
                            dpi, resampleFilter, keepTransparency, bleedEdge: true, bleedEdgeWidthMm: 1, withBleedSourceAmount: 3.175, darkenMode: 'none',
                            sourceSettings: { withBleedTargetMode: 'global', withBleedTargetAmount: 3.175, noBleedTargetMode: 'global', noBleedTargetAmount: 1 }, ...standard,
                        },
                    };
                    out.push({ name: `${picture}, ${whose} (${how})`, shows: at(await renderCardFace(job as unknown as Parameters<typeof renderCardFace>[0]), dpi) });
                }
                const url = URL.createObjectURL(blob);
                const answer = await prepare({
                    uuid: 'c', url, unit: 'mm', apiBase: '', serverAvailable: false, bleedEdgeWidth: 1, hasBuiltInBleed: false, bleedMode: 'generate', existingBleedMm: 0, dpi: 300,
                    darkenMode: 0, fill: { type: 'extend', color: null }, resample: 'lanczos-sharp', isPersons: whose === 'of the person\'s own', ...standard,
                });
                URL.revokeObjectURL(url);
                const prepared = await createImageBitmap(answer.exportBlob!);
                const copy = new OffscreenCanvas(prepared.width, prepared.height);
                copy.getContext('2d', { willReadFrequently: true })!.drawImage(prepared, 0, 0);
                out.push({ name: `${picture}, ${whose} (page)`, shows: at(copy, 300) });
            }
        }
        worker.terminate();
        return out;
    }, { cases: ON_PURPOSE, standard: STANDARD });

    expect(seen).toHaveLength(ON_PURPOSE.length * 15);
    const expected = { red: [200, 40, 40, 255], blue: [30, 40, 200, 255], 'half red': [200, 40, 40, 128], 'half blue': [30, 40, 200, 128], 'blue, all but opaque': [30, 40, 200, 254] };
    for (const { name, shows } of seen) {
        const { own, ofASource } = ON_PURPOSE.find(({ picture }) => name.startsWith(`${picture}, of`))!;
        for (const [i, [x, y, what]] of (name.includes(', of the person\'s own (') ? own : ofASource).entries()) {
            const place = `${name} at ${x}, ${y}: ${shows[i]}, not ${what}`;
            if (what === 'clear') expect.soft(shows[i][3], place).toBe(0);
            else for (let c = 0; c < 4; c++) expect.soft(Math.abs(shows[i][c] - expected[what][c]), place).toBeLessThanOrEqual(c === 3 && what !== 'half red' && what !== 'half blue' ? 0 : 6);
        }
    }
});

test('keeping transparent areas changes no pixel of a scan, of a source\'s picture, nor of an opaque one', async ({ page }) => {
    await page.goto('/');
    const module = await page.request.get('/src/helpers/pdf/cardRender.ts');
    test.skip(!(module.headers()['content-type'] ?? '').includes('javascript'), 'needs the development server: a built app does not serve its source files');
    const changed = await page.evaluate(async (standard) => {
        const { renderCardFace } = await import('/src/helpers/pdf/cardRender.ts');
        const drawn = (rounding: number, shape?: 'token'): Promise<Blob> => {
            const canvas = new OffscreenCanvas(745, 1040);
            const ctx = canvas.getContext('2d')!;
            const paint = ctx.createLinearGradient(0, 0, 745, 1040);
            for (let i = 0; i <= 40; i++) paint.addColorStop(i / 40, `hsl(${i * 47}, 70%, ${30 + (i % 3) * 20}%)`);
            ctx.fillStyle = paint;
            ctx.beginPath();
            if (shape) ctx.arc(372, 520, 340, 0, Math.PI * 2); else ctx.roundRect(0, 0, 745, 1040, rounding);
            ctx.fill();
            return canvas.convertToBlob({ type: 'image/png' });
        };
        const [scan, opaque, token] = [await drawn(35.4), await drawn(0), await drawn(0, 'token')];
        const own = { isUserUpload: true, imageId: 'upload' }, back = { isUserUpload: false, imageId: 'cardback_1766800000000_x1y2z3a' };
        const ofASource = { isUserUpload: false, imageId: 'https://cards.scryfall.io/png/front/a/b/abc.png' };
        const out: Record<string, number> = {};
        for (const [name, picture, whose] of [['a scan', scan, own], ['a scan, as a back', scan, back], ['opaque', opaque, own], ['a token of a source', token, ofASource], ['a token', token, own], ['a token, as a back', token, back]] as const) {
            for (const [dpi, bleedMm, resampleFilter, bleedFill] of [[300, 1, 'lanczos-sharp', 'extend'], [300, 0, 'lanczos-sharp', 'extend'], [300, 3, undefined, 'extend'], [300, 3, 'lanczos-sharp', 'mirror-soft'], [1500, 1, 'lanczos-sharp', 'mirror'], [1500, 1, undefined, 'extend']] as const) {
                const px = (mm: number) => Math.round(((mm + 2 * bleedMm) / 25.4) * dpi);
                const pixels = async (keepTransparency: boolean) => {
                    const job = {
                        card: { uuid: 'c', name: 'c', order: 0, hasBuiltInBleed: false, ...whose }, image: { originalBlob: picture }, targetBleedMm: bleedMm, width: px(63), height: px(88), encoding: { kind: 'lossless' },
                        settings: {
                            dpi, resampleFilter, bleedFill, keepTransparency, bleedEdge: bleedMm > 0, bleedEdgeWidthMm: bleedMm, withBleedSourceAmount: 3.175, darkenMode: 'none',
                            sourceSettings: { withBleedTargetMode: 'global', withBleedTargetAmount: 3.175, noBleedTargetMode: 'global', noBleedTargetAmount: 1 }, ...standard,
                        },
                    };
                    const face = await renderCardFace(job as unknown as Parameters<typeof renderCardFace>[0]);
                    return face.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, face.width, face.height).data;
                };
                const [on, off] = [await pixels(true), await pixels(false)];
                // (the video card gives the same render twice with a value here and there one level apart)
                let n = 0;
                for (let i = 0; i < on.length; i++) if (Math.abs(on[i] - off[i]) > 1) n++;
                out[`${name}, ${dpi} dpi, ${bleedMm} mm, ${bleedFill}, ${resampleFilter ?? 'bilinear'}`] = n / on.length;
            }
        }
        return out;
    }, STANDARD);
    expect(Object.keys(changed)).toHaveLength(36);
    for (const [name, share] of Object.entries(changed)) {
        // A token has its bleed and its corner zones clear or not: unless its card has neither
        if (name.startsWith('a token,') && !name.includes(' 0 mm')) expect.soft(share, name).toBeGreaterThan(0.02);
        else if (!name.startsWith('a token,')) expect.soft(share, name).toBe(0);
    }
});

test('a hole in a picture shown whole stays see-through', async ({ page }) => {
    await page.goto('/');
    const module = await page.request.get('/src/helpers/pdf/cardRender.ts');
    test.skip(!(module.headers()['content-type'] ?? '').includes('javascript'), 'needs the development server: a built app does not serve its source files');
    const share = await page.evaluate(async (settings) => {
        const { renderCardFace } = await import('/src/helpers/pdf/cardRender.ts');
        const canvas = new OffscreenCanvas(500, 698);
        const ctx = canvas.getContext('2d')!;
        ctx.fillRect(0, 0, 500, 698);
        ctx.clearRect(100, 100, 200, 300);
        const job = {
            card: { uuid: 'h', name: 'h', order: 0, isUserUpload: true, imageId: 'h', hasBuiltInBleed: false }, image: { originalBlob: await canvas.convertToBlob({ type: 'image/png' }) },
            settings: {
                dpi: 300, bleedEdge: true, bleedEdgeWidthMm: 1, withBleedSourceAmount: 3.175, darkenMode: 'none', resampleFilter: 'lanczos-sharp',
                sourceSettings: { withBleedTargetMode: 'global', withBleedTargetAmount: 3.175, noBleedTargetMode: 'global', noBleedTargetAmount: 1 }, ...settings,
            },
            targetBleedMm: 1, width: 720, height: 1039, encoding: { kind: 'lossless' },
        };
        const face = await renderCardFace(job as unknown as Parameters<typeof renderCardFace>[0]);
        const data = face.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, 720, 1039).data;
        let clear = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i] === 0) clear++;
        return clear / (((200 * 300) / (500 * 698)) * ((59 / 25.4) * 300) * ((59 * 698) / 500 / 25.4 * 300));
    }, whole);
    expect(share).toBeGreaterThan(0.98);
    expect(share).toBeLessThan(1.02);
});
