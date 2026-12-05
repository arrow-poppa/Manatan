import {
    LNReaderSettings,
    mergeWithDefaultLnSettings,
    normalizeLnSettingsLanguage,
} from '@/features/ln/reader/utils/lnSettings';
import { DEFAULT_SETTINGS, Settings, YomitanLanguage } from '@/Manatan/types';
import type { DictionaryMeta } from '@/Manatan/utils/api';
import {
    normalizeLegacyTextBoxContextMenuTrigger,
    normalizeTextBoxContextMenuHotkeys,
} from '@/Manatan/utils/contextMenuTrigger';
import { getYomitanLanguageLabel, YOMITAN_LANGUAGE_OPTIONS } from '@/Manatan/utils/language';
import { normalizeLookupTrigger } from '@/Manatan/utils/lookupTrigger';

export const MANATAN_SETTINGS_META_KEY = 'manatan_settings_v1';
export const MANATAN_PROFILES_META_KEY = 'manatan_profiles_v1';
export const MANATAN_PROFILE_SETTINGS_META_PREFIX = 'manatan_profile_settings_v1:';
export const MANATAN_PROFILE_DICTIONARIES_META_PREFIX = 'manatan_profile_dictionaries_v1:';
export const MANATAN_LN_SETTINGS_META_KEY = 'manatan_ln_settings_by_language_v1';

export const getProfileSettingsMetaKey = (profileId: string): string =>
    `${MANATAN_PROFILE_SETTINGS_META_PREFIX}${profileId}`;

export const getProfileDictionariesMetaKey = (dictionaryProfileId: string): string =>
    `${MANATAN_PROFILE_DICTIONARIES_META_PREFIX}${dictionaryProfileId}`;

export const getProfileLnSettingsMetaKey = (profileId: string): string =>
    `${MANATAN_LN_SETTINGS_META_KEY}:${profileId}`;

export const DEFAULT_PROFILE_ID = 'default';
export const PROFILE_REGISTRY_VERSION = 1;
export const PROFILE_DICTIONARIES_VERSION = 1;
export const DEVICE_SETTINGS_STORAGE_KEY = 'manatan.device_settings.v1';
export const PROFILE_LN_SYNC_PREFIX = 'profile:';

export const DEVICE_ONLY_SETTINGS_KEYS = [
    'mobileMode',
    'debugMode',
    'disableStatusIcon',
    'enableDoubleTapZoom',
    'tapZonePercent',
    'yomitanPopupWidthPx',
    'yomitanPopupHeightPx',
    'yomitanPopupScalePercent',
    'animePopupWidthUnit',
    'animePopupHeightUnit',
    'animePopupTopOffsetUnit',
    'animePopupLeftOffsetUnit',
    'animePopupWidthPercent',
    'animePopupHeightPercent',
    'animePopupTopOffsetPercent',
    'animePopupLeftOffsetPercent',
    'animePopupWidthPx',
    'animePopupHeightPx',
    'animePopupTopOffsetPx',
    'animePopupLeftOffsetPx',
    'site',
] as const satisfies ReadonlyArray<keyof Settings>;

export type DeviceOnlySettingsKey = (typeof DEVICE_ONLY_SETTINGS_KEYS)[number];
export type DeviceOnlySettings = Partial<Pick<Settings, DeviceOnlySettingsKey>>;
export type ProfileSettingsSnapshot = Partial<Omit<Settings, DeviceOnlySettingsKey>>;

export interface ProfileRecord {
    id: string;
    name: string;
    language: YomitanLanguage;
    settingsKey: string;
    dictionaryProfileId: string;
    createdAt: number;
    updatedAt: number;
}

export interface ProfileRegistry {
    version: 1;
    activeProfileId: string;
    profiles: ProfileRecord[];
    preservedInvalidProfiles?: ReadonlyArray<unknown>;
}

export interface ProfileDictionaryEntry {
    id: number;
    name: string;
    enabled: boolean;
    priority: number;
}

export interface ProfileDictionaryState {
    version: 1;
    dictionaries: ProfileDictionaryEntry[];
}

export type DictionaryManageOperation =
    | { action: 'Toggle'; payload: { id: number; enabled: boolean } }
    | { action: 'Reorder'; payload: { order: number[] } };

const DEVICE_ONLY_KEY_SET: ReadonlySet<string> = new Set(DEVICE_ONLY_SETTINGS_KEYS);
const VALID_LANGUAGES: ReadonlySet<string> = new Set(YOMITAN_LANGUAGE_OPTIONS.map((option) => option.value));

export const isYomitanLanguage = (value: unknown): value is YomitanLanguage =>
    typeof value === 'string' && VALID_LANGUAGES.has(value);

export const normalizeYomitanLanguage = (value: unknown): YomitanLanguage =>
    isYomitanLanguage(value) ? value : 'japanese';

export const isDeviceOnlySettingKey = (key: string): key is DeviceOnlySettingsKey => DEVICE_ONLY_KEY_SET.has(key);

export const isMobileUserAgent = (): boolean => {
    if (typeof navigator === 'undefined') {
        return false;
    }

    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
};

export const getDefaultSettings = (): Settings => ({
    ...DEFAULT_SETTINGS,
    mobileMode: isMobileUserAgent(),
});

export const normalizeSavedSettings = (savedSettings?: Partial<Settings> | null): Partial<Settings> => {
    if (!savedSettings) {
        return {};
    }

    const normalizedSettings = { ...savedSettings };
    if ('brightnessMode' in normalizedSettings) {
        delete (normalizedSettings as Partial<Record<'brightnessMode', unknown>>).brightnessMode;
    }

    const legacySettings = normalizedSettings as Partial<Settings> & {
        textBoxContextMenuHotkey?: string;
        textBoxContextMenuTrigger?: string;
    };

    normalizedSettings.yomitanLookupTrigger = normalizeLookupTrigger(normalizedSettings.yomitanLookupTrigger);
    const normalizedContextMenuHotkeys = normalizeTextBoxContextMenuHotkeys(
        normalizedSettings.textBoxContextMenuHotkeys ?? legacySettings.textBoxContextMenuHotkey,
    );
    normalizedSettings.textBoxContextMenuHotkeys = normalizedContextMenuHotkeys.length
        ? normalizedContextMenuHotkeys
        : [normalizeLegacyTextBoxContextMenuTrigger(legacySettings.textBoxContextMenuTrigger)];

    if (normalizedSettings.ankiFieldMap) {
        normalizedSettings.ankiFieldMap = Object.fromEntries(
            Object.entries(normalizedSettings.ankiFieldMap).map(([key, value]) => [
                key,
                value === 'Definition' ? 'Glossary' : value,
            ]),
        );
    }

    if (normalizedSettings.yomitanLanguage !== undefined) {
        normalizedSettings.yomitanLanguage = normalizeYomitanLanguage(normalizedSettings.yomitanLanguage);
    }

    if (normalizedSettings.scanResolution !== undefined) {
        const rawScan = normalizedSettings.scanResolution;
        normalizedSettings.scanResolution = rawScan === 'word' || rawScan === 'character' ? rawScan : '';
    }

    if (normalizedSettings.searchResolution !== undefined) {
        const rawSearch = normalizedSettings.searchResolution;
        normalizedSettings.searchResolution = rawSearch === 'word' || rawSearch === 'letter' ? rawSearch : '';
    }

    return normalizedSettings;
};

export const getSettingsWithDefaults = (settings?: Partial<Settings> | null): Settings => ({
    ...getDefaultSettings(),
    ...normalizeSavedSettings(settings),
});

export const extractDeviceOnlySettings = (settings?: Partial<Settings> | null): DeviceOnlySettings => {
    if (!settings || typeof settings !== 'object') {
        return {};
    }

    const extracted: Record<string, unknown> = {};
    const record = settings as Record<string, unknown>;
    DEVICE_ONLY_SETTINGS_KEYS.forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined) {
            extracted[key] = record[key];
        }
    });
    return extracted as DeviceOnlySettings;
};

