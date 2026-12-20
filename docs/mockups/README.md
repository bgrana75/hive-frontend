# Mock-ups (reference only)

Exports of the screens the owner approved on the design canvas. They are **reference for layout, spacing and
composition**, not code to copy: they are static design files with inline styles and placeholder data.

| File | Screen | Theme shown |
|---|---|---|
| `home-feed.night.dc.html` | Posts home feed | Night (the default) |
| `community.light.dc.html` | Community page | Light |
| `post.light.dc.html` | Post page with comments | Light |
| `snaps.light.dc.html` | Snaps timeline | Light |
| `mobile-feed.night.dc.html`, `mobile-post.night.dc.html`, `mobile-snaps.night.dc.html` | Phone layouts (390px), approved 2026-12-19 | Night |

The markup inside `<x-dc>` is plain HTML with inline styles; `{{ … }}` holes and `<sc-for>` / `<sc-if>` are the
design tool's template syntax, and the data is in the script at the end of each file. Colours for both themes are
in `docs/UI_DESIGN.md`, which wins over anything in these files. Like counts are illustrative.

`dev-ui/` holds small screenshots of `/dev/ui` (the built component kit, task 0.3) in both themes, desktop and 390px.

`built/` holds screenshots of the built Posts home feed (production build, real data from the mirror,
2026-12-20): Night and Light at 1280px and 390px, and a "not built yet" page. Compare them with the mock-ups above.
