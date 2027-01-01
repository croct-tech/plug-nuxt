import {useEvent} from '#imports';
import {issueToken} from '../utils/security';
import {applyUserToken} from '../utils/cookie';

export async function anonymize(): Promise<void> {
    const event = useEvent();

    const token = await issueToken(null, undefined, event);

    applyUserToken(event, token);
}
