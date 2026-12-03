import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getDefaultLnSettings, LNReaderSettings } from '@/features/ln/reader/utils/lnSettings';
import { SyncService } from '@/features/sync/services/SyncService';
import type { SyncConfig, SyncPayload } from '@/features/sync/Sync.types';
import {
    createProfileStore,
    DEFAULT_PROFILE_ID,
    getProfileLnSettingsMetaKey,
    MANATAN_LN_SETTINGS_META_KEY,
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

const makeRegistry = (activeProfileId: string): ProfileRegistry => ({
    version: 1,
    activeProfileId,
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
});

const makePayload = (languageSettings: Record<string, LNReaderSettings>): SyncPayload => ({
    schemaVersion: 1,
    deviceId: 'remote-device',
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
            languageSettings,
        },
    },
    lnCategories: {},
    lnCategoryMetadata: {},
});

const metadataOnlyConfig = {
    lnProgress: false,
    lnMetadata: true,
    lnContent: false,
    lnFiles: false,
} as unknown as SyncConfig;

describe('SyncService LN profile merge provenance', () => {
    beforeEach(() => {
        window.localStorage.clear();
        mockState.meta.clear();
        mockState.lnMetadataStore.clear();
        mockState.store = buildTestStore();
    });

    it('modern round trip: device A (spanish) packs and device B (default) unpacks without contamination', async () => {
        mockState.meta.set(MANATAN_PROFILES_META_KEY, JSON.stringify(makeRegistry('spanish')));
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
        expect(packedFromA.ja.lnFontSize).toBe(31);
        expect(packedFromA.es.lnFontSize).toBe(25);

        mockState.meta.clear();
        mockState.meta.set(MANATAN_PROFILES_META_KEY, JSON.stringify(makeRegistry(DEFAULT_PROFILE_ID)));
        mockState.meta.set(
            getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID),
            JSON.stringify({ ja: { ...getDefaultLnSettings(), lnFontSize: 19 } }),
        );

        await SyncService.applyMergedData(makePayload(packedFromA), metadataOnlyConfig);

        const storedDefault = JSON.parse(
            mockState.meta.get(getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID)) ?? '{}',
        ) as Record<string, LNReaderSettings>;
        const storedSpanishRaw = mockState.meta.get(getProfileLnSettingsMetaKey('spanish')) ?? '{}';
        const storedSpanish = JSON.parse(storedSpanishRaw) as Record<string, LNReaderSettings>;

        expect(storedDefault.ja.lnFontSize).toBe(19);
        expect(storedDefault.es).toBeUndefined();
        expect(storedSpanish.ja.lnFontSize).toBe(31);
        expect(storedSpanish.es.lnFontSize).toBe(25);
    });

    it('ignores all plain keys in a modern remote payload even if plain equals or differs from a profile', async () => {
        mockState.meta.set(MANATAN_PROFILES_META_KEY, JSON.stringify(makeRegistry(DEFAULT_PROFILE_ID)));
        mockState.meta.set(
            getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID),
            JSON.stringify({ ja: { ...getDefaultLnSettings(), lnFontSize: 18 } }),
        );
        // Stale local plain alias must never be imported.
        mockState.meta.set(
            MANATAN_LN_SETTINGS_META_KEY,
            JSON.stringify({ ja: { ...getDefaultLnSettings(), lnFontSize: 99 } }),
        );

        const remotePayload = makePayload({
            'profile:default:ja': { ...getDefaultLnSettings(), lnFontSize: 18 },
            'profile:spanish:ja': { ...getDefaultLnSettings(), lnFontSize: 26 },
            ja: { ...getDefaultLnSettings(), lnFontSize: 26 },
            fr: { ...getDefaultLnSettings(), lnFontSize: 40 },
        });

        await SyncService.applyMergedData(remotePayload, metadataOnlyConfig);

        const storedDefault = JSON.parse(
            mockState.meta.get(getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID)) ?? '{}',
        ) as Record<string, LNReaderSettings>;
        const storedSpanishRaw = mockState.meta.get(getProfileLnSettingsMetaKey('spanish')) ?? '{}';
        const storedSpanish = JSON.parse(storedSpanishRaw) as Record<string, LNReaderSettings>;

        expect(storedDefault.ja.lnFontSize).toBe(18);
        expect(storedDefault.fr).toBeUndefined();
        expect(storedSpanish.ja.lnFontSize).toBe(26);
    });

    it('applies pure legacy remote payloads to default only on first sync and later sync', async () => {
        mockState.meta.set(MANATAN_PROFILES_META_KEY, JSON.stringify(makeRegistry('spanish')));
        mockState.meta.set(
            getProfileLnSettingsMetaKey('spanish'),
            JSON.stringify({ es: { ...getDefaultLnSettings(), lnFontSize: 24 } }),
        );

        // First pure legacy sync (no profile: keys).
        await SyncService.applyMergedData(
            makePayload({ ja: { ...getDefaultLnSettings(), lnFontSize: 21 } }),
            metadataOnlyConfig,
        );

        const afterFirst = JSON.parse(
            mockState.meta.get(getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID)) ?? '{}',
        ) as Record<string, LNReaderSettings>;
        expect(afterFirst.ja.lnFontSize).toBe(21);
        expect(window.localStorage.getItem('ln_settings_ja')).toBeNull();

        // Later pure legacy sync overwrites default's existing entry without touching spanish.
        await SyncService.applyMergedData(
            makePayload({ ja: { ...getDefaultLnSettings(), lnFontSize: 28 } }),
            metadataOnlyConfig,
        );

        const afterSecond = JSON.parse(
            mockState.meta.get(getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID)) ?? '{}',
        ) as Record<string, LNReaderSettings>;
        const spanishAfterRaw = mockState.meta.get(getProfileLnSettingsMetaKey('spanish')) ?? '{}';
        const spanishAfter = JSON.parse(spanishAfterRaw) as Record<string, LNReaderSettings>;

        expect(afterSecond.ja.lnFontSize).toBe(28);
        expect(spanishAfter.es.lnFontSize).toBe(24);
        expect(spanishAfter.ja).toBeUndefined();
    });

    it('drops hostile keys through SyncService.applyMergedData without polluting Object.prototype', async () => {
        mockState.meta.set(MANATAN_PROFILES_META_KEY, JSON.stringify(makeRegistry(DEFAULT_PROFILE_ID)));
        const hostileSettings = JSON.parse(
            '{"profile:__proto__:x":{"lnFontSize":99},"__proto__":{"lnFontSize":88},"ja":{"lnFontSize":23}}',
        ) as Record<string, LNReaderSettings>;

        await SyncService.applyMergedData(makePayload(hostileSettings), metadataOnlyConfig);

        expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'x')).toBe(false);
        expect(({} as Record<string, unknown>).x).toBeUndefined();
        const storedDefault = JSON.parse(
            mockState.meta.get(getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID)) ?? '{}',
        ) as Record<string, LNReaderSettings>;
        expect(storedDefault.ja.lnFontSize).toBe(23);
    });
});
