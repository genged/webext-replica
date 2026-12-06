import { defineCase } from '../../harness/case.js';
import { conditionsSteps } from './conditions-steps.js';

/** declarativeNetRequest/conditions with dynamic rules: the same conditions and requests. */
export default defineCase('declarativeNetRequest/conditions-dynamic', conditionsSteps('Dynamic'));
