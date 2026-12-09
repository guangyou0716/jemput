// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import OperatorSetup from './OperatorSetup.vue';
import { demoSetup } from '../demo/demoData';
import type { Setup } from '../domain';

let counter = 0;
function mountSetup(setup: Setup = demoSetup()) {
  counter = 0;
  return mount(OperatorSetup, { props: { setup, newId: () => `new-${++counter}` } });
}
type W = ReturnType<typeof mountSetup>;

function lastSetup(w: W): Setup {
  const events = w.emitted('change') as [Setup][] | undefined;
  if (!events?.length) throw new Error('no change emitted');
  return events[events.length - 1]![0];
}

async function setInput(w: W, selector: string, value: string) {
  await w.find(selector).setValue(value);
}

function stopNames(w: W) {
  return w.findAll('li.stop .stop__name').map((s) => s.text());
}

describe('operator setup screen', () => {
  it('lists routes and the selected route with its stops in driving order and its children', () => {
    const w = mountSetup();
    expect(w.find('[data-testid="route-demo-route"]').attributes('aria-pressed')).toBe('true');
    expect(stopNames(w)).toEqual(['1. Taman Contoh', '2. Flat Sri Contoh', '3. Kampung Contoh']);
    expect(w.findAll('.child__name').map((c) => c.text())).toEqual([
      'Aiman (demo)',
      'Mei Ling (demo)',
      'Bala (demo)',
      'Siti (demo)',
      'Kavin (demo)'
    ]);
  });

  it('adds a route and selects it', async () => {
    const w = mountSetup();
    await setInput(w, '#new-route-name', 'Van 2 · afternoon');
    await setInput(w, '#new-route-direction', 'to_home');
    await w.find('form[aria-labelledby="add-route-title"]').trigger('submit');
    const s = lastSetup(w);
    expect(s.routes.map((r) => [r.id, r.name, r.direction])).toEqual([
      ['demo-route', 'Van 1 · morning', 'to_school'],
      ['new-1', 'Van 2 · afternoon', 'to_home']
    ]);
    expect(w.find('[data-testid="route-new-1"]').attributes('aria-pressed')).toBe('true');
    expect(w.find('[data-testid="no-stops"]').exists()).toBe(true);
  });

  it('shows a validation error and emits nothing for a duplicate route name', async () => {
    const w = mountSetup();
    await setInput(w, '#new-route-name', 'van 1 · morning');
    await w.find('form[aria-labelledby="add-route-title"]').trigger('submit');
    expect(w.find('[data-testid="setup-message"]').text()).toContain('already exists');
    expect(w.find('[data-testid="setup-message"]').attributes('role')).toBe('alert');
    expect(w.emitted('change')).toBeUndefined();
  });

  it('adds a stop at the end and moves it earlier', async () => {
    const w = mountSetup();
    await setInput(w, '#new-stop-name', 'Padang Contoh');
    await w.find('[data-testid="add-stop"]').trigger('submit');
    expect(stopNames(w)).toEqual([
      '1. Taman Contoh',
      '2. Flat Sri Contoh',
      '3. Kampung Contoh',
      '4. Padang Contoh'
    ]);
    await w.find('[data-move="up"][data-stop="new-1"]').trigger('click');
    expect(stopNames(w)).toEqual([
      '1. Taman Contoh',
      '2. Flat Sri Contoh',
      '3. Padang Contoh',
      '4. Kampung Contoh'
    ]);
    expect(lastSetup(w).routes[0]!.stops.map((s) => s.name)[2]).toBe('Padang Contoh');
  });

  it('disables moving the first stop earlier and the last stop later', () => {
    const w = mountSetup();
    expect(w.find('[data-move="up"][data-stop="s1"]').attributes('disabled')).toBeDefined();
    expect(w.find('[data-move="down"][data-stop="s3"]').attributes('disabled')).toBeDefined();
  });

  it('refuses to remove a stop that has children', async () => {
    const w = mountSetup();
    await w.find('[aria-label="Remove stop Taman Contoh"]').trigger('click');
    expect(w.find('[data-testid="setup-message"]').text()).toContain('still has 2 children');
    expect(w.emitted('change')).toBeUndefined();
  });

  it('renames a stop', async () => {
    const w = mountSetup();
    await w.find('[aria-label="Rename stop Kampung Contoh"]').trigger('click');
    await setInput(w, '#rename-s3', 'Kampung Baru Contoh');
    await w.find('form.form--inline').trigger('submit');
    expect(stopNames(w)[2]).toBe('3. Kampung Baru Contoh');
  });

  it('adds a child at the chosen stop', async () => {
    const w = mountSetup();
    await setInput(w, '#new-child-name', 'Devi (demo)');
    await setInput(w, '#new-child-stop', 's3');
    await w.find('[data-testid="add-child"]').trigger('submit');
    const child = lastSetup(w).children.find((c) => c.id === 'new-1');
    expect(child).toMatchObject({ name: 'Devi (demo)', routeId: 'demo-route', stopId: 's3' });
  });

  it('makes a child inactive and active again', async () => {
    const w = mountSetup();
    await w.find('[aria-label="Make inactive: Bala (demo)"]').trigger('click');
    expect(lastSetup(w).children.find((c) => c.id === 'c3')?.active).toBe(false);
    await w.find('[aria-label="Make active: Bala (demo)"]').trigger('click');
    expect(lastSetup(w).children.find((c) => c.id === 'c3')?.active).toBe(true);
  });

  it('moves a child to another route through the edit form', async () => {
    let setup = demoSetup();
    setup = {
      ...setup,
      routes: [
        ...setup.routes,
        {
          id: 'r2',
          name: 'Van 2 · afternoon',
          direction: 'to_home',
          stops: [{ id: 'x1', name: 'Sekolah Contoh' }]
        }
      ]
    };
    const w = mountSetup(setup);
    await w.find('[aria-label="Edit child Kavin (demo)"]').trigger('click');
    await setInput(w, '#edit-child-route-c5', 'r2');
    await w.find('#edit-child-route-c5').trigger('change');
    await w.find('li.child form').trigger('submit');
    expect(lastSetup(w).children.find((c) => c.id === 'c5')).toMatchObject({
      routeId: 'r2',
      stopId: 'x1'
    });
  });

  it('asks before removing a route and refuses while children are assigned', async () => {
    const w = mountSetup();
    await w.find('[data-testid="remove-route"]').trigger('click');
    expect(w.find('[data-testid="confirm-remove-route"]').exists()).toBe(true);
    await w.find('[data-testid="confirm-remove-route-yes"]').trigger('click');
    expect(w.find('[data-testid="setup-message"]').text()).toContain('still has 5 children');
    expect(w.emitted('change')).toBeUndefined();
  });

  it('does not change the setup object passed in', async () => {
    const initial = demoSetup();
    const before = JSON.stringify(initial);
    const w = mountSetup(initial);
    await setInput(w, '#new-stop-name', 'Padang Contoh');
    await w.find('[data-testid="add-stop"]').trigger('submit');
    expect(JSON.stringify(initial)).toBe(before);
  });
});

