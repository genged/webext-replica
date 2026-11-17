import { defineCase } from '../../harness/case.js';
import { runSequence, sequence } from '../../harness/generate.js';

export default defineCase('generated/tabs-seq-2', (chrome, t) => runSequence(chrome, t, sequence(2, 25)));
