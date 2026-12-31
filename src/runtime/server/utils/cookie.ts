import type {H3Event} from 'h3';
import {setCookie} from 'h3';
import type {Token} from '@croct/sdk/token';
import {useRuntimeConfig} from '#imports';

function getProductionDefaults(): {secure?: boolean, sameSite?: 'none'} {
    if (process.env.NODE_ENV !== 'production') {
        return {};
    }

    return {secure: true, sameSite: 'none'};
}

export function setUserTokenCookie(event: H3Event, token: Token): void {
    const config = useRuntimeConfig().public.croct.cookie.userToken;

    setCookie(event, config.name, token.toString(), {
        maxAge: config.duration,
        path: '/',
        ...(config.domain !== '' ? {domain: config.domain} : {}),
        ...getProductionDefaults(),
        // The SDK reads the token in the browser
        httpOnly: false,
    });
}

/**
 * Replaces cookies of the request being handled.
 *
 * Requests issued while rendering forward the cookies of the request being rendered, which
 * still carry the values the browser sent. Reflecting the new values keeps them in sync.
 */
export function updateRequestCookies(event: H3Event, values: Record<string, string>): void {
    const names = new Set(Object.keys(values));
    const header = event.node.req.headers.cookie ?? '';

    const cookies = header.split(';')
        .map(entry => entry.trim())
        .filter(entry => entry !== '' && !names.has(entry.split('=')[0]));

    for (const [name, value] of Object.entries(values)) {
        cookies.push(`${name}=${value}`);
    }

    event.node.req.headers.cookie = cookies.join('; ');
}

/**
 * Switches the request being handled to a new user token.
 *
 * The browser gets the token as a cookie, while the rest of the request, including events
 * tracked next and requests issued while rendering, uses it right away.
 */
export function applyUserToken(event: H3Event, token: Token): void {
    setUserTokenCookie(event, token);

    updateRequestCookies(event, {
        [useRuntimeConfig().public.croct.cookie.userToken.name]: token.toString(),
    });

    if (event.context.croct !== undefined) {
        event.context.croct.userToken = token.toString();
    }
}

export {getProductionDefaults};
