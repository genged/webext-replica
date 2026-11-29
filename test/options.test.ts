import { describe, expect, test } from 'vitest';
import { compareUntested, declaredOptions, functionSchema, misdeclared, pruneUntested, usedOptions } from '../tools/options.js';

const schemas = {
  demo: {
    types: [
      { id: 'Mode', type: 'string', enum: [{ name: 'fast' }, { name: 'slow' }] },
      { id: 'Node', type: 'object', properties: { mode: { $ref: 'Mode', optional: true }, children: { type: 'array', items: { $ref: 'Node' }, optional: true } } },
      { id: 'Area', type: 'object', functions: [{ name: 'get', parameters: [{ name: 'keys', type: 'string', optional: true }] }] },
    ],
    properties: { local: { $ref: 'Area' }, sync: { $ref: 'Area' }, group: { type: 'object', properties: { area: { $ref: 'other.Setting' } } } },
    functions: [
      {
        name: 'run',
        parameters: [
          { name: 'tabId', type: 'integer', optional: true },
          { name: 'node', $ref: 'Node' },
          { name: 'target', optional: true, choices: [{ type: 'string' }, { type: 'object', properties: { id: { type: 'integer' } } }] },
          { name: 'callback', type: 'function' },
        ],
      },
    ],
  },
  other: { types: [{ id: 'Setting', type: 'object', functions: [{ name: 'set', parameters: [{ name: 'details', type: 'object', properties: { value: { type: 'any' } } }] }] }] },
};
const run = functionSchema('demo.run', schemas)!;
const used = (...args: any[]) => [...usedOptions(run, { call: 'demo.run', args, result: null }, schemas)].sort();

describe('option coverage', () => {
  test('lists optional parameters, properties and enum values, through $refs, choices and recursive types', () => {
    expect([...declaredOptions(run, schemas)].sort()).toEqual(['node.children', 'node.mode', 'node.mode=fast', 'node.mode=slow', 'tabId', 'target', 'target.id']);
  });

  test("shared types' functions are listed once, wherever the type is from", () => {
    expect(functionSchema('demo.local.get', schemas)!.key).toBe('demo.Area.get');
    expect(functionSchema('demo.sync.get', schemas)!.key).toBe('demo.Area.get');
    expect(functionSchema('demo.group.area.set', schemas)!.key).toBe('other.Setting.set');
    expect(functionSchema('demo.onEvent', schemas)).toBeUndefined();
  });

  test('matches arguments to parameters when optional ones are skipped, and IDs recorded as placeholders', () => {
    expect(used({ mode: 'fast' })).toEqual(['node.mode', 'node.mode=fast']);
    expect(used('$tab1', { mode: 'slow' }, { id: 3 })).toEqual(['node.mode', 'node.mode=slow', 'tabId', 'target', 'target.id']);
    expect(used({}, 'text')).toEqual(['target']);
  });

  test('null is an absent option', () => {
    expect(used(null, { mode: null }, null)).toEqual([]);
  });

  test("a call that failed doesn't count", () => {
    expect([...usedOptions(run, { call: 'demo.run', args: [{ mode: 'fast' }], error: 'No.' }, schemas)]).toEqual([]);
  });

  test('the gate wants new gaps listed and closed gaps removed; pruning never adds', () => {
    const coverage = new Map([['demo.run', { untested: ['tabId', 'target'] }]]);
    expect(compareUntested(coverage, { 'demo.run': ['tabId', 'target'] })).toEqual([]);
    expect(compareUntested(coverage, { 'demo.run': ['tabId'] })).toEqual([expect.stringContaining('no recording uses target')]);
    const stale = { 'demo.run': ['tabId', 'node.mode'], 'demo.gone': ['x'] };
    expect(compareUntested(coverage, stale)).toHaveLength(3);
    expect(pruneUntested(coverage, stale)).toEqual({ 'demo.run': ['tabId'] });
  });

  test('a coversOptions name that is no option is a problem', () => {
    const coverage = new Map([['tabs.reload', { declared: new Set(['tabId']) }]]);
    const declare = (coversOptions: Record<string, string[]>) => misdeclared(coverage, [{ name: 'a/case', options: { coversOptions } }]);
    expect(declare({ 'tabs.reload': ['tabId'] })).toEqual([]);
    expect(declare({ 'tabs.reload': ['typo'], 'tabs.nope': ['tabId'] })).toHaveLength(2);
  });
});
