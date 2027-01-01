<script setup lang="ts">
// Tracks through an API route while the page renders, passing the URL of the
// page, as the route's own URL is not the page.
const {data} = await useFetch('/api/track', {
    method: 'POST',
    body: {goalId: 'page-render', url: useRequestURL().href},
});
</script>

<template>
    <p data-testid="tracked">{{ data?.ok === true ? 'tracked' : 'pending' }}</p>
</template>
