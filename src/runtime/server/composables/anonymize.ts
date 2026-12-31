import {useEvent} from '#imports';
import {issueToken} from '../utils/security';
import {setUserTokenCookie} from '../utils/cookie';

export async function anonymize(): Promise<void> {
    const event = useEvent();

    const token = await issueToken(null, undefined, event);

    setUserTokenCookie(event, token);

    // The rest of the request, such as an event tracked next, uses the new token
    if (event.context.croct !== undefined) {
        event.context.croct.userToken = token.toString();
    }
}
