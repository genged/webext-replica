// In your own project: const { replica } = require('webext-replica/jest');
const { replica } = require('../../dist/cjs/jest.js');

module.exports = replica(
  {
    manifest: '../tab-tidy/manifest.json',
    background: '../tab-tidy/src/background.ts',
    chrome: 'stable',
  },
  {
    rootDir: __dirname,
    testEnvironment: 'node',
    transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }] },
    testMatch: ['<rootDir>/test/**/*.test.ts'],
    // Only needed inside this repo, where webext-replica is the build next door.
    moduleNameMapper: {
      '^webext-replica$': '<rootDir>/../../dist/cjs/index.js',
    },
  },
);
