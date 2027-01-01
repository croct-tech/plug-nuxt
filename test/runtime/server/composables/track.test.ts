import {
    describe,
    it,
    expect,
    afterEach,
    beforeAll,
    beforeEach,
    vi,
} from 'vitest';
import {mockNuxtImport} from '@nuxt/test-utils/runtime';
import {createEvent} from 'h3';
import {IncomingMessage, ServerResponse} from 'http';
import {Socket} from 'net';
import {track as publish} from '@croct/plug/api';
import {ApiKey} from '@croct/sdk/apiKey';
import type {Logger} from '@croct/sdk/logging';
import {ConsoleLogger} from '@croct/sdk/logging/consoleLogger';
import {FilteredLogger} from '@croct/sdk/logging/filteredLogger';
import type {UrlSanitizer} from '@croct/sdk/tab';
import {useRuntimeConfig} from '#imports';
import type {CroctRequestContext} from '../../../../src/types';
import {track} from '../../../../src/runtime/server/composables/track';

const state = vi.hoisted(
    () => ({
        event: undefined as ReturnType<typeof createEvent> | undefined,
    }),
);

const clientOptions = vi.hoisted(
    () => ({
        urlSanitizer: undefined as UrlSanitizer | undefined,
    }),
);

mockNuxtImport('useEvent', () => () => state.event);

vi.mock('#croct/client-options', () => clientOptions);

vi.mock(
    '@croct/plug/api',
    async importOriginal => ({
        ...await importOriginal<Record<string, unknown>>(),
        track: vi.fn(() => Promise.resolve()),
    }),
);

