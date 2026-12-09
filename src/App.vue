<script setup lang="ts">
import DriverTrip from './components/DriverTrip.vue';
import OperatorSetup from './components/OperatorSetup.vue';
import ParentTrip from './components/ParentTrip.vue';
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { demoSetup, demoTrip } from './demo/demoData';
import { createBrowserStore, Persistence } from './storage';
import { planTrip, type Setup, type Trip } from './domain';

type View = 'driver' | 'parent' | 'setup';

const { store, persistent } = createBrowserStore();
const persistence = new Persistence(store, { setup: demoSetup() });

const loaded = ref(false);
const view = ref<View>('driver');
const setup = shallowRef<Setup>(demoSetup());
const trip = shallowRef<Trip>(demoTrip());
const notice = ref('');

onMounted(async () => {
  const { result, canOverwrite } = await persistence.load();
  if (result.status === 'loaded') {
    trip.value = result.snapshot.trip;
    setup.value = result.snapshot.setup;
  } else if (result.status === 'recovered') {
    notice.value = canOverwrite
      ? `${result.message} A copy was kept aside and the demo data was loaded.`
      : `${result.message} Changes in this session will not be saved.`;
  } else if (!persistent) {
    notice.value = 'This browser does not allow saving on the device; changes reset on reload.';
  }
  loaded.value = true;
});

function onPageHide() {
  // Best effort: start writing the latest data when the page is hidden or closed.
  // Not before the saved data was loaded: the in-memory data is still the demo data then.
  if (loaded.value && dirty) void persistence.save({ setup: setup.value, trip: trip.value });
}

onMounted(() => window.addEventListener('pagehide', onPageHide));
onUnmounted(() => window.removeEventListener('pagehide', onPageHide));

let dirty = false;

async function save() {
  dirty = true;
  const saved = await persistence.save({ setup: setup.value, trip: trip.value });
  if (!saved && persistence.canSave) {
    notice.value = 'The latest change could not be saved on this device.';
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
 * The trip restored by "Reset demo trip": a fresh planned trip for the same route, built from the
 * current setup (so operator changes show up on the next trip). If the route was removed from the
 * setup, the demo trip is used.
 */
const resetTrip = computed<Trip>(() => {
  const route = setup.value.routes.find((r) => r.id === trip.value.routeId);
  if (!route) return demoTrip();
  const planned = planTrip({
    id: trip.value.id,
    route,
    date: trip.value.date,
    children: setup.value.children
  });
  return planned.ok ? planned.value : demoTrip();
});

async function onTripChange(next: Trip) {
  trip.value = next;
  await save();
}

async function onParentChange(next: Trip) {
  trip.value = next;
  await save();
}

async function onSetupChange(next: Setup) {
  setup.value = next;
  await save();
}
</script>

<template>
  <main>
    <p class="brand">jemput <small>· school van roll call · synthetic demo data</small></p>
    <nav class="tabs" aria-label="Screens">
      <button
        type="button"
        class="tab"
        :aria-current="view === 'driver' ? 'page' : undefined"
        data-testid="tab-driver"
        @click="view = 'driver'"
      >
        Driver
      </button>
      <button
        type="button"
        class="tab"
        :aria-current="view === 'parent' ? 'page' : undefined"
        data-testid="tab-parent"
        @click="view = 'parent'"
      >
        Parent
      </button>
      <button
        type="button"
        class="tab"
        :aria-current="view === 'setup' ? 'page' : undefined"
        data-testid="tab-setup"
        @click="view = 'setup'"
      >
        Operator setup
      </button>
    </nav>
    <p v-if="notice" class="notice" role="status" data-testid="storage-notice">{{ notice }}</p>
    <template v-if="loaded">
      <DriverTrip
        v-if="view === 'driver'"
        :initial-trip="trip"
        :stop-names="stopNames"
        :reset-trip="resetTrip"
        @change="onTripChange"
      />
      <ParentTrip
        v-else-if="view === 'parent'"
        :trip="trip"
        :stop-names="stopNames"
        @change="onParentChange"
      />
      <OperatorSetup v-else :setup="setup" @change="onSetupChange" />
    </template>
    <p v-else role="status" data-testid="loading">Loading saved data…</p>
  </main>
</template>

<style scoped>
.brand {
  margin: 0 0 0.75rem;
  font-weight: 700;
  color: #0f766e;
}
.brand small {
  font-weight: 400;
  color: #4b5563;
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
