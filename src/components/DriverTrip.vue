<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import {
  board,
  childStates,
  parentNoticesFor,
  childrenOnBoard,
  dropOff,
  endTrip,
  markAbsent,
  startTrip,
  summarize,
  undoLast,
  type ChildState,
  type Result,
  type RosterEntry,
  type Trip
} from '../domain';
const props = defineProps<{
  initialTrip: Trip;
  stopNames?: Record<string, string>;
  now?: () => string;
  /** Trip restored by "Reset demo trip" (defaults to the trip the screen started with). */
  resetTrip?: Trip;
}>();

const emit = defineEmits<{ change: [trip: Trip] }>();

function stopName(stopId: string): string {
  return props.stopNames?.[stopId] ?? stopId;
}

const trip = shallowRef<Trip>(props.initialTrip);
const message = ref('');
const messageKind = ref<'error' | 'info'>('info');
/** Screen-reader announcement for a refused "End trip" (the visible text is in the panel). */
const announced = ref('');

const clock = () => (props.now ? props.now() : new Date().toISOString());

const states = computed(() => childStates(trip.value));
const summary = computed(() => summarize(trip.value));
const onBoardList = computed(() => childrenOnBoard(trip.value));
/** Children with a late parent "not riding" notice, with the time of the latest notice. */
const lateNotices = computed(() =>
  trip.value.roster
    .map((r) => {
      const notices = parentNoticesFor(trip.value, r.childId);
      const latest = notices[notices.length - 1];
      return latest ? { childId: r.childId, name: r.name, at: latest.at } : null;
    })
    .filter((x): x is { childId: string; name: string; at: string } => x !== null)
);

function hhmm(instant: string): string {
  return new Date(instant).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kuala_Lumpur'
  });
}

const unmarked = computed(() =>
  trip.value.roster.filter((r) => states.value.get(r.childId) === 'expected')
);

const groups = computed(() => {
  const out: { stopId: string; stop: string; children: RosterEntry[] }[] = [];
  for (const entry of trip.value.roster) {
    let g = out.find((x) => x.stopId === entry.stopId);
    if (!g) {
      g = { stopId: entry.stopId, stop: stopName(entry.stopId), children: [] };
      out.push(g);
    }
    g.children.push(entry);
  }
  return out;
});

const STATE_LABEL: Record<ChildState, string> = {
  expected: 'Expected',
  boarded: 'On board',
  dropped_off: 'Dropped off',
  absent: 'Absent',
  not_riding: 'Not riding (parent)'
};

function stateOf(childId: string): ChildState {
  return states.value.get(childId) ?? 'expected';
}

function apply(r: Result<Trip>, success = '') {
  if (r.ok) {
    trip.value = r.value;
    emit('change', r.value);
    message.value = success;
    messageKind.value = 'info';
    announced.value = '';
  } else if (r.error.code === 'children_on_board') {
    // The red "Still on board" panel already lists them; announce the refusal without repeating it.
    message.value = '';
    announced.value = r.error.message;
  } else {
    message.value = r.error.message;
    messageKind.value = 'error';
    announced.value = '';
  }
}

function onStart() {
  apply(startTrip(trip.value, clock()), 'Trip started.');
}
function markBoarded(id: string) {
  apply(board(trip.value, id, clock()));
}
function onDropOff(id: string) {
  apply(dropOff(trip.value, id, clock()));
}
function onAbsent(id: string) {
  apply(markAbsent(trip.value, id, clock()));
}
function onUndo(id: string) {
  apply(undoLast(trip.value, id, clock()));
}
function onEnd() {
  apply(endTrip(trip.value, clock()));
}
function onReset() {
  const fresh = props.resetTrip ?? props.initialTrip;
  trip.value = fresh;
  emit('change', fresh);
  message.value = '';
  announced.value = '';
}
</script>

