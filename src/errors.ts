import type { BehaviorStatus } from './status.js';

const SPEC_URL = 'SPEC.md';

/** Thrown when code touches a behavior whose status in SPEC.md is not `verified`. */
export class UnverifiedError extends Error {
  constructor(
    readonly behavior: string,
    readonly status: BehaviorStatus,
    chrome = currentChrome(),
  ) {
    super(
      `chrome.${behavior} is not verified in webext-replica (Chrome ${chrome})\n` +
        `  Status: ${status} — see ${SPEC_URL}#${behavior}\n` +
        `  Allow with: replica({ allowUnverified: ['${behavior}'] })`,
    );
    this.name = 'UnverifiedError';
  }
}

/** Thrown when code touches an API the fake does not implement. */
export class UnsupportedError extends Error {
  constructor(readonly behavior: string) {
    super(
      `chrome.${behavior} is not supported by webext-replica\n` +
        `  Status: unsupported — see ${SPEC_URL}#${behavior}`,
    );
    this.name = 'UnsupportedError';
  }
}

let chromeVersion = 'unknown';
export const setChromeVersion = (v: string) => {
  chromeVersion = v;
};
const currentChrome = () => chromeVersion;
