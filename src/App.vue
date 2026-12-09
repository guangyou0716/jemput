<script setup lang="ts">
import DriverTrip from './components/DriverTrip.vue';
import OperatorSetup from './components/OperatorSetup.vue';
import ParentTrip from './components/ParentTrip.vue';
import TripHistory from './components/TripHistory.vue';
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { demoSetup, demoTrip } from './demo/demoData';
import { createBrowserStore, createTabSync, Persistence, serialize } from './storage';
import { watchToday } from './app/today';
import {
  archiveTrip,
  canReplan,
  mytDate,
  planNextTrip,
  sameRecordedTrip,
  type Setup,
  type Trip
} from './domain';
import {
  applyDocumentLocale,
  HTML_LANG,
  locale,
  LOCALE_NAME,
  LOCALE_SHORT,
  LOCALES,
  setLocale,
  storageText,
  t
} from './i18n';

type View = 'driver' | 'parent' | 'setup';

const { store, persistent } = createBrowserStore();
const persistence = new Persistence(store, { setup: demoSetup() });

const loaded = ref(false);
const view = ref<View>('driver');
/** Today in Malaysia time (YYYY-MM-DD), read from the device clock when the app opens. */
const today = ref(mytDate(Date.now()));
const setup = shallowRef<Setup>(demoSetup());
const trip = shallowRef<Trip>(demoTrip(today.value));
/** Past (ended) trips, newest first, kept on the device and shown read-only. */
const history = shallowRef<readonly Trip[]>([]);
/** The notice is kept as a function so it is shown in the language chosen later. */
const notice = shallowRef<(() => string) | null>(null);
/** True while the notice only says that another tab's changes were picked up. */
let noticeIsSync = false;
/**
 * Bumped when the data shown is replaced from outside the screens (another tab saved, or the date
 * changed at midnight), so the screens start again from the new data.
 */
const dataRev = ref(0);
const noticeText = computed(() => notice.value?.() ?? '');

applyDocumentLocale();

onMounted(async () => {
  const { result, canOverwrite } = await persistence.load();
  if (result.status === 'loaded') {
    trip.value = result.snapshot.trip;
    setup.value = result.snapshot.setup;
    history.value = result.snapshot.history;
    moveUntouchedTripToToday();
  } else if (result.status === 'recovered') {
    const r = result;
    notice.value = () =>
      t(canOverwrite ? 'app.recovered_kept' : 'app.recovered_not_saved', {
        message: storageText(r.key, r.params)
      });
  } else if (!persistent) {
    notice.value = () => t('app.not_persistent');
  }
  loaded.value = true;
});

/** Another tab saved: show what it saved instead of later overwriting it with older data. */
async function onOtherTabSaved() {
  if (!loaded.value) return; // the first load reads the latest data anyway
  const shown = [setup.value, trip.value, history.value];
  const latest = await persistence.readLatest();
  if (latest.status === 'unusable') {
    notice.value = () => t('app.other_tab_unusable');
    noticeIsSync = false;
    return;
  }
  if (latest.status !== 'loaded') return;
  // Changed here while reading: this tab's own save follows and the other tab will pick it up.
  if (shown[0] !== setup.value || shown[1] !== trip.value || shown[2] !== history.value) return;
  if (serialize(latest.snapshot) === serialize(snapshot())) return; // nothing new
  setup.value = latest.snapshot.setup;
  trip.value = latest.snapshot.trip;
  history.value = latest.snapshot.history;
  moveUntouchedTripToToday();
  dataRev.value += 1;
  if (!notice.value || noticeIsSync) {
    notice.value = () => t('app.synced');
    noticeIsSync = true;
  }
}

const tabSync = createTabSync(() => void onOtherTabSaved());

/** Today follows the clock while the app stays open (e.g. across midnight). */
const todayWatch = watchToday({
  initial: today.value,
  sources: typeof document === 'undefined' ? [] : [document, window],
  onChange: (date) => {
    today.value = date;
    if (!loaded.value) return;
    const before = trip.value;
    moveUntouchedTripToToday();
    if (trip.value !== before) dataRev.value += 1;
  }
});

onUnmounted(() => {
  tabSync.close();
  todayWatch.stop();
});

function onPageHide() {
  // Best effort: start writing the latest data when the page is hidden or closed.
  // Not before the saved data was loaded: the in-memory data is still the demo data then.
  if (loaded.value && dirty) void persistence.save(snapshot());
}

function snapshot() {
  return { setup: setup.value, trip: trip.value, history: history.value };
}

onMounted(() => window.addEventListener('pagehide', onPageHide));
onUnmounted(() => window.removeEventListener('pagehide', onPageHide));

let dirty = false;

async function save() {
  dirty = true;
  if (noticeIsSync) {
    notice.value = null;
    noticeIsSync = false;
  }
  const saved = await persistence.save(snapshot());
  if (saved) tabSync.notifySaved();
  else if (persistence.canSave) {
    notice.value = () => t('app.save_failed');
  }
}