<template>
  <section class="trip" aria-labelledby="trip-title">
    <header class="trip__head">
      <h1 id="trip-title">
        {{ trip.routeName }}
      </h1>
      <p class="trip__meta">
        {{ trip.date }} ·
        <span class="pill" :data-status="trip.status" data-testid="trip-status">{{
          trip.status === 'planned'
            ? 'Not started'
            : trip.status === 'running'
              ? 'Running'
              : 'Ended'
        }}</span>
      </p>
    </header>

    <dl class="counts" aria-label="Roll-call summary">
      <div>
        <dt>On board</dt>
        <dd data-testid="count-boarded">
          {{ summary.boarded }}
        </dd>
      </div>
      <div>
        <dt>Dropped<br />off</dt>
        <dd data-testid="count-dropped">
          {{ summary.droppedOff }}
        </dd>
      </div>
      <div>
        <dt>Absent</dt>
        <dd data-testid="count-absent">
          {{ summary.absent }}
        </dd>
      </div>
      <div>
        <dt>Not riding</dt>
        <dd data-testid="count-not-riding">
          {{ summary.notRiding }}
        </dd>
      </div>
    </dl>

    <div v-if="trip.status === 'planned'" class="start">
      <button type="button" class="btn btn--primary btn--big" data-testid="start" @click="onStart">
        Start trip
      </button>
    </div>

    <div v-if="lateNotices.length" class="late-notices" data-testid="late-notices">
      <strong>Parent notice after the cut-off:</strong>
      <ul>
        <li v-for="n in lateNotices" :key="n.childId">
          {{ n.name }}: parent says not riding today (sent {{ hhmm(n.at) }}). The list was not
          changed; check at the stop.
        </li>
      </ul>
    </div>

    <ol class="stops">
      <li v-for="g in groups" :key="g.stopId" class="stop">
        <h2 class="stop__name">
          {{ g.stop }}
        </h2>
        <ul class="children">
          <li
            v-for="c in g.children"
            :key="c.childId"
            class="child"
            :data-state="stateOf(c.childId)"
          >
            <div class="child__info">
              <span class="child__name">{{ c.name }}</span>
              <span class="child__state" :data-state="stateOf(c.childId)">{{
                STATE_LABEL[stateOf(c.childId)]
              }}</span>
            </div>
            <div v-if="trip.status === 'running'" class="child__actions">
              <button
                v-if="['expected', 'absent', 'not_riding'].includes(stateOf(c.childId))"
                type="button"
                class="btn btn--primary"
                :aria-label="`Boarded: ${c.name}`"
                @click="markBoarded(c.childId)"
              >
                Boarded
              </button>
              <button
                v-if="stateOf(c.childId) === 'expected'"
                type="button"
                class="btn"
                :aria-label="`Absent: ${c.name}`"
                @click="onAbsent(c.childId)"
              >
                Absent
              </button>
              <button
                v-if="stateOf(c.childId) === 'boarded'"
                type="button"
                class="btn btn--primary"
                :aria-label="`Dropped off: ${c.name}`"
                @click="onDropOff(c.childId)"
              >
                Dropped off
              </button>
              <button
                v-if="stateOf(c.childId) !== 'expected'"
                type="button"
                class="btn btn--quiet"
                :aria-label="`Undo last change: ${c.name}`"
                @click="onUndo(c.childId)"
              >
                Undo
              </button>
            </div>
          </li>
        </ul>
      </li>
    </ol>

    <p
      v-if="message"
      class="message"
      :class="{ 'message--error': messageKind === 'error' }"
      :role="messageKind === 'error' ? 'alert' : 'status'"
      data-testid="message"
    >
      {{ message }}
    </p>

    <p class="visually-hidden" role="alert" data-testid="sr-announce">{{ announced }}</p>

    <footer v-if="trip.status === 'running'" class="end" aria-labelledby="end-title">
      <h2 id="end-title" class="visually-hidden">End of trip</h2>
      <div v-if="onBoardList.length" class="end__blocked" data-testid="on-board-warning">
        <strong>Cannot end the trip yet.</strong> Still on board:
        <ul>
          <li v-for="c in onBoardList" :key="c.childId">
            {{ c.name }}
          </li>
        </ul>
      </div>
      <p v-else-if="unmarked.length" class="end__note" data-testid="unmarked-note">
        Not marked yet: {{ unmarked.map((c) => c.name).join(', ') }}. Ending is allowed because
        nobody is recorded on board.
      </p>
      <button
        type="button"
        class="btn btn--end btn--big"
        :class="{ 'btn--blocked': onBoardList.length > 0 }"
        data-testid="end"
        aria-describedby="end-help"
        @click="onEnd"
      >
        End trip
      </button>
      <p id="end-help" class="visually-hidden">
        A trip can only end when no child is still marked on board.
      </p>
    </footer>

    <footer v-else-if="trip.status === 'ended'" class="end end--done" data-testid="ended">
      <p><strong>Trip ended.</strong> No child is recorded as still on board.</p>
      <button type="button" class="btn" data-testid="reset" @click="onReset">
        Reset demo trip
      </button>
    </footer>
  </section>
