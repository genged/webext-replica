import { defineCase } from '../../harness/case.js';
import { runSequence, sequence } from '../../harness/generate.js';

export default defineCase('generated/windows-seq-6', (chrome, t) => runSequence(chrome, t, sequence(100 + 6, 30, { windows: 2 }), { windows: 2 }));
