import type {TrackedEvent, TrackOptions as BaseOptions} from '@croct/plug/api';
import {track as publish} from '@croct/plug/api';
import type {EventType} from '@croct/sdk/eventPublisher';
import {FilteredLogger} from '@croct/sdk/logging/filteredLogger';
import {ConsoleLogger} from '@croct/sdk/logging/consoleLogger';
import {useEvent, useRuntimeConfig} from '#imports';
import {urlSanitizer} from '#croct/client-options';
import {getApiKey} from '../utils/security';
import {stripPreviewParam} from '../utils/url';
import {isTestMode} from '../utils/testMode';

/**
 * The properties of an event, as the tracking API expects them.
 */
export type TrackedEventPayload<T extends EventType = EventType> = TrackedEvent<T>['payload'];

export type TrackOptions = Omit<BaseOptions, 'apiKey' | 'appId'> & {
    /**
     * The URL of the page where the event occurred.
     *
     * Defaults to the URL of the current request, which is not the page in API routes.
     */
    url?: string,
};

/**
 * Tracks an event for the user of the current request.
 *
 * The event belongs to the same client, user, and session as the request: it carries the
 * client ID, the user token, and the IP address of the request. As a server has no tab, each
 * event gets a tab of its own.
 *
 * In test mode, the event is not sent.
 */
export async function track<T extends EventType>(
    type: T,
    payload: TrackedEventPayload<T>,
    options: TrackOptions = {},
): Promise<void> {
    const event = useEvent();
    const context = event.context.croct;

    if (context === undefined) {
        throw new Error(
            'Croct\'s request context is missing. '
            + 'Make sure the @croct/plug-nuxt module is installed in your nuxt.config.ts. '
            + 'For help, see: https://croct.help/sdk/nuxt/missing-module',
        );
    }

    const config = useRuntimeConfig();
    const {baseEndpointUrl, defaultFetchTimeout: timeout, debug} = config.public.croct;

    const {url: pageUrl = context.uri, logger: customLogger, ...rest} = options;
    const logger = customLogger ?? (
        debug === true
            ? new ConsoleLogger()
            : FilteredLogger.include(new ConsoleLogger(), ['warn', 'error'])
    );

    if (isTestMode()) {
        logger.debug('Test mode is enabled, so the event was not sent.');

        return;
    }

    // An explicit URL may come from the request, so it may carry the preview token too
    const url = stripPreviewParam(pageUrl);

    return publish<T>(
        {
            type: type,
            payload: payload,
            clientId: context.clientId,
            timestamp: Date.now(),
            context: {
                tabId: crypto.randomUUID(),
                url: urlSanitizer !== undefined ? urlSanitizer(url).toString() : url,
            },
            userToken: context.userToken,
            clientIp: context.clientIp ?? '127.0.0.1',
            ...(context.clientAgent !== undefined ? {clientAgent: context.clientAgent} : {}),
        },
        {
            apiKey: getApiKey(event),
            ...(typeof baseEndpointUrl === 'string' && baseEndpointUrl !== ''
                ? {baseEndpointUrl: baseEndpointUrl}
                : {}
            ),
            ...(typeof timeout === 'number' && timeout > 0 ? {timeout: timeout} : {}),
            logger: logger,
            ...rest,
        },
    );
}
