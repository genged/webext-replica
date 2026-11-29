import { chromeVersion, type BehaviorStatus } from './status.js';

const SPEC_URL = 'SPEC.md';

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
