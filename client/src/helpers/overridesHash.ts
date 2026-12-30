import type { CardOverrides } from '../../../shared/types';

/** djb2 hash, precomputed so that memo comparisons do not call JSON.stringify on every render. */
export function hashOverrides(overrides: CardOverrides | undefined): string {
    if (!overrides) return '';
    const str = JSON.stringify(overrides);
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) + hash) ^ str.charCodeAt(i);
    }
    return (hash >>> 0).toString(16);
}
