<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import {
  childStates,
  parentNoticesFor,
  parentNotRiding,
  tripCutoff,
  type ChildState,
  type RosterEntry,
  type Trip
} from '../domain';

const props = defineProps<{
  trip: Trip;
  stopNames?: Record<string, string>;
  now?: () => string;
}>();

const emit = defineEmits<{ change: [trip: Trip] }>();

const trip = shallowRef<Trip>(props.trip);
watch(
  () => props.trip,
  (next) => {
    trip.value = next;
  }
);

const message = ref('');
const messageKind = ref<'error' | 'info'>('info');

const clock = () => (props.now ? props.now() : new Date().toISOString());
const states = computed(() => childStates(trip.value));
const cutoff = computed(() => tripCutoff(trip.value));

function hhmm(instant: string): string {
  // Instants are shown in Malaysia time.
  return new Date(instant).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kuala_Lumpur'
  });
}

const cutoffText = computed(() => {
  const c = cutoff.value;
  if (!c)
    return 'No scheduled departure: a "not riding" notice changes the list until the trip ends.';
  return `Departs ${hhmm(c.departureAt)} · parents' cut-off ${hhmm(c.cutoffAt)} (${c.cutoffMinutes} min before departure).`;
});

const STATUS_LABEL: Record<Trip['status'], string> = {
  planned: 'Not started',
  running: 'On the way',
  ended: 'Ended'
};

const STATE_LABEL: Record<ChildState, string> = {
  expected: 'Expected',
  boarded: 'Boarded the van',
  dropped_off: 'Dropped off',
  absent: 'Absent',
  not_riding: 'Not riding (told by parent)'
};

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
    message.value = r.error.message;
    messageKind.value = 'error';
    return;
  }
  messageKind.value = 'info';
  const name = entry?.name ?? 'This child';
  if (outcome === 'applied') {
    message.value = `${name}: noted. The driver will see "Not riding".`;
  } else if (outcome === 'late_notice') {
    message.value = `${name}: the cut-off has passed, so this was sent to the driver as a notice. Please tell the driver directly too.`;
  } else {
    message.value = `${name} is already marked as not riding.`;
  }
  if (r.value.trip !== trip.value) {
    trip.value = r.value.trip;
    emit('change', r.value.trip);
  }
}
</script>

<template>
  <section class="parent" aria-labelledby="parent-title">
    <header>
      <h1 id="parent-title">Parent · {{ trip.routeName }}</h1>
      <p class="muted">
        {{ trip.date }} ·
        <span class="pill" :data-status="trip.status" data-testid="parent-trip-status">{{
          STATUS_LABEL[trip.status]
        }}</span>
      </p>
      <p class="muted" data-testid="cutoff-info">{{ cutoffText }}</p>
    </header>

    <p
      v-if="message"
      class="message"
      :class="{ 'message--error': messageKind === 'error' }"
      :role="messageKind === 'error' ? 'alert' : 'status'"
      data-testid="parent-message"
    >
      {{ message }}
    </p>

    <ul class="children" aria-label="Children on this trip">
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
            STATE_LABEL[states.get(c.childId) ?? 'expected']
          }}</span>
          <span v-if="latestNotice(c.childId)" class="late" data-testid="late-notice">
            Late notice sent to the driver at {{ hhmm(latestNotice(c.childId)!.at) }}
          </span>
        </div>
        <button
          v-if="trip.status !== 'ended'"
          type="button"
          class="btn"
          :aria-label="`Not riding today: ${c.name}`"
          @click="onNotRiding(c.childId)"
        >
          Not riding today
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
