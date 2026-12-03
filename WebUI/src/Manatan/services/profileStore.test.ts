import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getDefaultLnSettings, LNReaderSettings } from '@/features/ln/reader/utils/lnSettings';
import {
    buildDictionaryStateSnapshot,
    createInFlightSaveGate,
    createProfileStore,
    createSettingsSaveScheduler,
    DEFAULT_PROFILE_ID,
    DEVICE_ONLY_SETTINGS_KEYS,
    DeviceOnlySettings,
    generateUniqueProfileId,
    getProfileDictionariesMetaKey,
    getProfileLnSettingsMetaKey,
    getProfileSettingsMetaKey,
    MANATAN_LN_SETTINGS_META_KEY,
    MANATAN_PROFILES_META_KEY,
    MANATAN_SETTINGS_META_KEY,
    normalizeProfileRegistry,
    normalizeSavedSettings,
    ProfileRegistry,
    ProfileStoreDeps,
    SetupWizardError,
    shouldCommitSavedRegistry,
    stripDeviceOnlySettings,
    unpackProfileLnSettingsFromSync,
    updateProfileLanguageInRegistry,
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

    it('serializes overlapping saves resolving in reverse order before a switch runs', async () => {
        const gate = createInFlightSaveGate();
        const events: string[] = [];

        let finishSaveA: (() => void) | undefined;
        const saveAPromise = gate.enqueue(async () => {
            events.push('saveA:start');
            await new Promise<void>((resolve) => {
                finishSaveA = resolve;
            });
            events.push('saveA:write');
        });

        const saveBPromise = gate.enqueue(async () => {
            events.push('saveB:start');
            events.push('saveB:write');
        });

        const switchPromise = gate.waitForIdle().then(() => {
            events.push('switch:write');
        });

        await Promise.resolve();
        expect(events).toEqual(['saveA:start']);

        finishSaveA?.();
        await Promise.all([saveAPromise, saveBPromise, switchPromise]);
        expect(events).toEqual(['saveA:start', 'saveA:write', 'saveB:start', 'saveB:write', 'switch:write']);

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

    it('drops hostile sync keys without polluting Object.prototype', () => {
        const hostileJson = [
            '{"profile:__proto__:x":{"lnFontSize":99},',
            '"profile:constructor:y":{"lnFontSize":88},',
            '"profile:../bad:z":{"lnFontSize":77},',
            '"__proto__":{"lnFontSize":66},',
            '"ja":{"lnFontSize":22}}',
        ].join('');
        const hostile = JSON.parse(hostileJson) as Record<string, LNReaderSettings>;

        const result = unpackProfileLnSettingsFromSync(hostile);

        expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'x')).toBe(false);
        expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'y')).toBe(false);
        expect(({} as Record<string, unknown>).x).toBeUndefined();
        expect(Object.keys(result.byProfile)).toEqual([DEFAULT_PROFILE_ID]);
        expect(result.byProfile[DEFAULT_PROFILE_ID].ja.lnFontSize).toBe(22);
    });

    it('enforces registry key ownership and protects shared or default keys on delete', async () => {
        const malformed = {
            version: 1,
            activeProfileId: 'default',
            profiles: [
                {
                    id: 'default',
                    name: 'Japanese',
                    language: 'japanese',
                    settingsKey: MANATAN_SETTINGS_META_KEY,
                    dictionaryProfileId: 'default',
                    createdAt: 1,
                    updatedAt: 1,
                },
                {
                    id: 'evil',
                    name: 'Evil',
                    language: 'spanish',
                    settingsKey: getProfileSettingsMetaKey('default'),
                    dictionaryProfileId: 'default',
                    createdAt: 2,
                    updatedAt: 2,
                },
                {
                    id: 'mirror-hijack',
                    name: 'Mirror',
                    language: 'french',
                    settingsKey: MANATAN_SETTINGS_META_KEY,
                    dictionaryProfileId: 'shared-dict',
                    createdAt: 3,
                    updatedAt: 3,
                },
                {
                    id: 'registry-hijack',
                    name: 'Registry',
                    language: 'german',
                    settingsKey: MANATAN_PROFILES_META_KEY,
                    dictionaryProfileId: 'shared-dict',
                    createdAt: 4,
                    updatedAt: 4,
                },
                {
                    id: 'evil',
                    name: 'Duplicate',
                    language: 'korean',
                    settingsKey: MANATAN_PROFILES_META_KEY,
                    dictionaryProfileId: 'bad:id',
                    createdAt: 5,
                    updatedAt: 5,
                },
                {
                    id: '../escape',
                    name: 'BadId',
                    language: 'italian',
                    settingsKey: MANATAN_PROFILES_META_KEY,
                    dictionaryProfileId: 'default',
                    createdAt: 6,
                    updatedAt: 6,
                },
            ],
        };

        const normalized = normalizeProfileRegistry(malformed, 'japanese', 100);
        expect(normalized).not.toBeNull();
        const reg = normalized as ProfileRegistry;
        expect(reg.profiles.map((p) => p.id)).toEqual(['default', 'evil', 'mirror-hijack', 'registry-hijack']);
        expect(reg.profiles.find((p) => p.id === 'evil')?.settingsKey).toBe(getProfileSettingsMetaKey('evil'));
        expect(reg.profiles.find((p) => p.id === 'mirror-hijack')?.settingsKey).toBe(
            getProfileSettingsMetaKey('mirror-hijack'),
        );
        expect(reg.profiles.find((p) => p.id === 'registry-hijack')?.settingsKey).toBe(
            getProfileSettingsMetaKey('registry-hijack'),
        );

        const harness = createHarness({
            initialMeta: {
                [MANATAN_PROFILES_META_KEY]: reg,
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
                [getProfileSettingsMetaKey('default')]: { yomitanLanguage: 'japanese' },
                [getProfileDictionariesMetaKey('default')]: buildDictionaryStateSnapshot([]),
                [getProfileSettingsMetaKey('evil')]: { yomitanLanguage: 'spanish' },
                [getProfileSettingsMetaKey('mirror-hijack')]: { yomitanLanguage: 'french' },
                [getProfileDictionariesMetaKey('shared-dict')]: buildDictionaryStateSnapshot([]),
            },
        });

        const hydrated = await harness.store.hydrate();

        // Deleting evil (which referenced default's dictionaryProfileId) must NOT delete default's dictionary key.
        const afterEvil = await harness.store.deleteProfile(hydrated.registry, hydrated.settings, 'evil');
        expect(harness.meta.has(getProfileDictionariesMetaKey('default'))).toBe(true);
        expect(harness.meta.has(getProfileSettingsMetaKey('default'))).toBe(true);
        expect(harness.meta.has(getProfileSettingsMetaKey('evil'))).toBe(false);

        // Deleting mirror-hijack (sharing shared-dict with registry-hijack) must NOT delete shared-dict.
        await harness.store.deleteProfile(afterEvil.registry, afterEvil.settings, 'mirror-hijack');
        expect(harness.meta.has(getProfileDictionariesMetaKey('shared-dict'))).toBe(true);
        expect(harness.meta.has(MANATAN_SETTINGS_META_KEY)).toBe(true);
        expect(harness.meta.has(MANATAN_PROFILES_META_KEY)).toBe(true);
    });

    it('rolls back wizard profile creation on install, toggle, or snapshot failure', async () => {
        // 1. Failure during install after switching from a non-default profile ('french').
        const failInstallHarness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
            },
            initialDictionaries: [{ id: 1, name: 'JMdict', priority: 0, enabled: true }],
            installImpl: async () => ({ status: 'error', message: 'Download failed' }),
        });
        const h1 = await failInstallHarness.store.hydrate();
        const french = await failInstallHarness.store.createProfile(h1.registry, h1.settings, {
            name: 'French',
            language: 'french',
        });

        await expect(
            failInstallHarness.store.applySetupWizardLanguage(french.registry, french.settings, {
                language: 'spanish',
                initialLanguage: 'french',
                isFirstRun: false,
                enableBuiltIn: true,
            }),
        ).rejects.toThrow('Download failed');

        const regAfterInstallFail = JSON.parse(
            failInstallHarness.meta.get(MANATAN_PROFILES_META_KEY) ?? '{}',
        ) as ProfileRegistry;
        expect(regAfterInstallFail.activeProfileId).toBe('french');
        expect(regAfterInstallFail.profiles.map((p) => p.id)).toEqual(['default', 'french']);

        // 2. Failure during Toggle after install succeeded.
        let toggleCount = 0;
        const failToggleHarness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
            },
            initialDictionaries: [
                { id: 1, name: 'JMdict', priority: 0, enabled: true },
                { id: 2, name: 'Kanjidic', priority: 1, enabled: true },
            ],
            manageImpl: async (action, payload) => {
                if (action === 'Toggle') {
                    toggleCount += 1;
                    if (toggleCount === 2) {
                        return { status: 'error', message: 'Toggle failed mid-way' };
                    }
                }
                if (action === 'Toggle' && 'id' in payload) {
                    const target = failToggleHarness.dictionaries.find((d) => d.id === payload.id);
                    if (target) {
                        target.enabled = payload.enabled;
                    }
                }
                return { status: 'ok' };
            },
        });
        const h2 = await failToggleHarness.store.hydrate();
        await expect(
            failToggleHarness.store.applySetupWizardLanguage(h2.registry, h2.settings, {
                language: 'spanish',
                initialLanguage: 'japanese',
                isFirstRun: false,
                enableBuiltIn: true,
            }),
        ).rejects.toThrow('Toggle failed mid-way');

        const regAfterToggleFail = JSON.parse(
            failToggleHarness.meta.get(MANATAN_PROFILES_META_KEY) ?? '{}',
        ) as ProfileRegistry;
        expect(regAfterToggleFail.activeProfileId).toBe(DEFAULT_PROFILE_ID);
        expect(regAfterToggleFail.profiles.map((p) => p.id)).toEqual([DEFAULT_PROFILE_ID]);

        // 3. Failure during snapshot (and rollback failure signals needsRehydrate).
        let failSnapshotOnce = true;
        const failRollbackHarness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
            },
            initialDictionaries: [{ id: 1, name: 'JMdict', priority: 0, enabled: true }],
            onSetMeta: (key) => {
                if (failSnapshotOnce && key === getProfileDictionariesMetaKey('spanish')) {
                    failSnapshotOnce = false;
                    throw new Error('Snapshot write failed');
                }
                if (!failSnapshotOnce && key === MANATAN_PROFILES_META_KEY) {
                    throw new Error('Rollback write failed');
                }
            },
        });
        const h3 = await failRollbackHarness.store.hydrate();
        let caught: unknown;
        try {
            await failRollbackHarness.store.applySetupWizardLanguage(h3.registry, h3.settings, {
                language: 'spanish',
                initialLanguage: 'japanese',
                isFirstRun: false,
                enableBuiltIn: true,
            });
        } catch (err) {
            caught = err;
        }
        expect(caught).toBeInstanceOf(SetupWizardError);
        expect((caught as SetupWizardError).needsRehydrate).toBe(true);
    });

    it('does not attribute the active profile LN mirror to default during sync', async () => {
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
                [MANATAN_LN_SETTINGS_META_KEY]: {
                    ja: { lnFontSize: 20 },
                },
            },
        });

        const hydrated = await harness.store.hydrate();
        const spanish = await harness.store.createProfile(hydrated.registry, hydrated.settings, {
            name: 'Spanish',
            language: 'spanish',
        });

        await harness.store.saveProfileLnSettings('spanish', spanish.registry.activeProfileId, {
            es: { ...getDefaultLnSettings(), lnFontSize: 28 },
        });

        const packed = await harness.store.loadAllProfileLnSettingsForSync({});
        expect(packed['profile:default:ja'].lnFontSize).toBe(20);
        expect(packed['profile:default:es']).toBeUndefined();
        expect(packed['profile:spanish:es'].lnFontSize).toBe(28);
        expect(packed.es.lnFontSize).toBe(28);
    });

    it('gives default nothing when another profile is active and default has no LN key', async () => {
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
            },
        });

        const hydrated = await harness.store.hydrate();
        const spanish = await harness.store.createProfile(hydrated.registry, hydrated.settings, {
            name: 'Spanish',
            language: 'spanish',
        });

        // Spanish is active, default has no namespaced LN key, mirror and local cache have entries.
        await harness.store.saveProfileLnSettings('spanish', spanish.registry.activeProfileId, {
            es: { ...getDefaultLnSettings(), lnFontSize: 27 },
        });
        const packed = await harness.store.loadAllProfileLnSettingsForSync({
            ja: { ...getDefaultLnSettings(), lnFontSize: 21 },
        });

        expect(packed['profile:default:ja']).toBeUndefined();
        expect(packed['profile:default:es']).toBeUndefined();
        expect(packed['profile:spanish:es'].lnFontSize).toBe(27);
    });

    it('handles reserved names, v6 UUID/uppercase/dotted ids, and preserves invalid records', async () => {
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
            },
        });
        let state = await harness.store.hydrate();

        // Create profiles named after reserved JS keys -> reload must preserve all three.
        const c1 = await harness.store.createProfile(state.registry, state.settings, {
            name: 'Constructor',
            language: 'spanish',
            switchToNew: false,
        });
        const c2 = await harness.store.createProfile(c1.registry, c1.settings, {
            name: 'Prototype',
            language: 'french',
            switchToNew: false,
        });
        const c3 = await harness.store.createProfile(c2.registry, c2.settings, {
            name: '__proto__',
            language: 'german',
            switchToNew: false,
        });
        expect(c1.profile.id).toBe('profile');
        expect(c2.profile.id).toBe('profile-2');
        expect(c3.profile.id).toBe('profile-3');

        state = await harness.store.hydrate();
        expect(state.registry.profiles.map((p) => p.name)).toEqual([
            'Japanese',
            'Constructor',
            'Prototype',
            '__proto__',
        ]);

        // v6-like fixture with UUID, uppercase, dotted ids + an invalid record preserved verbatim.
        const invalidEntry = { id: '../opaque', name: 'Opaque', unknownField: { keep: true } };
        const v6Registry = {
            version: 1,
            activeProfileId: '550e8400-e29b-41d4-a716-446655440000',
            profiles: [
                {
                    id: 'default',
                    name: 'Japanese',
                    language: 'japanese',
                    settingsKey: getProfileSettingsMetaKey('default'),
                    dictionaryProfileId: 'default',
                    createdAt: 1,
                    updatedAt: 1,
                },
                {
                    id: '550e8400-e29b-41d4-a716-446655440000',
                    name: 'UUID Profile',
                    language: 'spanish',
                    settingsKey: getProfileSettingsMetaKey('550e8400-e29b-41d4-a716-446655440000'),
                    dictionaryProfileId: '550e8400-e29b-41d4-a716-446655440000',
                    createdAt: 2,
                    updatedAt: 2,
                },
                {
                    id: 'JP_Main',
                    name: 'Upper',
                    language: 'japanese',
                    settingsKey: getProfileSettingsMetaKey('JP_Main'),
                    dictionaryProfileId: 'JP_Main',
                    createdAt: 3,
                    updatedAt: 3,
                },
                {
                    id: 'v6.es.1',
                    name: 'Dotted',
                    language: 'spanish',
                    settingsKey: getProfileSettingsMetaKey('v6.es.1'),
                    dictionaryProfileId: 'v6.es.1',
                    createdAt: 4,
                    updatedAt: 4,
                },
                invalidEntry,
            ],
        };

        const v6Harness = createHarness({
            initialMeta: {
                [MANATAN_PROFILES_META_KEY]: v6Registry,
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'spanish' },
            },
        });
        const v6Hydrated = await v6Harness.store.hydrate();
        expect(v6Hydrated.registry.activeProfileId).toBe('550e8400-e29b-41d4-a716-446655440000');
        expect(v6Hydrated.registry.profiles.map((p) => p.id)).toEqual([
            'default',
            '550e8400-e29b-41d4-a716-446655440000',
            'JP_Main',
            'v6.es.1',
        ]);

        // Writing the registry (rename) preserves the invalid entry verbatim while keeping it out of UI profiles.
        await v6Harness.store.renameProfile(v6Hydrated.registry, 'JP_Main', 'Upper Renamed');
        const persistedRaw = JSON.parse(v6Harness.meta.get(MANATAN_PROFILES_META_KEY) ?? '{}') as {
            profiles: unknown[];
        };
        expect(persistedRaw.profiles).toContainEqual(invalidEntry);
    });

    it('times out stalled saves, coalesces rapid edits, retains dirty state, and uses current registry', async () => {
        vi.useFakeTimers();
        try {
            const harness = createHarness({
                initialMeta: {
                    [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese' },
                },
            });
            const hydrated = await harness.store.hydrate();
            let currentRegistry = hydrated.registry;
            let attempt = 0;
            const seenSignals: AbortSignal[] = [];
            const savedDecks: string[] = [];

            const scheduler = createSettingsSaveScheduler({
                save: async (reg, nextSettings, signal) => {
                    attempt += 1;
                    seenSignals.push(signal);
                    if (attempt === 1) {
                        // Never-settling save on attempt 1.
                        return new Promise<ProfileRegistry>(() => {});
                    }
                    savedDecks.push(nextSettings.ankiDeck ?? '');
                    return reg;
                },
                getCurrentRegistry: () => currentRegistry,
                onRegistryUpdated: (next) => {
                    currentRegistry = next;
                },
                debounceMs: 300,
                timeoutMs: 15_000,
            });

            // Schedule rapid edits; only the latest coalesced edit should run.
            scheduler.schedule(DEFAULT_PROFILE_ID, { ...hydrated.settings, ankiDeck: 'Edit1' });
            scheduler.schedule(DEFAULT_PROFILE_ID, { ...hydrated.settings, ankiDeck: 'Edit2' });
            expect(scheduler.hasPending()).toBe(true);

            // Trigger debounce (300ms) -> attempt 1 stalls.
            await vi.advanceTimersByTimeAsync(300);
            expect(attempt).toBe(1);
            expect(seenSignals[0].aborted).toBe(false);

            // Advance 15s -> timeout fires, aborts signal, retains dirty state.
            await vi.advanceTimersByTimeAsync(15_000);
            expect(seenSignals[0].aborted).toBe(true);
            expect(scheduler.hasPending()).toBe(true);

            // Flush retries the preserved dirty snapshot and succeeds.
            await scheduler.flush();
            expect(attempt).toBe(2);
            expect(savedDecks).toEqual(['Edit2']);
            expect(scheduler.hasPending()).toBe(false);

            // Item D: deferred-save language round trip (Japanese -> Spanish -> Japanese).
            let resolveFirst: ((reg: ProfileRegistry) => void) | undefined;
            let langAttempt = 0;
            const langScheduler = createSettingsSaveScheduler({
                save: async (reg, nextSettings) => {
                    langAttempt += 1;
                    const updated = updateProfileLanguageInRegistry(
                        reg,
                        reg.activeProfileId,
                        nextSettings.yomitanLanguage,
                        1_700_000_000_000 + langAttempt,
                    );
                    if (langAttempt === 1) {
                        return new Promise<ProfileRegistry>((resolve) => {
                            resolveFirst = () => resolve(updated);
                        });
                    }
                    return updated;
                },
                getCurrentRegistry: () => currentRegistry,
                onRegistryUpdated: (next) => {
                    currentRegistry = next;
                },
                debounceMs: 100,
                timeoutMs: 15_000,
            });

            langScheduler.schedule(DEFAULT_PROFILE_ID, { ...hydrated.settings, yomitanLanguage: 'spanish' });
            await vi.advanceTimersByTimeAsync(100);
            expect(langAttempt).toBe(1);

            // Switch back to Japanese while Spanish save is still in-flight.
            langScheduler.schedule(DEFAULT_PROFILE_ID, { ...hydrated.settings, yomitanLanguage: 'japanese' });
            await vi.advanceTimersByTimeAsync(100);

            // First save finishes -> second coalesced save executes with updated currentRegistry -> ends on Japanese.
            resolveFirst?.(currentRegistry);
            await langScheduler.flush();
            expect(langAttempt).toBe(2);
            expect(currentRegistry.profiles[0].language).toBe('japanese');
        } finally {
            vi.useRealTimers();
        }
    });

    it('aborts switch if target has an empty saved dict snapshot and current dict read is null', async () => {
        let returnNullDicts = false;
        const harness = createHarness({
            initialMeta: {
                [MANATAN_SETTINGS_META_KEY]: { yomitanLanguage: 'japanese', ankiDeck: 'JP::Deck' },
            },
            initialDictionaries: [{ id: 1, name: 'JMdict', priority: 0, enabled: true }],
        });

        const hydrated = await harness.store.hydrate();
        const created = await harness.store.createProfile(hydrated.registry, hydrated.settings, {
            name: 'Spanish',
            language: 'spanish',
            switchToNew: false,
        });
        harness.meta.set(getProfileDictionariesMetaKey('spanish'), JSON.stringify(buildDictionaryStateSnapshot([])));

        const storeWithNullDicts = createProfileStore({
            getMetaMap: async () => Object.fromEntries(harness.meta.entries()),
            getMetaJson: async <T>(key: string, fallback: T): Promise<T> => {
                const raw = harness.meta.get(key);
                return raw ? (JSON.parse(raw) as T) : fallback;
            },
            setMetaJson: async <T>(key: string, value: T): Promise<void> => {
                harness.callLog.push(`setMeta:${key}`);
                harness.meta.set(key, JSON.stringify(value));
            },
            deleteMeta: async (key: string) => {
                harness.meta.delete(key);
            },
            getDictionaries: async () => (returnNullDicts ? null : harness.dictionaries),
            manageDictionary: harness.manageMock as ProfileStoreDeps['manageDictionary'],
            readDeviceSettings: () => ({}),
            writeDeviceSettings: () => {},
            getDefaultSettings: () => ({ ...DEFAULT_SETTINGS, mobileMode: false }),
            normalizeSavedSettings,
            now: () => 1_700_000_005_000,
        });

        returnNullDicts = true;
        harness.callLog.length = 0;

        await expect(storeWithNullDicts.switchProfile(created.registry, created.settings, 'spanish')).rejects.toThrow(
            'Failed to read installed dictionaries',
        );

        // Neither mirror nor registry was written.
        expect(harness.callLog).not.toContain(`setMeta:${MANATAN_SETTINGS_META_KEY}`);
        expect(harness.callLog).not.toContain(`setMeta:${MANATAN_PROFILES_META_KEY}`);
        const regAfter = JSON.parse(harness.meta.get(MANATAN_PROFILES_META_KEY) ?? '{}') as ProfileRegistry;
        expect(regAfter.activeProfileId).toBe(DEFAULT_PROFILE_ID);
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

    it('truncates long profile IDs at 63/64/65-char boundaries without looping on collisions', () => {
        const existing = new Set<string>(['default']);

        // 64-char name created three times: fits in 64 chars each time.
        const name64 = 'a'.repeat(64);
        const first64 = generateUniqueProfileId(name64, existing);
        expect(first64).toBe('a'.repeat(64));
        expect(first64.length).toBe(64);
        existing.add(first64);

        const second64 = generateUniqueProfileId(name64, existing);
        expect(second64).toBe(`${'a'.repeat(62)}-2`);
        expect(second64.length).toBe(64);
        existing.add(second64);

        const third64 = generateUniqueProfileId(name64, existing);
        expect(third64).toBe(`${'a'.repeat(62)}-3`);
        expect(third64.length).toBe(64);
        existing.add(third64);

        // 63-char name (including a trailing hyphen after truncation): strips trailing '-' before suffix.
        const name63 = `${'b'.repeat(61)}-x`;
        expect(name63.length).toBe(63);
        const first63 = generateUniqueProfileId(name63, existing);
        expect(first63).toBe(name63);
        existing.add(first63);

        const second63 = generateUniqueProfileId(name63, existing);
        expect(second63).toBe(`${'b'.repeat(61)}-2`);
        expect(second63.length).toBe(63);
        existing.add(second63);

        // 65-char name: truncated to 64 chars on first create and suffixed within 64 chars on collision.
        const name65 = 'c'.repeat(65);
        const first65 = generateUniqueProfileId(name65, existing);
        expect(first65).toBe('c'.repeat(64));
        expect(first65.length).toBe(64);
        existing.add(first65);

        const second65 = generateUniqueProfileId(name65, existing);
        expect(second65).toBe(`${'c'.repeat(62)}-2`);
        expect(second65.length).toBe(64);
    });
});
