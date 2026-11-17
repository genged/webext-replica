import { defineCase } from '../../harness/case.js';

/** The same, for the minimal extension (storage + one host permission, no tabs). */
export default defineCase(
  'runtime/namespaces-minimal',
  async (chrome, t) => {
    t.record('chrome keys', Object.keys(chrome).sort());
  },
  { extension: 'minimal' },
);
