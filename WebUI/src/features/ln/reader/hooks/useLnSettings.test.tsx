import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useLnSettings } from '@/features/ln/reader/hooks/useLnSettings';
import { getDefaultLnSettings, LNReaderSettings } from '@/features/ln/reader/utils/lnSettings';

const mockRefs = vi.hoisted(() => ({
    activeProfileId: 'default',
    beforeTransitionHooks: new Set<() => Promise<void>>(),
    loadProfileLnSettings: vi.fn(),
    saveProfileLnSettings: vi.fn(),
}));

vi.mock('@/Manatan/context/OCRContext', () => ({
    useOCR: () => ({
        activeProfileId: mockRefs.activeProfileId,
        registerBeforeProfileTransition: (hook: () => Promise<void>) => {
            mockRefs.beforeTransitionHooks.add(hook);
            return () => {
                mockRefs.beforeTransitionHooks.delete(hook);
            };
        },
    }),
}));

vi.mock('@/Manatan/services/profileStore', () => ({
    profileStore: {
        loadProfileLnSettings: (...args: unknown[]) => mockRefs.loadProfileLnSettings(...args),
        saveProfileLnSettings: (...args: unknown[]) => mockRefs.saveProfileLnSettings(...args),
    },
}));

describe('useLnSettings profile transition flush', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.useFakeTimers();
        window.localStorage.clear();
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        mockRefs.activeProfileId = 'default';
        mockRefs.beforeTransitionHooks.clear();
        mockRefs.loadProfileLnSettings.mockReset();
        mockRefs.saveProfileLnSettings.mockReset();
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

    it('flushes pending debounced LN edits to the outgoing profile before switching profiles', async () => {
        const savedByProfile: Record<string, Record<string, LNReaderSettings>> = {
            default: { ja: { ...getDefaultLnSettings(), lnFontSize: 18 } },
            spanish: { es: { ...getDefaultLnSettings(), lnFontSize: 22 } },
        };

        mockRefs.loadProfileLnSettings.mockImplementation(async (profileId: string) => ({
            settingsByLanguage: savedByProfile[profileId] ?? {},
            migrated: false,
        }));
        mockRefs.saveProfileLnSettings.mockImplementation(
            async (profileId: string, activeId: string, map: Record<string, LNReaderSettings>) => {
                expect(typeof activeId).toBe('string');
                savedByProfile[profileId] = map;
            },
        );

        let latestHook: ReturnType<typeof useLnSettings> | null = null;
        const Harness = () => {
            latestHook = useLnSettings('ja');
            return null;
        };

        await act(async () => {
            root.render(<Harness />);
            await Promise.resolve();
        });

        expect(latestHook).not.toBeNull();

        // Trigger a debounced LN edit (300ms timer not yet fired).
        await act(async () => {
            latestHook?.updateSetting('lnFontSize', 29);
        });
        expect(mockRefs.saveProfileLnSettings).not.toHaveBeenCalled();

        // Simulate profile transition firing registered before-transition hooks before 300ms elapses.
        await act(async () => {
            await Promise.all(Array.from(mockRefs.beforeTransitionHooks).map((hook) => hook()));
            mockRefs.activeProfileId = 'spanish';
            root.render(<Harness />);
            await Promise.resolve();
        });

        expect(mockRefs.saveProfileLnSettings).toHaveBeenCalledTimes(1);
        expect(mockRefs.saveProfileLnSettings.mock.calls[0][0]).toBe('default');
        expect(savedByProfile.default.ja.lnFontSize).toBe(29);
    });

    it('aborts transition and keeps pending LN edit when flush fails, then succeeds on retry', async () => {
        const savedByProfile: Record<string, Record<string, LNReaderSettings>> = {
            default: { ja: { ...getDefaultLnSettings(), lnFontSize: 18 } },
        };
        let failFirstSave = true;

        mockRefs.loadProfileLnSettings.mockImplementation(async (profileId: string) => ({
            settingsByLanguage: savedByProfile[profileId] ?? {},
            migrated: false,
        }));
        mockRefs.saveProfileLnSettings.mockImplementation(
            async (profileId: string, activeId: string, map: Record<string, LNReaderSettings>) => {
                expect(typeof activeId).toBe('string');
                if (failFirstSave) {
                    failFirstSave = false;
                    throw new Error('Server offline');
                }
                savedByProfile[profileId] = map;
            },
        );

        let latestHook: ReturnType<typeof useLnSettings> | null = null;
        const Harness = () => {
            latestHook = useLnSettings('ja');
            return null;
        };

        await act(async () => {
            root.render(<Harness />);
            await Promise.resolve();
        });

        await act(async () => {
            latestHook?.updateSetting('lnFontSize', 33);
        });

        // First transition flush rejects -> switch aborts, profile stays on default, edit stays pending.
        await expect(Promise.all(Array.from(mockRefs.beforeTransitionHooks).map((hook) => hook()))).rejects.toThrow(
            'Server offline',
        );
        expect(savedByProfile.default.ja.lnFontSize).toBe(18);

        // Retry transition flush -> succeeds and persists the preserved edit (33).
        await act(async () => {
            await Promise.all(Array.from(mockRefs.beforeTransitionHooks).map((hook) => hook()));
        });
        expect(savedByProfile.default.ja.lnFontSize).toBe(33);
    });
});
