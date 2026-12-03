import { Settings } from '@/Manatan/types';
import { apiRequest, getDictionaries, manageDictionary } from '@/Manatan/utils/api';
import {
    deleteServerMetaValue,
    getServerMetaJson,
    getServerMetaMap,
    setServerMetaJson,
} from '@/Manatan/services/ServerMetaStorage';
import {
    createProfileStore,
    DEVICE_SETTINGS_STORAGE_KEY,
    DeviceOnlySettings,
    extractDeviceOnlySettings,
    getDefaultSettings,
    normalizeSavedSettings,
    ProfileStore,
    ProfileStoreDeps,
} from '@/Manatan/services/profileStoreLogic';

const readDeviceSettingsFromLocalStorage = (): DeviceOnlySettings => {
    try {
        if (typeof window === 'undefined' || !window.localStorage) {
            return {};
        }
        const raw = window.localStorage.getItem(DEVICE_SETTINGS_STORAGE_KEY);
        if (!raw) {
            return {};
        }
        const parsed = JSON.parse(raw) as Partial<Settings> | null;
        return extractDeviceOnlySettings(parsed);
    } catch {
        return {};
    }
};

const writeDeviceSettingsToLocalStorage = (settings: DeviceOnlySettings): void => {
    try {
        if (typeof window === 'undefined' || !window.localStorage) {
            return;
        }
        window.localStorage.setItem(DEVICE_SETTINGS_STORAGE_KEY, JSON.stringify(extractDeviceOnlySettings(settings)));
    } catch {
        // Ignore storage write failures (private mode / quota).
    }
};

export const createLiveProfileStore = (overrides?: Partial<ProfileStoreDeps>): ProfileStore =>
    createProfileStore({
        getMetaMap: getServerMetaMap,
        getMetaJson: getServerMetaJson,
        setMetaJson: setServerMetaJson,
        deleteMeta: deleteServerMetaValue,
        getDictionaries,
        manageDictionary,
        installLanguageDictionary: (language, options) =>
            apiRequest<{ status: string; message?: string }>('/api/yomitan/install-language', {
                method: 'POST',
                body: options?.additive ? { language, additive: true } : { language },
            }),
        readDeviceSettings: readDeviceSettingsFromLocalStorage,
        writeDeviceSettings: writeDeviceSettingsToLocalStorage,
        getDefaultSettings,
        normalizeSavedSettings,
        now: () => Date.now(),
        ...(overrides ?? {}),
    });

export const profileStore: ProfileStore = createLiveProfileStore();