describe('track', () => {
    const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

    const apiKey = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa:'
        + 'ES256;MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQge1bnNunjop'
        + '/VA7LxIk91sUQpnTb0wNOF/pOPQpPozXihRANCAARl+g1Uuu5PyWNwMnmAKQ/9tyDhvaY1l9ONgr'
        + '/rWQYMCHDTPqXbZQbPkWaPvmvlMyQdVK9olB8U70q9r02uHngq';

    const context: CroctRequestContext = {
        clientId: '7e9d59a9-e4b3-45d4-b1c7-48287f1e5e8a',
        userToken: 'header.payload.signature',
        uri: 'https://example.com/products?token=secret',
        clientIp: '192.0.2.10',
        clientAgent: 'Mozilla/5.0',
    };

    let config: ReturnType<typeof useRuntimeConfig>;
    let originalPublicConfig: Record<string, unknown>;

    beforeAll(() => {
        config = useRuntimeConfig();
        originalPublicConfig = {...config.public.croct};
    });

    beforeEach(() => {
        // Vitest runs in a test environment, which enables test mode
        vi.stubEnv('NODE_ENV', 'production');
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        Object.assign(config.public.croct, originalPublicConfig);
        clientOptions.urlSanitizer = undefined;
        state.event = undefined;
        vi.mocked(publish).mockClear();
        vi.useRealTimers();
    });

    function setEvent(requestContext?: CroctRequestContext): void {
        const request = new IncomingMessage(new Socket());
        const event = createEvent(request, new ServerResponse(request));

        event.context.croctCredentials = {
            appId: '00000000-0000-0000-0000-000000000000',
            apiKey: apiKey,
        };

        if (requestContext !== undefined) {
            event.context.croct = requestContext;
        }

        state.event = event;
    }

    function getCall(index = 0): Parameters<typeof publish> {
        return vi.mocked(publish).mock.calls[index];
    }

    it('should track the event for the client, user, and address of the request', async () => {
        vi.useFakeTimers({now: 1_700_000_000_000});
        setEvent(context);

        await track('goalCompleted', {goalId: 'newsletter-signup'});

        expect(publish).toHaveBeenCalledTimes(1);

        const [event, options] = getCall();

        expect(event).toEqual({
            type: 'goalCompleted',
            payload: {goalId: 'newsletter-signup'},
            clientId: context.clientId,
            timestamp: 1_700_000_000_000,
            context: {
                tabId: expect.stringMatching(UUID_PATTERN),
                url: context.uri,
            },
            userToken: context.userToken,
            clientIp: context.clientIp,
            clientAgent: context.clientAgent,
        });

        expect(options.apiKey).toEqual(ApiKey.parse(apiKey));
    });

    it('should use a loopback address and no agent when the request has none', async () => {
        setEvent({
            clientId: context.clientId,
            userToken: context.userToken,
            uri: context.uri,
        });

        await track('goalCompleted', {goalId: 'newsletter-signup'});

        const [event] = getCall();

        expect(event.clientIp).toBe('127.0.0.1');
        expect(event).not.toHaveProperty('clientAgent');
    });

    it('should use the given page URL instead of the URL of the request', async () => {
        setEvent(context);

        await track('goalCompleted', {goalId: 'newsletter-signup'}, {url: 'https://example.com/newsletter'});

        expect(getCall()[0].context.url).toBe('https://example.com/newsletter');
        expect(getCall()[1]).not.toHaveProperty('url');
    });

    it('should remove the preview token from the page URL', async () => {
        setEvent(context);

        await track(
            'goalCompleted',
            {goalId: 'newsletter-signup'},
            {url: 'https://example.com/newsletter?croct-preview=secret&ref=ad'},
        );

        expect(getCall()[0].context.url).toBe('https://example.com/newsletter?ref=ad');
    });

    it('should sanitize the page URL with the configured sanitizer', async () => {
        clientOptions.urlSanitizer = url => {
            const sanitized = new URL(url);

            sanitized.searchParams.delete('token');

            return sanitized;
        };

        setEvent(context);

        await track('goalCompleted', {goalId: 'newsletter-signup'});
        await track('goalCompleted', {goalId: 'newsletter-signup'}, {url: 'https://example.com/a?token=secret&b=1'});

        expect(getCall(0)[0].context.url).toBe('https://example.com/products');
        expect(getCall(1)[0].context.url).toBe('https://example.com/a?b=1');
    });

    it('should give each event a tab of its own', async () => {
        setEvent(context);

        await track('goalCompleted', {goalId: 'first'});
        await track('goalCompleted', {goalId: 'second'});

        expect(getCall(0)[0].context.tabId).not.toBe(getCall(1)[0].context.tabId);
    });

    it('should accept the payload of any event type', async () => {
        setEvent(context);

        await track('userSignedUp', {userId: 'user-123'});

        expect(getCall()[0]).toEqual(expect.objectContaining({
            type: 'userSignedUp',
            payload: {userId: 'user-123'},
        }));

        // @ts-expect-error The payload of a goal requires the goal ID
        await track('goalCompleted', {});
    });

    it('should carry the token of the request at the time of the call', async () => {
        const requestContext = {...context};

        setEvent(requestContext);

        // As identify() does in the same request
        requestContext.userToken = 'identified.payload.signature';

        await track('goalCompleted', {goalId: 'newsletter-signup'});

        expect(getCall()[0].userToken).toBe('identified.payload.signature');
    });

    it('should report an error when the request context is missing', async () => {
        setEvent();

        await expect(track('goalCompleted', {goalId: 'newsletter-signup'})).rejects.toThrow(
            'Croct\'s request context is missing. '
            + 'Make sure the @croct/plug-nuxt module is installed in your nuxt.config.ts. '
            + 'For help, see: https://croct.help/sdk/nuxt/missing-module',
        );

        expect(publish).not.toHaveBeenCalled();
    });

    it('should use the base endpoint URL and timeout of the configuration', async () => {
        config.public.croct.baseEndpointUrl = 'https://croct.example.com';
        config.public.croct.defaultFetchTimeout = 1500;
        setEvent(context);

        await track('goalCompleted', {goalId: 'newsletter-signup'});

        expect(getCall()[1]).toEqual(expect.objectContaining({
            baseEndpointUrl: 'https://croct.example.com',
            timeout: 1500,
        }));
    });

    it('should leave out an empty base endpoint URL and a missing timeout', async () => {
        config.public.croct.baseEndpointUrl = '';
        config.public.croct.defaultFetchTimeout = undefined;
        setEvent(context);

        await track('goalCompleted', {goalId: 'newsletter-signup'});

        expect(getCall()[1]).not.toHaveProperty('baseEndpointUrl');
        expect(getCall()[1]).not.toHaveProperty('timeout');
    });

    it('should let the options override the defaults', async () => {
        config.public.croct.baseEndpointUrl = 'https://croct.example.com';
        config.public.croct.defaultFetchTimeout = 1500;
        setEvent(context);

        const logger: Logger = {
            debug: vi.fn(),
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        };

        await track('goalCompleted', {goalId: 'newsletter-signup'}, {
            baseEndpointUrl: 'https://other.example.com',
            timeout: 500,
            logger: logger,
        });

        expect(getCall()[1]).toEqual(expect.objectContaining({
            baseEndpointUrl: 'https://other.example.com',
            timeout: 500,
            logger: logger,
        }));
    });

    it('should log only warnings and errors by default', async () => {
        config.public.croct.debug = false;
        setEvent(context);

        await track('goalCompleted', {goalId: 'newsletter-signup'});

        expect(getCall()[1].logger).toBeInstanceOf(FilteredLogger);
    });

    it('should log everything in debug mode', async () => {
        config.public.croct.debug = true;
        setEvent(context);

        await track('goalCompleted', {goalId: 'newsletter-signup'});

        expect(getCall()[1].logger).toBeInstanceOf(ConsoleLogger);
    });

    it('should not send the event in test mode', async () => {
        config.public.croct.test = true;
        setEvent(context);

        const logger: Logger = {
            debug: vi.fn(),
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        };

        await track('goalCompleted', {goalId: 'newsletter-signup'}, {logger: logger});

        expect(publish).not.toHaveBeenCalled();
        expect(logger.debug).toHaveBeenCalledWith('Test mode is enabled, so the event was not sent.');
    });

    it('should not send the event in a test environment', async () => {
        vi.stubEnv('NODE_ENV', 'test');
        setEvent(context);

        await track('goalCompleted', {goalId: 'newsletter-signup'});

        expect(publish).not.toHaveBeenCalled();
    });

    it('should report an error when the request context is missing in test mode', async () => {
        config.public.croct.test = true;
        setEvent();

        await expect(track('goalCompleted', {goalId: 'newsletter-signup'})).rejects.toThrow(
            'Croct\'s request context is missing.',
        );
    });

    it('should reject when the event cannot be tracked', async () => {
        vi.mocked(publish).mockRejectedValueOnce(new Error('Network error'));
        setEvent(context);

        await expect(track('goalCompleted', {goalId: 'newsletter-signup'})).rejects.toThrow('Network error');
    });
});
