<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import {
  childStates,
  childTimeline,
  expectedDeparture,
  latestDelay,
  parentNoticesFor,
  parentNotRiding,
  tripCutoff,
  type ChildState,
  type RosterEntry,
  type Trip
} from '../domain';
import { errorText, formatDate, hhmm, t, type MessageKey } from '../i18n';

const props = defineProps<{
  trip: Trip;
  stopNames?: Record<string, string>;
  now?: () => string;
  /** Today in Malaysia time (YYYY-MM-DD), to label today's trip. */
  today?: string;
}>();

const emit = defineEmits<{ change: [trip: Trip] }>();

const trip = shallowRef<Trip>(props.trip);
watch(
  () => props.trip,
  (next) => {
    trip.value = next;
  }
);

/** Kept as a function so it follows a language switch. */
const message = shallowRef<(() => string) | null>(null);
const messageText = computed(() => message.value?.() ?? '');
const messageKind = ref<'error' | 'info'>('info');

const clock = () => (props.now ? props.now() : new Date().toISOString());
const states = computed(() => childStates(trip.value));
const cutoff = computed(() => tripCutoff(trip.value));
/** Each child's timeline (trip start, roll-call times, trip end), derived from the event log. */
const timelines = computed(
  () => new Map(trip.value.roster.map((r) => [r.childId, childTimeline(trip.value, r.childId)]))
);

const cutoffText = computed(() => {
  const c = cutoff.value;
  if (!c) return t('parent.no_departure');
  return t('parent.cutoff', {
    departure: hhmm(c.departureAt),
    cutoff: hhmm(c.cutoffAt),
    minutes: c.cutoffMinutes
  });
});

/** The driver's latest delay message (a delay in force, or "back on schedule"), while planned or running. */
const delay = computed(() =>
  trip.value.status === 'planned' || trip.value.status === 'running'
    ? latestDelay(trip.value)
    : null
);
/** The driver cancelled the trip: the van is not coming. */
const cancelText = computed(() =>
  trip.value.status === 'cancelled' && trip.value.cancelledAt && trip.value.cancelReason
    ? t('parent.cancelled', {
        time: hhmm(trip.value.cancelledAt),
        reason: t(`cancel.reason.${trip.value.cancelReason}` as MessageKey)
      })
    : ''
);
const delayText = computed(() => {
  const d = delay.value;
  if (!d) return '';
  if (d.minutes === 0) return t('parent.delay_cleared', { time: hhmm(d.at) });
  return t('parent.delay', {
    n: d.minutes,
    reason: t(`delay.reason.${d.reason}` as MessageKey),
    time: hhmm(d.at)
  });
});
const expectedText = computed(() => {
  const at = expectedDeparture(trip.value);
  const c = cutoff.value;
  if (!at || !c) return '';
  return t('parent.delay_expected', { expected: hhmm(at), scheduled: hhmm(c.departureAt) });
});

function stateLabel(s: ChildState): string {
  // Nobody is waiting for a cancelled trip: an unmarked child is not "expected".
  if (s === 'expected' && trip.value.status === 'cancelled') return t('state.no_trip');
  return t(`parent.state.${s}` as MessageKey);
}

function stopName(e: RosterEntry): string {
  return props.stopNames?.[e.stopId] ?? e.stopId;
}

function latestNotice(childId: string) {
  return parentNoticesFor(trip.value, childId).at(-1);
}

function onNotRiding(childId: string) {
  const entry = trip.value.roster.find((r) => r.childId === childId);
  const r = parentNotRiding(trip.value, childId, clock());
  const outcome = r.ok ? r.value.outcome : null;
  if (!r.ok) {
    const error = r.error;
    message.value = () => errorText(error);
    messageKind.value = 'error';
    return;
  }
  messageKind.value = 'info';
  const childName = entry?.name;
  const key: MessageKey =
    outcome === 'applied'
      ? 'parent.applied'
      : outcome === 'late_notice'
        ? 'parent.late'
        : 'parent.already';
  message.value = () => t(key, { name: childName ?? t('parent.this_child') });
  if (r.value.trip !== trip.value) {
    trip.value = r.value.trip;
    emit('change', r.value.trip);
  }
}
</script>

