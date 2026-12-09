<script setup lang="ts">
import { ref } from 'vue';
import { CANCEL_REASONS, type CancelReason } from '../domain';
import { t, type MessageKey } from '../i18n';

/**
 * Driver: cancel a trip that has not started. Folded away behind a disclosure so it is never one
 * stray tap; the help text says what parents will see and that it cannot be undone.
 */
const emit = defineEmits<{ cancel: [reason: CancelReason] }>();
const reason = ref<CancelReason>('school_holiday');

function reasonText(r: CancelReason): string {
  return t(`cancel.reason.${r}` as MessageKey);
}
</script>

<template>
  <details class="cancel" data-testid="cancel-trip">
    <summary>{{ t('driver.cancel_summary') }}</summary>
    <form class="cancel__form" @submit.prevent="emit('cancel', reason)">
      <p id="cancel-help" class="cancel__help">{{ t('driver.cancel_help') }}</p>
      <label class="cancel__field">
        <span>{{ t('driver.cancel_reason') }}</span>
        <select v-model="reason" data-testid="cancel-reason">
          <option v-for="r in CANCEL_REASONS" :key="r" :value="r">{{ reasonText(r) }}</option>
        </select>
      </label>
      <button
        type="submit"
        class="cancel__btn"
        aria-describedby="cancel-help"
        data-testid="cancel-confirm"
      >
        {{ t('driver.cancel_confirm') }}
      </button>
    </form>
  </details>
</template>

<style scoped>
.cancel summary {
  /* Keeps the disclosure triangle (display: list-item); about 46 px tall to tap. */
  padding: 0.7rem 0;
  line-height: 1.5;
  cursor: pointer;
  font-weight: 600;
  color: #991b1b;
}
.cancel summary:focus-visible,
.cancel__field select:focus-visible,
.cancel__btn:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 2px;
}
.cancel__form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.5rem 0.75rem;
}
.cancel__help {
  flex: 1 1 100%;
  margin: 0;
  color: #4b5563;
  overflow-wrap: anywhere;
}
.cancel__field {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  flex: 1 1 12rem;
  min-width: 0;
  font-weight: 600;
  font-size: 0.9rem;
}
.cancel__field select {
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
.cancel__btn {
  min-height: 44px;
  padding: 0.5rem 0.9rem;
  border-radius: 0.5rem;
  border: 1px solid #b91c1c;
  background: #fff;
  color: #991b1b;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
</style>
