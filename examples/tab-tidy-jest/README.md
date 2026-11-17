# tab-tidy, tested with Jest

The same demo extension as [`../tab-tidy`](../tab-tidy), with its tests written for Jest
(ts-jest, CommonJS). The configuration is all in [`jest.config.cjs`](jest.config.cjs):

```js
const { replica } = require('webext-replica/jest');

module.exports = replica(
  { manifest: './manifest.json', background: './src/background.ts', chrome: 'stable' },
  { preset: 'ts-jest', testEnvironment: 'node' },
);
```

Run it from the repository root (it tests the built package):

```bash
npm run test:examples
```
