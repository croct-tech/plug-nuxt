export default defineEventHandler(async event => {
    const {userId, goalId} = await readBody<{userId: string, goalId: string}>(event);

    await identify(userId);
    await track('goalCompleted', {goalId: goalId});

    return {ok: true};
});
