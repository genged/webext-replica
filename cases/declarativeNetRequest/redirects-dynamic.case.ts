import { defineCase } from '../../harness/case.js';
import { redirectsSteps } from './redirects-steps.js';

/** declarativeNetRequest/redirects with dynamic rules: the same redirects of real page loads. */
export default defineCase('declarativeNetRequest/redirects-dynamic', redirectsSteps('Dynamic'));
