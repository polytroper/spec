# Architecture Decision Records

One file per consequential choice. Supersede, don't rewrite.

| ADR | Status | Summary |
| --- | --- | --- |
| [0001](0001-zero-dependency-public-core-and-host-registry.md) | accepted | Keep `spec` zero-dependency and public with host registries outside the repo |
| [0002](0002-dual-serving-and-dev-adapters.md) | accepted | Dual-serve KBs on central console and embeddable `/spec/` dev routes |
| [0003](0003-jsonl-comments-and-ai-endpoints.md) | accepted | Store human comments in `tmp/kb_comments.jsonl` alongside AI-first endpoints |
| [0004](0004-cooldown-fail-open-personal-tool-sync.md) | superseded by [0013](0013-tool-lockfile-and-shared-bare-cache.md) | Sync `vendor/<tool>` submodules cooldown-throttled, fail-open, and unstaged |
| [0005](0005-palette-submodule-and-neutral-fallback.md) | superseded by [0008](0008-adopt-design-and-deprecate-palette.md) | Use `vendor/palette` with an independent WCAG AA dark fallback theme |
| [0006](0006-dev-server-contract-and-live-preview-links.md) | accepted | Define portable dev-server contract and optional `SPEC_DEV_ROUTES_FILE` preview links |
| [0007](0007-adopt-auth-personal-tool-and-origin-delegation.md) | accepted | Add `auth` as a default personal tool and support `SPEC_AUTH_URL` origin delegation |
| [0008](0008-adopt-design-and-deprecate-palette.md) | accepted | Adopt `design` (`vendor/design`) as default personal tool and deprecate `palette` |
| [0009](0009-editable-standard-base-spec.md) | accepted | Add editable Standard Base Spec (`/base`, `/base.md`, `spec base`) and concise UI copy rule |
| [0010](0010-per-page-tab-and-component-ui-specs.md) | accepted | Require per-page, per-tab, and complex component UI specs (`Purpose`, `Expected User Interactions`, `Decision Log`) |
| [0011](0011-native-oidc-auth-and-cf-access-bypass.md) | accepted | Add native OIDC PKCE `S256` auth under `/__auth/*` with file-backed hashed sessions and CF Access bypass support |
| [0012](0012-tilde-prefixed-in-project-tool-routes.md) | accepted | Standardize in-project tool routes on `/~<tool>` (`/~spec/`, `/~auth/*`, `/~design/`), keep `/__auth/*` compat, and `301`-redirect `/~/spec*` |
| [0013](0013-tool-lockfile-and-shared-bare-cache.md) | accepted | Replace `vendor/<tool>` `.gitmodules` with `spec.tools.lock.json` and shared depth-1 bare cache |
| [0014](0014-adopt-indium-fleet-design-system.md) | accepted | Adopt Indium fleet design system, unauthenticated `/~design` assets, shared fleet icons, and embedded `/~spec/` fallback safety |
| [0015](0015-reverse-index-resolver-and-knowledge-contract.md) | accepted | Zero-dependency reverse-index resolver, `schemaVersion: 1` contract, `spec context`, `spec check --base`, `Detached` anchoring, `dash` handoff, and local `spec decide` |
