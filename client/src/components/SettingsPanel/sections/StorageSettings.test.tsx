import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { setServerStatusForTests } from '@/store/serverStatus';

const storage = vi.hoisted(() => ({
    measureCacheSizes: vi.fn(),
    getStorageEstimate: vi.fn(),
    clearCacheCategory: vi.fn(),
}));

vi.mock('@/helpers/storageUsage', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/helpers/storageUsage')>();
    return { ...actual, ...storage };
});

import { StorageSettings } from './StorageSettings';

const MB = 1024 * 1024;

describe('StorageSettings', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        storage.measureCacheSizes.mockResolvedValue({ images: 320 * MB, scryfall: 8.4 * MB, mpc: 0 });
        storage.getStorageEstimate.mockResolvedValue({ usage: 1.2 * 1024 * MB, quota: 60 * 1024 * MB });
        storage.clearCacheCategory.mockResolvedValue(undefined);
    });

    it('shows the overall usage and the size of each cache', async () => {
        render(<StorageSettings />);

        expect(await screen.findByText('1.2 GB used of 60 GB available')).toBeDefined();
        const list = screen.getByRole('list', { name: 'Caches' });
        expect(within(list).getByText('Card images')).toBeDefined();
        expect(within(list).getByText('320 MB')).toBeDefined();
        expect(within(list).getByText('Card data')).toBeDefined();
        expect(within(list).getByText('8.4 MB')).toBeDefined();
        expect(screen.getByText(/Projects, cards, uploads and settings are kept/)).toBeDefined();
    });

    it('leaves out the overall line where the Storage API is missing', async () => {
        storage.getStorageEstimate.mockResolvedValue(null);
        render(<StorageSettings />);

        expect(await screen.findByText('320 MB')).toBeDefined();
        expect(screen.queryByText(/used of/)).toBeNull();
    });

    it('warns when storage is almost full', async () => {
        storage.getStorageEstimate.mockResolvedValue({ usage: 95 * MB, quota: 100 * MB });
        render(<StorageSettings />);

        expect(await screen.findByText(/Storage is almost full/)).toBeDefined();
    });

    it('lists MPC search results only with a server or when they hold data', async () => {
        render(<StorageSettings />);
        expect(await screen.findByText('Picture searches')).toBeDefined();
    });

    it('hides an empty MPC cache without a server', async () => {
        setServerStatusForTests('unavailable');
        render(<StorageSettings />);
        await screen.findByText('320 MB');
        expect(screen.queryByText('Picture searches')).toBeNull();
    });

    it('cannot clear an empty cache', async () => {
        storage.measureCacheSizes.mockResolvedValue({ images: 0, scryfall: 10, mpc: 0 });
        render(<StorageSettings />);
        await screen.findAllByText('0 B');
        expect((screen.getByRole('button', { name: 'Clear card images' }) as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole('button', { name: 'Clear card data' }) as HTMLButtonElement).disabled).toBe(false);
    });

    it('asks first, says what is and is not deleted, then clears and measures again', async () => {
        render(<StorageSettings />);
        await screen.findByText('320 MB');

        fireEvent.click(screen.getByRole('button', { name: 'Clear card images' }));
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByText(/deletes 320 MB of downloaded and processed card images/)).toBeDefined();
        expect(within(dialog).getByText('Projects, cards, uploads and settings are not deleted.')).toBeDefined();

        storage.measureCacheSizes.mockResolvedValue({ images: 0, scryfall: 8.4 * MB, mpc: 0 });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' }));

        await waitFor(() => expect(storage.clearCacheCategory).toHaveBeenCalledWith('images'));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        // Measured again: the cleared cache is empty, so it cannot be cleared again
        await waitFor(() => expect((screen.getByRole('button', { name: 'Clear card images' }) as HTMLButtonElement).disabled).toBe(true));
        expect(storage.measureCacheSizes).toHaveBeenCalledTimes(2);
    });

    it('focuses Cancel, closes on Escape and gives the focus back', async () => {
        render(<StorageSettings />);
        await screen.findByText('320 MB');
        const trigger = screen.getByRole('button', { name: 'Clear card images' });

        fireEvent.click(trigger);
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));

        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(document.activeElement).toBe(trigger);
        expect(storage.clearCacheCategory).not.toHaveBeenCalled();
    });

    it('does nothing when the confirmation is cancelled', async () => {
        render(<StorageSettings />);
        await screen.findByText('320 MB');

        fireEvent.click(screen.getByRole('button', { name: 'Clear card data' }));
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(storage.clearCacheCategory).not.toHaveBeenCalled();
    });
});
