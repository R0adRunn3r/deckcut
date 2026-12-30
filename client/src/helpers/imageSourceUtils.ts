import { ImageSource } from '@/types';
import { DarkenMode } from '../../../shared/types';
import { pictureGroupOf } from '@/games/descriptions';

/**
 * The global darken mode, or None when the toggle for the picture's group is off. The groups hold for
 * every game: `applyToScryfall` is any catalogue's scans, `applyToMpc` any community's print-ready pictures.
 */
export function getEffectiveGlobalDarkenMode(
    globalDarkenMode: typeof DarkenMode[keyof typeof DarkenMode],
    source: ImageSource | null,
    applyToScryfall: boolean,
    applyToMpc: boolean,
    applyToUploads: boolean,
    applyToCardbacks: boolean
): typeof DarkenMode[keyof typeof DarkenMode] {
    if (!globalDarkenMode || globalDarkenMode === DarkenMode.None) return DarkenMode.None;

    const group = pictureGroupOf(source);
    if (group === "catalogue" && !applyToScryfall) return DarkenMode.None;
    if (group === "community" && !applyToMpc) return DarkenMode.None;
    if (source === ImageSource.UploadLibrary && !applyToUploads) return DarkenMode.None;
    if (source === ImageSource.Cardback && !applyToCardbacks) return DarkenMode.None;

    return globalDarkenMode;
}