export const stripDeviceOnlySettings = (settings?: Partial<Settings> | null): ProfileSettingsSnapshot => {
    if (!settings || typeof settings !== 'object') {
        return {};
    }

    const snapshot: Record<string, unknown> = {};
    Object.entries(settings).forEach(([key, value]) => {
        if (!isDeviceOnlySettingKey(key) && value !== undefined) {
            snapshot[key] = value;
        }
    });
    return snapshot as ProfileSettingsSnapshot;
};

export const mergeProfileWithDeviceSettings = (
    baseDefaults: Settings,
    profileSnapshot: Partial<Settings> | null | undefined,
    deviceSettings: DeviceOnlySettings,
): Settings => ({
    ...baseDefaults,
    ...stripDeviceOnlySettings(normalizeSavedSettings(profileSnapshot)),
    ...extractDeviceOnlySettings(deviceSettings),
});

export const createDefaultProfileRecord = (language: YomitanLanguage, now: number): ProfileRecord => ({
    id: DEFAULT_PROFILE_ID,
    name: getYomitanLanguageLabel(language),
    language,
    settingsKey: getProfileSettingsMetaKey(DEFAULT_PROFILE_ID),
    dictionaryProfileId: DEFAULT_PROFILE_ID,
    createdAt: now,
    updatedAt: now,
});

export const createDefaultRegistry = (language: YomitanLanguage, now: number): ProfileRegistry => ({
    version: PROFILE_REGISTRY_VERSION,
    activeProfileId: DEFAULT_PROFILE_ID,
    profiles: [createDefaultProfileRecord(language, now)],
});

const MAX_PROFILE_ID_LENGTH = 64;
const MAX_PROFILE_ID_ATTEMPTS = 10_000;
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const RESERVED_OBJECT_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

export const isSafeProfileId = (value: unknown): value is string =>
    typeof value === 'string' &&
    PROFILE_ID_PATTERN.test(value) &&
    value !== '.' &&
    value !== '..' &&
    !RESERVED_OBJECT_KEYS.has(value.toLowerCase());

export const isSafeMapKey = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0 && !RESERVED_OBJECT_KEYS.has(value.toLowerCase());

const sanitizeProfileIdSegment = (raw: string): string => {
    const cleaned = raw
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, MAX_PROFILE_ID_LENGTH)
        .replace(/-+$/g, '');
    return cleaned || 'profile';
};

export const generateUniqueProfileId = (name: string, existingIds: ReadonlySet<string>): string => {
    const base = sanitizeProfileIdSegment(name);
    const candidateBase = !isSafeProfileId(base) || base === DEFAULT_PROFILE_ID ? 'profile' : base;

    if (!existingIds.has(candidateBase) && isSafeProfileId(candidateBase)) {
        return candidateBase;
    }

    for (let suffix = 2; suffix < MAX_PROFILE_ID_ATTEMPTS + 2; suffix += 1) {
        const suffixPart = `-${suffix}`;
        const maxBaseLength = MAX_PROFILE_ID_LENGTH - suffixPart.length;
        const truncatedBase = candidateBase.slice(0, maxBaseLength).replace(/-+$/g, '') || 'profile';
        const candidate = `${truncatedBase}${suffixPart}`;
        if (!existingIds.has(candidate) && isSafeProfileId(candidate)) {
            return candidate;
        }
    }

    throw new Error(`Unable to generate a unique profile ID for "${name}" after ${MAX_PROFILE_ID_ATTEMPTS} attempts.`);
};

const createNullProtoMap = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

const normalizeProfileRecord = (raw: unknown, fallbackNow: number): ProfileRecord | null => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return null;
    }

    const record = raw as Partial<ProfileRecord>;
    if (typeof record.id !== 'string') {
        return null;
    }

    const id = record.id.trim();
    if (!isSafeProfileId(id)) {
        return null;
    }

    const language = normalizeYomitanLanguage(record.language);
    const name =
        typeof record.name === 'string' && record.name.trim() ? record.name.trim() : getYomitanLanguageLabel(language);
    // Always enforce ownership: settingsKey must belong strictly to this profile id.
    const settingsKey = getProfileSettingsMetaKey(id);
    const rawDictProfileId = typeof record.dictionaryProfileId === 'string' ? record.dictionaryProfileId.trim() : '';
    const dictionaryProfileId = isSafeProfileId(rawDictProfileId) ? rawDictProfileId : id;
    const createdAt =
        typeof record.createdAt === 'number' && Number.isFinite(record.createdAt) ? record.createdAt : fallbackNow;
    const updatedAt =
        typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) ? record.updatedAt : createdAt;

    return {
        id,
        name,
        language,
        settingsKey,
        dictionaryProfileId,
        createdAt,
        updatedAt,
    };
};

export const normalizeProfileRegistry = (
    raw: unknown,
    fallbackLanguage: YomitanLanguage,
    now: number,
): ProfileRegistry | null => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return null;
    }

    const record = raw as Partial<ProfileRegistry>;
    if (record.version !== PROFILE_REGISTRY_VERSION || !Array.isArray(record.profiles)) {
        return null;
    }

    const seenIds = new Set<string>();
    const profiles: ProfileRecord[] = [];
    const preservedInvalidProfiles: unknown[] = [];
    record.profiles.forEach((entry) => {
        const normalized = normalizeProfileRecord(entry, now);
        if (!normalized) {
            preservedInvalidProfiles.push(entry);
            return;
        }
        if (!seenIds.has(normalized.id)) {
            seenIds.add(normalized.id);
            profiles.push(normalized);
        }
    });

    if (!seenIds.has(DEFAULT_PROFILE_ID)) {
        profiles.unshift(createDefaultProfileRecord(fallbackLanguage, now));
        seenIds.add(DEFAULT_PROFILE_ID);
    }

    const activeProfileId =
        typeof record.activeProfileId === 'string' && seenIds.has(record.activeProfileId)
            ? record.activeProfileId
            : DEFAULT_PROFILE_ID;

    const normalizedRegistry: ProfileRegistry = {
        version: PROFILE_REGISTRY_VERSION,
        activeProfileId,
        profiles,
    };
    if (preservedInvalidProfiles.length > 0) {
        normalizedRegistry.preservedInvalidProfiles = preservedInvalidProfiles;
    }
    return normalizedRegistry;
};

export const serializeProfileRegistry = (
    registry: ProfileRegistry,
): { version: 1; activeProfileId: string; profiles: unknown[] } => ({
    version: registry.version,
    activeProfileId: registry.activeProfileId,
    profiles: [...registry.profiles, ...(registry.preservedInvalidProfiles ?? [])],
});

export const findProfileById = (registry: ProfileRegistry, profileId: string): ProfileRecord | undefined =>
    registry.profiles.find((profile) => profile.id === profileId);

export const getActiveProfile = (registry: ProfileRegistry): ProfileRecord =>
    findProfileById(registry, registry.activeProfileId) ??
    findProfileById(registry, DEFAULT_PROFILE_ID) ??
    registry.profiles[0];

export const addProfileToRegistry = (
    registry: ProfileRegistry,
    input: { name: string; language: YomitanLanguage },
    now: number,
): { registry: ProfileRegistry; profile: ProfileRecord } => {
    const language = normalizeYomitanLanguage(input.language);
    const trimmedName = input.name.trim() || getYomitanLanguageLabel(language);
    const existingIds = new Set(registry.profiles.map((profile) => profile.id));
    const id = generateUniqueProfileId(trimmedName, existingIds);

    const profile: ProfileRecord = {
        id,
        name: trimmedName,
        language,
        settingsKey: getProfileSettingsMetaKey(id),
        dictionaryProfileId: id,
        createdAt: now,
        updatedAt: now,
    };

    return {
        registry: {
            ...registry,
            profiles: [...registry.profiles, profile],
        },
        profile,
    };
};

export const renameProfileInRegistry = (
    registry: ProfileRegistry,
    profileId: string,
    newName: string,
    now: number,
): ProfileRegistry => {
    const trimmed = newName.trim();
    if (!trimmed) {
        throw new Error('Profile name cannot be empty.');
    }

    if (!findProfileById(registry, profileId)) {
        throw new Error(`Profile "${profileId}" does not exist.`);
    }

    return {
        ...registry,
        profiles: registry.profiles.map((profile) =>
            profile.id === profileId ? { ...profile, name: trimmed, updatedAt: now } : profile,
        ),
    };
};