<template>
  <section class="parent" aria-labelledby="parent-title">
    <header>
      <h1 id="parent-title">{{ t('parent.title', { route: trip.routeName }) }}</h1>
      <p class="muted">
        <time :datetime="trip.date" data-testid="parent-trip-date">{{
          formatDate(trip.date)
        }}</time>{{ ' '
        }}<span v-if="today !== undefined && trip.date === today" data-testid="parent-trip-today">{{
          t('date.today')
        }}</span>
        ·
        <span class="pill" :data-status="trip.status" data-testid="parent-trip-status">{{
          t(`parent.status.${trip.status}`)
        }}</span>
      </p>
      <p class="muted" data-testid="cutoff-info">{{ cutoffText }}</p>
    </header>

    <p v-if="cancelText" class="cancelled" role="status" data-testid="parent-cancelled">
      {{ cancelText }}
    </p>

    <div
      v-if="delay"
      class="delay"
      :class="{ 'delay--clear': delay.minutes === 0 }"
      role="status"
      data-testid="parent-delay"
    >
      <p>{{ delayText }}</p>
      <p v-if="expectedText" data-testid="parent-delay-expected">{{ expectedText }}</p>
    </div>

    <p
      v-if="messageText"
      class="message"
      :class="{ 'message--error': messageKind === 'error' }"
      :role="messageKind === 'error' ? 'alert' : 'status'"
      data-testid="parent-message"
    >
      {{ messageText }}
    </p>

    <ul class="children" :aria-label="t('parent.children')">
      <li
        v-for="c in trip.roster"
        :key="c.childId"
        class="child"
        :data-testid="`parent-child-${c.childId}`"
      >
        <div class="child__info">
          <span class="child__name">{{ c.name }}</span>
          <span class="muted">{{ stopName(c) }}</span>
          <span class="child__state" data-testid="parent-child-state">{{
            stateLabel(states.get(c.childId) ?? 'expected')
          }}</span>
          <span v-if="latestNotice(c.childId)" class="late" data-testid="late-notice">
            {{ t('parent.late_sent', { time: hhmm(latestNotice(c.childId)!.at) }) }}
          </span>
        </div>
        <ol
          v-if="timelines.get(c.childId)?.length"
          class="timeline"
          :aria-label="t('parent.timeline', { name: c.name })"
          data-testid="parent-timeline"
        >
          <li v-for="(e, i) in timelines.get(c.childId)" :key="i" :data-kind="e.kind">
            <time :datetime="e.at">{{ hhmm(e.at) }}</time>{{ ' ' }}
            <span>{{ t(`parent.event.${e.kind}`) }}</span>
          </li>
        </ol>
        <button
          v-if="trip.status === 'planned' || trip.status === 'running'"
          type="button"
          class="btn"
          :aria-label="t('parent.not_riding_label', { name: c.name })"
          @click="onNotRiding(c.childId)"
        >
          {{ t('parent.not_riding') }}
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.parent {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
h1 {
  margin: 0;
  font-size: 1.5rem;
}
.muted {
  margin: 0.25rem 0 0;
  color: #4b5563;
}
.pill {
  display: inline-block;
  padding: 0.1rem 0.6rem;
  border-radius: 999px;
  background: #e5e7eb;
  font-weight: 600;
}
.pill[data-status='running'] {
  background: #ccfbf1;
  color: #115e59;
}
.pill[data-status='cancelled'] {
  background: #fee2e2;
  color: #991b1b;
}
.cancelled {
  margin: 0;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-left: 6px solid #b91c1c;
  border-radius: 0.5rem;
  padding: 0.6rem 0.75rem;
  color: #7f1d1d;
  overflow-wrap: anywhere;
}
.pill[data-status='ended'] {
  background: #dbeafe;
  color: #1e40af;
}
.children {
  list-style: none;
  margin: 0;
  padding: 0;
}
.child {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 0.5rem;
  padding: 0.6rem 0.75rem;
  margin-bottom: 0.5rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.child__info {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.child__name {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.timeline {
  order: 3;
  flex: 1 0 100%;
  list-style: none;
  margin: 0;
  padding: 0.4rem 0 0 0.6rem;
  border-left: 3px solid #d1d5db;
  font-size: 0.9rem;
  color: #374151;
}
.timeline li {
  display: flex;
  gap: 0.5rem;
  min-width: 0;
}
.timeline time {
  flex: none;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
.timeline span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.timeline li[data-kind='boarded'] time {
  color: #0f766e;
}
.timeline li[data-kind='dropped_off'] time {
  color: #1d4ed8;
}
.late {
  color: #92400e;
  font-size: 0.9rem;
}
.btn {
  min-height: 44px;
  min-width: 44px;
  padding: 0.5rem 0.9rem;
  border-radius: 0.5rem;
  border: 1px solid #6b7280;
  background: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.btn:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 2px;
}
.delay {
  padding: 0.6rem 0.75rem;
  border-radius: 0.5rem;
  background: #fff7ed;
  border: 1px solid #fdba74;
  border-left: 6px solid #c2410c;
  color: #7c2d12;
  overflow-wrap: anywhere;
}
.delay p {
  margin: 0;
}
.delay p + p {
  margin-top: 0.25rem;
  font-weight: 600;
}
.delay--clear {
  background: #ecfdf5;
  border-color: #6ee7b7;
  border-left-color: #047857;
  color: #065f46;
}
.message {
  margin: 0;
  padding: 0.6rem 0.75rem;
  border-radius: 0.5rem;
  background: #ecfdf5;
  color: #065f46;
}
.message--error {
  background: #fef2f2;
  color: #991b1b;
}
</style>
