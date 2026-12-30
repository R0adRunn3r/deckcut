// DFC: double-faced card.

import type { ScryfallCard, PrintInfo } from '@/types';

export function isDfc(card: ScryfallCard): boolean {
    return !!card.card_faces && card.card_faces.length > 1;
}

export function getDfcBackFace(card: ScryfallCard): { name: string; imageUrl?: string } | undefined {
    if (!isDfc(card)) return undefined;
    return card.card_faces![1];
}

/** Distinct face names, such as ["Delver of Secrets", "Insectile Aberration"]. */
export function getFaceNamesFromPrints(prints?: PrintInfo[]): string[] {
    if (!prints) return [];
    const names = new Set<string>();
    prints.forEach(p => {
        if (p.faceName) names.add(p.faceName);
    });
    return Array.from(names);
}

export function computeTabLabels(
    dfcFaces: string[],
    cardName: string,
    linkedBackName?: string
): { front: string; back: string } {
    if (dfcFaces.length >= 2) {
        return { front: dfcFaces[0], back: dfcFaces[1] };
    }

    if (cardName.includes(' // ')) {
        const [frontName, backName] = cardName.split(' // ');
        return { front: frontName.trim(), back: backName.trim() };
    }

    return { front: cardName || 'Front', back: linkedBackName || 'Back' };
}

export function getCurrentCardFace(
    isDFC: boolean,
    cardName: string,
    dfcBackFaceName?: string
): 'front' | 'back' {
    if (!isDFC || !cardName) return 'front';
    if (dfcBackFaceName && cardName.toLowerCase() === dfcBackFaceName.toLowerCase()) {
        return 'back';
    }
    return 'front';
}

export function filterPrintsByFace(
    prints: PrintInfo[] | undefined,
    selectedFace: 'front' | 'back',
    dfcFrontFaceName?: string,
    dfcBackFaceName?: string
): PrintInfo[] | undefined {
    if (!prints) return prints;

    if (!dfcFrontFaceName || !dfcBackFaceName) return prints;

    const targetFaceName = selectedFace === 'back' ? dfcBackFaceName : dfcFrontFaceName;
    return prints.filter(p => p.faceName === targetFaceName);
}
