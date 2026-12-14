# Backend

The Express/Oracle backend entry point is `src/index.cjs`. Start it from the project root with `npm run backend:dev`. Its environment file remains the root `.env` locally and is never bundled into the desktop application. `src/mockApi.cjs` and `src/mockStore.cjs` are explicit development/test modules; production operational reads and writes do not fall back to them.
