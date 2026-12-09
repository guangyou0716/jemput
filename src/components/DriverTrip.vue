<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import CancelTrip from './CancelTrip.vue';
import DelayPanel from './DelayPanel.vue';
import NextTripForm from './NextTripForm.vue';
import {
  board,
  cancelTrip,
  canReplan,
  childStates,
  parentNoticesFor,
  childrenOnBoard,
  dropOff,
  endTrip,
  markAbsent,
  planNextTrip,
  postDelay,
  startTrip,
  summarize,
  undoLast,
  type CancelReason,
  type ChildState,
  type DelayReason,
  type Result,
  type RosterEntry,
  type Setup,
  type Trip
} from '../domain';
import { errorText, formatDate, hhmm, joinNames, t, type MessageKey } from '../i18n';

const props = defineProps<{
  initialTrip: Trip;
  stopNames?: Record<string, string>;
  now?: () => string;
  /** Routes and children for planning the next trip. */
  setup: Setup;
  /** Today in Malaysia time (YYYY-MM-DD): the default date of the next trip. */
  today: string;
}>();

const emit = defineEmits<{ change: [trip: Trip] }>();

function stopName(stopId: string): string {
  return props.stopNames?.[stopId] ?? stopId;
}

const trip = shallowRef<Trip>(props.initialTrip);
/** Messages are kept as functions so they follow a language switch. */
const message = shallowRef<(() => string) | null>(null);
const messageText = computed(() => message.value?.() ?? '');
const messageKind = ref<'error' | 'info'>('info');
/** Screen-reader announcement for a refused "End trip" (the visible text is in the panel). */
const announced = shallowRef<(() => string) | null>(null);
const announcedText = computed(() => announced.value?.() ?? '');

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

function stateLabel(s: ChildState): string {
  // Nobody is waiting for a cancelled trip: an unmarked child is not "expected".
  if (s === 'expected' && trip.value.status === 'cancelled') return t('state.no_trip');
  return t(`state.${s}` as MessageKey);
}

function stateOf(childId: string): ChildState {
  return states.value.get(childId) ?? 'expected';
}

function apply(r: Result<Trip>, success: MessageKey | null = null) {
  if (r.ok) {
    trip.value = r.value;
    emit('change', r.value);
    message.value = success ? () => t(success) : null;
    messageKind.value = 'info';
    announced.value = null;
  } else if (r.error.code === 'children_on_board') {
    // The red "Still on board" panel already lists them; announce the refusal without repeating it.
    const error = r.error;
    message.value = null;
    announced.value = () => errorText(error);
  } else {
    const error = r.error;
    message.value = () => errorText(error);
    messageKind.value = 'error';
    announced.value = null;
  }
}

