<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { downloadText, tripCsv, tripCsvFileName } from '../app/tripExport';
import {
  childStates,
  childTimeline,
  HISTORY_LIMIT,
  summarize,
  type ChildState,
  type Trip
} from '../domain';
import { formatDate, hhmm, t, type MessageKey } from '../i18n';

/** Past (ended or cancelled) trips kept on the device, newest first. Read only: nothing here changes them. */
const props = defineProps<{
  history: readonly Trip[];
  stopNames?: Record<string, string>;
}>();

function stopName(stopId: string): string {
  return props.stopNames?.[stopId] ?? stopId;
}

function stateLabel(s: ChildState, trip: Trip): string {
  if (s !== 'expected') return t(`parent.state.${s}` as MessageKey);
  return trip.status === 'cancelled' ? t('state.no_trip') : t('history.unmarked');
}

/** Key of the past trip being printed: only that trip is shown on paper (see style.css). */
const printing = ref<string | null>(null);

function onCsv(trip: Trip) {
  downloadText(tripCsvFileName(trip), tripCsv(trip, props.stopNames));
}

/*
 * The print-only class has no effect on screen, so it is removed when printing is over: on
 * `afterprint`, or (browsers where print() does not block and afterprint is unreliable) at the
 * next tap or key press on the page.
 */
function endPrint() {
  printing.value = null;
  document.documentElement.classList.remove('printing-trip');
  window.removeEventListener('afterprint', endPrint);
  window.removeEventListener('pointerdown', endPrint);
  window.removeEventListener('keydown', endPrint);
}

async function onPrint(key: string) {
  endPrint();
  printing.value = key;
  document.documentElement.classList.add('printing-trip');
  window.addEventListener('afterprint', endPrint);
  await nextTick();
  window.print();
  if (printing.value === key) {
    window.addEventListener('pointerdown', endPrint);
    window.addEventListener('keydown', endPrint);
  }
}

onBeforeUnmount(endPrint);

/** Everything shown per past trip, derived once from its append-only log. */
const items = computed(() =>
  props.history.map((trip) => {
    const states = childStates(trip);
    const summary = summarize(trip);
    return {
      // Unique: the history never holds the same recorded trip twice.
      key: `${trip.id}|${trip.startedAt ?? ''}|${trip.endedAt ?? ''}|${trip.cancelledAt ?? ''}`,
      trip,
      summary,
      children: trip.roster.map((r) => ({
        ...r,
        state: states.get(r.childId) ?? ('expected' as ChildState),
        events: childTimeline(trip, r.childId).filter(
          (e) => e.kind !== 'trip_started' && e.kind !== 'trip_ended'
        )
      }))
    };
  })
);
</script>

