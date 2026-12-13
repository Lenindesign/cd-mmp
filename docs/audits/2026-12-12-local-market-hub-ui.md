# Local Market Hub UI audit

**Date:** December 12, 2026  
**Surface:** Local Market Hub, 2026 Honda CR-V, Miami, new inventory, 25-mile search  
**User goal:** Understand local inventory, compare asking prices, and decide what to investigate next.

## Audit scope

Reviewed the rendered desktop Hub from the inventory/map view through the price summaries, individual vehicle shortlist, market movement, expert guidance, listing cards, nearby context, and methodology section. The screenshots for these steps were captured from the current local page and are visible in the audit conversation above.

## Step list

1. **Inventory, map, and chart — Mixed.** The primary map/list workflow is immediately available and makes the local area concrete. However, the three-pane map, dealer details, and chart compete for attention, and the chart starts near the fold with little visible breathing room.
2. **Market summary and price context — Needs simplification.** The snapshot, eight-cell market grid, “What should I pay?” table, and verdict repeat inventory counts and price measures. The user must reconcile several numbers before reaching a useful takeaway.
3. **Shortlist, market movement, and expert guidance — Mixed.** The vehicle table has useful comparison fields, and the 30/90/12-month control makes the time window explicit. The movement section repeats current inventory and listing age from the earlier summary, while “0 price reductions” and “no dated price changes” need clearer distinction.
4. **Listing cards, nearby context, and methodology — Mixed.** The cards provide photos and seller context, and the lower guidance helps explain limits. Each visible listing card also shows an unexplained “0” beside the dealer distance, which looks like missing or unlabeled data. Reaching the later sections requires substantial scrolling.

## Strengths

- The Hub gives users a practical path from local listings to dealer, map, price, and vehicle details in one place.
- The selected ZIP, radius, and condition are visible, and the map shows the search circle.
- Vehicle comparison separates asking price from reported MSRP context and includes mileage, dealer distance, and time on lot where available.
- The page states that asking prices are not sale prices and avoids presenting the price gap as guaranteed savings.
- The sticky footer keeps the primary inventory action and local price summary reachable.

## UX risks

- **Repeated information increases scan time.** Inventory totals, average and lowest asks, price gap, and lot age appear in multiple neighboring sections. The repetition makes the page feel longer without adding much insight.
- **The chart can be hard to interpret for new inventory.** Many new listings sit at or near a zero MSRP difference, so dots cluster along the same line. The axis and legend remain technically correct but provide limited separation between listings in this state.
- **“0” values on listing cards are unexplained.** The visible cards show a standalone zero near dealer/distance information. Users may read it as a rating, review count, or missing field.
- **The page has competing scroll regions.** The main page scrolls alongside the dealer list and selected-dealer inventory panes. It is easy to move the wrong region when exploring listings.
- **The floating chat button and fixed footer occupy the same lower-right area.** They remain distinct in the captured desktop state, but the available space may become tight at narrower widths or high zoom.

## Accessibility risks

- The filter row contains many compact controls. At narrower widths, verify that labels remain associated with inputs and that controls reflow without horizontal scrolling.
- The selected dealer, map markers, listing cards, and chart points need a clear, consistent keyboard focus order. The visible interface alone cannot confirm this behavior.
- The standalone “0” on listing cards has no clear label in the captured view or accessibility text; provide a label or remove it if it is not meaningful.
- The sticky footer and chat launcher should be checked at 200% zoom and with keyboard focus to ensure they do not obscure content or trap focus.

## Highest-value improvements

1. **Create one market summary, then make each later section add something new.** Keep the verdict and a compact set of headline signals near the top. Remove or collapse repeated average/lowest/gap/lot-age figures from later sections unless they support a specific action.
2. **Give the page a small section navigator.** Add anchored links for Inventory, Price context, Compare vehicles, Market movement, and Guidance. Keep it visually quiet and sticky only while scrolling the long analysis sections.
3. **Adapt the chart to the inventory condition.** For new vehicles, prioritize asking price versus MSRP and available incentives; for used vehicles, use asking price versus mileage and condition/history. When values cluster, explain the limited spread and offer the table as an alternate view.
4. **Clarify listing-card metadata.** Identify the zero field, label it if useful, or remove it. Keep rating/review information explicitly labeled and separate from save or comparison actions.
5. **Reduce nested scrolling friction.** Make the dealer list and inventory panes visually distinct, keep their scroll areas obvious, and consider a single primary scroll area on smaller screens.
6. **Use progressive detail for negotiation guidance.** Show a few decision-ready findings first, then let users expand the supporting measures and caveats.

## Evidence limits

This is a desktop visual and accessibility-tree audit of the current local view. I did not test keyboard-only navigation, screen readers, 200% zoom, narrow mobile widths, every filter combination, or the loading and empty states. The screenshots were captured in the browser during this audit and are visible in the conversation; this audit note does not bundle the image files.

