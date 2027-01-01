export default defineEventHandler(async event => {
    const {goalId} = await readBody<{goalId: string}>(event);

    // Tracked after the response is sent, without delaying it
    event.waitUntil(track('goalCompleted', {goalId: goalId}));

    return {ok: true};
});
