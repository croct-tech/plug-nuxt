export default defineEventHandler(async event => {
    const {goalId} = await readBody<{goalId: string}>(event);

    await anonymize();
    await track('goalCompleted', {goalId: goalId});

    return {ok: true};
});
