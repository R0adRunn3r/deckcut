import { describe, it, expect } from 'vitest';
import { parseMpcXml, parseLineToIntent, parseDeckList, toIntent } from './importParsers';

describe('importParsers', () => {
    describe('parseLineToIntent', () => {
        it('parses standard line: "4x Sol Ring"', () => {
            const result = parseLineToIntent('4x Sol Ring');
            expect(result).toEqual(expect.objectContaining({
                name: 'Sol Ring',
                quantity: 4,
                isToken: false
            }));
        });

        it('parses set/number: "Sol Ring [LEA] {123}"', () => {
            const result = parseLineToIntent('Sol Ring [LEA] {123}');
            expect(result).toEqual(expect.objectContaining({
                name: 'Sol Ring',
                set: 'lea',
                number: '123'
            }));
        });

        it('parses token syntax: "t:Goblin"', () => {
            const result = parseLineToIntent('t:Goblin');
            expect(result).toEqual(expect.objectContaining({
                name: 'Goblin',
                isToken: true
            }));
        });

        it('parses set and number in parentheses: "1 Sol Ring (C21) 263"', () => {
            expect(parseLineToIntent('1 Sol Ring (C21) 263')).toEqual(expect.objectContaining({
                name: 'Sol Ring', quantity: 1, set: 'c21', number: '263'
            }));
        });

        it.each([
            ['Sol Ring lang:fr', 'fr'],
            ['Sol Ring language:de', 'de'],
            ['Sol Ring l:JA', 'ja'],
            ['Sol Ring   lang:zhs  ', 'zhs'],
        ])('reads the language at the end of "%s"', (line, language) => {
            const result = parseLineToIntent(line);
            expect(result.name).toBe('Sol Ring');
            expect(result.language).toBe(language);
        });

        it('reads the language together with quantity, set and number in both syntaxes', () => {
            expect(parseLineToIntent('4x Sol Ring (C21) 263 lang:it')).toEqual(expect.objectContaining({
                name: 'Sol Ring', quantity: 4, set: 'c21', number: '263', language: 'it'
            }));
            expect(parseLineToIntent('2 Sol Ring [C21] {263} l:fr')).toEqual(expect.objectContaining({
                name: 'Sol Ring', quantity: 2, set: 'c21', number: '263', language: 'fr'
            }));
            expect(parseLineToIntent('Sol Ring lang:ja (C21) 263')).toEqual(expect.objectContaining({
                name: 'Sol Ring', set: 'c21', number: '263', language: 'ja'
            }));
        });

        it('reads the language on token lines', () => {
            expect(parseLineToIntent('t:Treasure lang:fr')).toEqual(expect.objectContaining({ name: 'Treasure', isToken: true, language: 'fr' }));
            expect(parseLineToIntent('t:"Human Soldier" l:de')).toEqual(expect.objectContaining({ name: 'Human Soldier', isToken: true, language: 'de' }));
            expect(parseLineToIntent('t:human_soldier lang:it')).toEqual(expect.objectContaining({ name: 'human soldier', isToken: true, language: 'it' }));
        });

        it('keeps an unknown code for the lookup to report, and leaves lines without a tag alone', () => {
            expect(parseLineToIntent('Sol Ring lang:xx').language).toBe('xx');
            expect(parseLineToIntent('Sol Ring').language).toBeUndefined();
            expect(parseLineToIntent('Circle of Protection: Red').name).toBe('Circle of Protection: Red');
        });

        it('parses MPC syntax: "Sol Ring [mpc:12345]"', () => {
            const result = parseLineToIntent('Sol Ring [mpc:12345]');
            expect(result).toEqual(expect.objectContaining({
                name: 'Sol Ring',
                mpcId: '12345',
                sourcePreference: 'mpc'
            }));
        });
    });

    describe('parseMpcXml', () => {
        it('parses valid MPC XML string', () => {
            const xml = `
    <order>
    <fronts>
    <card>
    <id>drive_front_123</id>
    <name>Sol Ring</name>
        <slots>0</slots>
        </card>
        </fronts>
        <backs>
        <card>
        <id>drive_back_456</id>
        <name>Custom Back</name>
            <slots>0</slots>
            </card>
            </backs>
            </order>
                `;
            const intents = parseMpcXml(xml);
            expect(intents).toHaveLength(1);
            expect(intents[0]).toEqual(expect.objectContaining({
                name: 'Sol Ring',
                quantity: 1,
                mpcId: 'drive_front_123',
                linkedBackImageId: 'drive_back_456',
                sourcePreference: 'mpc'
            }));
        });

        it('ignores global cardback (handled by app defaults)', () => {
            const xml = `
            <order>
            <cardback>drive_global_back</cardback>
            <fronts>
            <card>
            <id>drive_front_1</id>
            <name>Card A</name>
                <slots>0</slots>
                </card>
                </fronts>
                <backs> </backs>
                </order>
                    `;
            const intents = parseMpcXml(xml);
            // Global cardbacks should NOT create DFC links
            expect(intents[0].linkedBackImageId).toBeUndefined();
        });
    });

    describe('toIntent', () => {
        it('makes the entry of a line, with the line itself, whatever the line says beyond an entry\'s own fields', () => {
            const line = { raw: '3x Snatch (red) [ABC-1]', asked: 'Snatch (red) [ABC-1]', quantity: 3, name: 'Snatch', variant: 'red', ref: 'ABC-1', lang: 'fr', section: 'Extra' };
            const entry = toIntent(line);
            expect(entry).toEqual({ name: 'Snatch', quantity: 3, isToken: false, language: 'fr', category: 'Extra', line });
            expect(entry.line).toBe(line);
        });

        it('asks for a token, and for a community picture where the line names one', () => {
            expect(toIntent({ raw: 't:Clue', asked: 't:Clue', quantity: 1, name: 'Clue', token: true }).isToken).toBe(true);
            expect(toIntent({ raw: 'Opt [mpc:1]', asked: 'Opt [mpc:1]', quantity: 1, name: 'Opt', picture: '1' })).toMatchObject({ mpcId: '1', sourcePreference: 'mpc' });
        });
    });

    describe('parseDeckList', () => {
        it('parses multiple lines', () => {
            const deckText = `4 Sol Ring
2 Lightning Bolt
1 Mountain`;
            const result = parseDeckList(deckText);
            expect(result).toHaveLength(3);
            expect(result[0]).toEqual(expect.objectContaining({ name: 'Sol Ring', quantity: 4 }));
            expect(result[1]).toEqual(expect.objectContaining({ name: 'Lightning Bolt', quantity: 2 }));
            expect(result[2]).toEqual(expect.objectContaining({ name: 'Mountain', quantity: 1 }));
        });

        it('skips empty lines', () => {
            const deckText = `4 Sol Ring

2 Lightning Bolt

`;
            const result = parseDeckList(deckText);
            expect(result).toHaveLength(2);
        });

        it('handles CRLF line endings', () => {
            const deckText = "4 Sol Ring\r\n2 Lightning Bolt\r\n";
            const result = parseDeckList(deckText);
            expect(result).toHaveLength(2);
        });

        it('parses deck with set/number annotations', () => {
            const deckText = `4 Sol Ring [2xm] {1}
1 Black Lotus [lea] {232}`;
            const result = parseDeckList(deckText);
            expect(result).toHaveLength(2);
            expect(result[0]).toEqual(expect.objectContaining({
                name: 'Sol Ring',
                quantity: 4,
                set: '2xm',
                number: '1'
            }));
        });

        it('returns empty array for empty input', () => {
            expect(parseDeckList('')).toEqual([]);
            expect(parseDeckList('   \n   \n   ')).toEqual([]);
        });
    });
});
