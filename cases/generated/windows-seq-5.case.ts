import { defineCase } from '../../harness/case.js';
import { runSequence, sequence } from '../../harness/generate.js';

export default defineCase('generated/windows-seq-5', (chrome, t) => runSequence(chrome, t, sequence(100 + 5, 30, { windows: 2 }), { windows: 2 }));
