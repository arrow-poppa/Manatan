import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SecretInputField, supportsCssTextSecurity } from '@/Manatan/components/SecretInputField';
import { SecretStore } from '@/Manatan/services/secretStore';

const createMockStore = (overrides?: Partial<SecretStore>): SecretStore => {
    const map = new Map<string, string>();
    return {
        get: (id) => map.get(id) ?? null,
        set: (id, value) => {
            map.set(id, value);
            return true;
        },
        delete: (id) => {
            map.delete(id);
            return true;
        },
        has: (id) => map.has(id),
        ...(overrides ?? {}),
    };
};

describe('SecretInputField', () => {
    let container: HTMLDivElement;
    let root: Root;
    const originalCss = globalThis.CSS;

    beforeEach(() => {
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => {
            root.unmount();
        });
        container.remove();
        Object.defineProperty(globalThis, 'CSS', {
            value: originalCss,
            configurable: true,
            writable: true,
        });
    });

    it('falls back to type="password" when CSS.supports is unavailable', async () => {
        Object.defineProperty(globalThis, 'CSS', {
            value: undefined,
            configurable: true,
            writable: true,
        });

        expect(supportsCssTextSecurity()).toBe(false);

        const store = createMockStore();
        await act(async () => {
            root.render(<SecretInputField id="api-key" label="API Key" secretId="ai.openai" store={store} />);
        });

        const input = container.querySelector('input#api-key') as HTMLInputElement;
        expect(input).not.toBeNull();
        expect(input.type).toBe('password');
        expect(input.getAttribute('autocomplete')).toBe('new-password');
        expect(input.getAttribute('data-lpignore')).toBe('true');
        expect(input.getAttribute('data-1p-ignore')).toBe('true');
    });

    it('uses type="text" with CSS masking when -webkit-text-security is supported', async () => {
        Object.defineProperty(globalThis, 'CSS', {
            value: {
                supports: vi.fn((prop: string, val: string) => prop === '-webkit-text-security' && val === 'disc'),
            },
            configurable: true,
            writable: true,
        });

        expect(supportsCssTextSecurity()).toBe(true);

        const store = createMockStore();
        await act(async () => {
            root.render(<SecretInputField id="api-key" label="API Key" secretId="ai.openai" store={store} />);
        });

        const input = container.querySelector('input#api-key') as HTMLInputElement;
        expect(input.type).toBe('text');
        expect(input.getAttribute('autocomplete')).toBe('off');
    });

    it('shows an error alert and does not display unsaved value when store.set returns false', async () => {
        const store = createMockStore({
            set: () => false,
        });

        await act(async () => {
            root.render(<SecretInputField id="api-key" label="API Key" secretId="ai.openai" store={store} />);
        });

        const input = container.querySelector('input#api-key') as HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        await act(async () => {
            setter?.call(input, 'sk-unsaved');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });

        const alert = container.querySelector('[role="alert"]');
        expect(alert?.textContent).toBe('Could not save on this device');
        expect(input.value).toBe('');
    });
});
