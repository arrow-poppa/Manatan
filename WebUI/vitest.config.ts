import path from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: {
        alias: {
            '@': path.resolve(import.meta.dirname, './src'),
        },
    },
    test: {
        environment: 'jsdom',
        exclude: [
            '**/node_modules/**',
            '**/dist/**',
            '**/build/**',
            // TODO: migrate these 7 legacy upstream node:test suites to Vitest.
            // They use @/ aliases / extensionless TS imports and run in webui.yml via `npx tsx --test`.
            'src/Manatan/utils/frequency.test.ts',
            'src/Manatan/utils/pitchAccentExport.test.ts',
            'src/Manatan/utils/wordAudio.test.ts',
            'src/features/ln/services/discoveredEpubImport.test.ts',
            'src/features/ln/utils/progressStatus.test.ts',
            'src/features/navigation-bar/DefaultNavBar.util.test.ts',
            'src/features/navigation-bar/DesktopSideBar.util.test.ts',
        ],
    },
});
