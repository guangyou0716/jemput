<script setup lang="ts">
import DriverTrip from './components/DriverTrip.vue';
import { computed } from 'vue';
import { demoRouteValue, demoTrip } from './demo/demoData';

const stopNames = computed(() =>
  Object.fromEntries(demoRouteValue.stops.map((s) => [s.id, s.name]))
);
</script>

<template>
  <main>
    <p class="brand">jemput <small>· school van roll call · synthetic demo data</small></p>
    <DriverTrip :initial-trip="demoTrip()" :stop-names="stopNames" />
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
</style>
