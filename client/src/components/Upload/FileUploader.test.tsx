import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ImageSource } from '@/types';
import { useSettingsStore } from '@/store/settings';
import { setServerStatusForTests } from '@/store/serverStatus';

// Mock dependencies
vi.mock('@/helpers/mpc', () => ({
    inferCardNameFromFilename: vi.fn((name) => name),
}));

vi.mock('@/helpers/ImportOrchestrator', () => ({
    ImportOrchestrator: {
        process: vi.fn(),
    },
}));

vi.mock('@/helpers/dbUtils', () => ({
    addUploadLibraryImage: vi.fn(),
}));

vi.mock('@/store/loading', () => ({
    useLoadingStore: () => ({
        setLoading: vi.fn(),
        setProgress: vi.fn(),
        clearLoading: vi.fn(),
    }),
}));

vi.mock('@/store/toast', () => ({
    useToastStore: () => ({
        addSuccessToast: vi.fn(),
    }),
}));

vi.mock('@/db', () => ({
    db: {
        cards: {
            toArray: vi.fn().mockResolvedValue([]),
        },
    },
    ImageSource,
}));

import { FileUploader } from './FileUploader';

describe('FileUploader', () => {
    it('should render upload button', () => {
        render(<FileUploader />);

        // Multiple elements with "Upload Images" - verify at least one exists
        const elements = screen.getAllByText('Upload Images');
        expect(elements.length).toBeGreaterThan(0);
    });

    it('should render upload mode sublabel', () => {
        render(<FileUploader />);

        // Should show the current mode label
        expect(screen.getByText('Auto Detect Bleed')).toBeDefined();
    });

    describe('menu', () => {
        beforeEach(() => {
            useSettingsStore.setState({ activeTcg: 'mtg' });
        });
        const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Select mode' }));

        it('describes the modes without naming a picture service', () => {
            render(<FileUploader />);
            openMenu();
            expect(screen.getByRole('button', { name: /^Without Bleed/ }).textContent).toBe("Without BleedPictures that stop at the card's edge");
            expect(screen.getByRole('button', { name: /^With Bleed/ }).textContent).toBe('With BleedPictures that already run past the cut');
            expect(screen.queryByText(/Like images from/)).toBeNull();
        });

        it('ends with Import MPC XML for Magic, after a divider, which opens the file chooser', () => {
            render(<FileUploader />);
            openMenu();
            const entry = screen.getByRole('button', { name: /^Import MPC XML/ });
            expect(entry.textContent).toBe('Import MPC XMLA list of pictures saved from MPC Autofill');
            expect(screen.getByRole('separator').compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            const input = document.getElementById('import-mpc-xml') as HTMLInputElement;
            expect(input.type).toBe('file');
            const click = vi.spyOn(input, 'click').mockImplementation(() => {});
            fireEvent.click(entry);
            expect(click).toHaveBeenCalled();
            // The menu closes
            expect(screen.queryByRole('button', { name: /^Import MPC XML/ })).toBeNull();
        });

        it('has no Import MPC XML for another game', () => {
            useSettingsStore.setState({ activeTcg: 'pokemon' });
            render(<FileUploader />);
            openMenu();
            expect(screen.queryByRole('button', { name: /Import MPC XML/ })).toBeNull();
            expect(screen.queryByRole('separator')).toBeNull();
            expect(document.getElementById('import-mpc-xml')).toBeNull();
        });

        it('has no Import MPC XML without the server it goes through', () => {
            setServerStatusForTests('unavailable');
            render(<FileUploader />);
            openMenu();
            expect(screen.queryByRole('button', { name: /Import MPC XML/ })).toBeNull();
            expect(document.getElementById('import-mpc-xml')).toBeNull();
        });
    });
});
