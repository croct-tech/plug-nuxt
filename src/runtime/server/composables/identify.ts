import {useEvent} from '#imports';
import {issueToken} from '../utils/security';
import {setUserTokenCookie} from '../utils/cookie';

export async function identify(userId: string): Promise<void> {
    const event = useEvent();

    const token = await issueToken(userId, undefined, event);

    setUserTokenCookie(event, token);

    // The rest of the request, such as an event tracked next, uses the new token
    if (event.context.croct !== undefined) {
        event.context.croct.userToken = token.toString();
    }
}
