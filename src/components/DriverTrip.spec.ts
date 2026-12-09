// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import DriverTrip from './DriverTrip.vue';
import { demoRouteValue, demoTrip } from '../demo/demoData';

const stopNames = Object.fromEntries(demoRouteValue.stops.map((s) => [s.id, s.name]));
import { endTrip, markNotRiding, parentNotRiding, startTrip, type Trip } from '../domain';

const NOW = '2026-12-10T06:35:00+08:00';

function mountTrip(initialTrip: Trip = demoTrip()) {
  return mount(DriverTrip, { props: { initialTrip, stopNames, now: () => NOW } });
}

type W = ReturnType<typeof mountTrip>;

function child(w: W, name: string) {
  const li = w.findAll('li.child').find((x) => x.find('.child__name').text() === name);
  if (!li) throw new Error(`no child ${name}`);
  return li;
}

async function tap(w: W, name: string, action: string) {
  const b = child(w, name)
    .findAll('button')
    .find((x) => x.attributes('aria-label') === `${action}: ${name}`);
  if (!b) throw new Error(`no "${action}" button for ${name}`);
  await b.trigger('click');
}

function state(w: W, name: string) {
  return child(w, name).find('.child__state').text();
}

describe('driver screen', () => {
  it('shows the trip, stops in driving order and children grouped by stop', () => {
    const w = mountTrip();
    expect(w.find('h1').text()).toBe('Van 1 · morning');
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Not started');
    expect(w.findAll('.stop__name').map((s) => s.text())).toEqual([
      'Taman Contoh',
      'Flat Sri Contoh',
      'Kampung Contoh'
    ]);
    expect(w.findAll('.child__name').map((s) => s.text())).toEqual([
      'Aiman (demo)',
      'Mei Ling (demo)',
      'Bala (demo)',
      'Siti (demo)',
      'Kavin (demo)'
    ]);
    expect(w.find('[data-testid="end"]').exists()).toBe(false);
  });

  it('has no roll-call buttons before the trip starts', () => {
    const w = mountTrip();
    expect(w.find('.child__actions').exists()).toBe(false);
  });

  it('starts the trip and offers Boarded / Absent for expected children', async () => {
    const w = mountTrip();
    await w.find('[data-testid="start"]').trigger('click');
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Running');
    const labels = child(w, 'Aiman (demo)')
      .findAll('button')
      .map((b) => b.text());
    expect(labels).toEqual(['Boarded', 'Absent']);
  });

  it('blocks ending while a child is on board and lists who is on board', async () => {
    const w = mountTrip();
    await w.find('[data-testid="start"]').trigger('click');
    await tap(w, 'Aiman (demo)', 'Boarded');
    await tap(w, 'Bala (demo)', 'Boarded');
    expect(state(w, 'Aiman (demo)')).toBe('On board');
    expect(w.find('[data-testid="count-boarded"]').text()).toBe('2');

    const end = w.find('[data-testid="end"]');
    expect(end.classes()).toContain('btn--blocked');
    expect(w.find('[data-testid="on-board-warning"]').text()).toContain('Aiman (demo)');
    await end.trigger('click');
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Running');
    expect(w.find('[data-testid="message"]').exists()).toBe(false);
    const sr = w.find('[data-testid="sr-announce"]');
    expect(sr.attributes('role')).toBe('alert');
    expect(sr.text()).toContain('still on board (Aiman (demo), Bala (demo))');
  });

  it('ends the trip once every boarded child is dropped off', async () => {
    const w = mountTrip();
    await w.find('[data-testid="start"]').trigger('click');
    await tap(w, 'Aiman (demo)', 'Boarded');
    await tap(w, 'Bala (demo)', 'Absent');
    await tap(w, 'Aiman (demo)', 'Dropped off');
    expect(state(w, 'Aiman (demo)')).toBe('Dropped off');
    expect(state(w, 'Bala (demo)')).toBe('Absent');
    const end = w.find('[data-testid="end"]');
    expect(end.classes()).not.toContain('btn--blocked');
    expect(w.find('[data-testid="unmarked-note"]').text()).toContain('Mei Ling (demo)');
    await end.trigger('click');
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Ended');
    expect(w.find('[data-testid="ended"]').text()).toContain(
      'No child is recorded as still on board'
    );
    expect(w.find('.child__actions').exists()).toBe(false);
  });

  it('undo takes back the last change for that child only', async () => {
    const w = mountTrip();
    await w.find('[data-testid="start"]').trigger('click');
    await tap(w, 'Aiman (demo)', 'Boarded');
    await tap(w, 'Siti (demo)', 'Boarded');
    await tap(w, 'Aiman (demo)', 'Undo last change');
    expect(state(w, 'Aiman (demo)')).toBe('Expected');
    expect(state(w, 'Siti (demo)')).toBe('On board');
  });

  it("shows a parent's 'not riding' recorded before the start, and the driver can still board the child", async () => {
    const base = demoTrip();
    const nr = markNotRiding(base, 'c5', NOW);
    if (!nr.ok) throw new Error(nr.error.message);
    const w = mountTrip(nr.value);
    expect(state(w, 'Kavin (demo)')).toBe('Not riding (parent)');
    await w.find('[data-testid="start"]').trigger('click');
    await tap(w, 'Kavin (demo)', 'Boarded');
    expect(state(w, 'Kavin (demo)')).toBe('On board');
  });

  it('resets the demo trip after it ended', async () => {
    const w = mountTrip();
    await w.find('[data-testid="start"]').trigger('click');
    await w.find('[data-testid="end"]').trigger('click');
    await w.find('[data-testid="reset"]').trigger('click');
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Not started');
    expect(state(w, 'Aiman (demo)')).toBe('Expected');
  });

  it('does not change the initial trip object passed in', async () => {
    const initial = demoTrip();
    const before = JSON.stringify(initial);
    const w = mountTrip(initial);
    await w.find('[data-testid="start"]').trigger('click');
    await tap(w, 'Aiman (demo)', 'Boarded');
    expect(JSON.stringify(initial)).toBe(before);
    expect(startTrip(initial, NOW).ok).toBe(true);
  });
});

