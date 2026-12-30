import { describe, it, expect } from 'vitest';
import { getEffectiveGlobalDarkenMode } from './imageSourceUtils';

describe('imageSourceUtils', () => {

    describe('getEffectiveGlobalDarkenMode', () => {
        it('should return none when globalDarkenMode is none', () => {
            expect(getEffectiveGlobalDarkenMode('none', 'scryfall', true, true, true, true)).toBe('none');
        });
        it('should return none when scryfall toggle is off for scryfall source', () => {
            expect(getEffectiveGlobalDarkenMode('darken-all', 'scryfall', false, true, true, true)).toBe('none');
        });
        it('should return mode when scryfall toggle is on for scryfall source', () => {
            expect(getEffectiveGlobalDarkenMode('darken-all', 'scryfall', true, true, true, true)).toBe('darken-all');
        });
        it('should return none when mpc toggle is off for mpc source', () => {
            expect(getEffectiveGlobalDarkenMode('contrast-edges', 'mpc', true, false, true, true)).toBe('none');
        });
        it('should return mode when mpc toggle is on for mpc source', () => {
            expect(getEffectiveGlobalDarkenMode('contrast-edges', 'mpc', true, true, true, true)).toBe('contrast-edges');
        });
        it('should return none when uploads toggle is off for upload-library source', () => {
            expect(getEffectiveGlobalDarkenMode('darken-all', 'upload-library', true, true, false, true)).toBe('none');
        });
        it('should return mode when uploads toggle is on for upload-library source', () => {
            expect(getEffectiveGlobalDarkenMode('darken-all', 'upload-library', true, true, true, true)).toBe('darken-all');
        });
        it('should return none when cardbacks toggle is off for cardback source', () => {
            expect(getEffectiveGlobalDarkenMode('contrast-full', 'cardback', true, true, true, false)).toBe('none');
        });
        it('should return mode when cardbacks toggle is on for cardback source', () => {
            expect(getEffectiveGlobalDarkenMode('contrast-full', 'cardback', true, true, true, true)).toBe('contrast-full');
        });
        it('should return mode for unknown/null source', () => {
            expect(getEffectiveGlobalDarkenMode('contrast-full', null, true, true, true, true)).toBe('contrast-full');
        });
    });

    describe('the switches are by kind of picture, whatever the game', () => {
        it("every game's catalogue pictures obey the first switch", () => {
            for (const source of ['scryfall', 'tcgdex']) {
                expect(getEffectiveGlobalDarkenMode('darken-all', source, false, true, true, true), source).toBe('none');
                expect(getEffectiveGlobalDarkenMode('darken-all', source, true, false, false, false), source).toBe('darken-all');
            }
        });
        it("a community's pictures obey the second, and no other", () => {
            expect(getEffectiveGlobalDarkenMode('darken-all', 'mpc', true, false, true, true)).toBe('none');
            expect(getEffectiveGlobalDarkenMode('darken-all', 'mpc', false, true, false, false)).toBe('darken-all');
        });
        it('a source no game has is darkened, as before', () => {
            expect(getEffectiveGlobalDarkenMode('darken-all', 'somewhere-else', false, false, false, false)).toBe('darken-all');
        });
    });
});
