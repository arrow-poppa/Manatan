import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getDefaultLnSettings, LNReaderSettings } from '@/features/ln/reader/utils/lnSettings';
import {
    buildDictionaryStateSnapshot,
    createInFlightSaveGate,
    createProfileStore,
    DEFAULT_PROFILE_ID,
    DEVICE_ONLY_SETTINGS_KEYS,
    DeviceOnlySettings,
    getProfileDictionariesMetaKey,
    getProfileLnSettingsMetaKey,
    getProfileSettingsMetaKey,
    MANATAN_LN_SETTINGS_META_KEY,
    MANATAN_PROFILES_META_KEY,
    MANATAN_SETTINGS_META_KEY,
    normalizeSavedSettings,
    ProfileRegistry,
    ProfileStoreDeps,
    shouldCommitSavedRegistry,
    stripDeviceOnlySettings,
} from '@/Manatan/services/profileStoreLogic';
import { secretStore } from '@/Manatan/services/secretStore';
import { DEFAULT_SETTINGS, Settings } from '@/Manatan/types';
import type { DictionaryMeta } from '@/Manatan/utils/api';

interface Harness {
    meta: Map<string, string>;
    callLog: string[];
    dictionaries: DictionaryMeta[];
    deviceSettings: DeviceOnlySettings;
    manageMock: ReturnType<typeof vi.fn>;
    installMock: ReturnType<typeof vi.fn>;
    resetMock: ReturnType<typeof vi.fn>;
    store: ReturnType<typeof createProfileStore>;
}

const createHarness = (options?: {
    initialMeta?: Record<string, unknown>;
    initialDictionaries?: DictionaryMeta[];
    initialDeviceSettings?: DeviceOnlySettings;
    manageImpl?: ProfileStoreDeps['manageDictionary'];
    installImpl?: NonNullable<ProfileStoreDeps['installLanguageDictionary']>;
    onSetMeta?: (key: string, value: unknown) => void;
}): Harness => {
    const meta = new Map<string, string>();
    Object.entries(options?.initialMeta ?? {}).forEach(([key, value]) => {
        meta.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    });

    const callLog: string[] = [];
    let dictionaries: DictionaryMeta[] = (options?.initialDictionaries ?? []).map((dict) => ({ ...dict }));
    let deviceSettings: DeviceOnlySettings = { ...(options?.initialDeviceSettings ?? {}) };
    let tick = 1_700_000_000_000;

    const resetMock = vi.fn();
    const defaultManage: ProfileStoreDeps['manageDictionary'] = async (action, payload) => {
        callLog.push(`manage:${action}`);
        if (action === 'Toggle' && 'id' in payload) {
            dictionaries = dictionaries.map((dict) =>
                dict.id === payload.id ? { ...dict, enabled: payload.enabled } : dict,
            );
        } else if (action === 'Reorder' && 'order' in payload) {
            const rank = new Map<number, number>(payload.order.map((id, index) => [id, index]));
            dictionaries = dictionaries
                .map((dict) => ({
                    ...dict,
                    priority: rank.get(dict.id) ?? dict.priority,
                }))
                .sort((a, b) => a.priority - b.priority);
        }
        return { status: 'ok' };
    };

    const manageMock = vi.fn(options?.manageImpl ?? defaultManage);

    const defaultInstall: NonNullable<ProfileStoreDeps['installLanguageDictionary']> = async (
        language,
        installOpts,
    ) => {
        callLog.push(`install:${language}:${installOpts?.additive ? 'additive' : 'default'}`);
        const nextId = dictionaries.reduce((max, dict) => Math.max(max, dict.id), 0) + 1;
        dictionaries = [
            ...dictionaries,
            {
                id: nextId,
                name: `Built-in ${language}`,
                priority: dictionaries.length,
                enabled: true,
            },
        ];
        return { status: 'ok', message: `Imported Built-in ${language}` };
    };

    const installMock = vi.fn(options?.installImpl ?? defaultInstall);

    const store = createProfileStore({
        getMetaMap: async () => {
            callLog.push('getMetaMap');
            return Object.fromEntries(meta.entries());
        },
        getMetaJson: async <T>(key: string, fallback: T): Promise<T> => {
            callLog.push(`getMeta:${key}`);
            const raw = meta.get(key);
            if (!raw) {
                return fallback;
            }
            return JSON.parse(raw) as T;
        },
        setMetaJson: async <T>(key: string, value: T): Promise<void> => {
            callLog.push(`setMeta:${key}`);
            options?.onSetMeta?.(key, value);
            meta.set(key, JSON.stringify(value));
        },
        deleteMeta: async (key: string): Promise<void> => {
            callLog.push(`deleteMeta:${key}`);
            meta.delete(key);
        },
        getDictionaries: async () => {
            callLog.push('getDictionaries');
            return dictionaries.map((dict) => ({ ...dict }));
        },
        manageDictionary: manageMock as ProfileStoreDeps['manageDictionary'],
        installLanguageDictionary: installMock as NonNullable<ProfileStoreDeps['installLanguageDictionary']>,
        readDeviceSettings: () => ({ ...deviceSettings }),
        writeDeviceSettings: (next) => {
            deviceSettings = { ...next };
        },
        getDefaultSettings: () => ({ ...DEFAULT_SETTINGS, mobileMode: false }),
        normalizeSavedSettings,
        now: () => {
            tick += 100;
            return tick;
        },
    });

    return {
        meta,
        callLog,
        get dictionaries() {
            return dictionaries;
        },
        get deviceSettings() {
            return deviceSettings;
        },
        manageMock,
        installMock,
        resetMock,
        store,
    };
};