export const updateProfileLanguageInRegistry = (
    registry: ProfileRegistry,
    profileId: string,
    language: YomitanLanguage,
    now: number,
): ProfileRegistry => {
    const normalizedLanguage = normalizeYomitanLanguage(language);
    if (!findProfileById(registry, profileId)) {
        throw new Error(`Profile "${profileId}" does not exist.`);
    }

    return {
        ...registry,
        profiles: registry.profiles.map((profile) =>
            profile.id === profileId ? { ...profile, language: normalizedLanguage, updatedAt: now } : profile,
        ),
    };
};

export const setActiveProfileInRegistry = (
    registry: ProfileRegistry,
    profileId: string,
    now: number,
): ProfileRegistry => {
    if (!findProfileById(registry, profileId)) {
        throw new Error(`Profile "${profileId}" does not exist.`);
    }

    return {
        ...registry,
        activeProfileId: profileId,
        profiles: registry.profiles.map((profile) =>
            profile.id === profileId ? { ...profile, updatedAt: now } : profile,
        ),
    };
};

export const removeProfileFromRegistry = (registry: ProfileRegistry, profileId: string): ProfileRegistry => {
    if (profileId === DEFAULT_PROFILE_ID) {
        throw new Error('The default profile cannot be deleted.');
    }

    if (!findProfileById(registry, profileId)) {
        throw new Error(`Profile "${profileId}" does not exist.`);
    }

    const remaining = registry.profiles.filter((profile) => profile.id !== profileId);
    const activeProfileId = registry.activeProfileId === profileId ? DEFAULT_PROFILE_ID : registry.activeProfileId;

    return {
        ...registry,
        activeProfileId,
        profiles: remaining,
    };
};

export const buildDictionaryStateSnapshot = (dictionaries: ReadonlyArray<DictionaryMeta>): ProfileDictionaryState => {
    const sorted = [...dictionaries].sort((a, b) => a.priority - b.priority);
    return {
        version: PROFILE_DICTIONARIES_VERSION,
        dictionaries: sorted.map((dict, index) => ({
            id: dict.id,
            name: dict.name,
            enabled: Boolean(dict.enabled),
            priority: index,
        })),
    };
};

export const normalizeProfileDictionaryState = (raw: unknown): ProfileDictionaryState | null => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return null;
    }

    const record = raw as Partial<ProfileDictionaryState>;
    if (record.version !== PROFILE_DICTIONARIES_VERSION || !Array.isArray(record.dictionaries)) {
        return null;
    }

    const dictionaries: ProfileDictionaryEntry[] = [];
    record.dictionaries.forEach((entry, index) => {
        if (!entry || typeof entry !== 'object') {
            return;
        }
        const item = entry as Partial<ProfileDictionaryEntry>;
        if (typeof item.name !== 'string' || !item.name) {
            return;
        }
        dictionaries.push({
            id: typeof item.id === 'number' && Number.isFinite(item.id) ? item.id : -1,
            name: item.name,
            enabled: Boolean(item.enabled),
            priority: typeof item.priority === 'number' && Number.isFinite(item.priority) ? item.priority : index,
        });
    });

    return {
        version: PROFILE_DICTIONARIES_VERSION,
        dictionaries: dictionaries.sort((a, b) => a.priority - b.priority),
    };
};

export const computeDictionaryManageOperations = (
    currentDictionaries: ReadonlyArray<DictionaryMeta>,
    targetState: ProfileDictionaryState | null,
): DictionaryManageOperation[] => {
    if (!targetState || currentDictionaries.length === 0) {
        return [];
    }

    const sortedCurrent = [...currentDictionaries].sort((a, b) => a.priority - b.priority);
    const savedByIdAndName = new Map<string, ProfileDictionaryEntry>();
    const savedByName = new Map<string, ProfileDictionaryEntry>();

    targetState.dictionaries.forEach((entry) => {
        savedByIdAndName.set(`${entry.id}:${entry.name}`, entry);
        if (!savedByName.has(entry.name)) {
            savedByName.set(entry.name, entry);
        }
    });

    const resolved = sortedCurrent.map((dict, currentIndex) => {
        const matched = savedByIdAndName.get(`${dict.id}:${dict.name}`) ?? savedByName.get(dict.name) ?? null;
        return {
            dict,
            currentIndex,
            targetEnabled: matched ? matched.enabled : false,
            targetPriority: matched ? matched.priority : Number.MAX_SAFE_INTEGER,
        };
    });

    const operations: DictionaryManageOperation[] = [];
    resolved.forEach((item) => {
        if (Boolean(item.dict.enabled) !== item.targetEnabled) {
            operations.push({
                action: 'Toggle',
                payload: { id: item.dict.id, enabled: item.targetEnabled },
            });
        }
    });

    const targetOrder = [...resolved]
        .sort((a, b) => {
            if (a.targetPriority !== b.targetPriority) {
                return a.targetPriority - b.targetPriority;
            }
            return a.currentIndex - b.currentIndex;
        })
        .map((item) => item.dict.id);

    const currentOrder = sortedCurrent.map((dict) => dict.id);
    const orderChanged = targetOrder.some((id, index) => id !== currentOrder[index]);
    if (orderChanged) {
        operations.push({
            action: 'Reorder',
            payload: { order: targetOrder },
        });
    }

    return operations;
};

export const encodeProfileLnSyncKey = (profileId: string, language: string): string =>
    `${PROFILE_LN_SYNC_PREFIX}${profileId}:${language}`;

export const decodeProfileLnSyncKey = (key: string): { profileId: string; language: string } | null => {
    if (!key.startsWith(PROFILE_LN_SYNC_PREFIX)) {
        return null;
    }

    const rest = key.slice(PROFILE_LN_SYNC_PREFIX.length);
    const separatorIndex = rest.indexOf(':');
    if (separatorIndex <= 0 || separatorIndex === rest.length - 1) {
        return null;
    }

    const profileId = rest.slice(0, separatorIndex);
    const language = rest.slice(separatorIndex + 1);
    if (!isSafeProfileId(profileId) || !isSafeMapKey(language)) {
        return null;
    }

    return { profileId, language };
};

export const packProfileLnSettingsForSync = (
    byProfile: Record<string, Record<string, LNReaderSettings>>,
    activeProfileId: string,
): Record<string, LNReaderSettings> => {
    const packed = createNullProtoMap<LNReaderSettings>();
    const activeEntries =
        isSafeProfileId(activeProfileId) && Object.prototype.hasOwnProperty.call(byProfile, activeProfileId)
            ? byProfile[activeProfileId]
            : undefined;

    // Keep plain language keys for the active profile so older sync consumers remain compatible.
    if (activeEntries) {
        Object.entries(activeEntries).forEach(([language, lnSettings]) => {
            if (isSafeMapKey(language)) {
                packed[language] = lnSettings;
            }
        });
    }

    Object.entries(byProfile).forEach(([profileId, langMap]) => {
        if (!isSafeProfileId(profileId) || !langMap || typeof langMap !== 'object') {
            return;
        }
        Object.entries(langMap).forEach(([language, lnSettings]) => {
            if (isSafeMapKey(language)) {
                packed[encodeProfileLnSyncKey(profileId, language)] = lnSettings;
            }
        });
    });

    return packed;
};

