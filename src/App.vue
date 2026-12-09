<script setup lang="ts">
import { createRoute, planTrip } from './domain';

const route = createRoute({
  id: 'demo-route',
  name: 'Van 1 · morning',
  direction: 'to_school',
  stops: [
    { id: 's1', name: 'Taman Contoh' },
    { id: 's2', name: 'Flat Sri Contoh' },
    { id: 's3', name: 'SK Contoh' }
  ]
});
const trip = route.ok
  ? planTrip({
      id: 'demo-trip',
      route: route.value,
      date: '2026-12-10',
      children: [
        { id: 'c1', name: 'Aiman (demo)', routeId: 'demo-route', stopId: 's1', active: true },
        { id: 'c2', name: 'Bala (demo)', routeId: 'demo-route', stopId: 's2', active: true }
      ]
    })
  : route;
</script>

<template>
  <main>
    <h1>jemput</h1>
    <p>School van roll call. The driver screen comes in the next increment.</p>
    <p v-if="trip.ok">
      Demo trip: {{ trip.value.routeName }} on {{ trip.value.date }},
      {{ trip.value.roster.length }} children on the list.
    </p>
    <p><small>Synthetic demo data only.</small></p>
  </main>
</template>
