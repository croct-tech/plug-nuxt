export default defineEventHandler(async event => {
    const {goalId, url} = await readBody<{goalId: string, url?: string}>(event);

    await track('goalCompleted', {goalId: goalId}, url !== undefined ? {url: url} : {});

    return {ok: true};
});
