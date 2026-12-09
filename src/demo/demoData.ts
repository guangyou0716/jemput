import { createRoute, planTrip, type Route, type Setup, type Trip } from '../domain';

/** Synthetic demo data only: made-up children, stops and school. */
export const DEMO_DATE = '2026-12-10';

function demoRoute(): Route {
  const r = createRoute({
    id: 'demo-route',
    name: 'Van 1 · morning',
    direction: 'to_school',
    stops: [
      { id: 's1', name: 'Taman Contoh' },
      { id: 's2', name: 'Flat Sri Contoh' },
      { id: 's3', name: 'Kampung Contoh' }
    ]
  });
  if (!r.ok) throw new Error(r.error.message);
  // Demo schedule: departs 06:30, parents' cut-off 30 minutes before (06:00).
  return { ...r.value, departureTime: '06:30', cutoffMinutes: 30 };
}

export const demoRouteValue = demoRoute();

export function demoTrip(): Trip {
  const t = planTrip({
    id: 'demo-trip',
    route: demoRouteValue,
    date: DEMO_DATE,
    children: demoSetup().children
  });
  if (!t.ok) throw new Error(t.error.message);
  return t.value;
}

/** The synthetic demo setup: one route with three stops and five children. */
export function demoSetup(): Setup {
  return {
    routes: [demoRoute()],
    children: [
      { id: 'c1', name: 'Aiman (demo)', routeId: 'demo-route', stopId: 's1', active: true },
      { id: 'c2', name: 'Mei Ling (demo)', routeId: 'demo-route', stopId: 's1', active: true },
      { id: 'c3', name: 'Bala (demo)', routeId: 'demo-route', stopId: 's2', active: true },
      { id: 'c4', name: 'Siti (demo)', routeId: 'demo-route', stopId: 's2', active: true },
      { id: 'c5', name: 'Kavin (demo)', routeId: 'demo-route', stopId: 's3', active: true }
    ]
  };
}
