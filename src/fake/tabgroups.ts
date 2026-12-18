/**
 * Tab groups: tabs.group / tabs.ungroup and chrome.tabGroups. Verified by cases/tabGroups/basics.
 *
 *  - a new group takes the first color no other group in its window uses, in COLORS order
 *  - grouping moves the tabs next to each other, after the first one; the events come
 *    after the change, in this order: tabs.onUpdated {groupId} for each tab,
 *    tabGroups.onCreated, tabGroups.onUpdated, then tabs.onMoved for the tabs that moved
 *  - a group whose last tab leaves is removed (tabGroups.onRemoved)
 *  - pinning a grouped tab takes it out of its group
 */
import type { Browser, TabState, WindowState } from './browser.js';
import type { TabStrip } from './tabs.js';

/**
 * The order a new group's color is picked in: the first one no other group in the window
 * uses, or the first when all are in use. Since Chrome 159 it starts with blue
 * (tabGroups/colors, tabGroups/basics, tabs/group-window); before, grey first.
 */
export const COLORS = ['blue', 'purple', 'pink', 'red', 'orange', 'yellow', 'green', 'cyan', 'grey'];

export interface GroupState {
  id: number;
  windowId: number;
  title?: string;
  color: string;
  collapsed: boolean;
}

export class GroupStore {
  readonly groups = new Map<number, GroupState>();
}

export function toGroup(g: GroupState): chrome.tabGroups.TabGroup {
  // tabGroups/basics: a new group's title is '' (not absent).
  return { collapsed: g.collapsed, color: g.color, id: g.id, shared: false, title: g.title ?? '', windowId: g.windowId } as chrome.tabGroups.TabGroup;
}

