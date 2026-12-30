import { describe, it, expect } from 'vitest';
import {
    SHAPE_AMBIGUOUS, SHAPE_BLEED_AUTO, SHAPE_EXACT, SHAPE_TOLERANCE, aspectDeviation, cardAspects, classifyPicture, coverRect, detectBleed,
} from './cardDimensions';
import { CARD_SIZE_PRESETS, STANDARD_CARD_SIZE, cardSizePreset } from './cardSize';

const STD = STANDARD_CARD_SIZE;
const preset = (id: Parameters<typeof cardSizePreset>[0]) => cardSizePreset(id)!;

describe('the numbers the tolerances rest on', () => {
    it('are 2 %, 0.5 % and 0.5 %', () => {
        expect(SHAPE_TOLERANCE).toBe(0.02);
        expect(SHAPE_EXACT).toBe(0.005);
        expect(SHAPE_AMBIGUOUS).toBe(0.005);
    });

    it('standard card: 0.71591, with bleed 0.73503, 2.67 % apart', () => {
        const a = cardAspects(STD);
        expect(a.card).toBeCloseTo(0.71591, 5);
        expect(a.withBleed).toBeCloseTo(0.73503, 5);
        expect(aspectDeviation(a.withBleed, a.card)).toBeCloseTo(0.0267, 4);
    });

    it('catalogue scans and print-ready files are well inside 0.5 %', () => {
        const { card, withBleed } = cardAspects(STD);
        expect(aspectDeviation(745 / 1040, card)).toBeCloseTo(0.0006, 4);
        expect(aspectDeviation(672 / 936, card)).toBeCloseTo(0.0028, 4);
        expect(aspectDeviation(488 / 680, card)).toBeCloseTo(0.0024, 4);
        expect(aspectDeviation(816 / 1110, withBleed)).toBeCloseTo(0.00014, 5);
        for (const [w, h] of [[745, 1040], [672, 936], [488, 680]]) expect(aspectDeviation(w / h, card)).toBeLessThan(SHAPE_EXACT);
    });

    it('the nearest other preset is 4.2 % from the standard card, beyond 2 %', () => {
        expect(aspectDeviation(59 / 86, cardAspects(STD).card)).toBeCloseTo(0.0417, 4);
    });

    it('a picture made for a Poker card fits a Standard one and the other way round (0.23 %)', () => {
        const poker = preset('poker');
        expect(aspectDeviation(poker.widthMm / poker.heightMm, cardAspects(STD).card)).toBeCloseTo(0.0023, 4);
        // 750 x 1050 is 2.5 x 3.5 in at 300 dpi; 744 x 1039 is 63 x 88 mm at 300 dpi
        expect(classifyPicture(750, 1050, STD, false)).toMatchObject({ shape: 'card', exact: true });
        expect(classifyPicture(744, 1039, poker, false)).toMatchObject({ shape: 'card', exact: true });
        expect(classifyPicture(750, 1050, STD, undefined)).toMatchObject({ shape: 'card', hasBuiltInBleed: false });
        // With bleed too: 825 x 1125 is the Poker card with 1/8 in of bleed
        expect(classifyPicture(825, 1125, STD, true)).toMatchObject({ shape: 'card-with-bleed', exact: true });
    });
});

