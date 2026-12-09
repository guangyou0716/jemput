// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import DriverTrip from './DriverTrip.vue';
import { demoRouteValue, demoSetup, demoTrip } from '../demo/demoData';

const stopNames = Object.fromEntries(demoRouteValue.stops.map((s) => [s.id, s.name]));
import {
  createRoute,
  endTrip,
  markNotRiding,
  parentNotRiding,
  startTrip,
  type Setup,
  type Trip
} from '../domain';
import { setLocale } from '../i18n';

const NOW = '2026-12-10T06:35:00+08:00';
/** The pinned "today" (Malaysia time) for these tests: nothing here reads the real clock. */
const TODAY = '2026-12-10';

function mountTrip(
  initialTrip: Trip = demoTrip(TODAY),
  setup: Setup = demoSetup(),
  today: string = TODAY
) {
  return mount(DriverTrip, { props: { initialTrip, stopNames, now: () => NOW, setup, today } });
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
    const base = demoTrip('2026-12-10');
    const nr = markNotRiding(base, 'c5', NOW);
    if (!nr.ok) throw new Error(nr.error.message);
    const w = mountTrip(nr.value);
    expect(state(w, 'Kavin (demo)')).toBe('Not riding (parent)');
    await w.find('[data-testid="start"]').trigger('click');
    await tap(w, 'Kavin (demo)', 'Boarded');
    expect(state(w, 'Kavin (demo)')).toBe('On board');
  });

  it('after a trip ended, plans the next trip for today by default', async () => {
    const w = mountTrip(demoTrip('2026-12-09'));
    await w.find('[data-testid="start"]').trigger('click');
    await w.find('[data-testid="end"]').trigger('click');
    const date = w.find<HTMLInputElement>('[data-testid="next-date"]');
    expect(date.element.value).toBe(TODAY);
    await w.find('[data-testid="next-trip-form"]').trigger('submit');
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Not started');
    expect(w.find('[data-testid="trip-date"]').attributes('datetime')).toBe(TODAY);
    expect(w.find('[data-testid="trip-today"]').exists()).toBe(true);
    expect(state(w, 'Aiman (demo)')).toBe('Expected');
    expect(w.find('[data-testid="message"]').text()).toBe(
      'Trip planned: Van 1 · morning, Thursday, 10 December 2026.'
    );
  });

  it('does not change the initial trip object passed in', async () => {
    const initial = demoTrip('2026-12-10');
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

  it('the next trip uses the chosen route and date, and is emitted', async () => {
    const van2 = createRoute({
      id: 'r2',
      name: 'Van 2 · afternoon',
      direction: 'to_home',
      stops: [{ id: 'x1', name: 'Taman Lain' }]
    });
    if (!van2.ok) throw new Error(van2.error.message);
    const base = demoSetup();
    const setup: Setup = {
      routes: [...base.routes, van2.value],
      children: [
        ...base.children,
        { id: 'k9', name: 'Zara (demo)', routeId: 'r2', stopId: 'x1', active: true }
      ]
    };
    const started = startTrip(demoTrip('2026-12-09'), NOW);
    if (!started.ok) throw new Error(started.error.message);
    const ended = endTrip(started.value, NOW);
    if (!ended.ok) throw new Error(ended.error.message);
    const w = mountTrip(ended.value, setup);
    await w.find('[data-testid="next-route"]').setValue('r2');
    await w.find('[data-testid="next-date"]').setValue('2026-12-11');
    await w.find('[data-testid="next-trip-form"]').trigger('submit');
    const next = (w.emitted('change') as [Trip][]).at(-1)?.[0];
    expect(next).toMatchObject({
      id: 'trip-r2-2026-12-11',
      routeId: 'r2',
      date: '2026-12-11',
      status: 'planned',
      events: []
    });
    expect(next?.roster.map((r) => r.name)).toEqual(['Zara (demo)']);
    expect(w.find('h1').text()).toBe('Van 2 · afternoon');
    expect(w.find('[data-testid="trip-today"]').exists()).toBe(false);
  });

  it('refuses an empty date without changing the trip', async () => {
    const w = mountTrip();
    await w.find('[data-testid="next-date"]').setValue('');
    await w.find('[data-testid="next-trip-form"]').trigger('submit');
    expect(w.emitted('change')).toBeUndefined();
    expect(w.find('[data-testid="message"]').text()).toBe('Pick a date for the trip.');
    expect(w.find('[data-testid="message"]').attributes('role')).toBe('alert');
  });

  it('a planned trip with nothing recorded can change route or date; after a change it cannot', async () => {
    const w = mountTrip();
    expect(w.find('details[data-testid="next-trip"]').exists()).toBe(true);
    await w.find('[data-testid="next-date"]').setValue('2026-12-12');
    await w.find('[data-testid="next-trip-form"]').trigger('submit');
    expect(w.find('[data-testid="trip-date"]').attributes('datetime')).toBe('2026-12-12');

    const noted = markNotRiding(demoTrip(TODAY), 'c1', NOW);
    if (!noted.ok) throw new Error(noted.error.message);
    const w2 = mountTrip(noted.value);
    expect(w2.find('[data-testid="next-trip"]').exists()).toBe(false);
    await w2.find('[data-testid="start"]').trigger('click');
    expect(w2.find('[data-testid="next-trip"]').exists()).toBe(false);
  });

  it('says to add a route first when the setup has none', async () => {
    const w = mountTrip(demoTrip(TODAY), { routes: [], children: [] });
    expect(w.find('[data-testid="next-no-routes"]').text()).toBe(
      'Add a route in Operator setup first.'
    );
  });

  it('shows the trip date in the chosen language and keeps the ISO date in datetime', async () => {
    const w = mountTrip();
    const date = () => w.find('[data-testid="trip-date"]');
    expect(date().text()).toBe('Thursday, 10 December 2026');
    setLocale('ms');
    await w.vm.$nextTick();
    expect(date().text()).toBe('Khamis, 10 Disember 2026');
    setLocale('zh');
    await w.vm.$nextTick();
    expect(date().text()).toBe('2026年12月10日星期四');
    expect(date().attributes('datetime')).toBe(TODAY);
    setLocale('en');
    localStorage.clear();
  });
});

