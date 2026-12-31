export default defineEventHandler(async event => {
    const {goalId} = await readBody<{goalId: string}>(event);

    deleteCookie(event, 'app.session_user', {path: '/'});

    await anonymize();
    await track('goalCompleted', {goalId: goalId});

    return {ok: true};
});
