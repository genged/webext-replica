/** chrome.alarms, driven by the virtual clock (replica.clock). */
import type { Browser } from './browser.js';

interface Alarm {
  name: string;
  scheduledTime: number;
  periodInMinutes?: number;
  persistAcrossSessions: boolean;
}

interface CreateInfo {
  when?: number;
  delayInMinutes?: number;
  periodInMinutes?: number;
  persistAcrossSessions?: boolean;
}

export class AlarmState {
  alarms = new Map<string, Alarm>();
}

export function createAlarmsApi(b: Browser, s: AlarmState) {
  const out = (a: Alarm): chrome.alarms.Alarm => ({ ...a });
  return {
    create: b.plain('alarms.create', (nameOrInfo?: string | CreateInfo, maybeInfo?: CreateInfo) => {
      const name = typeof nameOrInfo === 'string' ? nameOrInfo : '';
      const info = (typeof nameOrInfo === 'string' ? maybeInfo : nameOrInfo) ?? {};
      const when = info.when ?? b.now + (info.delayInMinutes ?? info.periodInMinutes ?? 0) * 60_000;
      s.alarms.set(name, { name, scheduledTime: when, persistAcrossSessions: info.persistAcrossSessions ?? false, ...(info.periodInMinutes !== undefined ? { periodInMinutes: info.periodInMinutes } : {}) });
      return undefined;
    }),
    get: b.plain('alarms.get', (name = '') => {
      const a = s.alarms.get(name);
      return a ? out(a) : undefined;
    }),
    getAll: b.plain('alarms.getAll', () => [...s.alarms.values()].map(out)),
    clear: b.plain('alarms.clear', (name = '') => s.alarms.delete(name)),
    clearAll: b.plain('alarms.clearAll', () => {
      const had = s.alarms.size > 0;
      s.alarms.clear();
      return had;
    }),
    onAlarm: b.event('alarms.onAlarm'),
  };
}

/** Advance virtual time, firing alarms in scheduled order. */
export function advanceClock(b: Browser, s: AlarmState, ms: number) {
  const end = b.now + ms;
  for (;;) {
    const due = [...s.alarms.values()].filter((a) => a.scheduledTime <= end).sort((x, y) => x.scheduledTime - y.scheduledTime)[0];
    if (!due) break;
    b.now = Math.max(b.now, due.scheduledTime);
    if (due.periodInMinutes) due.scheduledTime += due.periodInMinutes * 60_000;
    else s.alarms.delete(due.name);
    b.event('alarms.onAlarm').dispatch({ ...due, scheduledTime: b.now });
  }
  b.now = end;
}
