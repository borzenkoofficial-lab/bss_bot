# BSS global interface redesign

Date: 2026-12-27
Scope: customer-facing mini-app and administrator workspace.

## Intent

Make BSS feel like a credible, direct construction and finishing team rather than a generic template. Visitors should understand the services, see evidence of completed work, and send a useful project request quickly. Administrators should be able to process requests and maintain the portfolio without visual inconsistency.

## Product truths to preserve

- BSS provides demolition, laminate installation, self-leveling floors, finishing and electrical work; tool and equipment rental are planned.
- The crew works directly with customers, with its own team and tools; no intermediary positioning.
- Primary geography is Moscow and the Moscow region; other locations by agreement.
- The app is mobile-first and is used in Telegram/iPhone contexts.
- Existing project photography and case descriptions are real proof and must remain the source of truth.
- Existing request, customer authentication, request history, portfolio upload/edit/publish, photo viewing, and review submission/moderation behavior must remain intact.

## Visual direction

A crafted editorial construction identity: warm milky background, paper-white surfaces, graphite typography, and a controlled palette of muted amber, lavender, powder blue and dusty rose. Colors have roles: amber for primary action, soft category colors for service families and selected states, neutrals for structure. No arbitrary rainbow distribution.

Typography is compact and legible, with a clear headline scale and disciplined body copy. Real project photographs lead the portfolio. Geometry is simple and consistent; depth is restrained and earned. No decorative glass blur, gratuitous gradients, glowing effects, floating shapes, excessive pills, emoji icons, or motion on every component.

## Customer app

- Rebuild the first viewport hierarchy around the BSS proposition, direct contact and clear primary action.
- Keep Moscow time, date and week calendar as a compact useful dispatch element, not as the only hero message.
- Present services with consistent, category-specific color and clear descriptions; disabled planned services must remain visibly unavailable.
- Turn recent projects into visual proof using existing real gallery assets.
- Make the portfolio image-led, filterable, readable and easy to inspect full-size.
- Clarify review score, review count, review cards and the submission path without fabricating ratings.
- Keep the customer profile, auth, request history, and request form easy to navigate.
- Preserve bottom navigation and Telegram/iOS safe-area behavior.
- Recompose for wider browser windows rather than stretching the phone layout.

## Admin workspace

- Establish a clear operations layout: login, overview counts, request filters, request details/status controls, portfolio editor/media, and review moderation.
- Use one component language for buttons, fields, status labels, cards and empty/loading/error states.
- Keep forms dense enough for work but comfortable on iPhone.
- Preserve all current moderation, upload, publish, delete and request-status actions.

## Technical constraints

- Keep the current static HTML/CSS/JavaScript deployment and Vercel API routes; no framework migration or dependency installation.
- Preserve DOM IDs, data attributes, inline event hooks, API paths and request payload shapes unless a behavior change is explicitly required.
- Prefer a consolidated token layer and targeted markup improvements over another pile of override CSS.
- Do not modify backend routes, database behavior, credentials, or Telegram integration as part of this visual redesign.

## Success criteria

- The first viewport identifies BSS, its main work and how to contact it within seconds.
- Customer app and admin share a coherent visual language while respecting their different tasks.
- Portfolio evidence is prominent and photographs open reliably.
- No existing customer or admin workflow regresses.
- Mobile widths around 360–430 px work without horizontal overflow; wider screens use available space intentionally.
- Reduced-motion, keyboard focus, readable contrast and iOS form sizing remain supported.

## Approaches considered

1. **Refine current static app in place (selected):** preserve all existing routes and behavior, replace the fragmented visual hierarchy with a coherent token and component system, and improve the key screen compositions. Lowest regression risk and fastest route to a meaningful quality jump.
2. **Rebuild the frontend in React:** cleaner component architecture, but adds migration scope and regression risk without being necessary for the requested visual outcome. Deferred.
