<!-- sources: src/server/render.mjs, src/server/styles.mjs, src/server/client.mjs, src/server/server.mjs, src/server/project_handler.mjs, src/theme/palette.mjs, src/theme/fallback.css, design.config.json -->

# Interface Guides

Per-page, per-tab, and complex component specs for `spec`. Copy [`template.md`](template.md) when adding a new surface; see [`MAINTAINING.md`](MAINTAINING.md) for screenshot and verification rules.

| Surface | Route / Scope | Kind | Spec |
| --- | --- | --- | --- |
| Fleet Console | `/` | page | [fleet.md](fleet.md) |
| KB Reader | `/<slug>/*` & `/spec/*` | page | [kb-reader/README.md](kb-reader/README.md) |
| Inline Comments Rail & Composer | KB Reader right rail | component | [kb-reader/inline-comments.md](kb-reader/inline-comments.md) |
| Setup & Onboarding Wizard | `/setup` | page | [setup/README.md](setup/README.md) |
| Onboard Existing Repo tab | `/setup` (`#tab-onboard`) | tab | [setup/onboard-existing-tab.md](setup/onboard-existing-tab.md) |
| Create New Project tab | `/setup` (`#tab-new`) | tab | [setup/create-new-tab.md](setup/create-new-tab.md) |
| Standard Base Spec | `/base` | page | [base-spec/README.md](base-spec/README.md) |
| Base Spec Edit tab | `/base` (`#base-tab-edit`) | tab | [base-spec/editor-tab.md](base-spec/editor-tab.md) |
| Auth Status & Callback | `/__auth/status` | page | [auth-status.md](auth-status.md) |
