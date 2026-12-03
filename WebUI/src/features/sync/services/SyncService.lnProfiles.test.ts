import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getDefaultLnSettings, LNReaderSettings } from '@/features/ln/reader/utils/lnSettings';
import { SyncService } from '@/features/sync/services/SyncService';
import type { SyncConfig, SyncPayload } from '@/features/sync/Sync.types';
import {
    createProfileStore,
    DEFAULT_PROFILE_ID,
    getProfileLnSettingsMetaKey,
    MANATAN_PROFILES_META_KEY,
    normalizeSavedSettings,
    ProfileRegistry,
    ProfileStore,
} from '@/Manatan/services/profileStoreLogic';
import { DEFAULT_SETTINGS } from '@/Manatan/types';

const mockState = vi.hoisted(() => ({
    meta: new Map<string, string>(),
    store: null as ProfileStore | null,
    lnMetadataStore: new Map<string, unknown>(),
}));

vi.mock('@/lib/storage/AppStorage', () => ({
    AppStorage: {
        lnProgress: { keys: async () => [], getItem: async () => null, setItem: async () => {} },
        lnMetadata: {
            keys: async () => Array.from(mockState.lnMetadataStore.keys()),
            getItem: async (key: string) => mockState.lnMetadataStore.get(key) ?? null,
            setItem: async (key: string, value: unknown) => {
                mockState.lnMetadataStore.set(key, value);
            },
        },
        lnContent: { keys: async () => [], getItem: async () => null, setItem: async () => {} },
        files: { keys: async () => [], getItem: async () => null, setItem: async () => {} },
        lnCategories: { keys: async () => [], getItem: async () => null, setItem: async () => {} },
        lnCategoryMetadata: { keys: async () => [], getItem: async () => null, setItem: async () => {} },
    },
}));

vi.mock('@/Manatan/services/profileStore', () => ({
    profileStore: {
        loadAllProfileLnSettingsForSync: (legacy: Record<string, LNReaderSettings>) => {
            if (!mockState.store) {
                throw new Error('Test profileStore not initialized');
            }
            return mockState.store.loadAllProfileLnSettingsForSync(legacy);
        },
        applyProfileLnSettingsFromSync: (downloaded: Record<string, LNReaderSettings>) => {
            if (!mockState.store) {
                throw new Error('Test profileStore not initialized');
            }
            return mockState.store.applyProfileLnSettingsFromSync(downloaded);
        },
    },
}));

const buildTestStore = (): ProfileStore =>
    createProfileStore({
        getMetaMap: async () => Object.fromEntries(mockState.meta.entries()),
        getMetaJson: async <T>(key: string, fallback: T): Promise<T> => {
            const raw = mockState.meta.get(key);
            return raw ? (JSON.parse(raw) as T) : fallback;
        },
        setMetaJson: async <T>(key: string, value: T): Promise<void> => {
            mockState.meta.set(key, JSON.stringify(value));
        },
        deleteMeta: async (key: string) => {
            mockState.meta.delete(key);
        },
        getDictionaries: async () => [],
        manageDictionary: async () => ({ status: 'ok' }),
        readDeviceSettings: () => ({}),
        writeDeviceSettings: () => {},
        getDefaultSettings: () => ({ ...DEFAULT_SETTINGS, mobileMode: false }),
        normalizeSavedSettings,
        now: () => 1_700_000_000_000,
    });

