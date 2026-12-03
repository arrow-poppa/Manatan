import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OCRProvider, useOCR } from '@/Manatan/context/OCRContext';
import {
    createDefaultRegistry,
    DEFAULT_PROFILE_ID,
    ProfileRegistry,
    renameProfileInRegistry,
} from '@/Manatan/services/profileStoreLogic';
import { DEFAULT_SETTINGS, Settings } from '@/Manatan/types';

const mockStore = vi.hoisted(() => ({
    hydrate: vi.fn(),
    saveActiveProfileSettings: vi.fn(),
    renameProfile: vi.fn(),
}));

vi.mock('react-router-dom', () => ({
    useLocation: () => ({ pathname: '/' }),
}));

vi.mock('@/lib/requests/RequestManager', () => ({
    requestManager: {
        useGetServerSettings: () => ({ data: undefined }),
    },
}));

vi.mock('@/lib/storage/AppStorage.ts', () => ({
    AppStorage: {
        local: {
            getItem: () => null,
            setItem: () => {},
        },
    },
}));

vi.mock('@/Manatan/services/profileStore', () => ({
    profileStore: {
        hydrate: (...args: unknown[]) => mockStore.hydrate(...args),
        saveActiveProfileSettings: (...args: unknown[]) => mockStore.saveActiveProfileSettings(...args),
        renameProfile: (...args: unknown[]) => mockStore.renameProfile(...args),
    },
}));

describe('OCRContext pending settings flush on rename', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.useFakeTimers();
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        mockStore.hydrate.mockReset();
        mockStore.saveActiveProfileSettings.mockReset();
        mockStore.renameProfile.mockReset();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => {
            root.unmount();
        });
        container.remove();
        vi.useRealTimers();
    });

    it('flushes pending debounced settings edits before running renameProfile', async () => {
        const initialSettings: Settings = { ...DEFAULT_SETTINGS, ankiDeck: 'Initial::Deck' };
        const initialRegistry: ProfileRegistry = createDefaultRegistry('japanese', 1_700_000_000_000);
        const callOrder: string[] = [];
        let persistedSettings: Settings | null = null;

        mockStore.hydrate.mockResolvedValue({
            registry: initialRegistry,
            settings: initialSettings,
            migrated: false,
        });
        mockStore.saveActiveProfileSettings.mockImplementation(async (reg: ProfileRegistry, next: Settings) => {
            callOrder.push('save');
            persistedSettings = next;
            return reg;
        });
        mockStore.renameProfile.mockImplementation(async (reg: ProfileRegistry, id: string, name: string) => {
            callOrder.push('rename');
            return renameProfileInRegistry(reg, id, name, 1_700_000_001_000);
        });

        let ocr: ReturnType<typeof useOCR> | null = null;
        const Consumer = () => {
            ocr = useOCR();
            return null;
        };

        await act(async () => {
            root.render(
                <OCRProvider>
                    <Consumer />
                </OCRProvider>,
            );
            await Promise.resolve();
        });

        // Edit settings (300ms debounce timer is pending, not fired yet).
        await act(async () => {
            ocr?.setSettings((prev) => ({ ...prev, ankiDeck: 'Edited::Deck' }));
        });
        expect(mockStore.saveActiveProfileSettings).not.toHaveBeenCalled();

        // Immediately rename before the 300ms timer fires.
        await act(async () => {
            await ocr?.renameProfile(DEFAULT_PROFILE_ID, 'Japanese Renamed');
        });

        expect(callOrder).toEqual(['save', 'rename']);
        expect(persistedSettings).not.toBeNull();
        expect((persistedSettings as unknown as Settings).ankiDeck).toBe('Edited::Deck');
    });
});