describe('driver screen: late parent notices', () => {
  it('shows a late parent notice without changing the child state', () => {
    const running = startTrip(demoTrip('2026-12-10'), '2026-12-10T06:30:00+08:00');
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

describe('driver screen: cancel a planned trip', () => {
  it('cancels with a reason (folded away first), locks the trip and offers the next one', async () => {
    const w = mountTrip();
    const details = w.find('[data-testid="cancel-trip"]');
    expect(details.exists()).toBe(true);
    expect(details.attributes('open')).toBeUndefined();
    await w.find('[data-testid="cancel-reason"]').setValue('vehicle');
    await w.find('[data-testid="cancel-confirm"]').trigger('submit');
    const events = w.emitted('change') as [Trip][];
    expect(events).toHaveLength(1);
    expect(events[0]![0]).toMatchObject({
      status: 'cancelled',
      cancelledAt: NOW,
      cancelReason: 'vehicle'
    });
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Cancelled');
    expect(w.find('[data-testid="message"]').text()).toBe(
      'Parents of this trip now see that it is cancelled.'
    );
    expect(w.find('[data-testid="cancelled-detail"]').text()).toBe(
      'Cancelled at 06:35: van problem.'
    );
    // Nothing else can be done on it; the next trip can be planned.
    expect(w.find('[data-testid="start"]').exists()).toBe(false);
    expect(w.find('[data-testid="cancel-trip"]').exists()).toBe(false);
    expect(w.find('[data-testid="delay-panel"]').exists()).toBe(false);
    expect(w.find('[data-testid="end"]').exists()).toBe(false);
    expect(w.findAll('.child__actions')).toHaveLength(0);
    expect(state(w, 'Aiman (demo)')).toBe('No trip');
    expect(w.find('[data-testid="next-trip"]').exists()).toBe(true);
    expect((w.find('[data-testid="next-date"]').element as HTMLInputElement).value).toBe(TODAY);
  });

  it('is not offered once the trip is running or ended', async () => {
    const w = mountTrip();
    await w.find('[data-testid="start"]').trigger('click');
    expect(w.find('[data-testid="cancel-trip"]').exists()).toBe(false);
    const ended = mountTrip(
      (() => {
        const s = startTrip(demoTrip(TODAY), NOW);
        if (!s.ok) throw s.error;
        const e = endTrip(s.value, NOW);
        if (!e.ok) throw e.error;
        return e.value;
      })()
    );
    expect(ended.find('[data-testid="cancel-trip"]').exists()).toBe(false);
  });

  it('shows the cancel in BM and 中文', async () => {
    const w = mountTrip();
    await w.find('[data-testid="cancel-confirm"]').trigger('submit');
    setLocale('ms');
    await w.vm.$nextTick();
    expect(w.find('[data-testid="trip-status"]').text()).toBe('Dibatalkan');
    expect(w.find('[data-testid="cancelled-detail"]').text()).toContain(
      'cuti sekolah atau sekolah ditutup'
    );
    setLocale('zh');
    await w.vm.$nextTick();
    expect(w.find('[data-testid="cancelled-detail"]').text()).toBe(
      '已于06:35取消：学校放假或停课。'
    );
    setLocale('en');
  });
});
