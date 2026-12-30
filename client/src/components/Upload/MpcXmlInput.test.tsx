import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import { MpcXmlInput } from './MpcXmlInput';
import { ImportOrchestrator } from '@/helpers/ImportOrchestrator';
import { handleAutoImportTokens } from '@/helpers/tokenImportHelper';

vi.mock('@/helpers/ImportOrchestrator', () => ({
    ImportOrchestrator: {
        process: vi.fn(),
    },
}));

vi.mock('@/helpers/tokenImportHelper', () => ({
    handleAutoImportTokens: vi.fn(),
}));

vi.mock('@/helpers/importParsers', () => ({
    parseMpcXml: vi.fn(() => [{ name: 'Test Card', quantity: 1, mpcId: '123' }]),
}));

const mockSetSortBy = vi.fn();
vi.mock('@/store/settings', () => ({
    useSettingsStore: {
        getState: () => ({ setSortBy: mockSetSortBy, autoImportTokens: false }),
    },
}));

const chooseFile = () => {
    const input = document.getElementById('import-mpc-xml') as HTMLInputElement;
    const file = new File(['<xml>test</xml>'], 'test.xml', { type: 'text/xml' });
    fireEvent.change(input, { target: { files: [file] } });
};

describe('MpcXmlInput', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(ImportOrchestrator.process).mockImplementation(async (_intents, options) => {
            if (options?.onComplete) await options.onComplete();
            return { finished: Promise.resolve() };
        });
    });

    it('is a hidden file input for XML lists, reachable through its ref', () => {
        const ref = { current: null as HTMLInputElement | null };
        render(<MpcXmlInput ref={ref} />);
        const input = document.getElementById('import-mpc-xml') as HTMLInputElement;
        expect(ref.current).toBe(input);
        expect(input.type).toBe('file');
        expect(input.className).toContain('hidden');
        expect(input.accept).toContain('.xml');
    });

    it('imports the cards of the chosen file, in manual order, then reports completion', async () => {
        const onUploadComplete = vi.fn();
        render(<MpcXmlInput onUploadComplete={onUploadComplete} />);
        chooseFile();
        await waitFor(() => {
            expect(ImportOrchestrator.process).toHaveBeenCalled();
            expect(mockSetSortBy).toHaveBeenCalledWith('manual');
            expect(onUploadComplete).toHaveBeenCalled();
        });
    });

    it('looks for the cards\' tokens when done', async () => {
        render(<MpcXmlInput />);
        chooseFile();
        await waitFor(() => {
            expect(handleAutoImportTokens).toHaveBeenCalledWith(expect.objectContaining({ silent: true }));
        });
    });
});
