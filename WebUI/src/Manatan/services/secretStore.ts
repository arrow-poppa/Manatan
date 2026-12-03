export const SECRET_STORAGE_KEY = 'manatan.secrets.v1';

interface SecretStorePayload {
    version: 1;
    secrets: Record<string, string>;
}

export interface SecretStore {
    get: (id: string) => string | null;
    set: (id: string, value: string) => boolean;
    delete: (id: string) => boolean;
    has: (id: string) => boolean;
}

const RESERVED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

const isValidSecretId = (id: unknown): id is string =>
    typeof id === 'string' && id.trim().length > 0 && !RESERVED_KEYS.has(id);

const getDefaultStorage = (): Storage | null => {
    try {
        if (typeof window === 'undefined' || !window.localStorage) {
            return null;
        }
        return window.localStorage;
    } catch {
        return null;
    }
};

const readSecretMap = (storage: Storage): Record<string, string> => {
    // Let storage.getItem errors propagate so callers abort writes instead of overwriting existing secrets.
    const raw = storage.getItem(SECRET_STORAGE_KEY);
    if (!raw) {
        return {};
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        // Malformed JSON is unrecoverable; treat as empty map.
        return {};
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {};
    }

    const record = parsed as Partial<SecretStorePayload>;
    if (record.version !== 1 || !record.secrets) {
        return {};
    }

    if (typeof record.secrets !== 'object' || Array.isArray(record.secrets)) {
        return {};
    }

    const source = record.secrets as Record<string, unknown>;

    const map: Record<string, string> = {};
    Object.keys(source).forEach((key) => {
        if (!isValidSecretId(key)) {
            return;
        }
        const value = source[key];
        if (typeof value === 'string' && value.length > 0) {
            map[key] = value;
        }
    });
    return map;
};

const writeSecretMap = (storage: Storage, secrets: Record<string, string>): void => {
    const keys = Object.keys(secrets);
    if (keys.length === 0) {
        storage.removeItem(SECRET_STORAGE_KEY);
        return;
    }

    const payload: SecretStorePayload = {
        version: 1,
        secrets,
    };
    storage.setItem(SECRET_STORAGE_KEY, JSON.stringify(payload));
};

export const createSecretStore = (resolveStorage: () => Storage | null = getDefaultStorage): SecretStore => {
    const getSafeStorage = (): Storage | null => {
        try {
            return resolveStorage();
        } catch {
            return null;
        }
    };

    const get = (id: string): string | null => {
        if (!isValidSecretId(id)) {
            return null;
        }

        try {
            const storage = getSafeStorage();
            if (!storage) {
                return null;
            }
            const map = readSecretMap(storage);
            return Object.prototype.hasOwnProperty.call(map, id) ? map[id] : null;
        } catch {
            return null;
        }
    };

    const remove = (id: string): boolean => {
        if (!isValidSecretId(id)) {
            return false;
        }

        try {
            const storage = getSafeStorage();
            if (!storage) {
                return false;
            }
            const map = readSecretMap(storage);
            if (!Object.prototype.hasOwnProperty.call(map, id)) {
                return true;
            }
            delete map[id];
            writeSecretMap(storage, map);
            return true;
        } catch {
            return false;
        }
    };

    const set = (id: string, value: string): boolean => {
        if (!isValidSecretId(id) || typeof value !== 'string') {
            return false;
        }

        if (value.length === 0) {
            return remove(id);
        }

        try {
            const storage = getSafeStorage();
            if (!storage) {
                return false;
            }
            const map = readSecretMap(storage);
            map[id] = value;
            writeSecretMap(storage, map);
            return true;
        } catch {
            return false;
        }
    };

    const has = (id: string): boolean => {
        const value = get(id);
        return value !== null && value.length > 0;
    };

    return {
        get,
        set,
        delete: remove,
        has,
    };
};

export const secretStore: SecretStore = createSecretStore();