<template>
  <section class="history" aria-labelledby="history-title" data-testid="history">
    <h2 id="history-title" class="history__title">{{ t('history.title') }}</h2>
    <p class="muted">{{ t('history.note', { limit: HISTORY_LIMIT }) }}</p>
    <p v-if="items.length === 0" class="muted" data-testid="history-empty">
      {{ t('history.empty') }}
    </p>
    <ul v-else class="history__list">
      <li
        v-for="item in items"
        :key="item.key"
        data-testid="history-item"
        :data-print-target="printing === item.key ? 'true' : undefined"
      >
        <p class="print-only history__print-head" data-testid="history-print-head">
          {{ t('app.title') }}
        </p>
        <details>
          <summary>
            <span class="history__head">
              <time :datetime="item.trip.date" data-testid="history-date">{{
                formatDate(item.trip.date)
              }}</time>{{ ' · ' }}<span>{{ item.trip.routeName }}</span>
            </span>
            <span class="muted history__counts" data-testid="history-counts">{{
              t('history.counts', {
                dropped: item.summary.droppedOff,
                absent: item.summary.absent,
                notRiding: item.summary.notRiding
              })
            }}</span>
          </summary>
          <p
            v-if="item.trip.startedAt && item.trip.endedAt"
            class="muted"
            data-testid="history-times"
          >
            {{
              t('history.times', { start: hhmm(item.trip.startedAt), end: hhmm(item.trip.endedAt) })
            }}
          </p>
          <p
            v-if="item.trip.cancelledAt && item.trip.cancelReason"
            class="history__cancelled"
            data-testid="history-cancelled"
          >
            {{
              t('history.cancelled', {
                time: hhmm(item.trip.cancelledAt),
                reason: t(`cancel.reason.${item.trip.cancelReason}` as MessageKey)
              })
            }}
          </p>
          <p v-if="item.trip.delayNotices?.length" class="muted" data-testid="history-delays">
            {{
              t('history.delays', {
                n: item.trip.delayNotices.length,
                time: hhmm(item.trip.delayNotices[item.trip.delayNotices.length - 1]!.at)
              })
            }}
          </p>
          <ul class="history__children" :aria-label="t('history.children')">
            <li v-for="c in item.children" :key="c.childId" data-testid="history-child">
              <span class="history__name">{{ c.name }}</span>
              <span class="muted">{{ stopName(c.stopId) }}</span>
              <span
                class="history__state"
                :data-state="c.state"
                data-testid="history-child-state"
                >{{ stateLabel(c.state, item.trip) }}</span
              >
              <span v-if="c.events.length" class="history__events">
                <span v-for="(e, i) in c.events" :key="i"
                  >{{ i > 0 ? ' · ' : '' }}{{ t(`parent.event.${e.kind}`) }}{{ ' '
                  }}<time :datetime="e.at">{{ hhmm(e.at) }}</time></span
                >
              </span>
            </li>
          </ul>
          <div class="history__actions">
            <button
              type="button"
              class="history__btn"
              data-testid="history-csv"
              :aria-label="
                t('history.csv_label', {
                  date: formatDate(item.trip.date),
                  route: item.trip.routeName
                })
              "
              @click="onCsv(item.trip)"
            >
              {{ t('history.csv') }}
            </button>
            <button
              type="button"
              class="history__btn"
              data-testid="history-print"
              :aria-label="
                t('history.print_label', {
                  date: formatDate(item.trip.date),
                  route: item.trip.routeName
                })
              "
              @click="onPrint(item.key)"
            >
              {{ t('history.print') }}
            </button>
          </div>
        </details>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.history {
  margin-top: 1.5rem;
  padding-top: 1rem;
  border-top: 1px solid #e5e7eb;
}
.history__cancelled {
  margin: 0;
  color: #991b1b;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.history__title {
  margin: 0 0 0.25rem;
  font-size: 1.2rem;
}
.muted {
  color: #4b5563;
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
}
.history__list,
.history__children {
  list-style: none;
  margin: 0.5rem 0 0;
  padding: 0;
}
.history__list > li {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 0.5rem;
  margin-bottom: 0.5rem;
}
summary {
  min-height: 44px;
  padding: 0.5rem 0.75rem;
  cursor: pointer;
}
summary:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 2px;
  border-radius: 0.5rem;
}
.history__head {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.history__counts {
  display: block;
}
details > p,
.history__children {
  padding: 0 0.75rem 0.5rem;
}
.history__children li {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.5rem;
  padding: 0.35rem 0;
  border-top: 1px solid #f3f4f6;
  min-width: 0;
}
.history__name {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.history__state {
  font-weight: 600;
  color: #374151;
}
.history__state[data-state='dropped_off'] {
  color: #1d4ed8;
}
.history__state[data-state='expected'] {
  color: #92400e;
}
.history__events {
  flex: 1 0 100%;
  font-size: 0.9rem;
  color: #374151;
  overflow-wrap: anywhere;
}
.history__events time {
  font-variant-numeric: tabular-nums;
}
.history__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding: 0 0.75rem 0.75rem;
}
.history__btn {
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
.history__btn:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 2px;
}
@media print {
  .history__actions {
    display: none;
  }
}
</style>
