# BSS global redesign — implementation plan

Date: 2026-12-27
Design: `docs/superpowers/specs/2026-12-27-bss-global-redesign-design.md`

## Task 1 — Establish the design system
- Inspect existing styles and preserve every behavior hook.
- Add a consolidated final token layer for color roles, typography, spacing, radius, borders, shadows and focus.
- Remove the accumulated duplicate selector overrides where safe; do not delete existing functional CSS blindly.
- Add responsive foundations for compact mobile, tablet and desktop layouts.
- Verify selectors for focus-visible, disabled, loading, reduced-motion and iOS form sizing.

## Task 2 — Recompose the customer home screen
- Add a clear BSS proposition and direct-contact action to the first viewport.
- Keep the clock/date/week calendar as a compact dispatch element.
- Rework trust strip and services into one consistent visual hierarchy.
- Keep service actions and planned/disabled service behavior unchanged.
- Improve project preview and review overview without fabricating evidence.

## Task 3 — Improve customer service, portfolio and profile screens
- Make service detail screens clearer and request actions consistent.
- Improve portfolio filters, image cards, project details and full-size photo viewing.
- Improve profile/auth/history and request form layout, labels, focus and error/success feedback.
- Preserve IDs, API payloads, and event handlers.

## Task 4 — Rework administrator workspace
- Improve login, overview, request queue, status controls, project editor/media upload and review moderation.
- Use shared color/status tokens and consistent control sizes.
- Preserve all admin API calls and existing data contracts.

## Task 5 — Verify
- Run static checks for duplicate IDs, broken internal references, missing assets and malformed HTML/JS where possible.
- Inspect current deployment and new preview deployment.
- Check mobile and wide-screen layouts where browser capture is available.
- Smoke-test public reviews/projects/health endpoints and confirm admin remains protected.
- Report any checks that cannot be performed; do not claim iPhone testing without it.
