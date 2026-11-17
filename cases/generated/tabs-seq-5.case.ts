import { defineCase } from '../../harness/case.js';
import { runSequence, sequence } from '../../harness/generate.js';

export default defineCase('generated/tabs-seq-5', (chrome, t) => runSequence(chrome, t, sequence(5, 25)));
