import {useRuntimeConfig} from '#imports';

/**
 * Checks whether test mode is enabled, in which case no event is sent.
 *
 * It follows the same rule as the browser SDK: the `test` option enables it, and so does
 * a test environment.
 */
export function isTestMode(): boolean {
    if (useRuntimeConfig().public.croct.test === true) {
        return true;
    }

    // Some runtimes have no global process
    if (typeof process !== 'object') {
        return false;
    }

    if (process.env.CROCT_TEST_MODE !== undefined) {
        return process.env.CROCT_TEST_MODE === 'true';
    }

    return process.env.NODE_ENV === 'test';
}