describe('profileStore', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it('migrates legacy single manatan_settings_v1 into the default profile named after yomitanLanguage', async () => {
        const legacyLn: Record<string, Partial<LNReaderSettings>> = {
            ja: { lnFontSize: 22, lnTheme: 'sepia' },
        };
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: {
                    yomitanLanguage: 'portuguese',
                    ankiDeck: 'Portuguese::Mining',
                    mobileMode: true,
                    yomitanPopupWidthPx: 480,
                },
                [MANATAN_LN_SETTINGS_META_KEY]: legacyLn,
            },
            initialDictionaries: [
                { id: 1, name: 'Wiktionary PT', priority: 0, enabled: true },
                { id: 2, name: 'JMdict', priority: 1, enabled: false },
            ],
        });

        const result = await harness.store.hydrate();

        expect(result.migrated).toBe(true);
        expect(result.registry.version).toBe(1);
        expect(result.registry.activeProfileId).toBe(DEFAULT_PROFILE_ID);
        expect(result.registry.profiles).toHaveLength(1);
        expect(result.registry.profiles[0]).toMatchObject({
            id: DEFAULT_PROFILE_ID,
            name: 'Portuguese',
            language: 'portuguese',
            settingsKey: getProfileSettingsMetaKey(DEFAULT_PROFILE_ID),
            dictionaryProfileId: DEFAULT_PROFILE_ID,
        });

        expect(result.settings.yomitanLanguage).toBe('portuguese');
        expect(result.settings.ankiDeck).toBe('Portuguese::Mining');
        expect(result.settings.mobileMode).toBe(true);
        expect(result.settings.yomitanPopupWidthPx).toBe(480);

        const savedRegistry = JSON.parse(harness.meta.get(MANATAN_PROFILES_META_KEY) ?? 'null') as ProfileRegistry;
        expect(savedRegistry.activeProfileId).toBe(DEFAULT_PROFILE_ID);

        const savedProfileSnapshot = JSON.parse(
            harness.meta.get(getProfileSettingsMetaKey(DEFAULT_PROFILE_ID)) ?? '{}',
        ) as Record<string, unknown>;
        expect(savedProfileSnapshot.ankiDeck).toBe('Portuguese::Mining');
        DEVICE_ONLY_SETTINGS_KEYS.forEach((deviceKey) => {
            expect(savedProfileSnapshot).not.toHaveProperty(deviceKey);
        });

        const migratedLn = JSON.parse(
            harness.meta.get(getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID)) ?? '{}',
        ) as Record<string, LNReaderSettings>;
        expect(migratedLn.ja.lnFontSize).toBe(22);
        expect(migratedLn.ja.lnTheme).toBe('sepia');
    });

    it('supports create, duplicate, rename, and delete with default protection', async () => {
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: {
                    yomitanLanguage: 'japanese',
                    ankiDeck: 'JP::Deck',
                    mobileMode: true,
                },
            },
            initialDictionaries: [
                { id: 1, name: 'JMdict', priority: 0, enabled: true },
                { id: 2, name: 'Wiktionary ES', priority: 1, enabled: false },
            ],
        });

        const hydrated = await harness.store.hydrate();

        // Create Spanish profile and switch to it.
        const created = await harness.store.createProfile(hydrated.registry, hydrated.settings, {
            name: 'Spanish',
            language: 'spanish',
        });
        expect(created.profile.id).toBe('spanish');
        expect(created.registry.activeProfileId).toBe('spanish');
        expect(created.settings.yomitanLanguage).toBe('spanish');
        expect(created.settings.ankiDeck).toBe('');
        // Device-only settings survive the switch unchanged.
        expect(created.settings.mobileMode).toBe(true);

        // Save Spanish-specific settings & LN settings.
        const spanishSettings: Settings = {
            ...created.settings,
            ankiDeck: 'ES::Mining',
        };
        const afterSaveReg = await harness.store.saveActiveProfileSettings(created.registry, spanishSettings);
        await harness.store.saveProfileLnSettings('spanish', 'spanish', {
            es: { ...getDefaultLnSettings(), lnFontSize: 24 },
        });

        // Duplicate Spanish profile.
        const duplicated = await harness.store.duplicateProfile(
            afterSaveReg,
            spanishSettings,
            'spanish',
            'Spanish Alt',
        );
        expect(duplicated.profile.id).toBe('spanish-alt');
        expect(duplicated.registry.activeProfileId).toBe('spanish-alt');
        expect(duplicated.settings.yomitanLanguage).toBe('spanish');
        expect(duplicated.settings.ankiDeck).toBe('ES::Mining');

        const duplicatedLnRaw = harness.meta.get(getProfileLnSettingsMetaKey('spanish-alt')) ?? '{}';
        const duplicatedLn = JSON.parse(duplicatedLnRaw) as Record<string, LNReaderSettings>;
        expect(duplicatedLn.es.lnFontSize).toBe(24);

        // Rename duplicated profile.
        const renamedRegistry = await harness.store.renameProfile(duplicated.registry, 'spanish-alt', 'Spanish Novels');
        expect(renamedRegistry.profiles.find((p) => p.id === 'spanish-alt')?.name).toBe('Spanish Novels');

        // Default profile cannot be deleted.
        await expect(
            harness.store.deleteProfile(renamedRegistry, duplicated.settings, DEFAULT_PROFILE_ID),
        ).rejects.toThrow('default profile cannot be deleted');

        // Deleting the active profile switches to default first and deletes its keys.
        const afterDelete = await harness.store.deleteProfile(renamedRegistry, duplicated.settings, 'spanish-alt');
        expect(afterDelete.registry.activeProfileId).toBe(DEFAULT_PROFILE_ID);
        expect(afterDelete.registry.profiles.map((p) => p.id)).toEqual([DEFAULT_PROFILE_ID, 'spanish']);
        expect(afterDelete.settings.yomitanLanguage).toBe('japanese');
        expect(afterDelete.settings.ankiDeck).toBe('JP::Deck');
        expect(harness.meta.has(getProfileSettingsMetaKey('spanish-alt'))).toBe(false);
        expect(harness.meta.has(getProfileDictionariesMetaKey('spanish-alt'))).toBe(false);
        expect(harness.meta.has(getProfileLnSettingsMetaKey('spanish-alt'))).toBe(false);
    });

    it('switches in order (save outgoing, load incoming, mirror/registry, apply dicts)', async () => {
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: {
                    yomitanLanguage: 'japanese',
                    ankiDeck: 'JP::Deck',
                },
            },
            initialDictionaries: [
                { id: 1, name: 'JMdict', priority: 0, enabled: true },
                { id: 2, name: 'Wiktionary ES', priority: 1, enabled: false },
            ],
        });

        const hydrated = await harness.store.hydrate();
        const created = await harness.store.createProfile(hydrated.registry, hydrated.settings, {
            name: 'Spanish',
            language: 'spanish',
            switchToNew: false,
        });

        // Pre-seed Spanish profile with reversed dictionary order and swapped enabled flags.
        harness.meta.set(
            getProfileDictionariesMetaKey('spanish'),
            JSON.stringify(
                buildDictionaryStateSnapshot([
                    { id: 2, name: 'Wiktionary ES', priority: 0, enabled: true },
                    { id: 1, name: 'JMdict', priority: 1, enabled: false },
                ]),
            ),
        );
        harness.meta.set(
            getProfileSettingsMetaKey('spanish'),
            JSON.stringify({ yomitanLanguage: 'spanish', ankiDeck: 'ES::Deck' }),
        );

        harness.callLog.length = 0;
        const outgoingModified: Settings = { ...created.settings, ankiDeck: 'JP::Updated' };
        const switched = await harness.store.switchProfile(created.registry, outgoingModified, 'spanish');

        expect(switched.registry.activeProfileId).toBe('spanish');
        expect(switched.settings.ankiDeck).toBe('ES::Deck');

        const saveOutgoingIdx = harness.callLog.indexOf(`setMeta:${getProfileSettingsMetaKey(DEFAULT_PROFILE_ID)}`);
        const loadIncomingIdx = harness.callLog.indexOf(`getMeta:${getProfileSettingsMetaKey('spanish')}`);
        const updateMirrorIdx = harness.callLog.indexOf(`setMeta:${MANATAN_SETTINGS_META_KEY}`);
        const updateRegistryIdx = harness.callLog.indexOf(`setMeta:${MANATAN_PROFILES_META_KEY}`);
        const firstManageIdx = harness.callLog.findIndex((entry) => entry.startsWith('manage:'));

        expect(saveOutgoingIdx).toBeGreaterThanOrEqual(0);
        expect(loadIncomingIdx).toBeGreaterThan(saveOutgoingIdx);
        expect(updateMirrorIdx).toBeGreaterThan(loadIncomingIdx);
        expect(updateRegistryIdx).toBeGreaterThan(updateMirrorIdx);
        expect(firstManageIdx).toBeGreaterThan(updateRegistryIdx);

        // Mirror reflects the incoming active profile.
        const mirror = JSON.parse(harness.meta.get(MANATAN_SETTINGS_META_KEY) ?? '{}') as Settings;
        expect(mirror.yomitanLanguage).toBe('spanish');
        expect(mirror.ankiDeck).toBe('ES::Deck');

        // Outgoing profile snapshot saved updated deck without device-only keys.
        const savedDefault = JSON.parse(
            harness.meta.get(getProfileSettingsMetaKey(DEFAULT_PROFILE_ID)) ?? '{}',
        ) as Record<string, unknown>;
        expect(savedDefault.ankiDeck).toBe('JP::Updated');
        expect(savedDefault).not.toHaveProperty('mobileMode');
    });

    it('applies dictionary state via manage (Toggle/Reorder) and never calls reset or Delete', async () => {
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
            },
            initialDictionaries: [
                { id: 10, name: 'JMdict', priority: 0, enabled: true },
                { id: 20, name: 'Wiktionary FR', priority: 1, enabled: false },
                { id: 30, name: 'Newly Installed', priority: 2, enabled: true },
            ],
        });

        const hydrated = await harness.store.hydrate();
        const created = await harness.store.createProfile(hydrated.registry, hydrated.settings, {
            name: 'French',
            language: 'french',
            switchToNew: false,
        });

        harness.meta.set(
            getProfileDictionariesMetaKey('french'),
            JSON.stringify(
                buildDictionaryStateSnapshot([
                    { id: 20, name: 'Wiktionary FR', priority: 0, enabled: true },
                    { id: 10, name: 'JMdict', priority: 1, enabled: false },
                ]),
            ),
        );

        await harness.store.switchProfile(created.registry, created.settings, 'french');

        expect(harness.resetMock).not.toHaveBeenCalled();
        const actions = harness.manageMock.mock.calls.map(([action]) => action);
        expect(actions).not.toContain('Delete');
        expect(harness.manageMock).toHaveBeenCalledWith('Toggle', { id: 10, enabled: false });
        expect(harness.manageMock).toHaveBeenCalledWith('Toggle', { id: 20, enabled: true });
        expect(harness.manageMock).toHaveBeenCalledWith('Toggle', { id: 30, enabled: false });
        expect(harness.manageMock).toHaveBeenCalledWith('Reorder', { order: [20, 10, 30] });

        expect(harness.dictionaries).toEqual([
            { id: 20, name: 'Wiktionary FR', priority: 0, enabled: true },
            { id: 10, name: 'JMdict', priority: 1, enabled: false },
            { id: 30, name: 'Newly Installed', priority: 2, enabled: false },
        ]);
    });

    it('rolls back mirror and registry if applying dictionaries fails during switch', async () => {
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese', ankiDeck: 'JP::Deck' },
            },
            initialDictionaries: [
                { id: 1, name: 'JMdict', priority: 0, enabled: true },
                { id: 2, name: 'Wiktionary DE', priority: 1, enabled: false },
            ],
            manageImpl: async () => ({ status: 'error', message: 'SQLite busy' }),
        });

        const hydrated = await harness.store.hydrate();
        const created = await harness.store.createProfile(hydrated.registry, hydrated.settings, {
            name: 'German',
            language: 'german',
            switchToNew: false,
        });
        harness.meta.set(
            getProfileDictionariesMetaKey('german'),
            JSON.stringify(
                buildDictionaryStateSnapshot([
                    { id: 2, name: 'Wiktionary DE', priority: 0, enabled: true },
                    { id: 1, name: 'JMdict', priority: 1, enabled: false },
                ]),
            ),
        );

        await expect(harness.store.switchProfile(created.registry, created.settings, 'german')).rejects.toThrow(
            'SQLite busy',
        );

        // Mirror and registry rolled back to default profile.
        const registryAfterFailure = JSON.parse(harness.meta.get(MANATAN_PROFILES_META_KEY) ?? '{}') as ProfileRegistry;
        const mirrorAfterFailure = JSON.parse(harness.meta.get(MANATAN_SETTINGS_META_KEY) ?? '{}') as Settings;
        expect(registryAfterFailure.activeProfileId).toBe(DEFAULT_PROFILE_ID);
        expect(mirrorAfterFailure.yomitanLanguage).toBe('japanese');
        expect(mirrorAfterFailure.ankiDeck).toBe('JP::Deck');
    });

    it('namespaces LN settings per profile and round-trips all profiles through sync', async () => {
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
                [MANATAN_LN_SETTINGS_META_KEY]: {
                    ja: { lnFontSize: 20, lnTheme: 'dark' },
                },
            },
        });

        const hydrated = await harness.store.hydrate();
        const created = await harness.store.createProfile(hydrated.registry, hydrated.settings, {
            name: 'Spanish',
            language: 'spanish',
        });

        // Default profile loads migrated legacy LN settings.
        const defaultLn = await harness.store.loadProfileLnSettings(DEFAULT_PROFILE_ID, {});
        expect(defaultLn.settingsByLanguage.ja.lnFontSize).toBe(20);

        // Spanish profile starts isolated from default's LN settings.
        const spanishLnInitial = await harness.store.loadProfileLnSettings('spanish', {});
        expect(spanishLnInitial.settingsByLanguage).toEqual({});

        // Save Spanish LN settings and verify SyncService pack carries both profiles.
        await harness.store.saveProfileLnSettings('spanish', created.registry.activeProfileId, {
            es: { ...getDefaultLnSettings(), lnFontSize: 26, lnTheme: 'light' },
        });

        const syncPayload = await harness.store.loadAllProfileLnSettingsForSync({});
        expect(syncPayload['profile:default:ja'].lnFontSize).toBe(20);
        expect(syncPayload['profile:spanish:es'].lnFontSize).toBe(26);
        // Active profile also exports plain language key for compatibility.
        expect(syncPayload.es.lnFontSize).toBe(26);

        // Apply sync payload onto a fresh device with matching profiles.
        const freshDevice = createHarness({
            initialMeta: {
                [MANATAN_PROFILES_META_KEY]: created.registry,
            },
        });
        await freshDevice.store.applyProfileLnSettingsFromSync(syncPayload);

        const syncedDefault = await freshDevice.store.loadProfileLnSettings(DEFAULT_PROFILE_ID, {});
        const syncedSpanish = await freshDevice.store.loadProfileLnSettings('spanish', {});
        expect(syncedDefault.settingsByLanguage.ja.lnFontSize).toBe(20);
        expect(syncedSpanish.settingsByLanguage.es.lnFontSize).toBe(26);
    });

    it('selects or creates a profile by language for SetupWizard without calling reset', async () => {
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
            },
        });

        const hydrated = await harness.store.hydrate();
        const firstSelect = await harness.store.selectOrCreateProfileForLanguage(
            hydrated.registry,
            hydrated.settings,
            'korean',
        );
        expect(firstSelect.created).toBe(true);
        expect(firstSelect.profile.name).toBe('Korean');
        expect(firstSelect.registry.activeProfileId).toBe(firstSelect.profile.id);
        expect(harness.resetMock).not.toHaveBeenCalled();

        const secondSelect = await harness.store.selectOrCreateProfileForLanguage(
            firstSelect.registry,
            firstSelect.settings,
            'japanese',
        );
        expect(secondSelect.created).toBe(false);
        expect(secondSelect.profile.id).toBe(DEFAULT_PROFILE_ID);
        expect(secondSelect.registry.activeProfileId).toBe(DEFAULT_PROFILE_ID);
    });

    it('installs additively on new wizard language, isolates dicts, and restores on switch back', async () => {
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
            },
            initialDictionaries: [
                { id: 1, name: 'JMdict', priority: 0, enabled: true },
                { id: 2, name: 'Kanjidic', priority: 1, enabled: true },
            ],
        });

        const hydrated = await harness.store.hydrate();
        harness.manageMock.mockClear();
        harness.installMock.mockClear();

        // Wizard changes language from Japanese to Spanish (new profile).
        const wizardResult = await harness.store.applySetupWizardLanguage(hydrated.registry, hydrated.settings, {
            language: 'spanish',
            initialLanguage: 'japanese',
            isFirstRun: false,
            enableBuiltIn: true,
        });

        expect(wizardResult.created).toBe(true);
        expect(wizardResult.installedDictionary).toBe(true);
        expect(wizardResult.registry.activeProfileId).toBe('spanish');
        expect(harness.installMock).toHaveBeenCalledTimes(1);
        expect(harness.installMock).toHaveBeenCalledWith('spanish', { additive: true });
        expect(harness.resetMock).not.toHaveBeenCalled();

        // Only the newly installed Spanish dictionary is enabled; Japanese ones were disabled via Toggle.
        expect(harness.manageMock).toHaveBeenCalledWith('Toggle', { id: 1, enabled: false });
        expect(harness.manageMock).toHaveBeenCalledWith('Toggle', { id: 2, enabled: false });
        expect(harness.dictionaries).toEqual([
            { id: 1, name: 'JMdict', priority: 0, enabled: false },
            { id: 2, name: 'Kanjidic', priority: 1, enabled: false },
            { id: 3, name: 'Built-in spanish', priority: 2, enabled: true },
        ]);

        // Switching back to default (Japanese) restores JMdict + Kanjidic and disables Spanish.
        harness.manageMock.mockClear();
        const backToJapanese = await harness.store.switchProfile(
            wizardResult.registry,
            wizardResult.settings,
            DEFAULT_PROFILE_ID,
        );
        expect(backToJapanese.registry.activeProfileId).toBe(DEFAULT_PROFILE_ID);
        expect(harness.dictionaries).toEqual([
            { id: 1, name: 'JMdict', priority: 0, enabled: true },
            { id: 2, name: 'Kanjidic', priority: 1, enabled: true },
            { id: 3, name: 'Built-in spanish', priority: 2, enabled: false },
        ]);

        // Selecting an existing language profile in the wizard only switches and does not reinstall.
        harness.installMock.mockClear();
        const existingResult = await harness.store.applySetupWizardLanguage(
            backToJapanese.registry,
            backToJapanese.settings,
            {
                language: 'spanish',
                initialLanguage: 'japanese',
                isFirstRun: false,
                enableBuiltIn: true,
            },
        );
        expect(existingResult.created).toBe(false);
        expect(existingResult.installedDictionary).toBe(false);
        expect(existingResult.registry.activeProfileId).toBe('spanish');
        expect(harness.installMock).not.toHaveBeenCalled();
        expect(harness.dictionaries).toEqual([
            { id: 1, name: 'JMdict', priority: 0, enabled: false },
            { id: 2, name: 'Kanjidic', priority: 1, enabled: false },
            { id: 3, name: 'Built-in spanish', priority: 2, enabled: true },
        ]);
    });

    it('waits for an in-flight settings save before transitioning and ignores stale save registries', async () => {
        const gate = createInFlightSaveGate();
        const order: string[] = [];

        let triggerReject: (() => void) | undefined;
        const pendingSave = new Promise<void>((resolve) => {
            triggerReject = resolve;
        }).then(() => Promise.reject(new Error('network blip')));

        gate.track(
            pendingSave.catch(() => {
                order.push('save-settled');
            }),
        );

        const transitionPromise = gate.waitForIdle().then(() => {
            order.push('transition-started');
        });

        await Promise.resolve();
        expect(order).toEqual([]);

        triggerReject?.();
        await transitionPromise;
        expect(order).toEqual(['save-settled', 'transition-started']);

        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
            },
        });
        const hydrated = await harness.store.hydrate();
        const staleUpdated: ProfileRegistry = { ...hydrated.registry };
        const switchedRegistry: ProfileRegistry = { ...hydrated.registry, activeProfileId: 'spanish' };

        expect(shouldCommitSavedRegistry(hydrated.registry, hydrated.registry, staleUpdated)).toBe(true);
        expect(shouldCommitSavedRegistry(hydrated.registry, switchedRegistry, staleUpdated)).toBe(false);
        expect(shouldCommitSavedRegistry(hydrated.registry, hydrated.registry, hydrated.registry)).toBe(false);
    });

    it('isolates device-local secrets from profile JSON, global-meta writes, mirror, and sync', async () => {
        const secretValue = 'sk-live-SUPER_SECRET_BYOK_KEY_987654';
        expect(secretStore.set('ai.openai', secretValue)).toBe(true);
        expect(secretStore.set('ai.gemini', `${secretValue}-gemini`)).toBe(true);

        const writtenMetaValues: string[] = [];
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
            },
            onSetMeta: (key, value) => {
                writtenMetaValues.push(`${key}=${JSON.stringify(value)}`);
            },
        });

        const hydrated = await harness.store.hydrate();
        const created = await harness.store.createProfile(hydrated.registry, hydrated.settings, {
            name: 'English',
            language: 'english',
        });
        await harness.store.saveActiveProfileSettings(created.registry, {
            ...created.settings,
            ankiDeck: 'EN::Deck',
        });
        const syncPayload = await harness.store.loadAllProfileLnSettingsForSync({});

        // Check every written global-meta payload, profile JSON, mirror, and sync payload.
        writtenMetaValues.forEach((serialized) => {
            expect(serialized).not.toContain(secretValue);
        });
        Array.from(harness.meta.values()).forEach((serialized) => {
            expect(serialized).not.toContain(secretValue);
        });
        expect(JSON.stringify(stripDeviceOnlySettings(created.settings))).not.toContain(secretValue);
        expect(JSON.stringify(syncPayload)).not.toContain(secretValue);

        // Secrets stay shared across profile switches and survive reset-to-defaults.
        await harness.store.saveActiveProfileSettings(created.registry, { ...DEFAULT_SETTINGS });
        expect(secretStore.get('ai.openai')).toBe(secretValue);
        expect(secretStore.get('ai.gemini')).toBe(`${secretValue}-gemini`);
    });
});