/** Stop names from every route in the setup (the driver screen falls back to the stop id). */
const stopNames = computed(() => {
  const names: Record<string, string> = {};
  for (const route of setup.value.routes) {
    for (const s of route.stops) names[s.id] = s.name;
  }
  return names;
});

/**
 * A saved trip from an earlier day that was only planned (nothing recorded on it) moves to today,
 * so opening the app shows today's trip. Trips with any roll call or parent notice are kept as they
 * are. Kept in memory only; it is saved with the next change.
 */
function moveUntouchedTripToToday() {
  if (!canReplan(trip.value) || trip.value.date >= today.value) return;
  const moved = planNextTrip(setup.value, trip.value.routeId, today.value);
  if (moved.ok) trip.value = moved.value;
}

/**
 * Replaces the current trip. When an ended trip is replaced by the next one, it is kept in the
 * history (archiveTrip ignores trips that have not ended, e.g. a planned trip moved to another day).
 */
async function replaceTrip(next: Trip) {
  if (!sameRecordedTrip(trip.value, next)) history.value = archiveTrip(history.value, trip.value);
  trip.value = next;
  await save();
}

async function onTripChange(next: Trip) {
  await replaceTrip(next);
}

async function onParentChange(next: Trip) {
  await replaceTrip(next);
}

async function onSetupChange(next: Setup) {
  setup.value = next;
  await save();
}
</script>

<template>
  <main>
    <div class="top">
      <p class="brand">
        jemput <small>· {{ t('app.tagline') }}</small>
      </p>
      <div class="langs" role="group" :aria-label="t('app.language')" data-testid="language">
        <button
          v-for="l in LOCALES"
          :key="l"
          type="button"
          class="lang"
          :lang="HTML_LANG[l]"
          :aria-pressed="locale === l"
          :aria-label="`${LOCALE_SHORT[l]} (${LOCALE_NAME[l]})`"
          :data-testid="`lang-${l}`"
          @click="setLocale(l)"
        >
          {{ LOCALE_SHORT[l] }}
        </button>
      </div>
    </div>
    <nav class="tabs" :aria-label="t('app.screens')">
      <button
        type="button"
        class="tab"
        :aria-current="view === 'driver' ? 'page' : undefined"
        data-testid="tab-driver"
        @click="view = 'driver'"
      >
        {{ t('tab.driver') }}
      </button>
      <button
        type="button"
        class="tab"
        :aria-current="view === 'parent' ? 'page' : undefined"
        data-testid="tab-parent"
        @click="view = 'parent'"
      >
        {{ t('tab.parent') }}
      </button>
      <button
        type="button"
        class="tab"
        :aria-current="view === 'setup' ? 'page' : undefined"
        data-testid="tab-setup"
        @click="view = 'setup'"
      >
        {{ t('tab.setup') }}
      </button>
    </nav>
    <p v-if="noticeText" class="notice" role="status" data-testid="storage-notice">
      {{ noticeText }}
    </p>
    <template v-if="loaded">
      <DriverTrip
        v-if="view === 'driver'"
        :key="`driver-${dataRev}`"
        :initial-trip="trip"
        :stop-names="stopNames"
        :setup="setup"
        :today="today"
        @change="onTripChange"
      />
      <ParentTrip
        v-else-if="view === 'parent'"
        :key="`parent-${dataRev}`"
        :trip="trip"
        :stop-names="stopNames"
        :today="today"
        @change="onParentChange"
      />
      <OperatorSetup v-else :key="`setup-${dataRev}`" :setup="setup" @change="onSetupChange" />
      <TripHistory v-if="view !== 'setup'" :history="history" :stop-names="stopNames" />
    </template>
    <p v-else role="status" data-testid="loading">{{ t('app.loading') }}</p>
  </main>
</template>

<style scoped>
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem 0.75rem;
  margin: 0 0 0.75rem;
}
.brand {
  margin: 0;
  min-width: 0;
  font-weight: 700;
  color: #0f766e;
}
.brand small {
  font-weight: 400;
  color: #4b5563;
}
.langs {
  display: flex;
  gap: 0.25rem;
}
.lang {
  min-height: 44px;
  min-width: 44px;
  padding: 0 0.6rem;
  border-radius: 0.5rem;
  border: 1px solid #6b7280;
  background: #fff;
  font: inherit;
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
}
.lang[aria-pressed='true'] {
  background: #0f766e;
  border-color: #0f766e;
  color: #fff;
}
.lang:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 2px;
}
.tabs {
  display: flex;
  gap: 0.4rem;
  margin-bottom: 0.75rem;
}
.tab {
  flex: 1;
  min-height: 44px;
  border-radius: 0.5rem;
  border: 1px solid #6b7280;
  background: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.tab[aria-current='page'] {
  background: #0f766e;
  border-color: #0f766e;
  color: #fff;
}
.tab:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 2px;
}
.notice {
  margin: 0 0 0.75rem;
  padding: 0.5rem 0.75rem;
  border-radius: 0.5rem;
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #78350f;
}
</style>
