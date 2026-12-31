import {describe, it, expect, afterEach, beforeAll, vi} from 'vitest';
import {createEvent} from 'h3';
import {IncomingMessage, ServerResponse} from 'http';
import {Socket} from 'net';
import {Token} from '@croct/sdk/token';
import {ApiKey} from '@croct/sdk/apiKey';
import {useRuntimeConfig} from '#imports';

import handler from '../../../../src/runtime/server/middleware/croct';

const resolvers = vi.hoisted(
    () => ({
        localeResolver: undefined as ((event: any) => any) | undefined,
        userIdResolver: undefined as ((event: any) => any) | undefined,
        credentialsResolver: undefined as ((event: any) => any) | undefined,
    }),
);

vi.mock('#croct/resolvers', () => resolvers);

async function handleRequest(event: ReturnType<typeof createEvent>): Promise<void> {
    return (handler as (event: ReturnType<typeof createEvent>) => Promise<void>)(event);
}

describe('middleware', () => {
    let config: ReturnType<typeof useRuntimeConfig>;
    let appId: string;

    const privateKeyA = 'ES256;MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQge1bnNunjop'
        + '/VA7LxIk91sUQpnTb0wNOF/pOPQpPozXihRANCAARl+g1Uuu5PyWNwMnmAKQ/9tyDhvaY1l9ONgr'
        + '/rWQYMCHDTPqXbZQbPkWaPvmvlMyQdVK9olB8U70q9r02uHngq';

    const privateKeyB = 'ES256;MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg3TbbvRM7DNwxY3XGWDmlSRPSfZ9b'
        + '+ch9TO3jQ68Zyj+hRANCAASmJj/EiEhUaLAWnbXMTb/85WADkuFgoELGZ5ByV7YP'
        + 'lbb2wY6oLjzGkpF6z8iDrvJ4kV6EhaJ4n0HwSQckVLNE';

    const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

    const tenantAppId = '22222222-2222-2222-2222-222222222222';
    const tenantApiKey = `33333333-3333-3333-3333-333333333333:${privateKeyA}`;

    let originalLocale: string;
    let originalApiKey: string;
    let originalDisableAuth: boolean;

    beforeAll(() => {
        config = useRuntimeConfig();
        ({appId} = config.public.croct);
        originalLocale = config.public.croct.defaultPreferredLocale;
        originalApiKey = config.croct.apiKey;
        originalDisableAuth = config.croct.disableUserTokenAuthentication;
    });

    afterEach(() => {
        config.public.croct.defaultPreferredLocale = originalLocale;
        config.croct.apiKey = originalApiKey;
        config.croct.disableUserTokenAuthentication = originalDisableAuth;
        resolvers.localeResolver = undefined;
        resolvers.userIdResolver = undefined;
        resolvers.credentialsResolver = undefined;
    });

    function createMockEvent(
        url = 'http://localhost:3000/',
        headers: Record<string, string> = {},
    ): ReturnType<typeof createEvent> {
        const request = new IncomingMessage(new Socket());

        request.method = 'GET';

        const parsedUrl = new URL(url);

        request.url = parsedUrl.pathname + parsedUrl.search;
        request.headers.host = parsedUrl.host;

        for (const [name, value] of Object.entries(headers)) {
            request.headers[name] = value;
        }

        return createEvent(request, new ServerResponse(request));
    }

    function getSetCookies(event: ReturnType<typeof createEvent>): string[] {
        const headers = event.node
            .res
            .getHeader('set-cookie');

        if (headers === undefined) {
            return [];
        }

        return Array.isArray(headers) ? headers.map(String) : [String(headers)];
    }

    function createValidPreviewToken(): string {
        // The SDK parses the token in the browser, so both sides must accept it
        return Token.issue(appId)
            .withDuration(3600)
            .toString();
    }

    describe('route skipping', () => {
        it('should process page requests', async () => {
            const event = createMockEvent('http://localhost:3000/');

            await handleRequest(event);

            expect(event.context.croct).toBeDefined();
        });

        it('should process nested page requests', async () => {
            const event = createMockEvent('http://localhost:3000/products/123');

            await handleRequest(event);

            expect(event.context.croct).toBeDefined();
        });

        it('should skip static asset requests', async () => {
            const event = createMockEvent('http://localhost:3000/style.css');

            await handleRequest(event);

            expect(event.context.croct).toBeUndefined();
        });

        it('should skip /_nuxt/ requests', async () => {
            const event = createMockEvent('http://localhost:3000/_nuxt/entry.js');

            await handleRequest(event);

            expect(event.context.croct).toBeUndefined();
        });

        it('should skip /__nuxt_error requests', async () => {
            const event = createMockEvent('http://localhost:3000/__nuxt_error');

            await handleRequest(event);

            expect(event.context.croct).toBeUndefined();
        });
    });

    describe('client ID', () => {
        it('should generate a new client ID when cookie is missing', async () => {
            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croct!.clientId).toMatch(UUID_PATTERN);
        });

        it('should reuse a valid client ID from cookie', async () => {
            const existingId = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
            const event = createMockEvent();

            event.node.req.headers.cookie = `ct.client_id=${existingId}`;

            await handleRequest(event);

            expect(event.context.croct!.clientId).toBe(existingId);
        });

        it('should generate a new client ID when cookie is invalid', async () => {
            const event = createMockEvent();

            event.node.req.headers.cookie = 'ct.client_id=not-a-uuid';

            await handleRequest(event);

            expect(event.context.croct!.clientId).toMatch(UUID_PATTERN);
            expect(event.context.croct!.clientId).not.toBe('not-a-uuid');
        });

        it('should reflect the issued client ID on the request being handled', async () => {
            const event = createMockEvent();

            await handleRequest(event);

            // Requests issued while rendering forward the cookies of this request
            expect(event.node.req.headers.cookie)
                .toContain(`ct.client_id=${event.context.croct!.clientId}`);
        });

        it('should keep cookies named after object properties on the request', async () => {
            const event = createMockEvent();

            event.node.req.headers.cookie = 'toString=value; constructor=value';

            await handleRequest(event);

            expect(event.node.req.headers.cookie).toContain('toString=value');
            expect(event.node.req.headers.cookie).toContain('constructor=value');
        });

        it('should replace an invalid client ID on the request being handled', async () => {
            const event = createMockEvent();

            event.node.req.headers.cookie = 'ct.client_id=not-a-uuid; foo=bar';

            await handleRequest(event);

            expect(event.node.req.headers.cookie).not.toContain('not-a-uuid');
            expect(event.node.req.headers.cookie).toContain('foo=bar');
            expect(event.node.req.headers.cookie)
                .toContain(`ct.client_id=${event.context.croct!.clientId}`);
        });

        it('should let the SDK read the client ID cookie', async () => {
            const event = createMockEvent();

            await handleRequest(event);

            const cookie = getSetCookies(event).find(entry => entry.startsWith('ct.client_id='));

            expect(cookie).not.toContain('HttpOnly');
        });

        it('should set the client ID cookie in the response', async () => {
            const event = createMockEvent();

            await handleRequest(event);

            const cookies = getSetCookies(event);

            expect(cookies.some(cookie => cookie.startsWith('ct.client_id='))).toBe(true);
        });
    });

    describe('user token', () => {
        it('should issue a new token when cookie is missing', async () => {
            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croct!.userToken).toBeTruthy();
        });

        it('should reflect the issued token on the request being handled', async () => {
            const event = createMockEvent();

            await handleRequest(event);

            expect(event.node.req.headers.cookie)
                .toContain(`ct.user_token=${event.context.croct!.userToken}`);
        });

        it('should issue a new token when cookie is invalid', async () => {
            const event = createMockEvent();

            event.node.req.headers.cookie = 'ct.user_token=not-a-jwt';

            await handleRequest(event);

            expect(event.context.croct!.userToken).toBeTruthy();
        });

        it('should reuse a valid unsigned token', async () => {
            config.croct.apiKey = '';

            const validToken = Token.issue(appId).withDuration(3600);
            const event = createMockEvent();

            event.node.req.headers.cookie = `ct.user_token=${validToken.toString()}`;

            await handleRequest(event);

            const contextToken = Token.parse(event.context.croct!.userToken);

            expect(contextToken.getApplicationId()).toBe(appId);
        });

        it('should replace a token from a different app', async () => {
            const foreignToken = Token.issue('00000000-0000-0000-0000-000000000000').withDuration(3600);
            const event = createMockEvent();

            event.node.req.headers.cookie = `ct.user_token=${foreignToken.toString()}`;

            await handleRequest(event);

            const contextToken = Token.parse(event.context.croct!.userToken);

            expect(contextToken.getApplicationId()).toBe(appId);
        });

        it('should replace a token from a different app preserving the resolved user ID', async () => {
            resolvers.userIdResolver = () => 'user-42';

            const foreignAppId = '11111111-1111-1111-1111-111111111111';
            const foreignToken = Token.issue(foreignAppId, 'user-42').withDuration(3600);
            const event = createMockEvent();

            event.node.req.headers.cookie = `ct.user_token=${foreignToken.toString()}`;

            await handleRequest(event);

            const contextToken = Token.parse(event.context.croct!.userToken);

            expect(contextToken.getApplicationId()).toBe(appId);
            expect(contextToken.isSubject('user-42')).toBe(true);
        });

        it('should replace an unsigned token when authentication is required', async () => {
            config.croct.apiKey = `${appId}:${privateKeyA}`;
            config.croct.disableUserTokenAuthentication = false;

            const unsignedToken = Token.issue(appId).withDuration(3600);
            const event = createMockEvent();

            event.node.req.headers.cookie = `ct.user_token=${unsignedToken.toString()}`;

            await handleRequest(event);

            const contextToken = Token.parse(event.context.croct!.userToken);

            expect(contextToken.isSigned()).toBe(true);
        });

        it('should re-sign a token when the API key changes', async () => {
            const oldKeyId = '00000000-0000-0000-0000-000000000001';
            const newKeyId = '00000000-0000-0000-0000-000000000002';

            const oldKey = ApiKey.parse(`${oldKeyId}:${privateKeyA}`);

            const signedToken = await Token.issue(appId)
                .withDuration(3600)
                .withTokenId(crypto.randomUUID())
                .signedWith(oldKey);

            config.croct.apiKey = `${newKeyId}:${privateKeyB}`;
            config.croct.disableUserTokenAuthentication = false;

            const event = createMockEvent();

            event.node.req.headers.cookie = `ct.user_token=${signedToken.toString()}`;

            await handleRequest(event);

            const contextToken = Token.parse(event.context.croct!.userToken);

            expect(contextToken.isSigned()).toBe(true);
            expect(contextToken.getSubject()).toBe(signedToken.getSubject());
        });

        it('should issue the token for the app ID from the credentials resolver', async () => {
            resolvers.credentialsResolver = () => ({appId: tenantAppId, apiKey: tenantApiKey});

            const event = createMockEvent();

            await handleRequest(event);

            const contextToken = Token.parse(event.context.croct!.userToken);

            expect(contextToken.getApplicationId()).toBe(tenantAppId);
        });
    });

    describe('userIdResolver', () => {
        it('should issue an identified token when resolver returns a user ID', async () => {
            resolvers.userIdResolver = () => 'user-123';

            const event = createMockEvent();

            await handleRequest(event);

            const token = Token.parse(event.context.croct!.userToken);

            expect(token.isSubject('user-123')).toBe(true);
        });

        it('should issue an anonymous token when resolver returns null', async () => {
            resolvers.userIdResolver = () => null;

            const event = createMockEvent();

            await handleRequest(event);

            const token = Token.parse(event.context.croct!.userToken);

            expect(token.isAnonymous()).toBe(true);
        });

        it('should reissue a token when user ID changes', async () => {
            const existingToken = Token.issue(appId, 'old-user').withDuration(3600);

            resolvers.userIdResolver = () => 'new-user';

            const event = createMockEvent();

            event.node.req.headers.cookie = `ct.user_token=${existingToken.toString()}`;

            await handleRequest(event);

            const token = Token.parse(event.context.croct!.userToken);

            expect(token.isSubject('new-user')).toBe(true);
        });

        it('should reissue a token when identified user becomes anonymous', async () => {
            const existingToken = Token.issue(appId, 'user-123').withDuration(3600);

            resolvers.userIdResolver = () => null;

            const event = createMockEvent();

            event.node.req.headers.cookie = `ct.user_token=${existingToken.toString()}`;

            await handleRequest(event);

            const token = Token.parse(event.context.croct!.userToken);

            expect(token.isAnonymous()).toBe(true);
        });

        it('should reissue a token when anonymous user becomes identified', async () => {
            const existingToken = Token.issue(appId).withDuration(3600);

            resolvers.userIdResolver = () => 'user-123';

            const event = createMockEvent();

            event.node.req.headers.cookie = `ct.user_token=${existingToken.toString()}`;

            await handleRequest(event);

            const token = Token.parse(event.context.croct!.userToken);

            expect(token.isSubject('user-123')).toBe(true);
        });

        it('should keep the token when the user ID matches', async () => {
            config.croct.apiKey = '';

            const existingToken = Token.issue(appId, 'user-123').withDuration(3600);

            resolvers.userIdResolver = () => 'user-123';

            const event = createMockEvent();

            event.node.req.headers.cookie = `ct.user_token=${existingToken.toString()}`;

            await handleRequest(event);

            const token = Token.parse(event.context.croct!.userToken);

            expect(token.toString()).toBe(existingToken.toString());
        });

        it('should support async resolvers', async () => {
            resolvers.userIdResolver = () => Promise.resolve('async-user');

            const event = createMockEvent();

            await handleRequest(event);

            const token = Token.parse(event.context.croct!.userToken);

            expect(token.isSubject('async-user')).toBe(true);
        });

        it('should pass the H3 event to the resolver', async () => {
            const resolver = vi.fn().mockReturnValue(null);

            resolvers.userIdResolver = resolver;

            const event = createMockEvent('http://localhost:3000/test');

            await handleRequest(event);

            expect(resolver).toHaveBeenCalledWith(event);
        });
    });

    describe('localeResolver', () => {
        it('should use the locale from the resolver', async () => {
            resolvers.localeResolver = () => 'pt-br';

            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croct!.preferredLocale).toBe('pt-br');
        });

        it('should fall back to config default when resolver returns null', async () => {
            config.public.croct.defaultPreferredLocale = 'fr';

            resolvers.localeResolver = () => null;

            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croct!.preferredLocale).toBe('fr');
        });

        it('should fall back to config default when resolver returns empty string', async () => {
            config.public.croct.defaultPreferredLocale = 'fr';

            resolvers.localeResolver = () => '';

            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croct!.preferredLocale).toBe('fr');
        });

        it('should not set locale when resolver returns null and no config default', async () => {
            config.public.croct.defaultPreferredLocale = '';

            resolvers.localeResolver = () => null;

            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croct!.preferredLocale).toBeUndefined();
        });

        it('should support async resolvers', async () => {
            resolvers.localeResolver = () => Promise.resolve('async-locale');

            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croct!.preferredLocale).toBe('async-locale');
        });

        it('should pass the H3 event to the resolver', async () => {
            const resolver = vi.fn().mockReturnValue('en');

            resolvers.localeResolver = resolver;

            const event = createMockEvent('http://localhost:3000/test');

            await handleRequest(event);

            expect(resolver).toHaveBeenCalledWith(event);
        });
    });

    describe('request context', () => {
        it('should set the request URI', async () => {
            const event = createMockEvent('http://localhost:3000/page');

            await handleRequest(event);

            expect(event.context.croct!.uri).toBe('http://localhost:3000/page');
        });

        it('should resolve the client IP from x-forwarded-for', async () => {
            const event = createMockEvent('http://localhost:3000/', {
                'x-forwarded-for': '192.168.1.1, 10.0.0.1',
            });

            await handleRequest(event);

            expect(event.context.croct!.clientIp).toBe('192.168.1.1');
        });

        it('should resolve the client IP from x-real-ip', async () => {
            const event = createMockEvent('http://localhost:3000/', {
                'x-real-ip': '10.0.0.5',
            });

            await handleRequest(event);

            expect(event.context.croct!.clientIp).toBe('10.0.0.5');
        });

        it('should resolve the client IP from the connection when no header has it', async () => {
            const event = createMockEvent('http://localhost:3000/');

            Object.defineProperty(event.node.req.socket, 'remoteAddress', {value: '198.51.100.4'});

            await handleRequest(event);

            expect(event.context.croct!.clientIp).toBe('198.51.100.4');
        });

        it('should prefer the forwarded client IP over the connection', async () => {
            const event = createMockEvent('http://localhost:3000/', {
                'x-forwarded-for': '192.168.1.1',
            });

            Object.defineProperty(event.node.req.socket, 'remoteAddress', {value: '198.51.100.4'});

            await handleRequest(event);

            expect(event.context.croct!.clientIp).toBe('192.168.1.1');
        });

        it('should capture the user-agent', async () => {
            const event = createMockEvent('http://localhost:3000/', {
                'user-agent': 'TestBot/1.0',
            });

            await handleRequest(event);

            expect(event.context.croct!.clientAgent).toBe('TestBot/1.0');
        });

        it('should capture the referrer', async () => {
            const event = createMockEvent('http://localhost:3000/', {
                referer: 'https://google.com/',
            });

            await handleRequest(event);

            expect(event.context.croct!.referrer).toBe('https://google.com/');
        });

        it('should set the preferred locale from config', async () => {
            config.public.croct.defaultPreferredLocale = 'pt-BR';

            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croct!.preferredLocale).toBe('pt-BR');
        });

        it('should not set the preferred locale when empty', async () => {
            config.public.croct.defaultPreferredLocale = '';

            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croct!.preferredLocale).toBeUndefined();
        });

        it('should store the credentials returned by the credentials resolver', async () => {
            resolvers.credentialsResolver = () => ({appId: tenantAppId, apiKey: tenantApiKey});

            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croctCredentials!.appId).toBe(tenantAppId);
            expect(event.context.croctCredentials!.apiKey).toBe(tenantApiKey);
        });

        it('should fall back to the configured credentials when the resolver returns null', async () => {
            resolvers.credentialsResolver = () => null;

            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croctCredentials!.appId).toBe(appId);
            expect(event.context.croctCredentials!.apiKey).toBe(config.croct.apiKey);
        });

        it('should fall back to the configured app ID when the resolver omits it', async () => {
            resolvers.credentialsResolver = () => ({apiKey: tenantApiKey});

            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croctCredentials!.appId).toBe(appId);
            expect(event.context.croctCredentials!.apiKey).toBe(tenantApiKey);
        });

        it('should fall back to the configured API key when the resolver omits it', async () => {
            resolvers.credentialsResolver = () => ({appId: tenantAppId});

            const event = createMockEvent();

            await handleRequest(event);

            expect(event.context.croctCredentials!.appId).toBe(tenantAppId);
            expect(event.context.croctCredentials!.apiKey).toBe(config.croct.apiKey);
        });
    });

    describe('preview token', () => {
        it('should set preview token from a valid query parameter', async () => {
            const previewToken = createValidPreviewToken();
            const event = createMockEvent(`http://localhost:3000/?croct-preview=${previewToken}`);

            await handleRequest(event);

            expect(event.context.croct!.previewToken).toBe(previewToken);
        });

        it('should not set preview token for an expired token', async () => {
            const expiredToken = Token.issue(appId)
                .withDuration(-3600)
                .toString();

            const event = createMockEvent(`http://localhost:3000/?croct-preview=${expiredToken}`);

            await handleRequest(event);

            expect(event.context.croct!.previewToken).toBeUndefined();
        });

        it('should not set preview token for an invalid token', async () => {
            const event = createMockEvent('http://localhost:3000/?croct-preview=garbage');

            await handleRequest(event);

            expect(event.context.croct!.previewToken).toBeUndefined();
        });

        it('should not set preview token when exiting preview', async () => {
            const event = createMockEvent('http://localhost:3000/?croct-preview=exit');

            await handleRequest(event);

            expect(event.context.croct!.previewToken).toBeUndefined();
        });

        it('should strip the preview query parameter from the URI', async () => {
            const event = createMockEvent('http://localhost:3000/page?croct-preview=token&foo=bar');

            await handleRequest(event);

            expect(event.context.croct!.uri).toBe('http://localhost:3000/page?foo=bar');
        });

        it('should set the preview cookie for a valid token', async () => {
            const previewToken = createValidPreviewToken();
            const event = createMockEvent(`http://localhost:3000/?croct-preview=${previewToken}`);

            await handleRequest(event);

            const cookies = getSetCookies(event);

            const previewCookie = cookies.find(
                cookie => cookie.startsWith('ct.preview_token='),
            );

            expect(previewCookie).toContain(previewToken);
        });

        it('should delete the preview cookie on exit', async () => {
            const event = createMockEvent('http://localhost:3000/?croct-preview=exit');

            await handleRequest(event);

            const cookies = getSetCookies(event);

            const previewCookie = cookies.find(
                cookie => cookie.startsWith('ct.preview_token='),
            );

            expect(previewCookie).toContain('Max-Age=0');
        });
    });
});
