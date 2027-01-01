import {useEvent} from '#imports';
import {issueToken} from '../utils/security';
import {applyUserToken} from '../utils/cookie';

export async function identify(userId: string): Promise<void> {
    const event = useEvent();

    const token = await issueToken(userId, undefined, event);

    applyUserToken(event, token);
}