describe('classifyPicture', () => {
    it('reads the standard pictures as it always did', () => {
        expect(classifyPicture(630, 880, STD, undefined)).toEqual({ shape: 'card', hasBuiltInBleed: false, deviation: 0, exact: true });
        expect(classifyPicture(672, 936, STD, undefined)).toMatchObject({ shape: 'card', hasBuiltInBleed: false, exact: true });
        expect(classifyPicture(816, 1110, STD, undefined)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true, exact: true });
        expect(classifyPicture(3811, 5277, STD, undefined)).toMatchObject({ shape: 'card', hasBuiltInBleed: false });
    });

    it('compares a declared picture with what it declares only', () => {
        // A print-ready file declared "no bleed" is 2.67 % off the card: another shape
        expect(classifyPicture(816, 1110, STD, false)).toMatchObject({ shape: 'other', hasBuiltInBleed: false });
        // A scan declared "with bleed" is 2.6 % off the bleed shape and 0.06 % off the card: the card's shape, drawn without bleed
        expect(classifyPicture(745, 1040, STD, true)).toMatchObject({ shape: 'card', hasBuiltInBleed: false, exact: true });
        expect(classifyPicture(745, 1040, STD, false)).toMatchObject({ shape: 'card', hasBuiltInBleed: false });
        expect(classifyPicture(816, 1110, STD, true)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true });
    });

    it('reads built-in bleed automatically only within 0.75 % of the bleed shape (0.7295 to 0.7405 on the standard card)', () => {
        const { card, withBleed } = cardAspects(STD);
        expect(SHAPE_BLEED_AUTO).toBe(0.0075);
        expect(withBleed * (1 - SHAPE_BLEED_AUTO)).toBeCloseTo(0.7295, 4);
        expect(withBleed * (1 + SHAPE_BLEED_AUTO)).toBeCloseTo(0.7405, 4);
        const at = (aspect: number) => classifyPicture(aspect * 100000, 100000, STD, undefined);
        expect(at(0.7290)).toMatchObject({ shape: 'card', hasBuiltInBleed: false });
        expect(at(0.7300)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true });
        expect(at(0.7400)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true });
        // Past the bleed shape by more than that it is neither: 0.7410 is 3.5 % from the card
        expect(at(0.7410)).toMatchObject({ shape: 'other', hasBuiltInBleed: false });
        // The midpoint of the two shapes (0.7255) is the card's, as is everything up to 2 % from it (0.7302 would be, were it not the bleed shape's)
        expect(at((card + withBleed) / 2)).toMatchObject({ shape: 'card', hasBuiltInBleed: false });
        expect(at(0.7280)).toMatchObject({ shape: 'card', hasBuiltInBleed: false, exact: false });
    });

    it('reads print-ready files as carrying bleed and pictures between the two shapes as having none', () => {
        // From print templates: on the bleed shape to within 0.33 %
        expect(classifyPicture(816, 1110, STD, undefined)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true });
        expect(classifyPicture(822, 1122, STD, undefined)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true });
        expect(classifyPicture(825, 1125, preset('poker'), undefined)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true, exact: true });
        // A 600 x 825 catalogue picture: 1.05 % from the bleed shape, 1.59 % from the card. No bleed; covered and trimmed
        const catalogue = classifyPicture(600, 825, STD, undefined);
        expect(catalogue).toMatchObject({ shape: 'card', hasBuiltInBleed: false, exact: false });
        expect(catalogue.deviation).toBeCloseTo(0.0159, 4);
        expect(aspectDeviation(600 / 825, cardAspects(STD).withBleed)).toBeCloseTo(0.0105, 3);
        // A high-resolution scan a little off the card
        expect(classifyPicture(3811, 5277, STD, undefined)).toMatchObject({ shape: 'card', hasBuiltInBleed: false });
    });

    it('reads a card-shaped picture as the card on cards whose two shapes are close (both conditions: near the bleed shape and nearer to it)', () => {
        // Cards whose shape and bleed shape are 0.5 % to 1.5 % apart: a picture exactly the card's shape is within 0.75 % of the bleed shape too
        for (const [w, h] of [[70, 75], [80, 88], [200, 250], [250, 350]]) {
            const card = { widthMm: w, heightMm: h };
            const apart = aspectDeviation(cardAspects(card).withBleed, cardAspects(card).card);
            expect(apart).toBeGreaterThan(SHAPE_AMBIGUOUS);
            expect(apart).toBeLessThan(SHAPE_BLEED_AUTO);
            const px = (mm: number) => Math.round((mm / 25.4) * 600);
            expect(classifyPicture(px(w), px(h), card, undefined)).toMatchObject({ shape: 'card', hasBuiltInBleed: false, exact: true });
            // And one exactly the bleed shape still carries bleed
            expect(classifyPicture(px(w + 6.35), px(h + 6.35), card, undefined)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true });
        }
        // Half way between the two shapes the picture is the card's (not nearer to the bleed shape)
        const card = { widthMm: 80, heightMm: 88 };
        const mid = (cardAspects(card).card + cardAspects(card).withBleed) / 2;
        expect(classifyPicture(Math.round(mid * 100000) - 20, 100000, card, undefined).hasBuiltInBleed).toBe(false);
        expect(classifyPicture(Math.round(mid * 100000) + 20, 100000, card, undefined).hasBuiltInBleed).toBe(true);
    });

    it('takes a picture declared "with bleed" that is the card\'s shape as the card without bleed', () => {
        // A card-shaped custom back is always stored as "with bleed": it is not print-ready, and it is not another shape
        expect(classifyPicture(745, 1040, STD, true)).toEqual({ shape: 'card', hasBuiltInBleed: false, deviation: aspectDeviation(745 / 1040, 63 / 88), exact: true });
        expect(classifyPicture(827, 1417, preset('tarot'), true)).toMatchObject({ shape: 'card', hasBuiltInBleed: false });
        // Up to 2 % from the card (620 x 880 is 1.6 % off it and 4.1 % off the bleed shape)
        expect(classifyPicture(620, 880, STD, true)).toMatchObject({ shape: 'card', hasBuiltInBleed: false, exact: false });
        // Within 2 % of the bleed shape the declaration stands, whichever shape is nearer
        expect(classifyPicture(600, 825, STD, true)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true });
        expect(classifyPicture(816, 1110, STD, true)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true });
        expect(classifyPicture(745, 1040, preset('japanese'), true)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true });
        expect(classifyPicture(827, 827, preset('square'), true)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true });
        // Neither shape: another shape
        expect(classifyPicture(1000, 1000, STD, true)).toMatchObject({ shape: 'other', hasBuiltInBleed: false });
        // A picture declared "no bleed" is compared with the card only, as before
        expect(classifyPicture(816, 1110, STD, false)).toMatchObject({ shape: 'other', hasBuiltInBleed: false });
    });

    it('keeps the orientation: a landscape picture on a portrait card is another shape', () => {
        expect(classifyPicture(880, 630, STD, undefined)).toMatchObject({ shape: 'other', hasBuiltInBleed: false });
        expect(classifyPicture(1110, 816, STD, undefined)).toMatchObject({ shape: 'other', hasBuiltInBleed: false });
        expect(classifyPicture(880, 630, { widthMm: 88, heightMm: 63 }, undefined)).toMatchObject({ shape: 'card', exact: true });
    });

    it('calls a picture more than 2 % off another shape, whatever its flag', () => {
        for (const declared of [true, false, undefined]) {
            expect(classifyPicture(1000, 1000, STD, declared)).toMatchObject({ shape: 'other', hasBuiltInBleed: false, exact: false });
            expect(classifyPicture(2000, 1000, STD, declared)).toMatchObject({ shape: 'other', hasBuiltInBleed: false });
            expect(classifyPicture(600, 1200, STD, declared)).toMatchObject({ shape: 'other', hasBuiltInBleed: false });
        }
        // The other-shape deviation of an automatic picture is from the nearer shape
        expect(classifyPicture(1000, 1000, STD, undefined).deviation).toBeCloseTo(1 / cardAspects(STD).withBleed - 1, 6);
    });

    it('tells a Standard picture from a Japanese card and the other way round', () => {
        const japanese = preset('japanese');
        expect(classifyPicture(745, 1040, japanese, false)).toMatchObject({ shape: 'other' });
        expect(aspectDeviation(745 / 1040, cardAspects(japanese).card)).toBeCloseTo(0.0442, 4);
        // 697 x 1016 is 59 x 86 mm at 300 dpi
        expect(classifyPicture(697, 1016, japanese, undefined)).toMatchObject({ shape: 'card', exact: true });
        expect(classifyPicture(697, 1016, STD, false)).toMatchObject({ shape: 'other' });
    });

    it('read automatically, a Standard scan on a Japanese card is another shape, not a print-ready file', () => {
        // 59 x 86 with 1/8 inch of bleed is 65.35 x 92.35 (0.7076); a Standard scan is 0.7163:
        // 1.23 % from that bleed shape (more than 0.75 %) and 4.4 % from the card.
        const japanese = preset('japanese');
        expect(aspectDeviation(745 / 1040, cardAspects(japanese).withBleed)).toBeCloseTo(0.0123, 4);
        const r = classifyPicture(745, 1040, japanese, undefined);
        expect(r).toMatchObject({ shape: 'other', hasBuiltInBleed: false, exact: false });
        // Declared "with bleed" by hand it is taken at its word (within 2 % of the bleed shape)
        expect(classifyPicture(745, 1040, japanese, true)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true });
    });

    it('between 0.5 % and 2 % the picture is that shape, without being "exact"', () => {
        // 600 x 825 on a standard card: 1.59 % off
        const r = classifyPicture(600, 825, STD, false);
        expect(r.shape).toBe('card');
        expect(r.deviation).toBeCloseTo(0.0159, 4);
        expect(r.exact).toBe(false);
        // 0.5 % exactly is still exact; a hair more is not
        const card = cardAspects(STD).card;
        expect(classifyPicture(card * 1.005 * 1e6, 1e6, STD, false).exact).toBe(true);
        expect(classifyPicture(card * 1.0051 * 1e6, 1e6, STD, false).exact).toBe(false);
        expect(classifyPicture(card * 1.02 * 1e6, 1e6, STD, false).shape).toBe('card');
        expect(classifyPicture(card * 1.0201 * 1e6, 1e6, STD, false).shape).toBe('other');
    });

    it('uses the bleed a picture declares, not always 1/8 inch', () => {
        // A file with 2 mm of bleed: 67 x 92 mm
        expect(classifyPicture(670, 920, STD, true, 2)).toMatchObject({ shape: 'card-with-bleed', exact: true });
        // 5 mm of bleed is 1.35 % from the 1/8 inch shape, exact for its own
        expect(classifyPicture(730, 980, STD, true, 5)).toMatchObject({ shape: 'card-with-bleed', exact: true });
        expect(classifyPicture(730, 980, STD, true).exact).toBe(false);
        // Declared with bleed but none to trim: compared with the card itself
        expect(classifyPicture(630, 880, STD, true, 0)).toMatchObject({ shape: 'card-with-bleed', deviation: 0 });
    });

    it('on near-square cards an automatic picture has no bleed (the two shapes are within 0.5 %)', () => {
        const square = preset('square');
        const large = preset('large-square');
        expect(aspectDeviation(cardAspects(square).withBleed, cardAspects(square).card)).toBe(0);
        expect(classifyPicture(900, 900, square, undefined)).toMatchObject({ shape: 'card', hasBuiltInBleed: false });
        expect(classifyPicture(900, 900, large, undefined)).toMatchObject({ shape: 'card', hasBuiltInBleed: false });
        // Declared, it keeps what it declares
        expect(classifyPicture(900, 900, square, true)).toMatchObject({ shape: 'card-with-bleed', hasBuiltInBleed: true });
        // 70 x 73 mm: the bleed moves the ratio by 0.34 %, still ambiguous
        const nearSquare = { widthMm: 70, heightMm: 73 };
        expect(aspectDeviation(cardAspects(nearSquare).withBleed, cardAspects(nearSquare).card)).toBeLessThan(SHAPE_AMBIGUOUS);
        expect(classifyPicture(764, 794, nearSquare, undefined).hasBuiltInBleed).toBe(false);
    });

    it('every preset recognises its own picture, with and without bleed, at 300 dpi', () => {
        const px = (mm: number) => Math.round((mm / 25.4) * 300);
        for (const p of CARD_SIZE_PRESETS) {
            expect(classifyPicture(px(p.widthMm), px(p.heightMm), p, false)).toMatchObject({ shape: 'card', exact: true });
            expect(classifyPicture(px(p.widthMm + 6.35), px(p.heightMm + 6.35), p, true)).toMatchObject({ shape: 'card-with-bleed', exact: true });
        }
    });

    it('a picture whose size is not known is the shape it declares, never another', () => {
        expect(classifyPicture(undefined, undefined, STD, true)).toEqual({ shape: 'card-with-bleed', hasBuiltInBleed: true, deviation: 0, exact: true });
        expect(classifyPicture(0, 100, STD, false)).toEqual({ shape: 'card', hasBuiltInBleed: false, deviation: 0, exact: true });
        expect(classifyPicture(100, 0, STD, undefined)).toMatchObject({ shape: 'card', hasBuiltInBleed: false });
    });
});