export function createGroupApis(b: Browser, strip: TabStrip, store: GroupStore) {
  const group = (id: number) => {
    const g = store.groups.get(id);
    if (!g) throw new Error(`No group with id: ${id}.`);
    return g;
  };
  const members = (g: GroupState) => strip.window(g.windowId).tabs.filter((id) => b.tabs.get(id)!.groupId === g.id);

  /** Remove groups that lost their last tab. */
  const prune = () => {
    for (const g of [...store.groups.values()]) {
      if (!b.windows.has(g.windowId) || !members(g).length) {
        store.groups.delete(g.id);
        b.event('tabGroups.onRemoved').dispatch(toGroup(g));
      }
    }
  };
  b.groupPrune = prune;

  /** Move tabs (in order) to start at `at` in their window; returns the onMoved events to fire. */
  const place = (tabs: TabState[], at: number) => {
    const moves: Array<[number, { windowId: number; fromIndex: number; toIndex: number }]> = [];
    tabs.forEach((t, i) => {
      const w = strip.window(t.windowId);
      const from = w.tabs.indexOf(t.id);
      let to = at + i;
      if (from < to) to -= 0;
      to = Math.min(to, w.tabs.length - 1);
      if (from === to) return;
      w.tabs.splice(from, 1);
      w.tabs.splice(to > from ? to : to, 0, t.id);
      moves.push([t.id, { windowId: w.id, fromIndex: from, toIndex: to }]);
    });
    return moves;
  };

  /**
   * tabGroups/move-window: a group moved to another window is removed there and created
   * here, not moved (no tabGroups.onMoved, no tabs.onMoved). Its tabs leave last to first,
   * each reported out of its group in a tab that is in no window (index -1), and arrive
   * first to last. If one was its window's active tab, it is the new window's active tab.
   */
  const moveToWindow = (g: GroupState, src: WindowState, target: WindowState, order: TabState[], index: number) => {
    if (target.type !== 'normal') throw new Error('Tabs can only be moved to and from normal windows.');
    b.event('tabGroups.onRemoved').dispatch(toGroup(g));
    g.windowId = target.id;
    store.groups.delete(g.id);
    store.groups.set(g.id, g); // the newest group of its new window
    let active: TabState | undefined;
    for (const t of [...order].reverse()) {
      const wasActive = strip.detach(t, () => {
        t.groupId = -1;
        b.event('tabs.onUpdated').dispatch(t.id, { groupId: -1 }, { ...strip.toTab(t), active: true, selected: true, highlighted: false, index: -1 });
      });
      if (wasActive) active = t;
    }
    const start = index === -1 ? target.tabs.length : Math.min(index, target.tabs.length);
    order.forEach((t, i) => {
      strip.attach(t, target, start + i);
      t.groupId = g.id;
      if (t === active) {
        target.activeTabId = t.id;
        for (const id of target.tabs) b.tabs.get(id)!.highlighted = id === t.id;
      }
      b.event('tabs.onUpdated').dispatch(t.id, { groupId: g.id }, strip.toTab(t));
    });
    if (active) {
      b.event('tabs.onActivated').dispatch({ tabId: active.id, windowId: target.id });
      strip.highlighted(target);
    }
    if (!src.tabs.length) strip.closeWindow(src, false);
    b.event('tabGroups.onCreated').dispatch(toGroup(g));
    b.event('tabGroups.onUpdated').dispatch(toGroup(g));
    return toGroup(g);
  };

  const tabs = {
    group: b.apiOr('tabs', 'group', (opts: { tabIds: number | number[]; groupId?: number; createProperties?: { windowId?: number } }) => {
      const ids = Array.isArray(opts.tabIds) ? opts.tabIds : [opts.tabIds];
      const list = ids.map((id) => strip.tab(id));
      let g: GroupState;
      let created = false;
      if (opts.groupId !== undefined) g = group(opts.groupId);
      else {
        // tabs/group-window: without createProperties.windowId the group is made in the
        // current window, and the tabs move there.
        const w = strip.resolveWindow(opts.createProperties?.windowId);
        if (w.type !== 'normal') throw new Error('Grouping is not supported by tabs in this window.');
        const used = new Set([...store.groups.values()].filter((x) => x.windowId === w.id).map((x) => x.color));
        g = { id: b.id(), windowId: w.id, color: COLORS.find((c) => !used.has(c)) ?? COLORS[0], collapsed: false };
        store.groups.set(g.id, g);
        created = true;
      }
      const w = strip.window(g.windowId);
      const changed = list.filter((t) => t.groupId !== g.id);
      for (const t of list) {
        if (t.windowId !== w.id) strip.moveAcross(t, w, -1);
        t.pinned = false;
        t.groupId = g.id;
      }
      // Make the group contiguous: its tabs follow its first tab, in tab order.
      const order = w.tabs.filter((id) => b.tabs.get(id)!.groupId === g.id).map((id) => b.tabs.get(id)!);
      const start = w.tabs.indexOf(order[0].id);
      const moves = place(order, start);
      for (const t of changed) b.event('tabs.onUpdated').dispatch(t.id, { groupId: g.id }, strip.toTab(t));
      if (created) {
        b.event('tabGroups.onCreated').dispatch(toGroup(g));
        b.event('tabGroups.onUpdated').dispatch(toGroup(g));
      }
      for (const [id, info] of moves) b.event('tabs.onMoved').dispatch(id, info);
      prune();
      return g.id;
    }),
    ungroup: b.apiOr('tabs', 'ungroup', (tabIds: number | number[]) => {
      for (const id of Array.isArray(tabIds) ? tabIds : [tabIds]) {
        const t = strip.tab(id);
        if ((t.groupId ?? -1) === -1) continue;
        t.groupId = -1;
        b.event('tabs.onUpdated').dispatch(t.id, { groupId: -1 }, strip.toTab(t));
      }
      prune();
      return undefined;
    }),
  };

  const tabGroups = {
    TAB_GROUP_ID_NONE: -1,
    get: b.apiOr('tabGroups', 'get', (id: number) => toGroup(group(id))),
    query: b.apiOr('tabGroups', 'query', (q: { windowId?: number; title?: string; color?: string; collapsed?: boolean; shared?: boolean } = {}) => {
      const current = b.lastFocusedWindowId;
      // tabs/group-window: the window that had focus most recently comes first; within a
      // window, groups are in the order they were made there.
      const recency = [...b.focusHistory, b.lastFocusedWindowId];
      const rank = (g: GroupState) => recency.lastIndexOf(g.windowId);
      return [...store.groups.values()]
        .sort((x, y) => rank(y) - rank(x))
        .filter((g) => q.windowId === undefined || g.windowId === (q.windowId === -2 ? current : q.windowId))
        // tabGroups/query-colors: title is a pattern, `*` any run and `?` one character, and
        // case counts ('G-RED' finds no 'g-red').
        .filter((g) => q.title === undefined || titlePattern(q.title).test(g.title ?? ''))
        // tabGroups/query-colors: every color filters alone and with the other filters.
        .filter((g) => q.color === undefined || g.color === q.color)
        .filter((g) => q.collapsed === undefined || g.collapsed === q.collapsed)
        // tabGroups/query-shared: no group here is shared, so `shared: true` finds none.
        .filter((g) => q.shared === undefined || toGroup(g).shared === q.shared)
        .map(toGroup);
    }),
    update: b.apiOr('tabGroups', 'update', (id: number, u: { title?: string; color?: string; collapsed?: boolean }) => {
      const g = group(id);
      if (u.title !== undefined) g.title = u.title;
      if (u.color !== undefined) g.color = u.color;
      if (u.collapsed !== undefined) g.collapsed = u.collapsed;
      // tabGroups/update-colors: onUpdated fires even when nothing changes (the same color,
      // an empty update), and two groups in a window may share a color.
      b.event('tabGroups.onUpdated').dispatch(toGroup(g));
      return toGroup(g);
    }),
    move: b.apiOr('tabGroups', 'move', (id: number, m: { index: number; windowId?: number }) => {
      const g = group(id);
      const w = strip.window(g.windowId);
      const order = members(g).map((x) => b.tabs.get(x)!);
      const target = m.windowId === undefined ? w : strip.resolveWindow(m.windowId);
      if (target !== w) return moveToWindow(g, w, target, order, m.index);
      const at = m.index === -1 ? w.tabs.length - order.length : m.index;
      const moves = place(order, at);
      // tabGroups/move-window: a group that is already there doesn't move, and fires nothing.
      if (!moves.length) return toGroup(g);
      for (const [tid, info] of moves) b.event('tabs.onMoved').dispatch(tid, info);
      b.event('tabGroups.onMoved').dispatch(toGroup(g));
      return toGroup(g);
    }),
    onCreated: b.event('tabGroups.onCreated'),
    onUpdated: b.event('tabGroups.onUpdated'),
    onMoved: b.event('tabGroups.onMoved'),
    onRemoved: b.event('tabGroups.onRemoved'),
  };
  return { tabs, tabGroups };
}

function titlePattern(pattern: string): RegExp {
  const body = [...pattern].map((c) => (c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[.+^${}()|[\]\\]/g, '\\$&'))).join('');
  return new RegExp('^' + body + '$', 's');
}
