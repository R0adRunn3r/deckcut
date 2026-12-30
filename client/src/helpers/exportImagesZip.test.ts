import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Global settings as the export reads them from the settings store
const baseSettings = vi.hoisted(() => ({
    dpi: 300,
    darkenMode: 'none',
    darkenContrast: 2.0,
    darkenEdgeWidth: 0.1,
    darkenAmount: 1.0,
    darkenBrightness: -50,
    darkenAutoDetect: true,
    darkenApplyToScryfall: true,
    darkenApplyToMpc: false,
    darkenApplyToUploads: false,
    darkenApplyToCardbacks: false,
    cardWidthMm: 63,
    cardHeightMm: 88,
    cardCornerRadiusMm: 2.5,
}));

// Use vi.hoisted for mock functions to ensure they are available for module mocks
const mocks = vi.hoisted(() => ({
    file: vi.fn(),
    generateAsync: vi.fn().mockResolvedValue(new Blob(['zip-content'])),
    saveAs: vi.fn(),
    dbPut: vi.fn(),
    dbGet: vi.fn(),
    getState: vi.fn(() => baseSettings),
    hasAdvancedOverrides: vi.fn(),
    overridesToRenderParams: vi.fn(),
    renderCardWithOverridesWorker: vi.fn(),
    renderBleedCanvasDirect: vi.fn(),
}));

// Mock JSZip
vi.mock('jszip', () => {
    return {
        default: class MockJSZip {
            file = mocks.file;
            generateAsync = mocks.generateAsync;
        },
    };
});

// Mock file-saver
vi.mock('file-saver', () => ({
    saveAs: mocks.saveAs,
}));

// Mock DB
vi.mock('@/db', () => ({
    db: {
        effectCache: {
            put: mocks.dbPut,
        },
        images: {
            get: mocks.dbGet,
        }
    },
}));

// Mock Settings Store
vi.mock('@/store/settings', () => ({
    useSettingsStore: {
        getState: mocks.getState,
    },
}));

// Mock Worker Helpers
vi.mock('./cardCanvasWorker', () => ({
    hasAdvancedOverrides: mocks.hasAdvancedOverrides,
    overridesToRenderParams: mocks.overridesToRenderParams,
    renderCardWithOverridesWorker: mocks.renderCardWithOverridesWorker,
}));

vi.mock('./webglImageProcessing', () => ({
    renderBleedCanvasDirect: mocks.renderBleedCanvasDirect,
}));

// Mock Constants
vi.mock('@/constants', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/constants')>()),
    API_BASE: 'http://localhost:3000',
}));

import { ExportImagesZip, ExportImagesIndividual, imagesExportResult } from './exportImagesZip';
import type { CardOption } from '../../../shared/types';
import type { Image as ImageType } from '@/db';