function onStart() {
  apply(startTrip(trip.value, clock()), 'driver.started');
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
function onDelay(minutes: number, reason: DelayReason) {
  const r = postDelay(trip.value, minutes, reason, clock());
  apply(r);
  if (r.ok && minutes > 0) {
    message.value = () =>
      t('driver.delay_sent', { n: minutes, reason: t(`delay.reason.${reason}` as MessageKey) });
  } else if (r.ok) {
    message.value = () => t('driver.delay_cleared');
  }
}
function onCancel(reason: CancelReason) {
  apply(cancelTrip(trip.value, reason, clock()), 'driver.cancel_sent');
}
const cancelText = computed(() =>
  trip.value.cancelledAt && trip.value.cancelReason
    ? t('driver.cancelled_detail', {
        time: hhmm(trip.value.cancelledAt),
        reason: t(`cancel.reason.${trip.value.cancelReason}` as MessageKey)
      })
    : ''
);
/** A planned trip with nothing recorded yet can still move to another route or date. */
const replannable = computed(() => canReplan(trip.value));
/** Date offered for the next trip: today after a trip ended or was cancelled, else the planned trip's date. */
const nextDate = computed(() =>
  trip.value.status === 'ended' || trip.value.status === 'cancelled' ? props.today : trip.value.date
);

function onPlanNext(routeId: string, date: string) {
  if (date === '') {
    message.value = () => t('driver.next_pick_date');
    messageKind.value = 'error';
    announced.value = null;
    return;
  }
  const r = planNextTrip(props.setup, routeId, date);
  if (!r.ok) {
    apply(r);
    return;
  }
  const next = r.value;
  apply(r);
  message.value = () => t('driver.next_planned', { route: next.routeName, date: formatDate(date) });
}
</script>

<template>
  <section class="trip" aria-labelledby="trip-title">
    <header class="trip__head">
      <h1 id="trip-title">
        {{ trip.routeName }}
      </h1>
      <p class="trip__meta">
        <time :datetime="trip.date" data-testid="trip-date">{{ formatDate(trip.date) }}</time>{{
          ' '
        }}<span v-if="trip.date === today" data-testid="trip-today">{{ t('date.today') }}</span>
        ·
        <span class="pill" :data-status="trip.status" data-testid="trip-status">{{
          t(`status.${trip.status}`)
        }}</span>
      </p>
    </header>

    <dl class="counts" :aria-label="t('driver.summary')">
      <div>
        <dt>{{ t('driver.count_boarded') }}</dt>
        <dd data-testid="count-boarded">
          {{ summary.boarded }}
        </dd>
      </div>
      <div>
        <dt>{{ t('driver.count_dropped') }}</dt>
        <dd data-testid="count-dropped">
          {{ summary.droppedOff }}
        </dd>
      </div>
      <div>
        <dt>{{ t('driver.count_absent') }}</dt>
        <dd data-testid="count-absent">
          {{ summary.absent }}
        </dd>
      </div>
      <div>
        <dt>{{ t('driver.count_not_riding') }}</dt>
        <dd data-testid="count-not-riding">
          {{ summary.notRiding }}
        </dd>
      </div>
    </dl>

    <div v-if="trip.status === 'planned'" class="start">
      <button type="button" class="btn btn--primary btn--big" data-testid="start" @click="onStart">
        {{ t('driver.start') }}
      </button>
      <details v-if="replannable" class="next" data-testid="next-trip">
        <summary>{{ t('driver.next_change') }}</summary>
        <NextTripForm
          :routes="setup.routes"
          :route-id="trip.routeId"
          :date="nextDate"
          @plan="onPlanNext"
        />
      </details>
      <CancelTrip @cancel="onCancel" />
    </div>

    <DelayPanel
      v-if="trip.status === 'planned' || trip.status === 'running'"
      :trip="trip"
      @send="onDelay"
    />

    <div v-if="lateNotices.length" class="late-notices" data-testid="late-notices">
      <strong>{{ t('driver.late_title') }}</strong>
      <ul>
        <li v-for="n in lateNotices" :key="n.childId">
          {{ t('driver.late_item', { name: n.name, time: hhmm(n.at) }) }}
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
                stateLabel(stateOf(c.childId))
              }}</span>
            </div>
            <div v-if="trip.status === 'running'" class="child__actions">
              <button
                v-if="['expected', 'absent', 'not_riding'].includes(stateOf(c.childId))"
                type="button"
                class="btn btn--primary"
                :aria-label="t('driver.boarded_label', { name: c.name })"
                @click="markBoarded(c.childId)"
              >
                {{ t('driver.boarded') }}
              </button>
              <button
                v-if="stateOf(c.childId) === 'expected'"
                type="button"
                class="btn"
                :aria-label="t('driver.absent_label', { name: c.name })"
                @click="onAbsent(c.childId)"
              >
                {{ t('driver.absent') }}
              </button>
              <button
                v-if="stateOf(c.childId) === 'boarded'"
                type="button"
                class="btn btn--primary"
                :aria-label="t('driver.dropped_label', { name: c.name })"
                @click="onDropOff(c.childId)"
              >
                {{ t('driver.dropped') }}
              </button>
              <button
                v-if="stateOf(c.childId) !== 'expected'"
                type="button"
                class="btn btn--quiet"
                :aria-label="t('driver.undo_label', { name: c.name })"
                @click="onUndo(c.childId)"
              >
                {{ t('driver.undo') }}
              </button>
            </div>
          </li>
        </ul>
      </li>
    </ol>

    <p
      v-if="messageText"
      class="message"
      :class="{ 'message--error': messageKind === 'error' }"
      :role="messageKind === 'error' ? 'alert' : 'status'"
      data-testid="message"
    >
      {{ messageText }}
    </p>

    <p class="visually-hidden" role="alert" data-testid="sr-announce">{{ announcedText }}</p>

    <footer v-if="trip.status === 'running'" class="end" aria-labelledby="end-title">
      <h2 id="end-title" class="visually-hidden">{{ t('driver.end_title') }}</h2>
      <div v-if="onBoardList.length" class="end__blocked" data-testid="on-board-warning">
        <strong>{{ t('driver.cannot_end') }}</strong> {{ t('driver.still_on_board') }}
        <ul>
          <li v-for="c in onBoardList" :key="c.childId">
            {{ c.name }}
          </li>
        </ul>
      </div>
      <p v-else-if="unmarked.length" class="end__note" data-testid="unmarked-note">
        {{ t('driver.unmarked', { names: joinNames(unmarked.map((c) => c.name)) }) }}
      </p>
      <button
        type="button"
        class="btn btn--end btn--big"
        :class="{ 'btn--blocked': onBoardList.length > 0 }"
        data-testid="end"
        aria-describedby="end-help"
        @click="onEnd"
      >
        {{ t('driver.end') }}
      </button>
      <p id="end-help" class="visually-hidden">
        {{ t('driver.end_help') }}
      </p>
    </footer>

    <footer v-else-if="trip.status === 'ended'" class="end end--done" data-testid="ended">
      <p>
        <strong>{{ t('driver.ended') }}</strong> {{ t('driver.ended_detail') }}
      </p>
      <section class="next next--open" aria-labelledby="next-title" data-testid="next-trip">
        <h2 id="next-title" class="next__title">{{ t('driver.next_title') }}</h2>
        <NextTripForm
          :routes="setup.routes"
          :route-id="trip.routeId"
          :date="nextDate"
          @plan="onPlanNext"
        />
      </section>
    </footer>

    <footer
      v-else-if="trip.status === 'cancelled'"
      class="end end--cancelled"
      data-testid="cancelled"
    >
      <p>
        <strong>{{ t('driver.cancelled') }}</strong>{{ ' '
        }}<span data-testid="cancelled-detail">{{ cancelText }}</span>
      </p>
      <section class="next next--open" aria-labelledby="next-title" data-testid="next-trip">
        <h2 id="next-title" class="next__title">{{ t('driver.next_title') }}</h2>
        <NextTripForm
          :routes="setup.routes"
          :route-id="trip.routeId"
          :date="nextDate"
          @plan="onPlanNext"
        />
      </section>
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
.pill[data-status='cancelled'] {
  background: #fee2e2;
  color: #991b1b;
}
.counts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.5rem;
  margin: 0;
}
.counts div {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 0.5rem;
  padding: 0.5rem;
  text-align: center;
}
.counts dt {
  font-size: 0.75rem;
  color: #4b5563;
  overflow-wrap: anywhere;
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
.end--cancelled {
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 0.5rem;
  padding: 0.75rem;
  overflow-wrap: anywhere;
}
.start {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.next summary {
  /* Keeps the disclosure triangle (display: list-item); about 46 px tall to tap. */
  padding: 0.7rem 0;
  line-height: 1.5;
  cursor: pointer;
  font-weight: 600;
  color: #0f766e;
}
.next summary:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 2px;
}
.next--open {
  margin-top: 0.75rem;
}
.next__title {
  font-size: 1rem;
  margin: 0 0 0.5rem;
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
