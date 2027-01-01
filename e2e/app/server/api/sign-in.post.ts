export default defineEventHandler(async event => {
    const {userId, goalId} = await readBody<{userId: string, goalId: string}>(event);

    setCookie(event, 'app.session_user', userId, {path: '/'});

    await identify(userId);
    await track('goalCompleted', {goalId: goalId});

    return {ok: true};
});
