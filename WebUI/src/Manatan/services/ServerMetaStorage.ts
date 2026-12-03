import { requestManager } from '@/lib/requests/RequestManager.ts';
import { MetaType } from '@/lib/requests/types.ts';
import {
    getProfileDictionariesMetaKey,
    getProfileLnSettingsMetaKey,
    getProfileSettingsMetaKey,
    MANATAN_LN_SETTINGS_META_KEY,
    MANATAN_PROFILE_DICTIONARIES_META_PREFIX,
    MANATAN_PROFILE_SETTINGS_META_PREFIX,
    MANATAN_PROFILES_META_KEY,
    MANATAN_SETTINGS_META_KEY,
} from '@/Manatan/services/profileStoreLogic';

export {
    getProfileDictionariesMetaKey,
    getProfileLnSettingsMetaKey,
    getProfileSettingsMetaKey,
    MANATAN_LN_SETTINGS_META_KEY,
    MANATAN_PROFILE_DICTIONARIES_META_PREFIX,
    MANATAN_PROFILE_SETTINGS_META_PREFIX,
    MANATAN_PROFILES_META_KEY,
    MANATAN_SETTINGS_META_KEY,
};

export const MANATAN_SRS_UI_STATE_META_KEY = 'manatan_srs_ui_state_v1';

const toMetaMap = (nodes?: MetaType[]): Record<string, string> => {
    const map: Record<string, string> = {};
    (nodes ?? []).forEach((node) => {
        if (!node?.key) {
            return;
        }
        map[node.key] = node.value ?? '';
    });
    return map;
};

export const getServerMetaMap = async (): Promise<Record<string, string>> => {
    const { data, error } = await requestManager.getGlobalMeta().response;
    if (error) {
        throw error;
    }
    return toMetaMap(data?.metas?.nodes);
};

export const getServerMetaValue = async (key: string): Promise<string | undefined> => {
    const meta = await getServerMetaMap();
    return meta[key];
};

export const setServerMetaValue = async (key: string, value: string, signal?: AbortSignal): Promise<void> => {
    if (signal?.aborted) {
        throw new Error('Metadata write aborted.');
    }
    const req = requestManager.setGlobalMetadata(key, value);
    if (!signal) {
        await req.response;
        return;
    }
    const onAbort = () => {
        req.abortRequest();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    try {
        await req.response;
    } finally {
        signal.removeEventListener('abort', onAbort);
    }
};

export const deleteServerMetaValue = async (key: string): Promise<void> => {
    await requestManager.deleteGlobalMeta(key).response;
};

export const getServerMetaJson = async <T>(key: string, fallback: T): Promise<T> => {
    const raw = await getServerMetaValue(key);
    if (!raw) {
        return fallback;
    }

    try {
        return JSON.parse(raw) as T;
    } catch {
        return fallback;
    }
};

export const setServerMetaJson = async <T>(key: string, value: T, signal?: AbortSignal): Promise<void> => {
    await setServerMetaValue(key, JSON.stringify(value), signal);
};
