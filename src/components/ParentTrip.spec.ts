// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import ParentTrip from './ParentTrip.vue';
import { demoRouteValue, demoTrip } from '../demo/demoData';
import {
  board,
  cancelTrip,
  dropOff,
  endTrip,
  markAbsent,
  postDelay,
  startTrip,
  undoLast,
  type Trip
} from '../domain';
import { setLocale } from '../i18n';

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

describe('parent screen: trip timeline', () => {
  const at = (hhmm: string) => `2026-12-10T${hhmm}:00+08:00`;
  function ridden(): Trip {
    const steps: ((t: Trip) => ReturnType<typeof startTrip>)[] = [
      (t) => startTrip(t, at('06:30')),
      (t) => board(t, 'c1', at('06:34')),
      (t) => board(t, 'c3', at('06:36')),
      (t) => undoLast(t, 'c3', at('06:37')),
      (t) => markAbsent(t, 'c3', at('06:38')),
      (t) => dropOff(t, 'c1', at('07:05')),
      (t) => endTrip(t, at('07:12'))
    ];
    let t = demoTrip('2026-12-10');
    for (const step of steps) {
      const r = step(t);
      if (!r.ok) throw new Error(r.error.message);
      t = r.value;
    }
    return t;
  }
  const lines = (w: ReturnType<typeof mountParent>, id: string) =>
    w
      .find(`[data-testid="parent-child-${id}"]`)
      .findAll('[data-testid="parent-timeline"] li')
      .map((li) => li.text().replace(/\s+/g, ' '));

  it('shows no timeline before anything happened', () => {
    const w = mountParent(at('05:00'));
    expect(w.find('[data-testid="parent-timeline"]').exists()).toBe(false);
  });

  it('shows boarded / dropped-off / absent times in Malaysia time, undone events left out', () => {
    const w = mountParent(at('07:20'), ridden());
    expect(lines(w, 'c1')).toEqual([
      '06:30 Trip started',
      '06:34 Boarded the van',
      '07:05 Dropped off',
      '07:12 Trip ended'
    ]);
    expect(lines(w, 'c3')).toEqual([
      '06:30 Trip started',
      '06:38 Marked absent by the driver',
      '07:12 Trip ended'
    ]);
    const list = w.find('[data-testid="parent-child-c1"] [data-testid="parent-timeline"]');
    expect(list.element.tagName).toBe('OL');
    expect(list.attributes('aria-label')).toBe('What happened: Aiman (demo)');
    expect(list.find('time').attributes('datetime')).toBe(at('06:30'));
  });

  it('follows the trip passed in (a new roll call shows up) and the language', async () => {
    const started = startTrip(demoTrip('2026-12-10'), at('06:30'));
    if (!started.ok) throw new Error(started.error.message);
    const w = mountParent(at('06:40'), started.value);
    expect(lines(w, 'c2')).toEqual(['06:30 Trip started']);
    const boarded = board(started.value, 'c2', at('06:41'));
    if (!boarded.ok) throw new Error(boarded.error.message);
    await w.setProps({ trip: boarded.value });
    expect(lines(w, 'c2')).toEqual(['06:30 Trip started', '06:41 Boarded the van']);
    setLocale('ms');
    await w.vm.$nextTick();
    expect(lines(w, 'c2')).toEqual(['06:30 Perjalanan bermula', '06:41 Naik van']);
    setLocale('zh');
    await w.vm.$nextTick();
    expect(lines(w, 'c2')).toEqual(['06:30 行程开始', '06:41 已上车']);
    setLocale('en');
    localStorage.clear();
  });
});

describe('parent screen: cancelled trip', () => {
  function cancelled(): Trip {
    const d = postDelay(demoTrip('2026-12-10'), 10, 'traffic', '2026-12-10T05:40:00+08:00');
    if (!d.ok) throw d.error;
    const c = cancelTrip(d.value, 'weather', '2026-12-10T05:45:00+08:00');
    if (!c.ok) throw c.error;
    return c.value;
  }

  it('says the van is not coming, hides the delay and the "not riding" buttons', () => {
    const w = mountParent('2026-12-10T05:50:00+08:00', cancelled());
    expect(w.find('[data-testid="parent-trip-status"]').text()).toBe('Cancelled');
    const banner = w.find('[data-testid="parent-cancelled"]');
    expect(banner.attributes('role')).toBe('status');
    expect(banner.text()).toBe(
      'The driver cancelled this trip at 05:45 (weather or flood). The van is not coming.'
    );
    expect(w.find('[data-testid="parent-delay"]').exists()).toBe(false);
    expect(w.findAll('[aria-label^="Not riding today"]')).toHaveLength(0);
    // Nobody is waiting for the van: unmarked children say "No trip", not "Expected".
    expect(w.findAll('[data-testid="parent-child-state"]').map((x) => x.text())).toEqual([
      'No trip',
      'No trip',
      'No trip',
      'No trip',
      'No trip'
    ]);
  });

  it('shows no banner for a trip that was not cancelled', () => {
    const w = mountParent('2026-12-10T05:50:00+08:00');
    expect(w.find('[data-testid="parent-cancelled"]').exists()).toBe(false);
  });

  it('follows the language', async () => {
    const w = mountParent('2026-12-10T05:50:00+08:00', cancelled());
    setLocale('zh');
    await w.vm.$nextTick();
    expect(w.find('[data-testid="parent-cancelled"]').text()).toBe(
      '司机已于05:45取消此行程（天气或水灾）。校车不会来。'
    );
    expect(w.find('[data-testid="parent-trip-status"]').text()).toBe('已取消');
    setLocale('en');
  });
});