describe('driver screen: change events and reset target', () => {
  it('emits change with the new trip after each recorded change', async () => {
    const w = mountTrip();
    await w.find('[data-testid="start"]').trigger('click');
    await tap(w, 'Aiman (demo)', 'Boarded');
    const events = w.emitted('change') as [Trip][];
    expect(events).toHaveLength(2);
    expect(events[0]?.[0].status).toBe('running');
    expect(events[1]?.[0].events.map((e) => e.kind)).toEqual(['boarded']);
  });

  it('does not emit change when a command is refused', async () => {
    const w = mountTrip();
    await w.find('[data-testid="start"]').trigger('click');
    await tap(w, 'Aiman (demo)', 'Boarded');
    await w.find('[data-testid="end"]').trigger('click');
    expect(w.emitted('change')).toHaveLength(2);
  });

  it('reset restores the resetTrip prop and emits it', async () => {
    const fresh = demoTrip();
    const saved = startTrip(demoTrip(), NOW);
    if (!saved.ok) throw new Error(saved.error.message);
    const ended = endTrip(saved.value, NOW);
    if (!ended.ok) throw new Error(ended.error.message);
    const w = mount(DriverTrip, {
      props: { initialTrip: ended.value, resetTrip: fresh, stopNames, now: () => NOW }
    });
    await w.find('[data-testid="reset"]').trigger('click');
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Not started');
    const events = w.emitted('change') as [Trip][];
    expect(events.at(-1)?.[0]).toEqual(fresh);
  });
});

describe('driver screen: late parent notices', () => {
  it('shows a late parent notice without changing the child state', () => {
    const running = startTrip(demoTrip(), '2026-12-10T06:30:00+08:00');
    if (!running.ok) throw new Error(running.error.message);
    const late = parentNotRiding(running.value, 'c3', '2026-12-10T06:20:00+08:00');
    if (!late.ok) throw new Error(late.error.message);
    expect(late.value.outcome).toBe('late_notice');
    const w = mountTrip(late.value.trip);
    const panel = w.find('[data-testid="late-notices"]');
    expect(panel.text()).toContain('Bala (demo): parent says not riding today (sent 06:20)');
    expect(state(w, 'Bala (demo)')).toBe('Expected');
  });
});
