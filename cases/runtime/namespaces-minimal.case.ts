import { defineCase } from '../../harness/case.js';

/** The same, for the minimal extension (storage + one host permission, no tabs). */
export default defineCase(
  'runtime/namespaces-minimal',
  async (chrome, t) => {
    t.record('chrome keys', Object.keys(chrome).sort());
    const c = chrome as any;
    const members: Record<string, string[]> = {};
    for (const ns of Object.keys(chrome).sort()) {
      const v = c[ns];
      if (v && typeof v === 'object') members[ns] = Object.keys(v).sort();
    }
    t.record('members', members);
  },
  { extension: 'minimal' },
);