export const unpackProfileLnSettingsFromSync = (
    remotePayload: Record<string, LNReaderSettings>,
): {
    byProfile: Record<string, Record<string, LNReaderSettings>>;
    isLegacyPayload: boolean;
} => {
    const byProfile = createNullProtoMap<Record<string, LNReaderSettings>>();
    const rawPlain = createNullProtoMap<LNReaderSettings>();
    let hasNamespacedKey = false;

    Object.entries(remotePayload).forEach(([key, lnSettings]) => {
        if (key.startsWith(PROFILE_LN_SYNC_PREFIX)) {
            const decoded = decodeProfileLnSyncKey(key);
            if (!decoded) {
                return;
            }
            const normalizedLang = normalizeLnSettingsLanguage(decoded.language);
            if (!isSafeMapKey(normalizedLang)) {
                return;
            }
            hasNamespacedKey = true;
            if (!byProfile[decoded.profileId]) {
                byProfile[decoded.profileId] = createNullProtoMap<LNReaderSettings>();
            }
            byProfile[decoded.profileId][normalizedLang] = lnSettings;
            return;
        }

        if (isSafeMapKey(key)) {
            const normalizedLang = normalizeLnSettingsLanguage(key);
            if (isSafeMapKey(normalizedLang)) {
                rawPlain[normalizedLang] = lnSettings;
            }
        }
    });

    // If the remote payload contains any valid profile: key, a modern client wrote it; ignore all plain keys.
    // Otherwise it is a pure legacy payload and its plain keys belong to default only.
    if (!hasNamespacedKey && Object.keys(rawPlain).length > 0) {
        byProfile[DEFAULT_PROFILE_ID] = rawPlain;
    }

    return {
        byProfile,
        isLegacyPayload: !hasNamespacedKey,
    };
};

export interface ProfileStoreDeps {
    getMetaMap: () => Promise<Record<string, string>>;
    getMetaJson: <T>(key: string, fallback: T) => Promise<T>;
    setMetaJson: <T>(key: string, value: T, signal?: AbortSignal) => Promise<void>;
    deleteMeta: (key: string) => Promise<void>;
    getDictionaries: () => Promise<DictionaryMeta[] | null>;
    manageDictionary: (
        action: 'Toggle' | 'Reorder',
        payload: { id: number; enabled: boolean } | { order: number[] },
    ) => Promise<{ status: string; message?: string }>;
    installLanguageDictionary?: (
        language: YomitanLanguage,
        options?: { additive?: boolean },
    ) => Promise<{ status: string; message?: string }>;
    readDeviceSettings: () => DeviceOnlySettings;
    writeDeviceSettings: (settings: DeviceOnlySettings) => void;
    getDefaultSettings: () => Settings;
    normalizeSavedSettings: (settings?: Partial<Settings> | null) => Partial<Settings>;
    now: () => number;
}

export interface HydrateResult {
    registry: ProfileRegistry;
    settings: Settings;
    migrated: boolean;
}

export interface ProfileSwitchResult {
    registry: ProfileRegistry;
    settings: Settings;
}

export interface ProfileCreateResult extends ProfileSwitchResult {
    profile: ProfileRecord;
}

export interface ProfileLanguageSelectionResult extends ProfileCreateResult {
    created: boolean;
}

export interface SetupWizardLanguageInput {
    language: YomitanLanguage;
    initialLanguage: YomitanLanguage;
    isFirstRun: boolean;
    enableBuiltIn: boolean;
}

export interface SetupWizardLanguageResult extends ProfileSwitchResult {
    created: boolean;
    installedDictionary: boolean;
}

export class SetupWizardError extends Error {
    public readonly needsRehydrate: boolean;

    constructor(message: string, needsRehydrate: boolean) {
        super(message);
        this.name = 'SetupWizardError';
        this.needsRehydrate = needsRehydrate;
    }
}

export const SAVE_TIMEOUT_MS = 15_000;

export interface InFlightSaveGate {
    enqueue: <T>(task: (signal: AbortSignal) => Promise<T>) => Promise<T>;
    waitForIdle: () => Promise<void>;
}

