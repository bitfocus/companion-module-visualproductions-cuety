# companion-module-visualproductions-cuety

Companion module for the Visual Productions Cuety LPU-1 and LPU-2. Requires Companion 5.1 or later.

See [HELP.md](./companion/HELP.md), [CHANGELOG.md](./companion/CHANGELOG.md) and [LICENSE](./LICENSE).

## Development

Requires Node.js 26 and Yarn 4 (via corepack).

- `yarn install` installs what is needed
- `yarn test` runs the tests, which use fake LPUs
- `yarn format` formats the code
- `yarn package` builds the package to import in Companion

`src/protocol.js` has the LPU-2's documented protocol. `src/app-protocol.js` has the one of the Cuety app. Visual Productions doesn't document that, so [docs/app-protocol.md](./docs/app-protocol.md) describes what was found out about it. Be careful when trying unknown messages with that one: some of them delete playbacks or cues straight away.
