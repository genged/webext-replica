import { chromeVersion, type BehaviorStatus } from './status.js';

const SPEC_URL = 'SPEC.md';
/** The list of untested options, where someone reading an error can open it (the package doesn't ship the JSON file). */
export const UNTESTED_URL = 'https://github.com/genged/webext-replica/blob/main/untested-options.json';

/** Thrown when code touches a behavior whose status in SPEC.md is not `verified`. */
export class UnverifiedError extends Error {
  constructor(
    readonly behavior: string,
    readonly status: BehaviorStatus,
    chrome = chromeVersion,
    /** Why, when the behavior is an option without its own row in SPEC.md. */
    reason?: string,
  ) {
    super(
      `chrome.${behavior} is not verified in webext-replica (Chrome ${chrome})\n` +
        (reason ? `  ${reason}\n` : `  Status: ${status} — see ${SPEC_URL}#${behavior}\n`) +
        `  Allow with: replica({ allowUnverified: ['${behavior}'] })`,
    );
    this.name = 'UnverifiedError';
  }
}

/**
 * Thrown when a call uses options of a verified function that no recording uses
 * (untested-options.json), unless allowUnverified names them. `options` are the names to
 * allow them with.
 */
export class UnverifiedOptionsError extends UnverifiedError {
  constructor(
    behavior: string,
    readonly options: string[],
    chrome = chromeVersion,
  ) {
    super(behavior, 'unverified', chrome);
    const names = options.map((o) => (o.startsWith(`${behavior}:`) ? o.slice(behavior.length + 1) : o));
    this.message =
      `chrome.${behavior} is verified in webext-replica (Chrome ${chrome}), but not with ${options.length === 1 ? 'this option' : 'these options'}: ${names.join(', ')}\n` +
      `  No recording shows what Chrome does with ${options.length === 1 ? 'it' : 'them'}, so the replica's answer may be wrong. See ${UNTESTED_URL}\n` +
      `  Allow with: replica({ allowUnverified: [${options.map((o) => `'${o}'`).join(', ')}] })`;
  }
}

/** Thrown when code touches an API, or an option, the fake does not implement. */
export class UnsupportedError extends Error {
  constructor(
    readonly behavior: string,
    /** Why, when the behavior is an option without its own row in SPEC.md. */
    reason?: string,
  ) {
    super(
      `chrome.${behavior} is not supported by webext-replica\n` +
        (reason ? `  ${reason}\n  allowUnverified can't change this: test it in Chrome.` : `  Status: unsupported — see ${SPEC_URL}#${behavior}`),
    );
    this.name = 'UnsupportedError';
  }
}


/**
 * Thrown when code uses a Manifest V2 API or manifest. Chrome removed these from Manifest V3
 * (cases/runtime/namespaces and runtime/namespaces-page record that neither an MV3 service
 * worker nor an MV3 page has them), and webext-replica supports MV3 only.
 */
export class ManifestV2Error extends Error {
  constructor(
    readonly api: string,
    readonly replacement?: string,
  ) {
    super(
      `${api} is a Manifest V2 API. Chrome removed it in Manifest V3, and webext-replica supports MV3 only.` +
        (replacement ? `\n  Use ${replacement} instead.` : '') +
        `\n  Migration guide: https://developer.chrome.com/docs/extensions/develop/migrate`,
    );
    this.name = 'ManifestV2Error';
  }
}
