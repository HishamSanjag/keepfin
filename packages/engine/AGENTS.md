# packages/engine: the engine the Windows app and Keepfin Server share

Plain Node, no Electron: engine (`engine/`), queue (`manager.ts`), library (`library/`), copies (`copies/`, `copiesHost.ts`), devices (`net/`), the SQL store (`store/`, `sqlstate/`, `merge/`), cloud copies (`cloud/`). The shells that start it are `apps/desktop` (Electron) and `apps/server`; the map is in `ARCHITECTURE.md`.

- **Nothing here imports Electron or an app.** Everything platform-specific is handed in by the shell as a `Platform` (`platform.ts`). `npm run check` fails otherwise (`scripts/check/check-boundaries.mjs`).
- **Decisions live in the core** (`packages/shared/core/*` adapters). Don't write a rule here that the phone also needs; put it in `core/`.
- **The renderer sends structured requests only** (`packages/shared/contracts.ts`), never paths or command-line arguments. Main re-validates every path.
- **Small files.** `npm run check` fails when a file passes its limit (`scripts/check/big-files.json`). New features go in new files: `manager/`, `library/parts/` and `copiesHost/` hold the parts of the three big classes, each reached through its core interface.
- **Tests** sit next to the code (`*.test.ts`) and are found automatically. `scale.test.ts` files run with `npm run test:slow`.

Checks: `npm run check`, then `npm run engine:test` for engine changes and `npm run desktop:test` for packaging.
