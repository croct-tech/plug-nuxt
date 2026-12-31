import {defineVitestConfig} from '@nuxt/test-utils/config';

export default defineVitestConfig({
    test: {
        environment: 'nuxt',
        environmentOptions: {
            nuxt: {
                rootDir: './e2e/app',
                domEnvironment: 'happy-dom',
                overrides: {
                    imports: {
                        // The server composables read the request through Nitro's useEvent,
                        // which the app's auto-imports leave out. Registering it lets the
                        // tests mock it.
                        presets: [{from: 'nitropack/runtime/internal/context', imports: ['useEvent']}],
                    },
                },
            },
        },
        include: ['test/**/*.test.ts'],
        alias: {
            '#croct/resolvers': new URL('test/stubs/croct-resolvers.ts', import.meta.url).pathname,
        },
        coverage: {
            include: ['src/**/*.ts'],
            exclude: ['src/types.ts'],
        },
    },
});