describe('operator setup: route schedule', () => {
  it('shows the demo schedule and saves a new departure and cut-off', async () => {
    const w = mountSetup();
    expect(w.find('[data-testid="route-schedule"]').text()).toContain('Departs 06:30');
    await w.find('[data-testid="edit-route"]').trigger('click');
    await setInput(w, '#edit-route-departure', '07:00');
    await setInput(w, '#edit-route-cutoff', '45');
    await w.find('[data-testid="save-route"]').trigger('submit');
    expect(lastSetup(w).routes[0]).toMatchObject({ departureTime: '07:00', cutoffMinutes: 45 });
    expect(w.find('[data-testid="route-schedule"]').text()).toContain(
      'Departs 07:00 · parent cut-off 45 min before'
    );
  });

  it('clearing the departure removes the schedule; an invalid cut-off is refused', async () => {
    const w = mountSetup();
    await w.find('[data-testid="edit-route"]').trigger('click');
    await setInput(w, '#edit-route-departure', '');
    await w.find('[data-testid="save-route"]').trigger('submit');
    expect(lastSetup(w).routes[0]!.departureTime).toBeUndefined();

    await w.find('[data-testid="edit-route"]').trigger('click');
    await setInput(w, '#edit-route-cutoff', '2.5');
    await w.find('[data-testid="save-route"]').trigger('submit');
    expect(w.find('[data-testid="setup-message"]').text()).toContain('whole number of minutes');
  });
});
