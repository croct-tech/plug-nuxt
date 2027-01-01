import {
    describe,
    it,
    expect,
    beforeAll,
    beforeEach,
    afterEach,
    vi,
} from 'vitest';
import {useRuntimeConfig} from '#imports';
import {isTestMode} from '../../../../src/runtime/server/utils/testMode';

describe('isTestMode', () => {
    let config: ReturnType<typeof useRuntimeConfig>;
    let originalTest: boolean;

    beforeAll(() => {
        config = useRuntimeConfig();
        originalTest = config.public.croct.test;
    });

    beforeEach(() => {
        config.public.croct.test = false;
        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('CROCT_TEST_MODE', undefined);
    });

    afterEach(() => {
        config.public.croct.test = originalTest;
        vi.unstubAllEnvs();
    });

    it('should be disabled outside a test environment', () => {
        expect(isTestMode()).toBe(false);
    });

    it('should be enabled by the test option', () => {
        config.public.croct.test = true;

        expect(isTestMode()).toBe(true);
    });

    it('should be enabled in a test environment', () => {
        vi.stubEnv('NODE_ENV', 'test');

        expect(isTestMode()).toBe(true);
    });

    it.each([
        ['true', 'production', true],
        ['false', 'test', false],
    ])('should follow CROCT_TEST_MODE=%s over NODE_ENV=%s', (mode, environment, expected) => {
        vi.stubEnv('CROCT_TEST_MODE', mode);
        vi.stubEnv('NODE_ENV', environment);

        expect(isTestMode()).toBe(expected);
    });

    it('should be disabled without a global process', () => {
        vi.stubGlobal('process', undefined);

        try {
            expect(isTestMode()).toBe(false);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
