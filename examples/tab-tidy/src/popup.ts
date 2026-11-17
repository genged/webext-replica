/** Tab Tidy's popup: shows how many tabs were closed and toggles auto mode. */
import type { Stats } from './background';

export async function loadStats(): Promise<Stats> {
  return chrome.runtime.sendMessage({ type: 'stats' });
}

export async function setAuto(auto: boolean) {
  await chrome.storage.sync.set({ auto });
}