</template>

<style scoped>
.trip {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.trip__head h1 {
  margin: 0;
  font-size: 1.5rem;
}
.trip__meta {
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
.counts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.5rem;
  margin: 0;
}
.counts div {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 0.5rem;
  padding: 0.5rem;
  text-align: center;
}
.counts dt {
  font-size: 0.75rem;
  color: #4b5563;
}
.counts dd {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 700;
}
.stops,
.children,
.end__blocked ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
.stop__name {
  font-size: 0.95rem;
  color: #374151;
  margin: 0.75rem 0 0.25rem;
}
.child {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-left: 6px solid #9ca3af;
  border-radius: 0.5rem;
  padding: 0.6rem 0.75rem;
  margin-bottom: 0.5rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.child[data-state='boarded'] {
  border-left-color: #0f766e;
}
.child[data-state='dropped_off'] {
  border-left-color: #2563eb;
}
.child[data-state='absent'],
.child[data-state='not_riding'] {
  border-left-color: #d97706;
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
.child__state {
  font-size: 0.85rem;
  color: #4b5563;
}
.child__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}
.btn {
  min-height: 44px;
  min-width: 44px;
  padding: 0.5rem 0.9rem;
  border-radius: 0.5rem;
  border: 1px solid #9ca3af;
  background: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.btn:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 2px;
}
.btn--primary {
  background: #0f766e;
  border-color: #0f766e;
  color: #fff;
}
.btn--quiet {
  border-color: transparent;
  color: #374151;
  text-decoration: underline;
}
.btn--big {
  width: 100%;
  font-size: 1.1rem;
  padding: 0.8rem 1rem;
}
.btn--end {
  background: #1d4ed8;
  border-color: #1d4ed8;
  color: #fff;
}
.btn--end.btn--blocked {
  background: #e5e7eb;
  border-color: #d1d5db;
  color: #4b5563;
  cursor: pointer;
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
.end__blocked {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #991b1b;
  border-radius: 0.5rem;
  padding: 0.6rem 0.75rem;
  margin-bottom: 0.5rem;
}
.late-notices {
  background: #fffbeb;
  border: 1px solid #fcd34d;
  border-left: 6px solid #d97706;
  border-radius: 0.5rem;
  padding: 0.6rem 0.75rem;
  color: #78350f;
}
.late-notices ul {
  margin: 0.25rem 0 0;
  padding-left: 1.2rem;
}
.end__note {
  background: #fffbeb;
  border: 1px solid #fde68a;
  border-radius: 0.5rem;
  padding: 0.6rem 0.75rem;
  margin: 0 0 0.5rem;
}
.end--done {
  background: #eff6ff;
  border-radius: 0.5rem;
  padding: 0.75rem;
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
