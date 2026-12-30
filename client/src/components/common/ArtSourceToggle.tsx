import { ToggleButtonGroup, type ToggleButtonGroupProps } from './ToggleButtonGroup';
import { useSettingsStore } from '@/store/settings';
import { useServerFeatures } from '@/store/serverStatus';
import { gameModule } from '@/games/registry';
import { projectGameOf } from '@/games/legacy';
import { CATALOGUE_TAB, SECOND_TAB, type ArtTab } from '@/games/artTabs';

import { ImageSource } from '@/types';

export type ArtSource = ArtTab | typeof ImageSource.UploadLibrary;

const UPLOAD_LIBRARY_OPTION = { id: ImageSource.UploadLibrary, label: 'My Uploads', highlightColor: '#2d7a4f' };

type ArtSourceToggleProps = {
    value: ArtSource;
    onChange: (value: ArtSource) => void;
    reversed?: boolean;
    showUploadLibrary?: boolean;
    /** Defaults to the project's game */
    game?: string;
} & Omit<ToggleButtonGroupProps<ArtSource>, 'options' | 'value' | 'onChange'>;

/**
 * Tabs of the art window: the game's picture sources and the user's uploads.
 * Renders nothing for a game with no catalogue, which has only uploads.
 */
export function ArtSourceToggle({
    value,
    onChange,
    reversed = false,
    showUploadLibrary = false,
    game,
    ...rest
}: ArtSourceToggleProps) {
    const projectGame = useSettingsStore((s) => projectGameOf(s));
    const serverFeatures = useServerFeatures();
    const module = gameModule(game ?? projectGame);
    const [first, second] = module.sources;

    if (!module.catalogue) return null;

    const baseOptions: Array<{ id: ArtSource; label: string; highlightColor: string }> = [
        { id: CATALOGUE_TAB, label: first?.name ?? module.name, highlightColor: first?.accent ?? '#333' },
        ...(second && (!second.needsServer || serverFeatures) ? [{ id: SECOND_TAB, label: second.name, highlightColor: second.accent }] : []),
    ];

    const base = showUploadLibrary ? [...baseOptions, UPLOAD_LIBRARY_OPTION] : baseOptions;
    const options = reversed ? [...base].reverse() : base;

    return (
        <ToggleButtonGroup
            options={options}
            value={value}
            onChange={onChange}
            {...rest}
        />
    );
}
