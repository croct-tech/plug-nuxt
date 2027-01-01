export const PREVIEW_QUERY_PARAM = 'croct-preview';

/**
 * Removes the preview token from a URL, so it never leaves the request.
 */
export function stripPreviewParam(url: string | URL): string {
    const cleaned = new URL(url.toString());

    cleaned.searchParams.delete(PREVIEW_QUERY_PARAM);

    return cleaned.toString();
}
