// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import DriverTrip from './DriverTrip.vue';
import ParentTrip from './ParentTrip.vue';
import TripHistory from './TripHistory.vue';
import { demoSetup, demoTrip } from '../demo/demoData';
import { endTrip, postDelay, startTrip, type Result, type Trip } from '../domain';
import { setLocale } from '../i18n';

const TODAY = '2026-12-10';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
}

function mountDriver(now: string, initialTrip: Trip = demoTrip(TODAY)) {
  return mount(DriverTrip, {
    props: { initialTrip, now: () => now, setup: demoSetup(), today: TODAY }
  });
}

afterEach(() => setLocale('en'));

describe('driver delay notice', () => {
  it('sends the chosen delay and reason, and emits the trip', async () => {
    const w = mountDriver('2026-12-10T06:12:00+08:00');
    await w.find('[data-testid="delay-minutes"]').setValue('20');
    await w.find('[data-testid="delay-reason"]').setValue('weather');
    await w.find('[data-testid="delay-form"]').trigger('submit');
    expect(w.find('[data-testid="message"]').text()).toBe(
      'Parents of this trip now see: about 20 min late (weather).'
    );
    expect(w.find('[data-testid="delay-current"]').text()).toBe(
      'Delay notice in force: about 20 min late (weather), sent 06:12.'
    );
    const emitted = w.emitted('change') as [Trip][];
    expect(emitted.at(-1)![0].delayNotices).toEqual([
      { minutes: 20, reason: 'weather', at: '2026-12-10T06:12:00+08:00' }
    ]);
    // The roll call did not change.
    expect(emitted.at(-1)![0].events).toEqual([]);
  });

  it('"Back on schedule" clears the delay and is only offered while one is in force', async () => {
    const w = mountDriver('2026-12-10T06:12:00+08:00');
    expect(w.find('[data-testid="delay-clear"]').exists()).toBe(false);
    await w.find('[data-testid="delay-form"]').trigger('submit');
    await w.find('[data-testid="delay-clear"]').trigger('click');
    expect(w.find('[data-testid="message"]').text()).toBe(
      'Parents now see that the van is back on schedule.'
    );
    expect(w.find('[data-testid="delay-current"]').exists()).toBe(false);
    expect(w.find('[data-testid="delay-clear"]').exists()).toBe(false);
  });

  it('is offered while the trip runs and hidden once it has ended', async () => {
    const running = unwrap(startTrip(demoTrip(TODAY), '2026-12-10T06:35:00+08:00'));
    expect(
      mountDriver('2026-12-10T06:40:00+08:00', running).find('[data-testid="delay-panel"]').exists()
    ).toBe(true);
    const ended = unwrap(endTrip(running, '2026-12-10T07:10:00+08:00'));
    expect(
      mountDriver('2026-12-10T07:20:00+08:00', ended).find('[data-testid="delay-panel"]').exists()
    ).toBe(false);
  });

  it('follows a language switch (BM, 中文)', async () => {
    const w = mountDriver('2026-12-10T06:12:00+08:00');
    await w.find('[data-testid="delay-form"]').trigger('submit');
    setLocale('ms');
    await w.vm.$nextTick();
    expect(w.find('[data-testid="delay-current"]').text()).toBe(
      'Notis lewat berkuat kuasa: lewat kira-kira 15 minit (kesesakan lalu lintas), dihantar 06:12.'
    );
    setLocale('zh');
    await w.vm.$nextTick();
    expect(w.find('[data-testid="delay-current"]').text()).toBe(
      '当前延误通知：延误约 15 分钟（交通拥堵），06:12 发送。'
    );
  });
});

describe('parent delay banner', () => {
  const delayed = unwrap(postDelay(demoTrip(TODAY), 15, 'traffic', '2026-12-10T06:10:00+08:00'));

  it('shows the delay, the reason and the expected departure of a planned trip', () => {
    const w = mount(ParentTrip, {
      props: { trip: delayed, now: () => '2026-12-10T06:11:00+08:00' }
    });
    const banner = w.find('[data-testid="parent-delay"]');
    expect(banner.attributes('role')).toBe('status');
    expect(banner.text()).toContain(
      'The van is running about 15 min late (traffic). Sent by the driver at 06:10.'
    );
    expect(w.find('[data-testid="parent-delay-expected"]').text()).toBe(
      'Expected departure about 06:45 (scheduled 06:30).'
    );
  });

  it('shows "back on schedule" after the driver clears it, and nothing once the trip ended', () => {
    const cleared = unwrap(postDelay(delayed, 0, 'other', '2026-12-10T06:20:00+08:00'));
    const w = mount(ParentTrip, { props: { trip: cleared } });
    expect(w.find('[data-testid="parent-delay"]').text()).toBe(
      'The driver says the van is back on schedule (sent 06:20).'
    );
    expect(w.find('[data-testid="parent-delay-expected"]').exists()).toBe(false);
    const running = unwrap(startTrip(delayed, '2026-12-10T06:45:00+08:00'));
    const ended = unwrap(endTrip(running, '2026-12-10T07:15:00+08:00'));
    expect(
      mount(ParentTrip, { props: { trip: ended } })
        .find('[data-testid="parent-delay"]')
        .exists()
    ).toBe(false);
  });

  it('a running trip shows the delay without an expected departure', () => {
    const running = unwrap(startTrip(delayed, '2026-12-10T06:45:00+08:00'));
    const w = mount(ParentTrip, { props: { trip: running } });
    expect(w.find('[data-testid="parent-delay"]').exists()).toBe(true);
    expect(w.find('[data-testid="parent-delay-expected"]').exists()).toBe(false);
  });

  it('past trips list how many delay notices were sent', () => {
    const running = unwrap(startTrip(delayed, '2026-12-10T06:45:00+08:00'));
    const again = unwrap(postDelay(running, 10, 'vehicle', '2026-12-10T06:55:00+08:00'));
    const ended = unwrap(endTrip(again, '2026-12-10T07:15:00+08:00'));
    const w = mount(TripHistory, { props: { history: [ended] } });
    expect(w.find('[data-testid="history-delays"]').text()).toBe(
      'Delay notices sent: 2 (latest 06:55)'
    );
  });
});