describe('detectBleed (automatic upload)', () => {
    it('should return false (no bleed) for exact standard aspect ratio', () => {
        expect(detectBleed(630, 880, STD)).toBe(false);
    });

    it('should return false (no bleed) for catalogue scans (approx standard)', () => {
        expect(detectBleed(672, 936, STD)).toBe(false);
    });

    it('should return true (has bleed) for print-ready images', () => {
        expect(detectBleed(816, 1110, STD)).toBe(true);
    });

    it('no longer calls every other shape "bleed": a square or wide picture has none', () => {
        expect(detectBleed(1000, 1000, STD)).toBe(false);
        expect(detectBleed(2000, 1000, STD)).toBe(false);
    });

    it('keeps the orientation', () => {
        expect(detectBleed(880, 630, STD)).toBe(false);
        expect(detectBleed(1110, 816, STD)).toBe(false);
        expect(detectBleed(1110, 816, { widthMm: 88, heightMm: 63 })).toBe(true);
    });

    it('should handle zero dimension inputs gracefully', () => {
        expect(detectBleed(0, 100, STD)).toBe(false);
        expect(detectBleed(100, 0, STD)).toBe(false);
    });

    it('a high-resolution scan a little off the card stays "no bleed"', () => {
        // 0.7222: 0.9 % from the card, 1.7 % from the bleed shape
        expect(detectBleed(3811, 5277, STD)).toBe(false);
    });

    it('a picture between the two shapes has no bleed; a template-made one has', () => {
        expect(detectBleed(600, 825, STD)).toBe(false);
        expect(detectBleed(822, 1122, STD)).toBe(true);
        expect(detectBleed(825, 1125, preset('poker'))).toBe(true);
        expect(detectBleed(745, 1040, preset('japanese'))).toBe(false);
    });

    it('follows the card size', () => {
        const tarot = preset('tarot');
        const px = (mm: number) => Math.round((mm / 25.4) * 300);
        expect(detectBleed(px(70), px(120), tarot)).toBe(false);
        expect(detectBleed(px(76.35), px(126.35), tarot)).toBe(true);
        expect(detectBleed(816, 1110, tarot)).toBe(false);
    });
});

