import { defineCase } from '../../harness/case.js';
import { runSequence, sequence } from '../../harness/generate.js';

export default defineCase('generated/tabs-seq-6', (chrome, t) => runSequence(chrome, t, sequence(6, 25)));
