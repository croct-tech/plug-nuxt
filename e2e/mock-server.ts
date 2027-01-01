import {createServer, type IncomingMessage, type ServerResponse} from 'http';
import {
    MOCK_SERVER_PORT,
    TENANT_NAME,
    TENANT_CREDENTIALS,
    CONTEXT_ECHO_QUERY,
    CONTEXT_ECHO_SLOT,
    IDENTITY_ECHO_QUERY,
    IDENTITY_ECHO_SLOT,
} from './constants';

const PORT = MOCK_SERVER_PORT;

const SLOT_CONTENT: Record<string, object> = {
    'home-hero': {
        content: {
            _component: 'hero@1',
            headline: 'Mock Headline',
            tagline: 'Mock tagline',
        },
        metadata: {
            version: '1.0',
            contentSource: 'mock',
        },
    },
};

const LOCALIZED_SLOT_CONTENT: Record<string, Record<string, object>> = {
    'home-hero': {
        'pt-br': {
            content: {
                _component: 'hero@1',
                headline: 'Título Simulado',
                tagline: 'Tagline simulada',
            },
            metadata: {
                version: '1.0',
                contentSource: 'mock',
            },
        },
    },
};

const MOCK_CLIENT_ID = '11111111111111111111111111111111';

const EVALUATION_RESULTS: Record<string, unknown> = {
    now: '2026-01-01T00:00:00.000000',
};

// Credentials served as if they lived in an external secrets service, keyed by
// tenant. Used by the credentials resolver in the playground app.
const CREDENTIALS_BY_TENANT: Record<string, object> = {
    [TENANT_NAME]: TENANT_CREDENTIALS,
};

type Headers = Record<string, string | string[] | undefined>;

// Events received by the tracking API, so the specs can assert what the server
// tracked. The specs read them by client ID, as each test runs as a new visitor.
type TrackedRequest = {
    path: string,
    apiKey: string | null,
    clientId: string | null,
    token: string | null,
    clientIp: string | null,
    context: unknown,
    payload: unknown,
};

const trackedRequests: TrackedRequest[] = [];

type Route = (body: Record<string, unknown>, url: URL, headers: Headers) => {status: number, data: unknown};

function identityOf(headers: Headers): {token: string | null, clientId: string | null, preview: boolean} {
    return {
        token: (headers['x-token'] as string | undefined) ?? null,
        clientId: (headers['x-client-id'] as string | undefined) ?? null,
        preview: headers['x-preview-token'] !== undefined,
    };
}

const routes: Record<string, Route> = {
    track: (body, url, headers) => {
        trackedRequests.push({
            path: url.pathname,
            apiKey: (headers['x-api-key'] as string | undefined) ?? null,
            clientId: (headers['x-client-id'] as string | undefined) ?? null,
            token: (headers['x-token'] as string | undefined) ?? null,
            clientIp: (headers['x-client-ip'] as string | undefined) ?? null,
            context: body.context ?? null,
            payload: body.payload ?? null,
        });

        return {status: 200, data: {}};
    },
    'tracked-events': (_, url) => ({
        status: 200,
        data: trackedRequests.filter(request => request.clientId === url.searchParams.get('clientId')),
    }),
    cid: () => ({status: 200, data: MOCK_CLIENT_ID}),
    credentials: (_, url) => {
        const tenant = url.searchParams.get('tenant') ?? '';
        const credentials = CREDENTIALS_BY_TENANT[tenant];

        if (credentials !== undefined) {
            return {status: 200, data: credentials};
        }

        return {status: 404, data: {error: `Unknown tenant "${tenant}".`}};
    },
    evaluate: (body, _, headers) => {
        const query = String(body.query ?? '');

        // Echoes the identity of the caller, to compare both sides of the SDK
        if (query === IDENTITY_ECHO_QUERY) {
            return {status: 200, data: identityOf(headers)};
        }

        // Echoes the received context so the specs can assert which page
        // the evaluation was based on.
        if (query === CONTEXT_ECHO_QUERY) {
            return {status: 200, data: body.context ?? null};
        }

        const result = EVALUATION_RESULTS[query];

        if (result !== undefined) {
            return {status: 200, data: result};
        }

        return {
            status: 400,
            data: {
                title: 'Invalid query',
                type: 'https://croct.help/api/evaluation#invalid-query',
                detail: `Syntax error in query: "${query}"`,
                status: 400,
            },
        };
    },
    content: (body, url, headers) => {
        const slotId = String(body.slotId ?? url.searchParams.get('slotId') ?? '');
        const baseSlotId = slotId.split('@')[0];

        // Echoes the identity of the caller, to compare both sides of the SDK
        if (baseSlotId === IDENTITY_ECHO_SLOT) {
            return {
                status: 200,
                data: {
                    content: {
                        _component: null,
                        ...identityOf(headers),
                        preview: body.previewToken !== undefined,
                    },
                },
            };
        }

        // Echoes the received context so the specs can assert which page
        // the fetch was based on.
        if (baseSlotId === CONTEXT_ECHO_SLOT) {
            return {
                status: 200,
                data: {
                    content: {
                        _component: null,
                        ...(body.context as {page?: object} | undefined)?.page,
                    },
                },
            };
        }

        const locale = typeof body.preferredLocale === 'string' ? body.preferredLocale : undefined;
        const content = (locale !== undefined ? LOCALIZED_SLOT_CONTENT[baseSlotId]?.[locale] : undefined)
            ?? SLOT_CONTENT[baseSlotId];

        if (content !== undefined) {
            return {status: 200, data: content};
        }

        return {
            status: 404,
            data: {
                title: 'Resource not found',
                type: 'https://croct.help/api/admin#resource-not-found',
                detail: `No slot found with ID "${slotId}".`,
                status: 404,
            },
        };
    },
};

function handleRequest(request: IncomingMessage, response: ServerResponse): void {
    const url = new URL(request.url ?? '/', `http://${request.headers.host}`);
    const body: Buffer[] = [];

    request.on('data', (chunk: Buffer) => body.push(chunk));

    request.on('end', () => {
        const {origin} = request.headers;

        response.setHeader('Content-Type', 'application/json');
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', request.headers['access-control-request-headers'] ?? '*');

        if (origin === undefined) {
            response.setHeader('Access-Control-Allow-Origin', '*');
        } else {
            // The SDK sends credentials, which forbids a wildcard origin
            response.setHeader('Access-Control-Allow-Origin', origin);
            response.setHeader('Access-Control-Allow-Credentials', 'true');
        }

        if (request.method === 'OPTIONS') {
            response.writeHead(204);
            response.end();

            return;
        }

        const rawBody = Buffer.concat(body).toString();
        const requestBody = rawBody !== '' ? JSON.parse(rawBody) : {};

        const route = resolveRoute(url.pathname);

        if (route === null) {
            response.writeHead(404);
            response.end(JSON.stringify({error: 'Not found'}));

            return;
        }

        const {status, data} = route(requestBody, url, request.headers);

        response.writeHead(status);
        response.end(JSON.stringify(data));
    });
}

function resolveRoute(pathname: string): Route | null {
    for (const [name, handler] of Object.entries(routes)) {
        if (pathname.endsWith(`/${name}`) || pathname.endsWith(`/web/${name}`)) {
            return handler;
        }
    }

    return null;
}

const server = createServer(handleRequest);

server.listen(PORT, () => {
    process.stdout.write(`Mock Croct API running on http://localhost:${PORT}\n`);
});

export default server;
