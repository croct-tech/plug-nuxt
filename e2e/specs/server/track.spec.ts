import {test, expect} from '@playwright/test';
import type {Page} from '@playwright/test';
import {Token} from '@croct/sdk/token';
import {APP_PORT, DEFAULT_CREDENTIALS, MOCK_SERVER_URL} from '../../constants';

type TrackedRequest = {
    path: string,
    apiKey: string | null,
    clientId: string | null,
    token: string | null,
    clientIp: string | null,
    context: {tabId: string, url: string},
    payload: {type: string, goalId?: string},
};

type Identity = {
    clientId: string,
    userToken: string,
};

const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

test.describe('server track', () => {
    async function getIdentity(page: Page): Promise<Identity> {
        const cookies = await page.context().cookies();

        return {
            clientId: cookies.find(cookie => cookie.name === 'ct.client_id')!.value,
            userToken: cookies.find(cookie => cookie.name === 'ct.user_token')!.value,
        };
    }

    async function getTrackedRequests(page: Page, clientId: string): Promise<TrackedRequest[]> {
        const response = await page.request.get(`${MOCK_SERVER_URL}/tracked-events?clientId=${clientId}`);
        const requests: TrackedRequest[] = await response.json();

        // The browser tracks events of its own, as test mode is off
        return requests.filter(request => request.path === '/external/web/track');
    }

    test('should track the event for the client, user, and address of the request', async ({page}) => {
        await page.goto('/');

        const {clientId, userToken} = await getIdentity(page);

        const response = await page.request.post('/api/track', {
            data: {goalId: 'api-route'},
            headers: {'x-forwarded-for': '203.0.113.7'},
        });

        expect(response.ok()).toBe(true);

        const requests = await getTrackedRequests(page, clientId);

        expect(requests).toHaveLength(1);

        const [request] = requests;

        expect(request.path).toBe('/external/web/track');
        expect(request.apiKey).toBe(DEFAULT_CREDENTIALS.apiKey.split(':')[0]);
        expect(request.token).toBe(userToken);
        expect(request.clientIp).toBe('203.0.113.7');
        expect(request.payload).toEqual({type: 'goalCompleted', goalId: 'api-route'});
        expect(request.context.tabId).toMatch(UUID_PATTERN);
        expect(request.context.url).toBe(`http://localhost:${APP_PORT}/api/track`);
    });

    test('should track the event on the given page, sanitizing its URL', async ({page}) => {
        await page.goto('/');

        const {clientId} = await getIdentity(page);

        await page.request.post('/api/track', {
            data: {
                goalId: 'given-page',
                url: `http://localhost:${APP_PORT}/products?token=secret&ref=ad`,
            },
        });

        const [request] = await getTrackedRequests(page, clientId);

        expect(request.context.url).toBe(`http://localhost:${APP_PORT}/products?ref=ad`);
    });

    test('should track the event as the user identified in the same request', async ({page}) => {
        await page.goto('/');

        const {clientId} = await getIdentity(page);

        await page.request.post('/api/sign-in', {
            data: {userId: 'user-123', goalId: 'signed-in'},
        });

        const [request] = await getTrackedRequests(page, clientId);
        const {userToken} = await getIdentity(page);

        expect(Token.parse(request.token!).getSubject()).toBe('user-123');

        // The browser keeps the same identity from now on
        expect(request.token).toBe(userToken);
    });

    test('should track the event as an anonymous visitor after anonymizing in the same request', async ({page}) => {
        await page.goto('/');

        const {clientId} = await getIdentity(page);

        await page.request.post('/api/sign-in', {
            data: {userId: 'user-123', goalId: 'signed-in'},
        });

        await page.request.post('/api/sign-out', {
            data: {goalId: 'signed-out'},
        });

        const requests = await getTrackedRequests(page, clientId);
        const signedOut = requests.find(request => request.payload.goalId === 'signed-out')!;

        expect(Token.parse(signedOut.token!).isAnonymous()).toBe(true);
        expect(signedOut.token).toBe((await getIdentity(page)).userToken);
    });

    test('should track the event after the response is sent', async ({page}) => {
        await page.goto('/');

        const {clientId, userToken} = await getIdentity(page);

        const response = await page.request.post('/api/track-later', {
            data: {goalId: 'after-response'},
        });

        expect(response.ok()).toBe(true);

        await expect.poll(async () => (await getTrackedRequests(page, clientId)).length).toBe(1);

        const [request] = await getTrackedRequests(page, clientId);

        expect(request.token).toBe(userToken);
        expect(request.payload).toEqual({type: 'goalCompleted', goalId: 'after-response'});
    });

    test('should track the event as the visitor while rendering a first visit', async ({page}) => {
        // No cookies yet, so the middleware issues the identity while rendering
        await page.goto('/server/track');

        await expect(page.getByTestId('tracked')).toHaveText('tracked');

        const {clientId, userToken} = await getIdentity(page);
        const requests = await getTrackedRequests(page, clientId);

        expect(requests).toHaveLength(1);
        expect(requests[0].token).toBe(userToken);
        expect(requests[0].context.url).toBe(`http://localhost:${APP_PORT}/server/track`);
    });

    test('should track the event as the visitor while rendering a later visit', async ({page}) => {
        await page.goto('/');

        const {clientId, userToken} = await getIdentity(page);

        await page.goto('/server/track');

        await expect(page.getByTestId('tracked')).toHaveText('tracked');

        const requests = await getTrackedRequests(page, clientId);

        expect(requests).toHaveLength(1);
        expect(requests[0].token).toBe(userToken);
    });
});