describe('coverRect', () => {
    it('leaves a picture within 0.5 % of the box alone', () => {
        expect(coverRect(745, 1040, 63 / 88)).toBeNull();
        expect(coverRect(672, 936, 63 / 88)).toBeNull();
        expect(coverRect(764, 1058, 65 / 90)).toBeNull();
    });

    it('trims a 600 x 825 picture on a standard card by about half a millimetre each side, in proportion', () => {
        const r = coverRect(600, 825, 63 / 88)!;
        expect(r).toEqual({ x: 4, y: 0, width: 591, height: 825 });
        // What is kept is the card's shape to within a pixel
        expect(aspectDeviation(r.width / r.height, 63 / 88)).toBeLessThan(0.001);
        // 9 of 600 pixels across 63 mm: 0.47 mm from each side
        const trimmedMm = ((600 - r.width) / 2) * (63 / r.width);
        expect(trimmedMm).toBeGreaterThan(0.4);
        expect(trimmedMm).toBeLessThan(0.55);
    });

    it('trims the longer side, centred', () => {
        expect(coverRect(1000, 1000, 63 / 88)).toEqual({ x: 142, y: 0, width: 716, height: 1000 });
        expect(coverRect(600, 1200, 63 / 88)).toEqual({ x: 0, y: 181, width: 600, height: 838 });
        const r = coverRect(1400, 1000, 1)!;
        expect(r).toEqual({ x: 200, y: 0, width: 1000, height: 1000 });
    });

    it('never asks for more than the picture has, nor for nothing', () => {
        expect(coverRect(1, 1000, 1)).toEqual({ x: 0, y: 499, width: 1, height: 1 });
        expect(coverRect(0, 100, 1)).toBeNull();
        expect(coverRect(100, 100, 0)).toBeNull();
    });
});

describe('pictures the app ships', () => {
    it('reads the built-in default back (1104 x 1616, 0.683) as another shape on a standard card', () => {
        // 4.6 % off the standard card; 0.4 % off a 59 x 86 one
        expect(classifyPicture(1104, 1616, STD, false).shape).toBe('other');
        expect(classifyPicture(1104, 1616, preset('japanese'), false).shape).toBe('card');
    });
});
