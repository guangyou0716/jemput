<script setup lang="ts">
import DriverTrip from './components/DriverTrip.vue';
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { demoRouteValue, demoTrip } from './demo/demoData';
import { createBrowserStore, Persistence } from './storage';
import type { Trip } from './domain';

const stopNames = computed(() =>
  Object.fromEntries(demoRouteValue.stops.map((s) => [s.id, s.name]))
);

const { store, persistent } = createBrowserStore();
const persistence = new Persistence(store);

const loaded = ref(false);
const trip = shallowRef<Trip>(demoTrip());
const notice = ref('');

onMounted(async () => {
  const { result, canOverwrite } = await persistence.load();
  if (result.status === 'loaded') {
    trip.value = result.snapshot.trip;
  } else if (result.status === 'recovered') {
    notice.value = canOverwrite
      ? `${result.message} A copy was kept aside and the demo trip was loaded.`
      : `${result.message} Changes in this session will not be saved.`;
  } else if (!persistent) {
    notice.value = 'This browser does not allow saving on the device; the trip resets on reload.';
  }
  loaded.value = true;
});

function onPageHide() {
  // Best effort: start writing the latest trip when the page is hidden or closed.
  // Not before the saved trip was loaded: the in-memory trip is still the demo trip then.
  if (loaded.value && dirty) void persistence.save({ trip: trip.value });
}

onMounted(() => window.addEventListener('pagehide', onPageHide));
onUnmounted(() => window.removeEventListener('pagehide', onPageHide));

let dirty = false;

async function onTripChange(next: Trip) {
  dirty = true;
  trip.value = next;
  const saved = await persistence.save({ trip: next });
  if (!saved && persistence.canSave) {
    notice.value = 'The latest change could not be saved on this device.';
  }
}
</script>

<template>
  <main>
    <p class="brand">jemput <small>· school van roll call · synthetic demo data</small></p>
    <p v-if="notice" class="notice" role="status" data-testid="storage-notice">{{ notice }}</p>
    <DriverTrip
      v-if="loaded"
      :initial-trip="trip"
      :stop-names="stopNames"
      :reset-trip="demoTrip()"
      @change="onTripChange"
    />
    <p v-else role="status" data-testid="loading">Loading saved trip…</p>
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
.notice {
  margin: 0 0 0.75rem;
  padding: 0.5rem 0.75rem;
  border-radius: 0.5rem;
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #78350f;
}
</style>
