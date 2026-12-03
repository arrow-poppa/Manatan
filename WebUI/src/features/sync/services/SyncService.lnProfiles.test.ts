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

    it('prevents cross-profile contamination when device A (spanish) syncs to device B (default)', async () => {
        // Device A has spanish active and both profiles have a "ja" entry with different font sizes.
        const registryA: ProfileRegistry = {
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
        mockState.meta.set(MANATAN_PROFILES_META_KEY, JSON.stringify(registryA));
        mockState.meta.set(
            getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID),
            JSON.stringify({ ja: { ...getDefaultLnSettings(), lnFontSize: 19 } }),
        );
        mockState.meta.set(
            getProfileLnSettingsMetaKey('spanish'),
            JSON.stringify({
                ja: { ...getDefaultLnSettings(), lnFontSize: 31 },
                es: { ...getDefaultLnSettings(), lnFontSize: 25 },
            }),
        );

        const storeA = mockState.store;
        if (!storeA) {
            throw new Error('Test profileStore not initialized');
        }
        const packedFromA = await storeA.loadAllProfileLnSettingsForSync({});
        // Plain keys from device A come from Spanish (A's active profile).
        expect(packedFromA.ja.lnFontSize).toBe(31);
        expect(packedFromA.es.lnFontSize).toBe(25);

        // Device B has default (Japanese) active and unpacks A's payload via SyncService.
        mockState.meta.clear();
        const registryB: ProfileRegistry = { ...registryA, activeProfileId: DEFAULT_PROFILE_ID };
        mockState.meta.set(MANATAN_PROFILES_META_KEY, JSON.stringify(registryB));
        mockState.meta.set(
            getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID),
            JSON.stringify({ ja: { ...getDefaultLnSettings(), lnFontSize: 19 } }),
        );

        const payload: SyncPayload = {
            schemaVersion: 1,
            deviceId: 'device-a',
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
                    languageSettings: packedFromA,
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

        // Device B's default (Japanese) profile keeps 19 and does NOT gain Spanish's 31 or es entry.
        const storedDefault = JSON.parse(
            mockState.meta.get(getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID)) ?? '{}',
        ) as Record<string, LNReaderSettings>;
        expect(storedDefault.ja.lnFontSize).toBe(19);
        expect(storedDefault.es).toBeUndefined();

        // Spanish's entries land strictly under spanish.
        const storedSpanishRaw = mockState.meta.get(getProfileLnSettingsMetaKey('spanish')) ?? '{}';
        const storedSpanish = JSON.parse(storedSpanishRaw) as Record<string, LNReaderSettings>;
        expect(storedSpanish.ja.lnFontSize).toBe(31);
        expect(storedSpanish.es.lnFontSize).toBe(25);
    });

    it('attributes a plain-only remote edit to default only, even when another profile is active', async () => {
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
                        'profile:spanish:ja': { ...getDefaultLnSettings(), lnFontSize: 22 },
                        // Plain entry differs from every namespaced profile -> older plain-only client edit.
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
        const storedSpanishRaw = mockState.meta.get(getProfileLnSettingsMetaKey('spanish')) ?? '{}';
        const storedSpanish = JSON.parse(storedSpanishRaw) as Record<string, LNReaderSettings>;

        expect(storedDefault.ja.lnFontSize).toBe(30);
        expect(storedSpanish.ja.lnFontSize).toBe(22);
        // Non-default profile is active, so legacy localStorage cache is not updated.
        expect(window.localStorage.getItem('ln_settings_ja')).toBeNull();
    });

    it('attributes a pure legacy payload (no namespaced keys) to default only', async () => {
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
            deviceId: 'pure-legacy-client',
            lastModified: Date.now(),
            lnProgress: {},
            lnMetadata: {
                bookLegacy: {
                    id: 'bookLegacy',
                    title: 'Legacy Book',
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
                        ja: { ...getDefaultLnSettings(), lnFontSize: 26 },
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
        expect(storedDefault.ja.lnFontSize).toBe(26);
        expect(mockState.meta.has(getProfileLnSettingsMetaKey('spanish'))).toBe(false);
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
