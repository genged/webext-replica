/** chrome.alarms, driven by the virtual clock (replica.clock). Verified by cases/alarms/*. */
import type { Browser } from './browser.js';

interface Alarm {
  name: string;
  scheduledTime: number;
  periodInMinutes?: number;
  persistAcrossSessions: boolean;
}

interface CreateInfo {
  name?: string;
  when?: number;
  delayInMinutes?: number;
  periodInMinutes?: number;
  persistAcrossSessions?: boolean;
}

export class AlarmState {
  alarms = new Map<string, Alarm>();
}

export function createAlarmsApi(b: Browser, s: AlarmState) {
  const api = b.api.bind(b);
  const out = (a: Alarm): chrome.alarms.Alarm => ({ ...a });
  return {
    create: api('alarms', 'create', (name: string | undefined, info: CreateInfo) => {
      if (info.when === undefined && info.delayInMinutes === undefined && info.periodInMinutes === undefined) {
        throw new Error('Must set at least one of when, delayInMinutes, or periodInMinutes.');
      }
      // alarms/name-in-info: the name is the argument or alarmInfo.name, never both (not even
      // twice the same, or an empty one).
      if (name != null && info.name !== undefined) throw new Error('Cannot set alarm name in both separate argument and object form.');
      const key = name ?? info.name ?? '';
      const when = info.when ?? b.now + (info.delayInMinutes ?? info.periodInMinutes ?? 0) * 60_000;
      // alarms/create-get-clear: persistAcrossSessions defaults to true.
      const alarm: Alarm = { name: key, scheduledTime: when, persistAcrossSessions: info.persistAcrossSessions ?? true };
      if (info.periodInMinutes !== undefined) alarm.periodInMinutes = info.periodInMinutes;
      s.alarms.set(key, alarm);
      // alarms/fire, alarms/validation: an alarm already due fires on a later task, not inside create().
      if (when <= b.now) b.network(() => fireDue(b, s));
      return undefined;
    }),
    get: api('alarms', 'get', (name?: string) => {
      const a = s.alarms.get(name ?? '');
      return a ? out(a) : undefined;
    }),
    getAll: api('alarms', 'getAll', () => [...s.alarms.values()].map(out)),
    clear: api('alarms', 'clear', (name?: string) => s.alarms.delete(name ?? '')),
    // alarms/create-get-clear: since Chrome 157, clearAll resolves undefined (153 resolved true).
    clearAll: api('alarms', 'clearAll', () => {
      s.alarms.clear();
      return undefined;
    }),
    onAlarm: b.event('alarms.onAlarm'),
  };
}

function fireDue(b: Browser, s: AlarmState) {
  for (;;) {
    const due = [...s.alarms.values()].filter((a) => a.scheduledTime <= b.now).sort((x, y) => x.scheduledTime - y.scheduledTime)[0];
    if (!due) return;
    const fired = { ...due };
    if (due.periodInMinutes) due.scheduledTime = Math.max(due.scheduledTime + due.periodInMinutes * 60_000, b.now + 1);
    else s.alarms.delete(due.name);
    b.event('alarms.onAlarm').dispatch(fired);
  }
}

/** Advance virtual time, firing alarms in scheduled order. */
export function advanceClock(b: Browser, s: AlarmState, ms: number) {
  const end = b.now + ms;
  for (;;) {
    const next = [...s.alarms.values()].filter((a) => a.scheduledTime <= end).sort((x, y) => x.scheduledTime - y.scheduledTime)[0];
    if (!next) break;
    b.now = Math.max(b.now, next.scheduledTime);
    fireDue(b, s);
  }
  b.now = end;
  for (const hook of b.clockHooks) hook();
}
