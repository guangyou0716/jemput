import { summarize, tripReport, type Trip } from '../domain';
import { hhmm, t, type MessageKey } from '../i18n';
import { toCsv } from './csv';

/**
 * A past trip as CSV in the current language: a few header lines (route, date, times, counts),
 * a blank line, then one row per child in route order. Times are HH:MM Malaysia time.
 */
export function tripCsv(trip: Trip, stopNames: Record<string, string> = {}): string {
  const s = summarize(trip);
  const time = (at?: string) => (at ? hhmm(at) : '');
  const rows: (string | number)[][] = [
    [t('export.route'), trip.routeName],
    [t('export.date'), trip.date],
    [t('export.started'), time(trip.startedAt)],
    [t('export.ended'), time(trip.endedAt)],
    ...(trip.cancelledAt && trip.cancelReason
      ? [
          [t('export.cancelled'), time(trip.cancelledAt)],
          [t('export.cancel_reason'), t(`cancel.reason.${trip.cancelReason}` as MessageKey)]
        ]
      : []),
    [t('driver.count_dropped'), s.droppedOff],
    [t('driver.count_absent'), s.absent],
    [t('driver.count_not_riding'), s.notRiding],
    [],
    [
      t('export.child'),
      t('export.stop'),
      t('export.state'),
      t('export.boarded_at'),
      t('export.dropped_at'),
      t('export.absent_at'),
      t('export.not_riding_at')
    ]
  ];
  for (const r of tripReport(trip)) {
    rows.push([
      r.name,
      stopNames[r.stopId] ?? r.stopId,
      r.state !== 'expected'
        ? t(`parent.state.${r.state}` as MessageKey)
        : trip.status === 'cancelled'
          ? t('state.no_trip')
          : t('history.unmarked'),
      time(r.boardedAt),
      time(r.droppedOffAt),
      time(r.absentAt),
      time(r.notRidingAt)
    ]);
  }
  return toCsv(rows);
}

/** File name for a trip's CSV: jemput-<date>-<route id>-<HHMM started>.csv (only safe characters). */
export function tripCsvFileName(trip: Trip): string {
  const start = trip.startedAt ? `-${hhmm(trip.startedAt).replace(':', '')}` : '';
  const route = trip.routeId.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 40);
  return `jemput-${trip.date}-${route}${start}.csv`;
}

/** Starts a download of `text` as a file (a Blob link; nothing leaves the device). */
export function downloadText(
  fileName: string,
  text: string,
  type = 'text/csv;charset=utf-8'
): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  // Revoke after the click has been handled so the download is not cancelled.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
