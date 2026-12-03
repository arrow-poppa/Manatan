import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createSecretStore, SECRET_STORAGE_KEY, secretStore } from '@/Manatan/services/secretStore';

const createThrowingStorage = (methodsToThrow: ReadonlySet<'getItem' | 'setItem' | 'removeItem'>): Storage => {
    const backing = new Map<string, string>();
    return {
        get length() {
            return backing.size;
        },
        clear() {
            backing.clear();
        },
        key(index: number) {
            return Array.from(backing.keys())[index] ?? null;
        },
        getItem(key: string) {
            if (methodsToThrow.has('getItem')) {
                throw new Error('Storage read blocked');
            }
            return backing.get(key) ?? null;
        },
        setItem(key: string, value: string) {
            if (methodsToThrow.has('setItem')) {
                throw new Error('QuotaExceededError');
            }
            backing.set(key, value);
        },
        removeItem(key: string) {
            if (methodsToThrow.has('removeItem')) {
                throw new Error('Storage remove blocked');
            }
            backing.delete(key);
        },
    };
};

describe('secretStore', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it('stores, reads, checks, and deletes secrets under manatan.secrets.v1', () => {
        expect(secretStore.has('openai')).toBe(false);
        expect(secretStore.get('openai')).toBeNull();

        expect(secretStore.set('openai', 'sk-test-1234')).toBe(true);
        expect(secretStore.has('openai')).toBe(true);
        expect(secretStore.get('openai')).toBe('sk-test-1234');

        const raw = window.localStorage.getItem(SECRET_STORAGE_KEY);
        expect(raw).not.toBeNull();
        expect(JSON.parse(raw as string)).toEqual({
            version: 1,
            secrets: { openai: 'sk-test-1234' },
        });

        expect(secretStore.set('gemini', 'AIza-secret')).toBe(true);
        expect(secretStore.get('gemini')).toBe('AIza-secret');
        expect(secretStore.get('openai')).toBe('sk-test-1234');

        expect(secretStore.delete('openai')).toBe(true);
        expect(secretStore.has('openai')).toBe(false);
        expect(secretStore.get('openai')).toBeNull();
        expect(secretStore.get('gemini')).toBe('AIza-secret');

        expect(secretStore.delete('gemini')).toBe(true);
        expect(window.localStorage.getItem(SECRET_STORAGE_KEY)).toBeNull();
    });

    it('treats setting an empty string as deleting the secret', () => {
        expect(secretStore.set('openrouter', 'or-key')).toBe(true);
        expect(secretStore.set('openrouter', '')).toBe(true);
        expect(secretStore.has('openrouter')).toBe(false);
        expect(secretStore.get('openrouter')).toBeNull();
    });

    it('rejects empty or prototype-polluting secret ids', () => {
        expect(secretStore.set('', 'val')).toBe(false);
        expect(secretStore.set('   ', 'val')).toBe(false);
        expect(secretStore.set('__proto__', 'val')).toBe(false);
        expect(secretStore.set('constructor', 'val')).toBe(false);
        expect(secretStore.set('prototype', 'val')).toBe(false);

        expect(secretStore.get('__proto__')).toBeNull();
        expect(secretStore.has('constructor')).toBe(false);
        expect(secretStore.delete('prototype')).toBe(false);
    });

    it('recovers gracefully from corrupted JSON in localStorage', () => {
        window.localStorage.setItem(SECRET_STORAGE_KEY, '{not-valid-json');
        expect(secretStore.get('openai')).toBeNull();
        expect(secretStore.has('openai')).toBe(false);

        expect(secretStore.set('openai', 'recovered-key')).toBe(true);
        expect(secretStore.get('openai')).toBe('recovered-key');
    });

    it('handles localStorage throwing on getItem, setItem, removeItem, and storage access', () => {
        const throwingRead = createSecretStore(() => createThrowingStorage(new Set(['getItem'])));
        expect(throwingRead.get('openai')).toBeNull();
        expect(throwingRead.has('openai')).toBe(false);
        expect(throwingRead.delete('openai')).toBe(false);

        const throwingWrite = createSecretStore(() => createThrowingStorage(new Set(['setItem'])));
        expect(throwingWrite.set('openai', 'sk-secret')).toBe(false);
        expect(throwingWrite.get('openai')).toBeNull();

        const throwingRemoveStorage = createThrowingStorage(new Set(['removeItem']));
        const throwingRemove = createSecretStore(() => throwingRemoveStorage);
        expect(throwingRemove.set('openai', 'sk-secret')).toBe(true);
        expect(throwingRemove.delete('openai')).toBe(false);

        const throwingAccessor = createSecretStore(() => {
            throw new DOMException('Blocked by browser policy', 'SecurityError');
        });
        expect(throwingAccessor.get('openai')).toBeNull();
        expect(throwingAccessor.has('openai')).toBe(false);
        expect(throwingAccessor.set('openai', 'sk-secret')).toBe(false);
        expect(throwingAccessor.delete('openai')).toBe(false);

        const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('Simulated SecurityError');
        });
        try {
            expect(secretStore.get('openai')).toBeNull();
            expect(secretStore.has('openai')).toBe(false);
        } finally {
            spy.mockRestore();
        }
    });

    it('preserves existing secrets when getItem throws during set even if setItem works', () => {
        const backing = new Map<string, string>();
        backing.set(SECRET_STORAGE_KEY, JSON.stringify({ version: 1, secrets: { openai: 'sk-seeded' } }));
        let throwOnGet = true;
        const setItemSpy = vi.fn((key: string, value: string) => {
            backing.set(key, value);
        });
        const flakyStorage: Storage = {
            get length() {
                return backing.size;
            },
            clear() {
                backing.clear();
            },
            key(index: number) {
                return Array.from(backing.keys())[index] ?? null;
            },
            getItem(key: string) {
                if (throwOnGet) {
                    throw new Error('Transient read failure');
                }
                return backing.get(key) ?? null;
            },
            setItem: setItemSpy,
            removeItem(key: string) {
                backing.delete(key);
            },
        };

        const store = createSecretStore(() => flakyStorage);
        expect(store.set('gemini', 'sk-new')).toBe(false);
        expect(setItemSpy).not.toHaveBeenCalled();

        throwOnGet = false;
        expect(store.get('openai')).toBe('sk-seeded');
        expect(store.get('gemini')).toBeNull();
    });
});
