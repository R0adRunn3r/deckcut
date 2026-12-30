/** "Apply to All" with the real database, which holds the cards of every project. */
import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { db } from '@/db';
import { useCardEditorModalStore } from '@/store';
import { useProjectStore } from '@/store/projectStore';
import type { CardOption } from '@/types';
import { CardEditorModalWrapper } from './CardEditorModalWrapper';

vi.mock('./CardEditorModal', () => ({
    CardEditorModal: ({ onApplyToAll }: { onApplyToAll: (overrides: unknown) => void }) => (
        <button onClick={() => onApplyToAll({ brightness: 20 })}>Apply to All</button>
    ),
}));
vi.mock('@/helpers/effectCache', () => ({ preRenderEffect: vi.fn(), queueBulkPreRender: vi.fn() }));

const card = (uuid: string, projectId: string, more: Partial<CardOption> = {}): CardOption => ({ uuid, name: uuid, order: 10, isUserUpload: false, projectId, ...more });

beforeEach(async () => {
    await db.cards.clear();
    useProjectStore.setState({ currentProjectId: 'open' });
});

it('gives the adjustments to every card of the open project and to no other project', async () => {
    const shown = card('a', 'open', { linkedBackId: 'a-back' });
    const elsewhere = card('c', 'other', { overrides: { brightness: 5 } });
    await db.cards.bulkAdd([shown, card('a-back', 'open', { linkedFrontId: 'a' }), card('b', 'open'), elsewhere]);
    useCardEditorModalStore.getState().openModal({ card: shown, image: null });

    render(<CardEditorModalWrapper />);
    fireEvent.click(screen.getByText('Apply to All'));

    await waitFor(async () => expect((await db.cards.get('b'))?.overrides).toEqual({ brightness: 20 }));
    expect((await db.cards.get('a'))?.overrides).toEqual({ brightness: 20 });
    expect((await db.cards.get('a-back'))?.overrides).toEqual({ brightness: 20 });
    expect(await db.cards.get('c')).toEqual(elsewhere);
});
