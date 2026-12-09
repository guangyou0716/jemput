<script setup lang="ts">
import { ref, watch } from 'vue';
import type { Route } from '../domain';
import { t } from '../i18n';

/** Route and date pickers for the next trip. The date is stored as YYYY-MM-DD (Malaysia time). */
const props = defineProps<{
  routes: readonly Route[];
  /** Route chosen at first (falls back to the first route when it is not in `routes`). */
  routeId: string;
  /** Date chosen at first, YYYY-MM-DD. */
  date: string;
}>();

const emit = defineEmits<{ plan: [routeId: string, date: string] }>();

function pickRoute(id: string): string {
  return props.routes.some((r) => r.id === id) ? id : (props.routes[0]?.id ?? '');
}

const route = ref(pickRoute(props.routeId));
const date = ref(props.date);

watch(
  () => [props.routeId, props.date] as const,
  ([id, d]) => {
    route.value = pickRoute(id);
    date.value = d;
  }
);
watch(
  () => props.routes,
  () => {
    route.value = pickRoute(route.value);
  }
);

function onSubmit() {
  emit('plan', route.value, date.value);
}
</script>

<template>
  <p v-if="routes.length === 0" class="next__empty" data-testid="next-no-routes">
    {{ t('driver.next_no_routes') }}
  </p>
  <form v-else class="next__form" data-testid="next-trip-form" @submit.prevent="onSubmit">
    <label class="next__field">
      <span>{{ t('driver.next_route') }}</span>
      <select v-model="route" data-testid="next-route">
        <option v-for="r in routes" :key="r.id" :value="r.id">{{ r.name }}</option>
      </select>
    </label>
    <label class="next__field">
      <span>{{ t('driver.next_date') }}</span>
      <input v-model="date" type="date" data-testid="next-date" />
    </label>
    <button type="submit" class="next__btn" data-testid="next-plan">
      {{ t('driver.next_plan') }}
    </button>
  </form>
</template>

<style scoped>
.next__form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.5rem 0.75rem;
}
.next__field {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  flex: 1 1 10rem;
  min-width: 0;
  font-weight: 600;
  font-size: 0.9rem;
}
.next__field select,
.next__field input {
  min-height: 44px;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 0.4rem 0.5rem;
  border-radius: 0.5rem;
  border: 1px solid #6b7280;
  background: #fff;
  font: inherit;
  font-weight: 400;
}
.next__btn {
  min-height: 44px;
  padding: 0.5rem 0.9rem;
  border-radius: 0.5rem;
  border: 1px solid #0f766e;
  background: #0f766e;
  color: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.next__field select:focus-visible,
.next__field input:focus-visible,
.next__btn:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 2px;
}
.next__empty {
  margin: 0;
}
</style>