describe('exportImagesZip', () => {
    // Setup global browser mocks
    const originalFetch = global.fetch;
    const originalCreateImageBitmap = global.createImageBitmap;

    beforeEach(async () => {
        vi.clearAllMocks();
        const { overridesToRenderParams } = await vi.importActual<typeof import('./cardCanvasWorker')>('./cardCanvasWorker');
        mocks.overridesToRenderParams.mockImplementation(overridesToRenderParams);

        // Default mock implementations
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            blob: async () => new Blob(['image-content'], { type: 'image/png' }),
        });

        global.createImageBitmap = vi.fn().mockResolvedValue({
            close: vi.fn(),
            width: 100,
            height: 100,
        });

        mocks.getState.mockReturnValue({ ...baseSettings });
        mocks.hasAdvancedOverrides.mockReturnValue(false);
        mocks.renderBleedCanvasDirect.mockResolvedValue({
            convertToBlob: vi.fn().mockResolvedValue(new Blob(['custom-darkened'], { type: 'image/png' })),
        });
    });

    afterEach(() => {
        global.fetch = originalFetch;
        global.createImageBitmap = originalCreateImageBitmap;
    });

    const createMockCard = (overrides: Partial<CardOption> = {}): CardOption => ({
        id: 'card-1',
        name: 'Test Card',
        count: 1,
        ...overrides,
    } as unknown as CardOption);

    const createMockImage = (overrides: Partial<ImageType> = {}): ImageType => ({
        id: 'img-1',
        sourceUrl: 'https://example.com/image.png',
        ...overrides,
    } as unknown as ImageType);

    describe('imagesExportResult', () => {
        const standard = { cardWidthMm: 63, cardHeightMm: 88 };
        it('has no notice when the files are at the resolution asked for', () => {
            for (const dpi of [300, 600, 900, 1200]) {
                expect(imagesExportResult(9, { dpi, ...standard })).toEqual({ files: 9, dpi, askedDpi: dpi, notice: null });
            }
        });
        it('says so when pictures are prepared below the resolution asked for', () => {
            // A card too large to prepare in one piece at 1200 DPI
            const tall = imagesExportResult(4, { dpi: 1200, cardWidthMm: 70, cardHeightMm: 120 });
            expect(tall).toMatchObject({ files: 4, dpi: 900, askedDpi: 1200 });
            expect(tall.notice).toBe('Images saved at 900 DPI, not 1200: they are the pictures prepared for the page, which stop at 900 DPI for cards of this size. Export a PDF for the full 1200 DPI.');
            // The same card at 900 is at what was asked
            expect(imagesExportResult(4, { dpi: 900, cardWidthMm: 70, cardHeightMm: 120 }).notice).toBeNull();
            // Above 1200 on any card
            expect(imagesExportResult(1, { dpi: 3600, ...standard })).toMatchObject({ dpi: 1200, askedDpi: 3600 });
            expect(imagesExportResult(1, { dpi: 3600, ...standard }).notice).toContain('1200 DPI, not 3600');
            // A sheet-sized card
            expect(imagesExportResult(1, { dpi: 600, cardWidthMm: 208, cardHeightMm: 295 })).toMatchObject({ dpi: 300, askedDpi: 600 });
        });
        it('says how many cards gave no file, before anything else', () => {
            expect(imagesExportResult(8, { dpi: 900, ...standard }, 1).notice).toBe('One card has no picture, so there is no file for it.');
            expect(imagesExportResult(0, { dpi: 900, ...standard }, 3).notice).toBe('3 cards have no picture, so there are no files for them.');
            expect(imagesExportResult(1, { dpi: 3600, ...standard }, 2).notice).toMatch(/^2 cards have no picture, so there are no files for them\. Images saved at 1200 DPI, not 3600/);
        });
        it('says nothing when no file was saved', () => {
            expect(imagesExportResult(0, { dpi: 2400, ...standard }).notice).toBeNull();
        });
    });

    describe('ExportImagesZip', () => {
        it('should create and save a zip file with no cards', async () => {
            await ExportImagesZip({ cards: [], images: [] });
            expect(mocks.saveAs).toHaveBeenCalledWith(expect.any(Blob), expect.stringMatching(/card_images_.*\.zip/));
        });

        it('says which part of the cards has no file: waiting, not found or not loaded, not a back left blank', async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => { });
            global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 404 });
            const cards = [
                createMockCard({ imageId: 'img-1' }), createMockCard({ imageId: 'img-2' }), createMockCard({ awaitsChoice: true }),
                createMockCard({ lookupError: 'Card not found.' }), createMockCard({ imageId: 'cardback_builtin_blank' }),
            ];
            const images = [createMockImage({ exportBlob: new Blob(['x']) }), createMockImage({ id: 'img-2' }), createMockImage({ id: 'cardback_builtin_blank', sourceUrl: '' })];
            expect(await ExportImagesZip({ cards, images })).toMatchObject({ files: 1, notice: '3 cards have no picture, so there are no files for them.' });
            expect(await ExportImagesIndividual({ cards: cards.slice(0, 1), images })).toMatchObject({ files: 1, notice: null });
        });

        it('should export a single card using sourceUrl', async () => {
            const card = createMockCard({ imageId: 'img-1' });
            const image = createMockImage({ id: 'img-1' });

            await ExportImagesZip({ cards: [card], images: [image] });

            // Should fetch the image
            expect(global.fetch).toHaveBeenCalledWith(
                expect.stringContaining('http://localhost:3000/api/cards/images/proxy') // other host + server: proxied
            );
            // Should add to zip
            expect(mocks.file).toHaveBeenCalledWith(
                '001 - Test Card.png',
                expect.any(Blob)
            );
            // Should save zip
            expect(mocks.saveAs).toHaveBeenCalled();
        });

        it('should export a single card using originalBlob if available and no overrides', async () => {
            const blob = new Blob(['blob-content'], { type: 'image/jpeg' });
            const card = createMockCard({ imageId: 'img-1', isUserUpload: true }); // user upload = no proxy
            const image = createMockImage({ id: 'img-1', originalBlob: blob, sourceUrl: '' });

            await ExportImagesZip({ cards: [card], images: [image] });

            expect(global.fetch).not.toHaveBeenCalled();
            expect(mocks.file).toHaveBeenCalledWith(
                '001 - Test Card.jpg',
                blob
            );
        });

        it('should handle filename deduplication', async () => {
            const card1 = createMockCard({ name: 'Forest', imageId: 'img-1' });
            const card2 = createMockCard({ name: 'Forest', imageId: 'img-1' });
            const image = createMockImage({ id: 'img-1' });

            await ExportImagesZip({ cards: [card1, card2], images: [image] });

            expect(mocks.file).toHaveBeenCalledWith('001 - Forest.png', expect.any(Blob));
            expect(mocks.file).toHaveBeenCalledWith('002 - Forest (2).png', expect.any(Blob));
        });

        it('should use exportBlob when available', async () => {
            const exportBlob = new Blob(['processed'], { type: 'image/png' });
            const card = createMockCard({ imageId: 'img-1' });
            const image = createMockImage({ id: 'img-1', exportBlob });

            await ExportImagesZip({ cards: [card], images: [image] });

            expect(global.fetch).not.toHaveBeenCalled();
            expect(mocks.file).toHaveBeenCalledWith('001 - Test Card.png', exportBlob);
        });

        it('should apply advanced overrides', async () => {
            mocks.hasAdvancedOverrides.mockReturnValue(true);
            const renderedBlob = new Blob(['rendered'], { type: 'image/png' });
            mocks.renderCardWithOverridesWorker.mockResolvedValue(renderedBlob);

            const exportBlob = new Blob(['base'], { type: 'image/png' });
            const card = createMockCard({ imageId: 'img-1', overrides: { brightness: 1.2 } });
            const image = createMockImage({ id: 'img-1', exportBlob });

            await ExportImagesZip({ cards: [card], images: [image] });

            expect(mocks.renderCardWithOverridesWorker).toHaveBeenCalled();
            expect(mocks.dbPut).toHaveBeenCalled(); // Should cache result
            expect(mocks.file).toHaveBeenCalledWith('001 - Test Card.png', renderedBlob);
        });

        it('keeps no adjusted picture for the PDF export when the pictures are prepared below the project resolution', async () => {
            mocks.hasAdvancedOverrides.mockReturnValue(true);
            mocks.renderCardWithOverridesWorker.mockResolvedValue(new Blob(['rendered'], { type: 'image/png' }));
            const card = createMockCard({ imageId: 'img-1', overrides: { brightness: 10 } });

            for (const [project, exportDpi] of [[{ dpi: 1800 }, 1200], [{ dpi: 1200, cardWidthMm: 70, cardHeightMm: 120 }, 900]] as const) {
                mocks.getState.mockReturnValue({ ...baseSettings, ...project });
                await ExportImagesZip({ cards: [card], images: [createMockImage({ id: 'img-1', exportBlob: new Blob(['base']), exportDpi })] });
            }
            expect(mocks.file).toHaveBeenCalledTimes(2);
            expect(mocks.dbPut).not.toHaveBeenCalled();
        });

        it('keeps no darkened picture for the PDF export, which would print it after darkening is switched off', async () => {
            mocks.hasAdvancedOverrides.mockReturnValue(true);
            mocks.renderCardWithOverridesWorker.mockResolvedValue(new Blob(['rendered'], { type: 'image/png' }));
            const image = createMockImage({ id: 'img-1', source: 'scryfall', exportBlob: new Blob(['base']), exportBlobDarkenAll: new Blob(['dark']), exportDpi: 300 });
            const keptWith = async (overrides: CardOption['overrides'], darkenMode: string) => {
                mocks.dbPut.mockClear();
                mocks.getState.mockReturnValue({ ...baseSettings, darkenMode });
                await ExportImagesZip({ cards: [createMockCard({ imageId: 'img-1', overrides })], images: [image] });
                return mocks.dbPut.mock.calls.length;
            };
            expect(await keptWith({ brightness: 10 }, 'none')).toBe(1);
            expect(await keptWith({ brightness: 10 }, 'darken-all')).toBe(0);
            expect(await keptWith({ brightness: 10, darkenUseGlobalSettings: false, darkenMode: 'darken-all' as never }, 'none')).toBe(0);
        });

        it.each([
            ['the picture', { imageId: 'img-1' }, { exportDpi: 600 }, 600],
            // A card back's record holds the resolution of its file
            ['a card back', { imageId: 'cardback_test' }, { exportDpi: 1500 }, 900],
        ])('sharpens at the resolution %s was prepared at', async (_what, card, picture, dpi) => {
            mocks.getState.mockReturnValue({ ...baseSettings, dpi: 900 });
            mocks.hasAdvancedOverrides.mockReturnValue(true);
            mocks.overridesToRenderParams.mockReturnValue({ sharpness: 2 });
            mocks.renderCardWithOverridesWorker.mockResolvedValue(new Blob(['rendered'], { type: 'image/png' }));
            const image = createMockImage({ id: card.imageId, exportBlob: new Blob(['base']), ...picture });

            await ExportImagesZip({ cards: [createMockCard({ ...card, overrides: { sharpness: 2 } })], images: [image] });

            expect(mocks.renderCardWithOverridesWorker).toHaveBeenCalledWith(expect.anything(), { sharpness: 2, dpi });
        });

        it('leaves the holo effect out of the files only when the card disables it for export', async () => {
            mocks.hasAdvancedOverrides.mockReturnValue(true);
            mocks.renderCardWithOverridesWorker.mockResolvedValue(new Blob(['rendered'], { type: 'image/png' }));
            const image = createMockImage({ id: 'img-1', exportBlob: new Blob(['base']) });
            for (const [holoExportMode, printed] of [[undefined, 'stars'], ['static', 'stars'], ['none', 'none']] as const) {
                await ExportImagesZip({ cards: [createMockCard({ imageId: 'img-1', overrides: { holoEffect: 'stars', holoExportMode } })], images: [image] });
                expect(mocks.renderCardWithOverridesWorker.mock.lastCall![1]).toMatchObject({ holoEffect: printed });
            }
        });

        it('keeps the undarkened bleed of a card back as wide as it was prepared, whatever the resolution of its file', async () => {
            mocks.getState.mockReturnValue({
                ...baseSettings, dpi: 600, darkenMode: 'darken-all', darkenAmount: 0.5, darkenApplyToCardbacks: true,
                bleedFill: 'solid', bleedSolidMode: 'fixed', bleedSolidColor: '#ff0000', withBleedSourceAmount: 3.175,
            } as never);
            global.createImageBitmap = vi.fn().mockResolvedValue({ close: vi.fn(), width: 1630, height: 2220 });
            const rect = vi.fn();
            const drawing = { save: vi.fn(), beginPath: vi.fn(), rect, clip: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn(), restore: vi.fn() };
            mocks.renderBleedCanvasDirect.mockResolvedValue({ width: 1630, height: 2220, getContext: () => drawing, convertToBlob: async () => new Blob(['darkened'], { type: 'image/png' }) });
            const back = createMockCard({ imageId: 'cardback_test', source: 'cardback', hasBuiltInBleed: false });
            const image = createMockImage({ id: 'cardback_test', source: 'cardback', exportBlob: new Blob(['base']), exportBleedWidth: 3, exportDpi: 1200 });

            await ExportImagesZip({ cards: [back], images: [image] });

            // 3 mm at 600 dpi
            expect(rect.mock.calls).toEqual([[0, 0, 1630, 2220], [71, 71, 1630 - 142, 2220 - 142]]);
        });

        it('should handle darken modes correctly', async () => {
            const exportBlob = new Blob(['normal'], { type: 'image/png' });
            const exportBlobDarkened = new Blob(['darkened'], { type: 'image/png' });

            // A per-card darken mode only applies when the card opts out of the global settings
            const card = createMockCard({ imageId: 'img-1', overrides: { darkenMode: 'darken-all', darkenUseGlobalSettings: false } });
            const image = createMockImage({
                id: 'img-1',
                exportBlob,
                exportBlobDarkened
            });

            await ExportImagesZip({ cards: [card], images: [image] });

            expect(mocks.file).toHaveBeenCalledWith('001 - Test Card.png', expect.any(Blob));
            // Blobs compare structurally, so check identity to be sure the darkened blob was picked
            expect(mocks.file.mock.calls[0][1]).toBe(exportBlobDarkened);
        });

        it('should darken cardbacks when "apply to card backs" is on', async () => {
            mocks.getState.mockReturnValue({ ...baseSettings, darkenMode: 'contrast-edges', darkenApplyToCardbacks: true });
            const exportBlob = new Blob(['normal'], { type: 'image/png' });
            const exportBlobContrastEdges = new Blob(['edges'], { type: 'image/png' });

            const card = createMockCard({ imageId: 'cardback_test', isUserUpload: true });
            const image = createMockImage({ id: 'cardback_test', source: 'cardback', exportBlob, exportBlobContrastEdges });

            await ExportImagesZip({ cards: [card], images: [image] });

            expect(mocks.file.mock.calls[0][1]).toBe(exportBlobContrastEdges);
        });

        it('should leave cardbacks undarkened when "apply to card backs" is off', async () => {
            mocks.getState.mockReturnValue({ ...baseSettings, darkenMode: 'contrast-edges', darkenApplyToCardbacks: false });
            const exportBlob = new Blob(['normal'], { type: 'image/png' });
            const exportBlobContrastEdges = new Blob(['edges'], { type: 'image/png' });

            const card = createMockCard({ imageId: 'cardback_test', isUserUpload: true });
            const image = createMockImage({ id: 'cardback_test', source: 'cardback', exportBlob, exportBlobContrastEdges });

            await ExportImagesZip({ cards: [card], images: [image] });

            expect(mocks.file.mock.calls[0][1]).toBe(exportBlob);
        });

        it('should render with the global darken settings when they differ from the pre-rendered ones', async () => {
            mocks.getState.mockReturnValue({ ...baseSettings, darkenMode: 'contrast-edges', darkenEdgeWidth: 0.08 });
            const exportBlob = new Blob(['normal'], { type: 'image/png' });
            const exportBlobContrastEdges = new Blob(['edges'], { type: 'image/png' });

            const card = createMockCard({ imageId: 'img-1', isUserUpload: true });
            const image = createMockImage({ id: 'img-1', source: 'scryfall', exportBlob, exportBlobContrastEdges });

            await ExportImagesZip({ cards: [card], images: [image] });

            expect(mocks.renderBleedCanvasDirect).toHaveBeenCalledWith(
                expect.anything(), 100, 100, expect.objectContaining({ darkenEdgeWidth: 0.08 })
            );
            expect(mocks.file.mock.calls[0][1]).not.toBe(exportBlobContrastEdges);
        });

        it('should skip cards with no image data', async () => {
            const card = createMockCard({ imageId: undefined });

            await ExportImagesZip({ cards: [card], images: [] });

            expect(mocks.file).not.toHaveBeenCalled();
        });

        it('should handle fetch errors gracefully', async () => {
            global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));
            const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });

            const card = createMockCard({ imageId: 'img-1' });
            const image = createMockImage({ id: 'img-1' });

            await ExportImagesZip({ cards: [card], images: [image] });

            expect(mocks.file).not.toHaveBeenCalled();
            expect(consoleSpy).toHaveBeenCalled();
            consoleSpy.mockRestore();
        });

        it('should handle 404 responses gracefully', async () => {
            global.fetch = vi.fn().mockResolvedValue({
                ok: false,
                status: 404,
                blob: async () => new Blob([''], { type: 'text/html' }),
            });
            const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });

            const card = createMockCard({ imageId: 'img-1' });
            const image = createMockImage({ id: 'img-1' });

            await ExportImagesZip({ cards: [card], images: [image] });

            expect(mocks.file).not.toHaveBeenCalled();
            expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Could not fetch'));
            expect(global.fetch).toHaveBeenCalledTimes(1);
            consoleSpy.mockRestore();
        });
    });

    describe('which files are made, and their names', () => {
        const front = (uuid: string, name: string, order: number, more: Partial<CardOption> = {}): CardOption =>
            ({ uuid, name, order, imageId: `img-${uuid}`, isUserUpload: false, ...more });
        const back = (of: string, name: string, order: number, more: Partial<CardOption> = {}): CardOption =>
            ({ uuid: `${of}-back`, name, order, imageId: 'back-shared', isUserUpload: false, linkedFrontId: of, ...more });
        /** A prepared picture for every picture the cards name */
        const picturesOf = (cards: CardOption[]) => [...new Set(cards.flatMap((card) => card.imageId ?? []))]
            .map((id) => createMockImage({ id, exportBlob: new Blob([id], { type: 'image/png' }) }));
        const zipOf = async (cards: CardOption[], images = picturesOf(cards)) => {
            mocks.file.mockClear();
            const result = await ExportImagesZip({ cards, images });
            return { result, names: mocks.file.mock.calls.map(([name]) => name as string) };
        };

        // As the page passes them: by stored order, a back sharing its front's and coming on either side of it
        const project = [
            back('a', 'Plain Back', 1), front('a', 'Lantern', 1),
            front('b', 'Harbour', 2), back('b', 'Plain Back', 2),
            back('c', 'Moth', 3, { imageId: 'img-moth' }), front('c', 'Caterpillar', 3),
            front('d', 'Windmill', 4), back('d', 'Plain Back', 4),
        ];
        const projectFiles = ['001 - Lantern.png', '002 - Harbour.png', '003 - Caterpillar.png', '003 - Moth (back).png', '004 - Windmill.png', 'Back - Plain Back.png'];

        it('numbers the fronts, puts a card\'s own back next to it and saves a shared back once', async () => {
            const { result, names } = await zipOf(project);
            expect(names).toEqual(projectFiles);
            expect(result).toMatchObject({ files: 6, notice: null });
        });

        it('makes the same files one by one', async () => {
            const result = await ExportImagesIndividual({ cards: project, images: picturesOf(project) });
            expect(mocks.saveAs.mock.calls.map(([, name]) => name as string).sort()).toEqual(projectFiles);
            expect(result).toMatchObject({ files: 6, notice: null });
        });

        it('keeps the list\'s order when a later picture is ready first', async () => {
            const cards = [front('a', 'Slow', 1), front('b', 'Quick', 2)];
            const images = [createMockImage({ id: 'img-a', sourceUrl: 'https://example.com/slow.png' }), ...picturesOf([cards[1]])];
            expect((await zipOf(cards, images)).names).toEqual(['001 - Slow.png', '002 - Quick.png']);
        });

        it('numbers the fronts as the page sorts them', async () => {
            mocks.getState.mockReturnValue({ ...baseSettings, sortBy: 'name', sortOrder: 'desc' } as typeof baseSettings);
            expect((await zipOf(project)).names).toEqual([
                '001 - Windmill.png', '002 - Lantern.png', '003 - Harbour.png', '004 - Caterpillar.png', '004 - Moth (back).png', 'Back - Plain Back.png',
            ]);
        });

        it('saves the back of the only card that has it next to that card', async () => {
            expect((await zipOf(project.slice(0, 2))).names).toEqual(['001 - Lantern.png', '001 - Plain Back (back).png']);
        });

        it('takes backs with one picture for one file only when they are adjusted the same way', async () => {
            const cards = (['a', 'b', 'c', 'd', 'e'] as const).flatMap((uuid, i) => [front(uuid, `Card ${uuid}`, i + 1), back(uuid, 'Plain Back', i + 1, {
                a: {}, b: { overrides: {} }, c: { overrides: { brightness: 10 } }, d: { overrides: { sepia: 1, contrast: 1.5 } }, e: { overrides: { contrast: 1.5, sepia: 1, brightness: undefined } },
            }[uuid])]);
            expect((await zipOf(cards)).names).toEqual([
                '001 - Card a.png', '002 - Card b.png', '003 - Card c.png', '003 - Plain Back (back).png', '004 - Card d.png', '005 - Card e.png',
                'Back - Plain Back.png', 'Back - Plain Back (2).png',
            ]);
        });

        it('never gives two shared backs one name', async () => {
            const names = ['Rose', 'rose', 'Rose (2)'];
            const cards = names.flatMap((name, i) => [2 * i, 2 * i + 1].flatMap((n) => [front(`f${n}`, `Card ${n}`, n), back(`f${n}`, name, n, { imageId: `back-${i}` })]));
            expect((await zipOf(cards)).names.slice(6)).toEqual(['Back - Rose.png', 'Back - rose (2).png', 'Back - Rose (2) (2).png']);
        });

        it('makes no file of a back left blank, and does not count it as missing', async () => {
            const blank = { imageId: 'cardback_builtin_blank' };
            const cards = [front('a', 'Lantern', 1), back('a', 'Blank', 1, blank), front('b', 'Harbour', 2), back('b', 'Blank', 2, blank)];
            const { result, names } = await zipOf(cards);
            expect(names).toEqual(['001 - Lantern.png', '002 - Harbour.png']);
            expect(result).toMatchObject({ files: 2, notice: null });
        });

        it('counts what gave no file: a front keeps its number, a shared back is one, backs without a picture are one each', async () => {
            const images = picturesOf(project).filter(({ id }) => id !== 'img-b' && id !== 'back-shared');
            const { result, names } = await zipOf(project, images);
            expect(names).toEqual(['001 - Lantern.png', '003 - Caterpillar.png', '003 - Moth (back).png', '004 - Windmill.png']);
            expect(result.notice).toBe('2 cards have no picture, so there are no files for them.');

            const waiting = [front('a', 'Lantern', 1), back('a', 'Asked', 1, { imageId: undefined }), front('b', 'Harbour', 2), back('b', 'Asked', 2, { imageId: undefined })];
            expect((await zipOf(waiting)).result.notice).toBe('2 cards have no picture, so there are no files for them.');
        });
    });

    describe('ExportImagesIndividual', () => {
        it('should export single files using saveAs', async () => {
            const card = createMockCard({ imageId: 'img-1' });
            const image = createMockImage({ id: 'img-1' });

            await ExportImagesIndividual({ cards: [card], images: [image] });

            expect(mocks.saveAs).toHaveBeenCalledWith(
                expect.any(Blob),
                '001 - Test Card.png'
            );
        });

        it('says what resolution the files have', async () => {
            const image = createMockImage({ id: 'img-1' });
            // At the project's resolution: nothing to say
            const same = await ExportImagesIndividual({ cards: [createMockCard({ imageId: 'img-1' })], images: [image] });
            expect(same).toEqual({ files: 1, dpi: 300, askedDpi: 300, notice: null });
            // Above the resolution pictures are prepared at: the files are below what was asked, and the export says so
            mocks.getState.mockReturnValue({ ...baseSettings, dpi: 2400 });
            const zip = await ExportImagesZip({ cards: [createMockCard({ imageId: 'img-1' })], images: [image] });
            expect(zip).toMatchObject({ files: 1, dpi: 1200, askedDpi: 2400 });
            expect(zip.notice).toContain('1200 DPI, not 2400');
        });

        it('should deduplicate filenames for individual downloads', async () => {
            const card1 = createMockCard({ name: 'Forest', imageId: 'img-1' });
            const card2 = createMockCard({ name: 'Forest', imageId: 'img-1' });
            const image = createMockImage({ id: 'img-1' });

            await ExportImagesIndividual({ cards: [card1, card2], images: [image] });

            expect(mocks.saveAs).toHaveBeenCalledWith(expect.any(Blob), '001 - Forest.png');
            expect(mocks.saveAs).toHaveBeenCalledWith(expect.any(Blob), '002 - Forest (2).png');
        });
    });
});