const runWithAbortTimeout = async <T>(task: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> => {
    const controller = new AbortController();
    let timerId: ReturnType<typeof setTimeout> | undefined;

    const timeoutPromise = new Promise<never>((resolve, reject) => {
        if (timeoutMs <= 0) {
            controller.abort();
            reject(new Error(`Metadata save timed out after ${timeoutMs}ms.`));
            return;
        }
        timerId = setTimeout(() => {
            controller.abort();
            reject(new Error(`Metadata save timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
        // Reference resolve only to satisfy strict unused-parameter lint without changing semantics.
        if (controller.signal.aborted) {
            resolve(undefined as never);
        }
    });

    try {
        return await Promise.race([task(controller.signal), timeoutPromise]);
    } finally {
        if (timerId !== undefined) {
            clearTimeout(timerId);
        }
    }
};

export const shouldCommitSavedRegistry = (
    startingRegistry: ProfileRegistry,
    currentRegistry: ProfileRegistry,
    updatedRegistry: ProfileRegistry,
): boolean => currentRegistry === startingRegistry && updatedRegistry !== startingRegistry;

export const createInFlightSaveGate = (timeoutMs: number = SAVE_TIMEOUT_MS): InFlightSaveGate => {
    let tail: Promise<void> = Promise.resolve();

    const enqueue = <T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> => {
        const run = tail.then(() => runWithAbortTimeout(task, timeoutMs));
        tail = run.then(
            () => undefined,
            () => undefined,
        );
        return run;
    };

    const waitForIdle = async (): Promise<void> => {
        const snapshot = tail;
        await snapshot;
        if (tail !== snapshot) {
            await waitForIdle();
        }
    };

    return { enqueue, waitForIdle };
};

export interface SettingsSaveSchedulerDeps {
    save: (registry: ProfileRegistry, settings: Settings, signal: AbortSignal) => Promise<ProfileRegistry>;
    getCurrentRegistry: () => ProfileRegistry;
    onRegistryUpdated: (registry: ProfileRegistry) => void;
    onError?: (error: unknown) => void;
    debounceMs?: number;
    timeoutMs?: number;
}

export interface SettingsSaveScheduler {
    schedule: (profileId: string, settings: Settings) => void;
    flush: () => Promise<void>;
    clearPending: () => void;
    hasPending: () => boolean;
}

export const createSettingsSaveScheduler = (deps: SettingsSaveSchedulerDeps): SettingsSaveScheduler => {
    const debounceMs = deps.debounceMs ?? 300;
    const timeoutMs = deps.timeoutMs ?? SAVE_TIMEOUT_MS;
    let dirty: { profileId: string; settings: Settings } | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    let activeDrain: Promise<void> | null = null;

    const drainNext = async (): Promise<void> => {
        if (!dirty) {
            return;
        }

        const pending = dirty;
        dirty = null;

        const currentRegistry = deps.getCurrentRegistry();
        if (currentRegistry.activeProfileId !== pending.profileId) {
            return;
        }

        try {
            const updatedRegistry = await runWithAbortTimeout(
                (signal) => deps.save(currentRegistry, pending.settings, signal),
                timeoutMs,
            );
            if (shouldCommitSavedRegistry(currentRegistry, deps.getCurrentRegistry(), updatedRegistry)) {
                deps.onRegistryUpdated(updatedRegistry);
            }
        } catch (error) {
            // Preserve dirty state on failure if no newer edit superseded it, so next edit/flush retries.
            if (!dirty) {
                dirty = pending;
            }
            deps.onError?.(error);
            return;
        }

        if (dirty) {
            await drainNext();
        }
    };

    const startDrain = (): Promise<void> => {
        if (activeDrain) {
            return activeDrain;
        }
        const promise = drainNext().finally(() => {
            if (activeDrain === promise) {
                activeDrain = null;
            }
        });
        activeDrain = promise;
        return promise;
    };

    const schedule = (profileId: string, settings: Settings): void => {
        dirty = { profileId, settings };
        if (debounceTimer !== undefined) {
            clearTimeout(debounceTimer);
        }
        debounceTimer = setTimeout(() => {
            debounceTimer = undefined;
            startDrain();
        }, debounceMs);
    };

    const flush = async (): Promise<void> => {
        if (debounceTimer !== undefined) {
            clearTimeout(debounceTimer);
            debounceTimer = undefined;
        }
        if (activeDrain) {
            await activeDrain;
        }
        if (dirty) {
            await startDrain();
        }
    };

    const clearPending = (): void => {
        if (debounceTimer !== undefined) {
            clearTimeout(debounceTimer);
            debounceTimer = undefined;
        }
        dirty = null;
    };

    const hasPending = (): boolean => dirty !== null;

    return {
        schedule,
        flush,
        clearPending,
        hasPending,
    };
};

export interface ApplyLnSyncResult {
    mergedActive: Record<string, LNReaderSettings>;
    activeProfileId: string;
}

export interface ProfileLnLoadResult {
    settingsByLanguage: Record<string, LNReaderSettings>;
    migrated: boolean;
}

export interface ProfileStore {
    hydrate: (legacyLocalSettings?: Partial<Settings> | null) => Promise<HydrateResult>;
    saveActiveProfileSettings: (
        registry: ProfileRegistry,
        settings: Settings,
        signal?: AbortSignal,
    ) => Promise<ProfileRegistry>;
    snapshotActiveProfileDictionaries: (registry: ProfileRegistry) => Promise<ProfileDictionaryState | null>;
    switchProfile: (
        registry: ProfileRegistry,
        currentSettings: Settings,
        targetProfileId: string,
    ) => Promise<ProfileSwitchResult>;
    createProfile: (
        registry: ProfileRegistry,
        currentSettings: Settings,
        input: { name: string; language: YomitanLanguage; switchToNew?: boolean },
    ) => Promise<ProfileCreateResult>;
    duplicateProfile: (
        registry: ProfileRegistry,
        currentSettings: Settings,
        sourceProfileId: string,
        newName: string,
        switchToNew?: boolean,
    ) => Promise<ProfileCreateResult>;
    renameProfile: (registry: ProfileRegistry, profileId: string, newName: string) => Promise<ProfileRegistry>;
    deleteProfile: (
        registry: ProfileRegistry,
        currentSettings: Settings,
        profileId: string,
    ) => Promise<ProfileSwitchResult>;
    selectOrCreateProfileForLanguage: (
        registry: ProfileRegistry,
        currentSettings: Settings,
        language: YomitanLanguage,
    ) => Promise<ProfileLanguageSelectionResult>;
    applySetupWizardLanguage: (
        registry: ProfileRegistry,
        currentSettings: Settings,
        input: SetupWizardLanguageInput,
    ) => Promise<SetupWizardLanguageResult>;
    loadProfileLnSettings: (
        profileId: string,
        legacyLocalSettings: Record<string, LNReaderSettings>,
    ) => Promise<ProfileLnLoadResult>;
    saveProfileLnSettings: (
        profileId: string,
        activeProfileId: string,
        settingsByLanguage: Record<string, LNReaderSettings>,
        signal?: AbortSignal,
    ) => Promise<void>;
    loadAllProfileLnSettingsForSync: (
        legacyLocalSettings: Record<string, LNReaderSettings>,
    ) => Promise<Record<string, LNReaderSettings>>;
    applyProfileLnSettingsFromSync: (downloaded: Record<string, LNReaderSettings>) => Promise<ApplyLnSyncResult>;
}

const parseJsonSafe = <T>(raw: string | undefined, fallback: T): T => {
    if (!raw) {
        return fallback;
    }
    try {
        return JSON.parse(raw) as T;
    } catch {
        return fallback;
    }
};

const normalizeLnMap = (
    raw: Record<string, Partial<LNReaderSettings>> | null | undefined,
): Record<string, LNReaderSettings> => {
    const normalized = createNullProtoMap<LNReaderSettings>();
    if (!raw || typeof raw !== 'object') {
        return normalized;
    }

    Object.entries(raw).forEach(([lang, value]) => {
        if (!value || typeof value !== 'object') {
            return;
        }
        const normalizedLang = normalizeLnSettingsLanguage(lang);
        if (!isSafeMapKey(normalizedLang)) {
            return;
        }
        normalized[normalizedLang] = mergeWithDefaultLnSettings(value);
    });
    return normalized;
};

const runDictionaryManageOperations = async (
    operations: ReadonlyArray<DictionaryManageOperation>,
    manage: ProfileStoreDeps['manageDictionary'],
): Promise<void> => {
    await operations.reduce<Promise<void>>(
        (chain, operation) =>
            chain.then(async () => {
                const response = await manage(operation.action, operation.payload);
                if (!response || response.status !== 'ok') {
                    throw new Error(response?.message || `Failed to apply dictionary ${operation.action} operation.`);
                }
            }),
        Promise.resolve(),
    );
};

export const createProfileStore = (deps: ProfileStoreDeps): ProfileStore => {
    const hydrate = async (legacyLocalSettings?: Partial<Settings> | null): Promise<HydrateResult> => {
        const metaMap = await deps.getMetaMap();
        const serverMirror = parseJsonSafe<Partial<Settings> | null>(metaMap[MANATAN_SETTINGS_META_KEY], null);
        const defaultSettings = deps.getDefaultSettings();
        const storedDeviceSettings = deps.readDeviceSettings();

        const fallbackNormalized = deps.normalizeSavedSettings(serverMirror ?? legacyLocalSettings ?? null);
        const fallbackLanguage = fallbackNormalized.yomitanLanguage ?? defaultSettings.yomitanLanguage;
        const parsedRegistry = normalizeProfileRegistry(
            parseJsonSafe<unknown>(metaMap[MANATAN_PROFILES_META_KEY], null),
            fallbackLanguage,
            deps.now(),
        );

        if (!parsedRegistry) {
            const migratedDeviceSettings: DeviceOnlySettings = {
                ...extractDeviceOnlySettings(fallbackNormalized),
                ...storedDeviceSettings,
            };
            deps.writeDeviceSettings(migratedDeviceSettings);

            const effectiveSettings = mergeProfileWithDeviceSettings(
                defaultSettings,
                fallbackNormalized,
                migratedDeviceSettings,
            );
            const registry = createDefaultRegistry(effectiveSettings.yomitanLanguage, deps.now());
            const defaultProfile = getActiveProfile(registry);

            await deps.setMetaJson(defaultProfile.settingsKey, stripDeviceOnlySettings(effectiveSettings));
            await deps.setMetaJson(MANATAN_SETTINGS_META_KEY, effectiveSettings);
            await deps.setMetaJson(MANATAN_PROFILES_META_KEY, serializeProfileRegistry(registry));

            const legacyLnRaw = metaMap[MANATAN_LN_SETTINGS_META_KEY];
            const defaultLnKey = getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID);
            if (legacyLnRaw && !metaMap[defaultLnKey]) {
                const parsedLn = normalizeLnMap(
                    parseJsonSafe<Record<string, Partial<LNReaderSettings>> | null>(legacyLnRaw, null),
                );
                if (Object.keys(parsedLn).length > 0) {
                    await deps.setMetaJson(defaultLnKey, parsedLn);
                }
            }

            try {
                const currentDicts = await deps.getDictionaries();
                if (currentDicts) {
                    await deps.setMetaJson(
                        getProfileDictionariesMetaKey(defaultProfile.dictionaryProfileId),
                        buildDictionaryStateSnapshot(currentDicts),
                    );
                }
            } catch {
                // Best-effort initial dictionary snapshot; will be captured on next switch or change.
            }

            return {
                registry,
                settings: effectiveSettings,
                migrated: true,
            };
        }

        const activeProfile = getActiveProfile(parsedRegistry);
        const rawActiveSnapshot = parseJsonSafe<Partial<Settings> | null>(metaMap[activeProfile.settingsKey], null);
        const sourceSnapshot = rawActiveSnapshot ?? serverMirror ?? legacyLocalSettings ?? null;
        const normalizedSnapshot = deps.normalizeSavedSettings(sourceSnapshot);
        const deviceSettings: DeviceOnlySettings = {
            ...extractDeviceOnlySettings(serverMirror),
            ...storedDeviceSettings,
        };
        if (Object.keys(storedDeviceSettings).length === 0 && Object.keys(deviceSettings).length > 0) {
            deps.writeDeviceSettings(deviceSettings);
        }

        const effectiveSettings = mergeProfileWithDeviceSettings(
            defaultSettings,
            {
                ...normalizedSnapshot,
                yomitanLanguage: normalizedSnapshot.yomitanLanguage ?? activeProfile.language,
            },
            deviceSettings,
        );

        if (!rawActiveSnapshot) {
            await deps.setMetaJson(activeProfile.settingsKey, stripDeviceOnlySettings(effectiveSettings));
        }

        if (!serverMirror) {
            await deps.setMetaJson(MANATAN_SETTINGS_META_KEY, effectiveSettings);
        }

        return {
            registry: parsedRegistry,
            settings: effectiveSettings,
            migrated: false,
        };
    };

    const saveActiveProfileSettings = async (
        registry: ProfileRegistry,
        settings: Settings,
        signal?: AbortSignal,
    ): Promise<ProfileRegistry> => {
        const activeProfile = getActiveProfile(registry);
        deps.writeDeviceSettings(extractDeviceOnlySettings(settings));

        await deps.setMetaJson(activeProfile.settingsKey, stripDeviceOnlySettings(settings), signal);
        await deps.setMetaJson(MANATAN_SETTINGS_META_KEY, settings, signal);

        if (settings.yomitanLanguage !== activeProfile.language) {
            const updatedRegistry = updateProfileLanguageInRegistry(
                registry,
                activeProfile.id,
                settings.yomitanLanguage,
                deps.now(),
            );
            await deps.setMetaJson(MANATAN_PROFILES_META_KEY, serializeProfileRegistry(updatedRegistry), signal);
            return updatedRegistry;
        }

        return registry;
    };

    const snapshotActiveProfileDictionaries = async (
        registry: ProfileRegistry,
    ): Promise<ProfileDictionaryState | null> => {
        const dicts = await deps.getDictionaries();
        if (!dicts) {
            return null;
        }
        const activeProfile = getActiveProfile(registry);
        const snapshot = buildDictionaryStateSnapshot(dicts);
        await deps.setMetaJson(getProfileDictionariesMetaKey(activeProfile.dictionaryProfileId), snapshot);
        return snapshot;
    };

    const switchProfile = async (
        registry: ProfileRegistry,
        currentSettings: Settings,
        targetProfileId: string,
    ): Promise<ProfileSwitchResult> => {
        if (targetProfileId === registry.activeProfileId) {
            return { registry, settings: currentSettings };
        }

        const outgoingProfile = getActiveProfile(registry);
        const incomingProfile = findProfileById(registry, targetProfileId);
        if (!incomingProfile) {
            throw new Error(`Profile "${targetProfileId}" does not exist.`);
        }

        const currentDeviceSettings = extractDeviceOnlySettings(currentSettings);
        deps.writeDeviceSettings(currentDeviceSettings);

        // 1. Save outgoing profile snapshot and outgoing dictionary state.
        await deps.setMetaJson(outgoingProfile.settingsKey, stripDeviceOnlySettings(currentSettings));
        const preSwitchDictionaries = await deps.getDictionaries();
        if (preSwitchDictionaries !== null) {
            await deps.setMetaJson(
                getProfileDictionariesMetaKey(outgoingProfile.dictionaryProfileId),
                buildDictionaryStateSnapshot(preSwitchDictionaries),
            );
        }

        // 2. Load incoming profile snapshot (falling back to mirror if missing) and dictionary state.
        const rawIncomingSnapshot = await deps.getMetaJson<Partial<Settings> | null>(incomingProfile.settingsKey, null);
        let fallbackSnapshot = rawIncomingSnapshot;
        if (!fallbackSnapshot) {
            fallbackSnapshot = await deps.getMetaJson<Partial<Settings> | null>(MANATAN_SETTINGS_META_KEY, null);
        }
        const normalizedIncoming = deps.normalizeSavedSettings(fallbackSnapshot);
        const incomingSettings = mergeProfileWithDeviceSettings(
            deps.getDefaultSettings(),
            {
                ...normalizedIncoming,
                yomitanLanguage: normalizedIncoming.yomitanLanguage ?? incomingProfile.language,
            },
            currentDeviceSettings,
        );

        const rawIncomingDictState = await deps.getMetaJson<unknown>(
            getProfileDictionariesMetaKey(incomingProfile.dictionaryProfileId),
            null,
        );
        const incomingDictState = normalizeProfileDictionaryState(rawIncomingDictState);

        // If target has any saved dictionary snapshot (including an empty one), ensure current dicts can be read.
        let currentDictsForApply: DictionaryMeta[] | null = preSwitchDictionaries;
        if (incomingDictState !== null && currentDictsForApply === null) {
            currentDictsForApply = await deps.getDictionaries();
            if (currentDictsForApply === null) {
                throw new Error('Failed to read installed dictionaries from server; profile switch aborted.');
            }
        }

        // 3. Update mirror and activeProfileId in registry.
        const nextRegistry = setActiveProfileInRegistry(registry, incomingProfile.id, deps.now());
        await deps.setMetaJson(MANATAN_SETTINGS_META_KEY, incomingSettings);
        try {
            await deps.setMetaJson(MANATAN_PROFILES_META_KEY, serializeProfileRegistry(nextRegistry));
        } catch (registryError) {
            try {
                await deps.setMetaJson(MANATAN_SETTINGS_META_KEY, currentSettings);
            } catch {
                // Best-effort rollback.
            }
            throw registryError;
        }

        // 4. Apply incoming profile dictionary state via /api/yomitan/manage (never /api/yomitan/reset).
        const manageOperations = computeDictionaryManageOperations(currentDictsForApply ?? [], incomingDictState);
        if (manageOperations.length > 0) {
            try {
                await runDictionaryManageOperations(manageOperations, deps.manageDictionary);
            } catch (manageError) {
                try {
                    await deps.setMetaJson(MANATAN_SETTINGS_META_KEY, currentSettings);
                    await deps.setMetaJson(MANATAN_PROFILES_META_KEY, serializeProfileRegistry(registry));
                    if (preSwitchDictionaries !== null) {
                        const liveDicts = (await deps.getDictionaries()) ?? preSwitchDictionaries;
                        const rollbackOps = computeDictionaryManageOperations(
                            liveDicts,
                            buildDictionaryStateSnapshot(preSwitchDictionaries),
                        );
                        await runDictionaryManageOperations(rollbackOps, deps.manageDictionary);
                    }
                } catch {
                    // Best-effort rollback so UI does not receive half-applied state.
                }
                throw manageError;
            }
        }

        // Best-effort mirror of incoming profile's LN settings.
        try {
            const incomingLn = await deps.getMetaJson<Record<string, Partial<LNReaderSettings>> | null>(
                getProfileLnSettingsMetaKey(incomingProfile.id),
                null,
            );
            if (incomingLn) {
                await deps.setMetaJson(MANATAN_LN_SETTINGS_META_KEY, normalizeLnMap(incomingLn));
            }
        } catch {
            // Non-fatal; LN reader loads from the profile-namespaced key directly.
        }

        return {
            registry: nextRegistry,
            settings: incomingSettings,
        };
    };

    const createProfile = async (
        registry: ProfileRegistry,
        currentSettings: Settings,
        input: { name: string; language: YomitanLanguage; switchToNew?: boolean },
    ): Promise<ProfileCreateResult> => {
        const now = deps.now();
        const { registry: withNewProfile, profile } = addProfileToRegistry(registry, input, now);
        const initialSettings: Settings = {
            ...deps.getDefaultSettings(),
            yomitanLanguage: profile.language,
        };

        await deps.setMetaJson(profile.settingsKey, stripDeviceOnlySettings(initialSettings));
        await deps.setMetaJson(MANATAN_PROFILES_META_KEY, serializeProfileRegistry(withNewProfile));

        if (input.switchToNew === false) {
            return {
                registry: withNewProfile,
                settings: currentSettings,
                profile,
            };
        }

        const switched = await switchProfile(withNewProfile, currentSettings, profile.id);
        return {
            ...switched,
            profile,
        };
    };

    const duplicateProfile = async (
        registry: ProfileRegistry,
        currentSettings: Settings,
        sourceProfileId: string,
        newName: string,
        switchToNew: boolean = true,
    ): Promise<ProfileCreateResult> => {
        const sourceProfile = findProfileById(registry, sourceProfileId);
        if (!sourceProfile) {
            throw new Error(`Profile "${sourceProfileId}" does not exist.`);
        }

        const now = deps.now();
        const { registry: withDuplicate, profile } = addProfileToRegistry(
            registry,
            { name: newName || `${sourceProfile.name} (Copy)`, language: sourceProfile.language },
            now,
        );

        let sourceSnapshot = stripDeviceOnlySettings(currentSettings);
        if (sourceProfileId !== registry.activeProfileId) {
            const storedSourceSettings = await deps.getMetaJson<Partial<Settings> | null>(
                sourceProfile.settingsKey,
                null,
            );
            sourceSnapshot = stripDeviceOnlySettings(deps.normalizeSavedSettings(storedSourceSettings));
        }

        await deps.setMetaJson(profile.settingsKey, sourceSnapshot);

        let sourceDictState: ProfileDictionaryState | null = null;
        if (sourceProfileId === registry.activeProfileId) {
            const currentDicts = await deps.getDictionaries();
            if (currentDicts) {
                sourceDictState = buildDictionaryStateSnapshot(currentDicts);
            }
        }
        if (!sourceDictState) {
            const storedSourceDicts = await deps.getMetaJson<unknown>(
                getProfileDictionariesMetaKey(sourceProfile.dictionaryProfileId),
                null,
            );
            sourceDictState = normalizeProfileDictionaryState(storedSourceDicts);
        }
        if (sourceDictState) {
            await deps.setMetaJson(getProfileDictionariesMetaKey(profile.dictionaryProfileId), sourceDictState);
        }

        const sourceLnSettings = await deps.getMetaJson<Record<string, Partial<LNReaderSettings>> | null>(
            getProfileLnSettingsMetaKey(sourceProfile.id),
            null,
        );
        if (sourceLnSettings && Object.keys(sourceLnSettings).length > 0) {
            await deps.setMetaJson(getProfileLnSettingsMetaKey(profile.id), normalizeLnMap(sourceLnSettings));
        }

        await deps.setMetaJson(MANATAN_PROFILES_META_KEY, serializeProfileRegistry(withDuplicate));

        if (!switchToNew) {
            return {
                registry: withDuplicate,
                settings: currentSettings,
                profile,
            };
        }

        const switched = await switchProfile(withDuplicate, currentSettings, profile.id);
        return {
            ...switched,
            profile,
        };
    };

    const renameProfile = async (
        registry: ProfileRegistry,
        profileId: string,
        newName: string,
    ): Promise<ProfileRegistry> => {
        const updatedRegistry = renameProfileInRegistry(registry, profileId, newName, deps.now());
        await deps.setMetaJson(MANATAN_PROFILES_META_KEY, serializeProfileRegistry(updatedRegistry));
        return updatedRegistry;
    };

    const deleteProfile = async (
        registry: ProfileRegistry,
        currentSettings: Settings,
        profileId: string,
    ): Promise<ProfileSwitchResult> => {
        if (profileId === DEFAULT_PROFILE_ID) {
            throw new Error('The default profile cannot be deleted.');
        }

        const targetProfile = findProfileById(registry, profileId);
        if (!targetProfile) {
            throw new Error(`Profile "${profileId}" does not exist.`);
        }

        let workingRegistry = registry;
        let workingSettings = currentSettings;

        if (registry.activeProfileId === profileId) {
            const switched = await switchProfile(registry, currentSettings, DEFAULT_PROFILE_ID);
            workingRegistry = switched.registry;
            workingSettings = switched.settings;
        }

        const updatedRegistry = removeProfileFromRegistry(workingRegistry, profileId);
        await deps.setMetaJson(MANATAN_PROFILES_META_KEY, serializeProfileRegistry(updatedRegistry));

        const protectedKeys = new Set<string>([
            MANATAN_SETTINGS_META_KEY,
            MANATAN_PROFILES_META_KEY,
            MANATAN_LN_SETTINGS_META_KEY,
            getProfileSettingsMetaKey(DEFAULT_PROFILE_ID),
            getProfileDictionariesMetaKey(DEFAULT_PROFILE_ID),
            getProfileLnSettingsMetaKey(DEFAULT_PROFILE_ID),
        ]);
        updatedRegistry.profiles.forEach((remaining) => {
            protectedKeys.add(remaining.settingsKey);
            protectedKeys.add(getProfileDictionariesMetaKey(remaining.dictionaryProfileId));
            protectedKeys.add(getProfileLnSettingsMetaKey(remaining.id));
        });

        const candidateKeys = [
            getProfileSettingsMetaKey(targetProfile.id),
            getProfileDictionariesMetaKey(targetProfile.dictionaryProfileId),
            getProfileLnSettingsMetaKey(targetProfile.id),
        ];
        const keysToDelete = candidateKeys.filter((key) => !protectedKeys.has(key));

        await Promise.all(
            keysToDelete.map(async (key) => {
                try {
                    await deps.deleteMeta(key);
                } catch {
                    // Best-effort cleanup of orphaned keys.
                }
            }),
        );

        return {
            registry: updatedRegistry,
            settings: workingSettings,
        };
    };

    const selectOrCreateProfileForLanguage = async (
        registry: ProfileRegistry,
        currentSettings: Settings,
        language: YomitanLanguage,
    ): Promise<ProfileLanguageSelectionResult> => {
        const existing = registry.profiles.find((profile) => profile.language === language);
        if (existing) {
            if (existing.id === registry.activeProfileId) {
                return {
                    registry,
                    settings: currentSettings,
                    profile: existing,
                    created: false,
                };
            }
            const switched = await switchProfile(registry, currentSettings, existing.id);
            return {
                ...switched,
                profile: existing,
                created: false,
            };
        }

        const created = await createProfile(registry, currentSettings, {
            name: getYomitanLanguageLabel(language),
            language,
            switchToNew: true,
        });
        return {
            ...created,
            created: true,
        };
    };

    const applySetupWizardLanguage = async (
        registry: ProfileRegistry,
        currentSettings: Settings,
        input: SetupWizardLanguageInput,
    ): Promise<SetupWizardLanguageResult> => {
        const { language, initialLanguage, isFirstRun, enableBuiltIn } = input;
        const shouldSwitchLanguageProfile = !isFirstRun && initialLanguage !== language;
        const previousProfileId = registry.activeProfileId;

        let workingRegistry = registry;
        let workingSettings = currentSettings;
        let created = false;
        let createdProfileId: string | null = null;
        let switched = false;
        let installedDictionary = false;

        let preInstallDicts: DictionaryMeta[] = [];
        if (shouldSwitchLanguageProfile) {
            preInstallDicts = (await deps.getDictionaries()) ?? [];
        }
        const preInstallIds = new Set(preInstallDicts.map((dict) => dict.id));

        if (shouldSwitchLanguageProfile) {
            const selection = await selectOrCreateProfileForLanguage(workingRegistry, workingSettings, language);
            workingRegistry = selection.registry;
            workingSettings = selection.settings;
            created = selection.created;
            switched = selection.profile.id !== previousProfileId;
            createdProfileId = created ? selection.profile.id : null;
        }

        try {
            if (enableBuiltIn && (!shouldSwitchLanguageProfile || created)) {
                if (!deps.installLanguageDictionary) {
                    throw new Error('Dictionary installer is not configured.');
                }
                const additive = shouldSwitchLanguageProfile && created;
                const res = await deps.installLanguageDictionary(language, additive ? { additive: true } : undefined);
                if (!res || res.status !== 'ok') {
                    throw new Error(res?.message || 'Dictionary install failed.');
                }
                installedDictionary = true;

                if (additive) {
                    const postInstallDicts = await deps.getDictionaries();
                    if (postInstallDicts === null) {
                        throw new Error('Failed to read installed dictionaries after language install.');
                    }
                    const newlyInstalledIds = new Set(
                        postInstallDicts.filter((dict) => !preInstallIds.has(dict.id)).map((dict) => dict.id),
                    );

                    let enabledTargetIds = newlyInstalledIds;
                    if (enabledTargetIds.size === 0 && typeof res.message === 'string') {
                        const alreadyImportedMatch = res.message.match(/^Dictionary '(.+)' is already imported\.$/);
                        if (alreadyImportedMatch) {
                            const targetTitle = alreadyImportedMatch[1].trim().toLowerCase();
                            enabledTargetIds = new Set(
                                postInstallDicts
                                    .filter((dict) => dict.name.trim().toLowerCase() === targetTitle)
                                    .map((dict) => dict.id),
                            );
                        }
                    }

                    if (enabledTargetIds.size > 0) {
                        const toggleOperations: DictionaryManageOperation[] = [];
                        postInstallDicts.forEach((dict) => {
                            const shouldEnable = enabledTargetIds.has(dict.id);
                            if (Boolean(dict.enabled) !== shouldEnable) {
                                toggleOperations.push({
                                    action: 'Toggle',
                                    payload: { id: dict.id, enabled: shouldEnable },
                                });
                            }
                        });
                        if (toggleOperations.length > 0) {
                            await runDictionaryManageOperations(toggleOperations, deps.manageDictionary);
                        }
                    }
                }

                await snapshotActiveProfileDictionaries(workingRegistry);
            }
        } catch (wizardError) {
            if (switched) {
                try {
                    const rolledBack = await switchProfile(workingRegistry, workingSettings, previousProfileId);
                    if (createdProfileId !== null) {
                        await deleteProfile(rolledBack.registry, rolledBack.settings, createdProfileId);
                    }
                } catch {
                    const message = wizardError instanceof Error ? wizardError.message : 'Dictionary install failed.';
                    throw new SetupWizardError(message, true);
                }
            }
            throw wizardError;
        }

        return {
            registry: workingRegistry,
            settings: workingSettings,
            created,
            installedDictionary,
        };
    };

    const loadProfileLnSettings = async (
        profileId: string,
        legacyLocalSettings: Record<string, LNReaderSettings>,
    ): Promise<ProfileLnLoadResult> => {
        const profileKey = getProfileLnSettingsMetaKey(profileId);
        const profileRaw = await deps.getMetaJson<Record<string, Partial<LNReaderSettings>> | null>(profileKey, null);
        const profileSettings = normalizeLnMap(profileRaw);

        if (profileRaw !== null) {
            if (profileId === DEFAULT_PROFILE_ID) {
                const merged = { ...legacyLocalSettings, ...profileSettings };
                const needsLocalBackfill = Object.keys(legacyLocalSettings).some((lang) => !profileSettings[lang]);
                if (needsLocalBackfill) {
                    await deps.setMetaJson(profileKey, merged);
                    await deps.setMetaJson(MANATAN_LN_SETTINGS_META_KEY, merged);
                }
                return { settingsByLanguage: merged, migrated: needsLocalBackfill };
            }
            return { settingsByLanguage: profileSettings, migrated: false };
        }

        if (profileId === DEFAULT_PROFILE_ID) {
            const legacyServerRaw = await deps.getMetaJson<Record<string, Partial<LNReaderSettings>> | null>(
                MANATAN_LN_SETTINGS_META_KEY,
                null,
            );
            const legacyServerSettings = normalizeLnMap(legacyServerRaw);
            const migratedSettings = { ...legacyLocalSettings, ...legacyServerSettings };

            if (Object.keys(migratedSettings).length > 0) {
                await deps.setMetaJson(profileKey, migratedSettings);
                await deps.setMetaJson(MANATAN_LN_SETTINGS_META_KEY, migratedSettings);
                return { settingsByLanguage: migratedSettings, migrated: true };
            }
        }

        return { settingsByLanguage: {}, migrated: false };
    };

    const saveProfileLnSettings = async (
        profileId: string,
        activeProfileId: string,
        settingsByLanguage: Record<string, LNReaderSettings>,
        signal?: AbortSignal,
    ): Promise<void> => {
        await deps.setMetaJson(getProfileLnSettingsMetaKey(profileId), settingsByLanguage, signal);
        if (profileId === activeProfileId) {
            await deps.setMetaJson(MANATAN_LN_SETTINGS_META_KEY, settingsByLanguage, signal);
        }
    };

    const loadAllProfileLnSettingsForSync = async (
        legacyLocalSettings: Record<string, LNReaderSettings>,
    ): Promise<Record<string, LNReaderSettings>> => {
        const metaMap = await deps.getMetaMap();
        const registry = normalizeProfileRegistry(
            parseJsonSafe<unknown>(metaMap[MANATAN_PROFILES_META_KEY], null),
            'japanese',
            deps.now(),
        );
        const activeProfileId = registry?.activeProfileId ?? DEFAULT_PROFILE_ID;
        const profileIds = registry ? registry.profiles.map((profile) => profile.id) : [DEFAULT_PROFILE_ID];

        const byProfile = createNullProtoMap<Record<string, LNReaderSettings>>();
        const legacyServerRaw = metaMap[MANATAN_LN_SETTINGS_META_KEY];
        const legacyServerSettings = normalizeLnMap(
            parseJsonSafe<Record<string, Partial<LNReaderSettings>> | null>(legacyServerRaw, null),
        );

        profileIds.forEach((id) => {
            const raw = parseJsonSafe<Record<string, Partial<LNReaderSettings>> | null>(
                metaMap[getProfileLnSettingsMetaKey(id)],
                null,
            );
            const normalized = normalizeLnMap(raw);
            if (id === DEFAULT_PROFILE_ID && activeProfileId === DEFAULT_PROFILE_ID) {
                const mergedDefault = createNullProtoMap<LNReaderSettings>();
                Object.assign(mergedDefault, normalizeLnMap(legacyLocalSettings), legacyServerSettings, normalized);
                if (Object.keys(mergedDefault).length > 0) {
                    byProfile[id] = mergedDefault;
                }
            } else if (Object.keys(normalized).length > 0) {
                byProfile[id] = normalized;
            }
        });

        return packProfileLnSettingsForSync(byProfile, activeProfileId);
    };

    const applyProfileLnSettingsFromSync = async (
        downloaded: Record<string, LNReaderSettings>,
    ): Promise<ApplyLnSyncResult> => {
        const metaMap = await deps.getMetaMap();
        const registry = normalizeProfileRegistry(
            parseJsonSafe<unknown>(metaMap[MANATAN_PROFILES_META_KEY], null),
            'japanese',
            deps.now(),
        );
        const activeProfileId = registry?.activeProfileId ?? DEFAULT_PROFILE_ID;
        const { byProfile } = unpackProfileLnSettingsFromSync(downloaded);

        const mergedActive = createNullProtoMap<LNReaderSettings>();
        const entries = Object.entries(byProfile);

        await entries.reduce<Promise<void>>(
            (chain, [profileId, incomingLangs]) =>
                chain.then(async () => {
                    if (!isSafeProfileId(profileId)) {
                        return;
                    }
                    const key = getProfileLnSettingsMetaKey(profileId);
                    const existing = normalizeLnMap(
                        parseJsonSafe<Record<string, Partial<LNReaderSettings>> | null>(metaMap[key], null),
                    );
                    const normalizedIncoming = normalizeLnMap(incomingLangs);
                    const merged = createNullProtoMap<LNReaderSettings>();
                    Object.assign(merged, existing, normalizedIncoming);
                    await deps.setMetaJson(key, merged);
                    if (profileId === activeProfileId) {
                        Object.assign(mergedActive, merged);
                    }
                }),
            Promise.resolve(),
        );

        if (Object.keys(mergedActive).length > 0) {
            await deps.setMetaJson(MANATAN_LN_SETTINGS_META_KEY, mergedActive);
        }

        return {
            mergedActive,
            activeProfileId,
        };
    };

    return {
        hydrate,
        saveActiveProfileSettings,
        snapshotActiveProfileDictionaries,
        switchProfile,
        createProfile,
        duplicateProfile,
        renameProfile,
        deleteProfile,
        selectOrCreateProfileForLanguage,
        applySetupWizardLanguage,
        loadProfileLnSettings,
        saveProfileLnSettings,
        loadAllProfileLnSettingsForSync,
        applyProfileLnSettingsFromSync,
    };
};
