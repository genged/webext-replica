import { defineCase } from '../../harness/case.js';
import { redirectsSteps } from './redirects-steps.js';

/** Where redirect rules send real page loads: URL transforms, regex substitutions, the request's own URL. */
export default defineCase('declarativeNetRequest/redirects', redirectsSteps('Session'));
