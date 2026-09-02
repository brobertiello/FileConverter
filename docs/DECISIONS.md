# Decision log

Short records of choices that are not obvious from the code. Locked decisions from
`CONVERTER_HANDOFF.md` §2 are not repeated here. Newest at the bottom.

## D1 — Independent repo, GitHub Actions, self-contained droplet deploy

The current brobertiello.com site (a GitLab-deployed monorepo) is outdated and will be replaced
by a new site with a different architecture and design. The future shape is one droplet hosting
several subdomains, each in its own GitHub repo, independently deployable. This project is
therefore built standalone: its own private GitHub repo, its own workflow, its own droplet
directory (`~/sites/convert`), its own host nginx file, and images in its own GitHub Container
Registry. The only coupling to the old site is port allocation: 3003/3013 avoid its
3000–3002/3010–3012, and `convert.` avoids its `app.` subdomain. Integration with the new site
comes later, ideally by moving TLS and routing to a shared edge proxy (see `docs/DEPLOYMENT.md`).

## D2 — TypeScript 5.9, not 7.0

TypeScript 7 (the native compiler) is the npm `latest`, but typescript-eslint and other tooling
still target the JavaScript API. Pinned to `~5.9.3`; revisit once `typescript-eslint` declares
support for 7.

## D3 — `motion` is the package name for Framer Motion

Framer Motion ships as `motion` (the `framer-motion` name is a legacy alias at the same
version). Import from `motion/react`.

## D4 — Tailwind 4 through the Vite plugin

Needs no config file and does not constrain the design direction, which is still open and will
eventually follow the new site's visual language. Component classes (`btn-primary`, `btn-ghost`)
are defined once in `src/index.css`.

## D5 — Handler interface refinements

Compared with the handoff sketch: `convert(input, output, options, onProgress)` takes the
target MIME; `isSupported(pair)` is per input/output pair; manifests (light) are separated from
handlers (lazy); `strategy` is a separate field from `cost` and is what the planner sorts on;
results carry `warnings`. See `docs/ARCHITECTURE.md`.

## D6 — Errors cross the worker boundary as data

`WorkerOutcome` is `{ ok, result } | { ok, error }`. Structured cloning drops class identity, so
throwing across Comlink would lose `code`. The pool still throws for genuine worker crashes.

## D7 — Two TypeScript programs (DOM vs WebWorker)

`lib.dom` and `lib.webworker` conflict when combined, so worker entry files compile under
`tsconfig.worker.json` and everything else under `tsconfig.app.json`. Shared code compiles under
both, which doubles as a guard against DOM use in handlers. Test files and config files compile
under `tsconfig.node.json`.

## D8 — Isolation headers live in the container's nginx

COOP/COEP/CORP/CSP are set by `nginx/isolation-headers.conf` inside the image, not by the
droplet's host nginx, so they ship with the build, are testable with `docker compose up`, and
cannot be lost by a host config edit. The host block must not use `add_header`. The deploy
workflow curls the live site and fails if the COEP header is missing.

## D9 — Playwright runs against the production build, in CI too

`vite preview` of `dist/` with the same COOP/COEP headers, so worker bundling and isolation are
tested as deployed. Chromium by default, on every push; WebKit tests are opt-in via the `@webkit`
tag. The smoke test also asserts that no non-GET or cross-origin request happens during a
conversion, which is the privacy claim in executable form.

## D10 — Object URLs are memoised per Blob, not created in effects

`eslint-plugin-react-hooks` v7 forbids synchronous `setState` in effects, and creating URLs in
`useMemo` is impure. A module-level `WeakMap<Blob, string>` keeps render idempotent; the URL is
revoked on unmount.

## D11 — Fixtures are committed

Small samples live in `fixtures/` and are read by unit tests from disk and uploaded by Playwright.
Keep each one as small as its purpose allows; never commit personal media.

## D12 — Legal gate defaults

`hevc-encode: true`, `aac-encode: true`, `heic-encode: false`. Recommendation only; Brandon
confirms (handoff §8 is explicitly not legal advice).

## D13 — ES-format module workers

`worker.format = 'es'` in Vite so handlers can be `import()`ed inside workers. Requires module
worker support (Chrome 80+, Safari 15+, Firefox 114+), which is a lower bar than WebCodecs anyway.

## D14 — Node 22 in the Docker build

Vite 8 requires Node 20.19+ or 22.12+, so the image builds on `node:22-alpine`. `.nvmrc` says 22.

## D15 — One workflow DAG, GHCR, and no long-lived credentials on the droplet

Tests, build, and deploy are one workflow so a deploy cannot outrun the tests. Images go to the
repo's own GitHub Container Registry and are pulled on the droplet with the job's short-lived
`GITHUB_TOKEN`, followed by `docker logout`. The only standing secrets are the SSH key, host, and
user; the droplet keeps no registry token.
