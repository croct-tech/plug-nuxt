import {describe, it, expect, afterEach, vi} from 'vitest';
import {mockNuxtImport} from '@nuxt/test-utils/runtime';
import {createEvent} from 'h3';
import {IncomingMessage, ServerResponse} from 'http';
import {Socket} from 'net';
import {Token} from '@croct/sdk/token';
import type {CroctRequestContext} from '../../../../src/types';
import {identify} from '../../../../src/runtime/server/composables/identify';

const state = vi.hoisted(
    () => ({
        event: undefined as ReturnType<typeof createEvent> | undefined,
    }),
);

mockNuxtImport('useEvent', () => () => state.event);

describe('identify', () => {
    const appId = '00000000-0000-0000-0000-000000000000';

    afterEach(() => {
        state.event = undefined;
    });

    function setEvent(requestContext?: CroctRequestContext): ReturnType<typeof createEvent> {
        const request = new IncomingMessage(new Socket());
        const event = createEvent(request, new ServerResponse(request));

        event.context.croctCredentials = {
            appId: appId,
            apiKey: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa:'
                + 'ES256;MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQge1bnNunjop'
                + '/VA7LxIk91sUQpnTb0wNOF/pOPQpPozXihRANCAARl+g1Uuu5PyWNwMnmAKQ/9tyDhvaY1l9ONgr'
                + '/rWQYMCHDTPqXbZQbPkWaPvmvlMyQdVK9olB8U70q9r02uHngq',
        };

        if (requestContext !== undefined) {
            event.context.croct = requestContext;
        }

        state.event = event;

        return event;
    }

    function getTokenCookie(event: ReturnType<typeof createEvent>): Token {
        const header = event.node
            .res
            .getHeader('set-cookie');
        const cookies = Array.isArray(header) ? header.map(String) : [String(header)];
        const cookie = cookies.find(entry => entry.startsWith('ct.user_token='));

        return Token.parse(cookie!.slice('ct.user_token='.length).split(';')[0]);
    }

    function createContext(subject: string | null): CroctRequestContext {
        return {
            clientId: '7e9d59a9-e4b3-45d4-b1c7-48287f1e5e8a',
            userToken: Token.issue(appId, subject)
                .withDuration(3600)
                .toString(),
            uri: 'https://example.com/',
        };
    }

    it('should set a cookie with a token for the user', async () => {
        const event = setEvent(createContext(null));

        await identify('user-123');

        const token = getTokenCookie(event);

        expect(token.getSubject()).toBe('user-123');
        expect(token.getApplicationId()).toBe(appId);
    });

    it('should use the new token for the rest of the request', async () => {
        const event = setEvent(createContext(null));

        await identify('user-123');

        expect(event.context.croct!.userToken).toBe(getTokenCookie(event).toString());
        expect(Token.parse(event.context.croct!.userToken).getSubject()).toBe('user-123');
    });

    it('should forward the new token to requests issued while rendering', async () => {
        const event = setEvent(createContext(null));

        event.node.req.headers.cookie = 'theme=dark; ct.user_token=previous; ct.client_id=abc';

        await identify('user-123');

        const token = getTokenCookie(event).toString();

        expect(event.node.req.headers.cookie).toBe(`theme=dark; ct.client_id=abc; ct.user_token=${token}`);
    });

    it('should set the cookie when the request has no context', async () => {
        const event = setEvent();

        await identify('user-123');

        expect(getTokenCookie(event).getSubject()).toBe('user-123');
        expect(event.context.croct).toBeUndefined();
    });
});
