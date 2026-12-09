<script setup lang="ts">
import { computed, ref } from 'vue';
import { currentDelay, DELAY_CHOICES, DELAY_REASONS, type DelayReason, type Trip } from '../domain';
import { hhmm, t, type MessageKey } from '../i18n';

/**
 * Driver: send "running about N min late" to the parents of this trip, or "back on schedule".
 * Shown while the trip is planned or running. The parent decides nothing here; it is information.
 */
const props = defineProps<{ trip: Trip }>();
const emit = defineEmits<{ send: [minutes: number, reason: DelayReason] }>();

const minutes = ref<number>(DELAY_CHOICES[2] ?? 15);
const reason = ref<DelayReason>('traffic');
const current = computed(() => currentDelay(props.trip));

function reasonText(r: DelayReason): string {
  return t(`delay.reason.${r}` as MessageKey);
}

function onSubmit() {
  emit('send', minutes.value, reason.value);
}
function onClear() {
  emit('send', 0, 'other');
}
</script>

<template>
  <section class="delay" aria-labelledby="delay-title" data-testid="delay-panel">
    <p v-if="current" class="delay__current" data-testid="delay-current">
      {{
        t('driver.delay_current', {
          n: current.minutes,
          reason: reasonText(current.reason),
          time: hhmm(current.at)
        })
      }}
    </p>
    <details class="delay__details" data-testid="delay-details">
      <summary id="delay-title">{{ t('driver.delay_title') }}</summary>
      <form class="delay__form" data-testid="delay-form" @submit.prevent="onSubmit">
        <label class="delay__field">
          <span>{{ t('driver.delay_minutes') }}</span>
          <select v-model.number="minutes" data-testid="delay-minutes">
            <option v-for="m in DELAY_CHOICES" :key="m" :value="m">
              {{ t('driver.delay_minutes_option', { n: m }) }}
            </option>
          </select>
        </label>
        <label class="delay__field">
          <span>{{ t('driver.delay_reason') }}</span>
          <select v-model="reason" data-testid="delay-reason">
            <option v-for="r in DELAY_REASONS" :key="r" :value="r">{{ reasonText(r) }}</option>
          </select>
        </label>
        <button type="submit" class="delay__btn" data-testid="delay-send">
          {{ t('driver.delay_send') }}
        </button>
      </form>
    </details>
    <button
      v-if="current"
      type="button"
      class="delay__btn delay__btn--quiet"
      data-testid="delay-clear"
      @click="onClear"
    >
      {{ t('driver.delay_clear') }}
    </button>
  </section>
</template>

<style scoped>
.delay {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.delay__current {
  margin: 0;
  background: #fff7ed;
  border: 1px solid #fdba74;
  border-left: 6px solid #c2410c;
  border-radius: 0.5rem;
  padding: 0.6rem 0.75rem;
  color: #7c2d12;
  overflow-wrap: anywhere;
}
.delay__details summary {
  /* Keeps the disclosure triangle (display: list-item); about 46 px tall to tap. */
  padding: 0.7rem 0;
  line-height: 1.5;
  cursor: pointer;
  font-weight: 600;
  color: #9a3412;
}
.delay__details summary:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 2px;
}
.delay__form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.5rem 0.75rem;
}
.delay__field {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  flex: 1 1 9rem;
  min-width: 0;
  font-weight: 600;
  font-size: 0.9rem;
}
.delay__field select {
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
.delay__btn {
  min-height: 44px;
  padding: 0.5rem 0.9rem;
  border-radius: 0.5rem;
  border: 1px solid #c2410c;
  background: #c2410c;
  color: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.delay__btn--quiet {
  align-self: flex-start;
  background: #fff;
  color: #9a3412;
}
.delay__field select:focus-visible,
.delay__btn:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 2px;
}
</style>
