<!-- sources: src/server/render.mjs, src/server/styles.mjs, src/server/client.mjs, src/server/server.mjs, src/theme/palette.mjs -->

# spec UI Overview

`spec` renders four responsive dark-mode surfaces driven exclusively by semantic CSS custom properties:

1. **Fleet Console (`/`)** — Lists all registered projects with ownership pills, enabled tool tags, doc/open-comment counts, optional live dev-preview pills (when `SPEC_DEV_ROUTES_FILE` is configured), live filter, and links to `Open KB`, `index.json`, and `llms.txt`.
2. **3-Column KB Reader (`/<slug>/` & `/~/spec/`)** — Sticky left nav tree with live filter and ADR group, centered rendered GFM document with breadcrumbs, `<figure>` screenshots, AI endpoint links, optional active dev-preview links (central mode when `SPEC_DEV_ROUTES_FILE` is configured), and git freshness footers, plus a sticky right comments rail with inline selection commenting and Resolve/Reopen actions.
3. **Setup & Onboarding Wizard (`/setup`)** — Discovers local repositories, inspects AI context and stack, picks personal tools (`spec`, `audit`, `design`, `auth`) with ownership-aware defaults, scaffolds non-destructively, and outputs a copyable AI Synthesis Prompt.
4. **Standard Base Spec (`/base`)** — Clean `View` / `Edit` interface for the shared baseline spec inherited by all projects (backed by `docs/base-spec.md` with live host override at `~/.config/spec/base-spec.md`), plus raw `/base.md` and `Reset to default`.

## Screenshots

- Fleet console (desktop 1280×800):
  ![Fleet console on desktop](screenshots/fleet-desktop.png)
- Fleet console (mobile 375×812):
  ![Fleet console on mobile](screenshots/fleet-mobile.png)
- KB reader `/spec/` (desktop 1280×800):
  ![KB reader on desktop](screenshots/kb-desktop.png)
- KB reader `/spec/` (mobile 375×812):
  ![KB reader on mobile](screenshots/kb-mobile.png)
- Setup wizard `/setup` (desktop 1280×800):
  ![Setup wizard on desktop](screenshots/setup-desktop.png)
- Setup wizard `/setup` (mobile 375×812):
  ![Setup wizard on mobile](screenshots/setup-mobile.png)
