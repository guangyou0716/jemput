// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import ParentTrip from './ParentTrip.vue';
import { demoRouteValue, demoTrip } from '../demo/demoData';
import { board, startTrip, type Trip } from '../domain';

const stopNames = Object.fromEntries(demoRouteValue.stops.map((s) => [s.id, s.name]));

function mountParent(now: string, trip: Trip = demoTrip('2026-12-10')) {
  return mount(ParentTrip, { props: { trip, stopNames, now: () => now } });
}

describe('parent screen', () => {
  it('shows the trip status and the cut-off in Malaysia time', () => {
    const w = mountParent('2026-12-10T05:00:00+08:00');
    expect(w.find('[data-testid="parent-trip-status"]').text()).toBe('Not started');
    expect(w.find('[data-testid="cutoff-info"]').text()).toBe(
      "Departs 06:30 · parents' cut-off 06:00 (30 min before departure)."
    );
    expect(w.findAll('[data-testid^="parent-child-c"]')).toHaveLength(5);
  });

  it('before the cut-off: marks the child not riding and emits the trip', async () => {
    const w = mountParent('2026-12-10T05:30:00+08:00');
    await w.find('[aria-label="Not riding today: Aiman (demo)"]').trigger('click');
    expect(w.find('[data-testid="parent-message"]').text()).toContain(
      'The driver will see "Not riding"'
    );
    const child = w.find('[data-testid="parent-child-c1"]');
    expect(child.find('[data-testid="parent-child-state"]').text()).toBe(
      'Not riding (told by parent)'
    );
    const events = w.emitted('change') as [Trip][];
    expect(events).toHaveLength(1);
    expect(events[0]![0].events.map((e) => e.kind)).toEqual(['not_riding']);
  });

  it('after the cut-off: sends a notice and leaves the child expected', async () => {
    const w = mountParent('2026-12-10T06:10:00+08:00');
    await w.find('[aria-label="Not riding today: Bala (demo)"]').trigger('click');
    expect(w.find('[data-testid="parent-message"]').text()).toContain('cut-off has passed');
    const child = w.find('[data-testid="parent-child-c3"]');
    expect(child.find('[data-testid="parent-child-state"]').text()).toBe('Expected');
    expect(child.find('[data-testid="late-notice"]').text()).toContain('06:10');
    const events = w.emitted('change') as [Trip][];
    expect(events[0]![0].parentNotices).toHaveLength(1);
  });

  it('shows an error for a child already on board', async () => {
    let t = demoTrip('2026-12-10');
    const s = startTrip(t, '2026-12-10T06:30:00+08:00');
    if (!s.ok) throw new Error(s.error.message);
    const b = board(s.value, 'c1', '2026-12-10T06:35:00+08:00');
    if (!b.ok) throw new Error(b.error.message);
    t = b.value;
    const w = mountParent('2026-12-10T06:40:00+08:00', t);
    await w.find('[aria-label="Not riding today: Aiman (demo)"]').trigger('click');
    expect(w.find('[data-testid="parent-message"]').attributes('role')).toBe('alert');
    expect(w.find('[data-testid="parent-message"]').text()).toContain('already on board');
    expect(w.emitted('change')).toBeUndefined();
  });
});
