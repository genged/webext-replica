import { defineCase } from '../../harness/case.js';
import { conditionsSteps } from './conditions-steps.js';

/** Every rule condition, each against requests that differ only in what the condition reads. */
export default defineCase('declarativeNetRequest/conditions', conditionsSteps('Session'));
