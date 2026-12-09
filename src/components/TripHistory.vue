<script setup lang="ts">
import { computed } from 'vue';
import {
  childStates,
  childTimeline,
  HISTORY_LIMIT,
  summarize,
  type ChildState,
  type Trip
} from '../domain';
import { formatDate, hhmm, t, type MessageKey } from '../i18n';

/** Past (ended) trips kept on the device, newest first. Read only: nothing here changes them. */
const props = defineProps<{
  history: readonly Trip[];
  stopNames?: Record<string, string>;
}>();

function stopName(stopId: string): string {
  return props.stopNames?.[stopId] ?? stopId;
}

function stateLabel(s: ChildState): string {
  return s === 'expected' ? t('history.unmarked') : t(`parent.state.${s}` as MessageKey);
}

/** Everything shown per past trip, derived once from its append-only log. */
const items = computed(() =>
  props.history.map((trip) => {
    const states = childStates(trip);
    const summary = summarize(trip);
    return {
      // Unique: the history never holds the same recorded trip twice.
      key: `${trip.id}|${trip.startedAt ?? ''}|${trip.endedAt ?? ''}`,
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
      <li v-for="item in items" :key="item.key" data-testid="history-item">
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
                >{{ stateLabel(c.state) }}</span
              >
              <span v-if="c.events.length" class="history__events">
                <span v-for="(e, i) in c.events" :key="i"
                  >{{ i > 0 ? ' · ' : '' }}{{ t(`parent.event.${e.kind}`) }}{{ ' '
                  }}<time :datetime="e.at">{{ hhmm(e.at) }}</time></span
                >
              </span>
            </li>
          </ul>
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
</style>