describe('SyncService LN profile merge', () => {
    beforeEach(() => {
        window.localStorage.clear();
        mockState.meta.clear();
        mockState.lnMetadataStore.clear();
        mockState.store = buildTestStore();
    });

    it('lets a plain-only remote update win over a stale namespaced key for the active profile', async () => {
        const registry: ProfileRegistry = {
            version: 1,
            activeProfileId: DEFAULT_PROFILE_ID,
            profiles: [
                {
                    id: DEFAULT_PROFILE_ID,
                    name: 'Japanese',
                    language: 'japanese',
                    settingsKey: 'manatan_profile_settings_v1:default',
                    dictionaryProfileId: DEFAULT_PROFILE_ID,
                    createdAt: 1,
                    updatedAt: 1,
                },
            ],
        };
        mockState.meta.set(MANATAN_PROFILES_META_KEY, JSON.stringify(registry));

        const payload: SyncPayload = {
            schemaVersion: 1,
            deviceId: 'older-client',
            lastModified: Date.now(),
            lnProgress: {},
            lnMetadata: {
                book1: {
                    id: 'book1',
                    title: 'Book 1',
                    author: 'Author',
                    addedAt: 1,
                    isProcessing: false,
                    isError: false,
                    stats: { chapterLengths: [], totalLength: 0, blockMaps: [] },
                    chapterCount: 1,
                    toc: [],
                    hasProgress: false,
                    categoryIds: [],
                    languageSettings: {
                        'profile:default:ja': { ...getDefaultLnSettings(), lnFontSize: 18 },
                        ja: { ...getDefaultLnSettings(), lnFontSize: 30 },
                    },
                },
            },
            lnCategories: {},
            lnCategoryMetadata: {},
        };

        const config = {
            lnProgress: false,
            lnMetadata: true,
            lnContent: false,
            lnFiles: false,
        } as unknown as SyncConfig;

        await SyncService.applyMergedData(payload, config);

        const storedDefault = JSON.parse(
            mockState.meta.get(getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID)) ?? '{}',
        ) as Record<string, LNReaderSettings>;
        expect(storedDefault.ja.lnFontSize).toBe(30);
        expect(window.localStorage.getItem('ln_settings_ja')).toContain('"lnFontSize":30');
    });

    it('does not write legacy localStorage LN cache when a non-default profile is active', async () => {
        const registry: ProfileRegistry = {
            version: 1,
            activeProfileId: 'spanish',
            profiles: [
                {
                    id: DEFAULT_PROFILE_ID,
                    name: 'Japanese',
                    language: 'japanese',
                    settingsKey: 'manatan_profile_settings_v1:default',
                    dictionaryProfileId: DEFAULT_PROFILE_ID,
                    createdAt: 1,
                    updatedAt: 1,
                },
                {
                    id: 'spanish',
                    name: 'Spanish',
                    language: 'spanish',
                    settingsKey: 'manatan_profile_settings_v1:spanish',
                    dictionaryProfileId: 'spanish',
                    createdAt: 2,
                    updatedAt: 2,
                },
            ],
        };
        mockState.meta.set(MANATAN_PROFILES_META_KEY, JSON.stringify(registry));

        const payload: SyncPayload = {
            schemaVersion: 1,
            deviceId: 'other-device',
            lastModified: Date.now(),
            lnProgress: {},
            lnMetadata: {
                book2: {
                    id: 'book2',
                    title: 'Book 2',
                    author: 'Author',
                    addedAt: 1,
                    isProcessing: false,
                    isError: false,
                    stats: { chapterLengths: [], totalLength: 0, blockMaps: [] },
                    chapterCount: 1,
                    toc: [],
                    hasProgress: false,
                    categoryIds: [],
                    languageSettings: {
                        'profile:spanish:es': { ...getDefaultLnSettings(), lnFontSize: 27 },
                    },
                },
            },
            lnCategories: {},
            lnCategoryMetadata: {},
        };

        const config = {
            lnProgress: false,
            lnMetadata: true,
            lnContent: false,
            lnFiles: false,
        } as unknown as SyncConfig;

        await SyncService.applyMergedData(payload, config);

        expect(window.localStorage.getItem('ln_settings_es')).toBeNull();
        const storedSpanish = JSON.parse(mockState.meta.get(getProfileLnSettingsMetaKey('spanish')) ?? '{}') as Record<
            string,
            LNReaderSettings
        >;
        expect(storedSpanish.es.lnFontSize).toBe(27);
    });
});
