# Local Market Hub: product and data methodology

**Status:** implementation note for the current prototype. Verified behavior and outstanding questions are separated below. Update this document when the provider contract or ranking implementation changes.

## Verified in the current implementation

### Data source and search scope

- Live listing requests go through `/.netlify/functions/live-inventory` to the server adapter in `server/liveInventory.ts`. The active provider is Autotrader unless `AUTOTRADER_LIVE_INVENTORY=false`, in which case configured dealer feeds are used.
- Autotrader requests include make, model, the selected model year (exact year by default), ZIP, radius, and listing types. A caller can explicitly request a wider year range. The market service then keeps the requested model year and expected condition for the main current inventory cohort. Dealer distance is recomputed from coordinates when they are valid; otherwise a matching ZIP response can be used for geocoding. Results without verifiable local distance are excluded.
- Autotrader inventory is fetched in sequential 100-record pages, with a hard limit of 3 pages (300 provider records per search). Offsets advance by 100 from the requested starting offset. VIN is the primary duplicate key; provider listing ID, vehicle ID, stock number plus dealer, or the serialized record are fallbacks. A short page ends pagination. A page with no new records stops the request. A later page error preserves prior pages but marks coverage partial; a first-page error remains a request error. The page budget and stops are implemented in `server/autotraderPagination.ts`.
- `totalResultCount` is recomputed from returned, valid-price, VIN-deduplicated eligible listings. It never uses Autotrader's broader `totalResultCount`. If the three-page cap is reached, or a later page fails / makes no progress, `coverage.complete` is false and the Hub says additional matching listings may be available. Larger radii do not promise more inventory; they only allow the provider to search farther away. Ordering remains distance-first at fetch time, and client price signals sort only on the returned set.
- The Hub's live listing count is derived from the local matched listings, not a broader provider total. Distinct dealers are those with at least one retained listing. Map pins, dealer list, and chart derive from the same market matches; the chart may omit a listing when the chart's required numeric field is missing.
- Current filters narrow the displayed dealer/list/chart results. The sort order is separate from filter scope. ZIP and radius are represented in the Hub URL so the search can be reopened.

### Price and sort signals

- Asking price is the active advertised listing price. It is not a transaction price, negotiated quote, or guaranteed saving.
- New-vehicle MSRP context is calculated per listing from reported MSRP and asking price. Missing or invalid MSRP does not produce a verified discount, and the new-vehicle chart omits that point from its MSRP-gap axis.
- The existing “Price position” list sort currently orders new listings by asking-price gap to reported MSRP and used listings by asking price versus the current local average ask. The separate chart comparison below does not silently redefine that sort. This distinction should remain visible until the sort is intentionally redesigned.
- The chart's used-vehicle vertical axis is mileage; days on lot remains separate. Missing mileage is omitted rather than plotted as zero.
- Asking-price comparables are computed by `src/services/comparablePriceService.ts` only from live matches in the active local result set. The subject listing is excluded. VIN is the first de-duplication key; otherwise stock number plus dealer is used, with object identity as a last resort.

### Comparable asking-price baseline

- The minimum cohort is five listings. Below that, the chart card reports that there are not enough comparable listings and does not assign a below/typical/above label.
- A comparable must have the same model year, make, model, new/used condition, and normalized trim. When equipment is reported for both vehicles, equipment sets must match. Missing equipment is not invented; such listings can remain in the cohort and are disclosed in the card.
- New-vehicle asking price is compared against the sample median and interpolated first/third quartiles. A listing is “Below typical asking price” below Q1, “Above typical asking price” above Q3, and “Within typical asking range” otherwise. Reported MSRP remains a separate reference.
- Used listings additionally need reported mileage within the larger of 10,000 miles or 20% of the subject's mileage. Known title and accident-history states must match. Missing history can only match other missing history and is never labeled clean. If a same-owner-count subset has at least five listings, owner count refines the cohort; otherwise it does not. No fixed one-owner price premium is applied.
- The current comparison sample uses active local results only. It does not silently widen geography or model year to manufacture a baseline. The chart describes its comparison scope, sample count, and missing-data caveats.

### Loading, errors, and empty results

- A request in progress is distinct from a successful response with no local matches. A failed live request shows an unavailable/error state; it must not be interpreted as “no cars exist.”
- A successful response with no verifiably local matches stays empty and does not fall back to sample inventory. Sample preview data is not presented as live inventory or used as a live comparable cohort.
- Dealer/listing images follow the repository rule: failed images render a text-only missing-image state. No generated illustration or unrelated vehicle photo is used as a substitute.

## QA observations from this work

- **2026 Honda Accord, ZIP 92630, 25 miles:** local UI rendered 83 live listings across 2 dealers. The new-vehicle chart showed MSRP gap as its vertical measure and per-listing comparable counts when a strict cohort met the minimum; the observed Touring example had 12 local comparable listings. Other trim examples correctly showed insufficient comparables when the cohort was smaller. This is browser-rendered prototype data, not a production guarantee.
- **2025 Kia Telluride, ZIP 92630, 25 miles:** the direct vehicle page and direct Local Market Hub route rendered locally. The hub returned 4 live used listings from 1 dealer, so its like-for-like cards correctly did not claim a price baseline. The vehicle page's year selector also exposed a 2026 option that routes to a stale 2026 catalog record; that route is separate from the verified 2025 route and needs catalog/product review.
- **2026 Toyota RAV4 Hybrid:** the provider catalog lookup for the exact editorial model name failed, while the base RAV4 provider search returned a mixed cohort. A local adapter mapping now requests the provider's RAV4 base model and retains only records with structured hybrid identity from model, trim, or fuel type; plug-in and gasoline-only/ambiguous listings are excluded. Counts are recomputed from retained listings. This mapping still needs live-function verification in both Miami and Lake Forest because the local prototype environment did not provide a working live-inventory response during this code review.
- **2026 Chevrolet Trax, ZIP 33101:** the previous local route returned one 100-record page and produced 89 eligible new listings across 2 dealers at 25 miles. Earlier observed provider totals at 25/50/75 miles (561/744/784) were not normalized listing counts and could not be interpreted as inventory. The local code now requests up to three 100-record pages, exact 2026 model year, deduplicates the pages, and labels capped/interrupted coverage. The current browser still proxies this endpoint to a configured upstream function, so it does not execute these local adapter changes. Actual post-change 25/50/75 counts, distinct dealer counts, and latency remain to be verified against the local adapter or a build running without the proxy.
- **Controlled local browser pagination:** with the dev-only fixture enabled, radius 25 rendered 205 listings across 3 dealers after the first page; a direct page-one request showed 100 records and `hasMore` with offset 100. Radius 50 rendered 300 after page one plus two background pages, exposed “Load more listings”, and reached 405 after a user load-more action. The dealer list, map marker data, chart count, and summary all reflected 405. Radius 75 returned 100 first-page records, showed partial coverage, and preserved those listings after a simulated later-page failure. ZIP 33333 returned a repeated second page; VIN deduplication kept the displayed total at 100 and stopped automatic paging with partial coverage. The fixture is clearly labeled “Controlled test data · local QA” and is enabled only by an explicit local environment variable; these are interaction checks, not real-market inventory or evidence of Autotrader coverage. Rapid stale ZIP/radius race behavior is implemented with abort/request guards but was not browser-verified in this pass.
- **Live paging limitation:** direct Autotrader access from the local adapter returned HTTP 403. The existing localhost proxy also returned the legacy one-page payload and did not expose the new `pageOnly` / `firstRecord` contract. Do not interpret the controlled fixture as live end-to-end verification. The remaining prerequisite is a local or approved upstream `/.netlify/functions/live-inventory` endpoint that accepts `firstRecord` and `pageOnly` and returns page/coverage metadata; then repeat the real Miami 25/50/75 radius checks.
- **Map hover focus styling:** the global `:focus-visible` rule uses the site red accent. Google Maps focuses its info-window container when opening a dealer preview, so the automatic focus ring looked like a red error border even without a user keyboard action. A scoped override now uses the map’s cobalt blue focus color while retaining the visible focus indicator.
- **Controlled pagination checks:** the test suite covers sequential offsets, 300-record budget, duplicate-page no-progress, a short final page, and preserving first-page results when a later page fails. These checks validate the local pagination helper, not Autotrader's live local-function integration.
- **Synthetic comparable helper checks:** cases cover median/range calculation, subject and VIN de-duplication, insufficient sample, missing used mileage, unknown history, verified equipment mismatch, and ownership refinement threshold. `npm run test:run -- src/services/comparablePriceService.test.ts` passed before the final RAV4 adapter change.

## Limitations and product/data decisions still open

1. **Provider identity contract:** confirm how Autotrader encodes RAV4 Hybrid in `fuelType`, model, and trim for each model year. The current adapter deliberately excludes unverified records, which can produce fewer results than an unfiltered base-model search.
2. **Provider coverage and latency:** current implementation uses a 3-page / 300-record ceiling to bound request time and load. Measure real p50/p95 latency and result coverage at common radii before increasing that limit. Confirm the provider's offset stability when inventory changes during sequential page retrieval.
3. **Comparable threshold:** five is the current product rule, validated with synthetic cases but not yet through a shopper study. Consider whether minimum N should vary by cohort or whether a broader fallback should ever be offered as a clearly labeled option.
4. **Equipment comparability:** the current code requires identical reported feature sets when both sides have features and otherwise flags missing details. Confirm whether feature lists are sufficiently normalized by the source to represent actual equipment packages.
5. **Used history coverage:** feed history fields are sparse. Because matching requires identical known/unknown title and accident states, cohorts may often be too small. Unknown values must remain unknown unless source coverage improves.
6. **Sort consistency:** the current Price position sort for used inventory uses a local average ask, while the chart uses a strict comparable median/quartile baseline. Decide whether the list sort should move to that baseline (with a transparent fallback for insufficient samples) or keep separate labels and explanations.
7. **Sample preview versus live:** sample inventory can still support design previews, but must never be blended into live counts, map pins, or the comparable-price cohort.
8. **Market coverage and distance:** confirm the intended behavior for unavailable coordinates, ZIP geocoding failures, duplicate dealer groups, and provider listings near radius boundaries.

## Product-manager discussion agenda

These are product choices and follow-up validation items, not verified requirements. Keep them separate from the behavior documented above until the PM decides otherwise.

### 1. Product promise: Hub alongside ChatGPT

- **Proposed shopper promise:** the Hub is the place to inspect current local listings in one consistent ZIP/radius and compare them through a map, list, filters, and chart. ChatGPT is useful for open-ended explanations, trade-offs, and preparing dealer questions. Unless connected to a live inventory source, ChatGPT may not reflect the Hub's current inventory.
- **Discuss:** should the Hub remain a focused inventory comparison tool, or should a future assistant answer questions grounded in the exact active Hub search? If an assistant is added, decide which filters, listing fields, freshness timestamp, and coverage caveats it receives.
- **Do not imply:** the Hub predicts a negotiated price or that ChatGPT sees the same listings unless the data connection is explicit.

### 2. Separate new and used shopping jobs

- **Current behavior:** the Hub exposes New and Used condition controls and includes condition in the search URL. Comparable cohorts are condition-specific. New guidance emphasizes trim, equipment, reported MSRP, and incentives; used guidance emphasizes mileage, ownership, condition, and reported history.
- **Proposed product rule:** retain one familiar Hub layout while changing the comparison facts and prompts by condition. For new vehicles, prioritize window sticker/equipment, MSRP context, active incentives, and an itemized out-the-door quote. For used vehicles, prioritize mileage, condition, title/accident-history reporting, ownership, history-report verification, and inspection.
- **Discuss:** should the default condition follow the originating vehicle/listing context, or should it always start at New? Which years should be offered for used searches when the selected model year has little or no local inventory? Do not silently substitute a year.
- **Discuss the alternate-year module:** it now appears only when at least one non-selected year has a positive nearby count. Decide whether a zero-result section should remain hidden, and how partial provider coverage affects the meaning of a zero count.

### 3. Connect the vehicle-page snapshot, Hub, and “For Sale Near You” carousel

- **Current wiring:** the vehicle page passes live-inventory data and request status into the “For Sale Near You” carousel; the Hub has its own condition-, ZIP-, radius-, and filter-scoped view.
- **Discuss:** define which surfaces should share one normalized inventory result and which may use separate queries. Align year, new/used condition, ZIP, radius, asking-price, freshness, and result-count semantics. In particular, partner-reported totals must not be presented as returned, normalized eligible listings.
- **Acceptance examples:** select Used in the Hub and verify cards are used-only; select New and verify new-only. Compare the vehicle-page carousel, Hub counts, listing details, and source listings for the same location. Show an explicit empty or unavailable state when a source does not return a matching cohort.

### 4. Coverage, freshness, and performance trade-offs

- **Current behavior:** inventory collection is bounded to three 100-record pages; first-page results can render before background pages finish. Coverage can remain partial when the request cap is reached or pagination stops early. A wider radius expands geography; it does not guarantee more eligible results.
- **Discuss:** confirm acceptable p50/p95 load time, provider request budget, inventory cap, refresh interval, and whether shoppers need a visible “updated” timestamp or a stronger partial-coverage explanation. Current cap/latency still needs real-provider validation.
- **Discuss:** decide how to communicate stale listings and what “live” means; current feed freshness and dealer confirmation are not the same as guaranteed availability.

### 5. Dealer trust signals and map data

- **Current limitation:** listing inventory, Google Maps dealer identity/details, and map tiles are distinct data. A dealer visible on the map does not guarantee that its rating or hours are available in the Hub response.
- **Discuss:** whether to show Google ratings, review counts, categories, hours, and open/closed state; which fields are licensed/available; how often they refresh; and what to show when Google does not return a matched place. Keep unavailable distinct from a zero rating, zero reviews, or closed status.
- **Validation needed:** test multiple dealer profiles, including a match with data, no place match, a response with missing hours/rating, and an API failure. Never substitute map display text or a fabricated value for a missing field.

### 6. Price signal language and trust

- **Current behavior:** asking prices are not sale prices. MSRP gap is a separate listing context. Comparable-price labels require at least five like-for-like listings; low-confidence cases do not get a below/typical/above label. List sort and chart comparison currently use different price logic.
- **Discuss:** decide whether “Best price position” should use the comparable-price baseline, MSRP gap, or a clearly named alternative; make the sort name match its actual ranking. Confirm the comparable threshold, how to show sample size, and whether users can inspect why an item was included/excluded.
- **Discuss:** whether incentives should appear only for new vehicles, how expiration is displayed, and how the UI handles market-specific eligibility. Do not subtract incentives from asking price unless the offer is active and the shopper qualifies.

### 7. Product success and QA ownership

- **Discuss success measures:** successful local searches, first-page render time, partial-coverage rate, filter use, listing-detail opens, comparison use, dealer contact intent, and methodology-page engagement. Define data-quality guardrails alongside engagement metrics.
- **Minimum QA matrix:** new and used; multiple ZIPs and radii; exact and low-volume trims; no match versus request error; complete versus partial pages; duplicate VINs; missing price/MSRP/mileage/history; stale/racing location changes; mobile filter and map behavior; and a source listing that is no longer available.
- **Decision owner:** assign owners for inventory mapping/coverage, Google dealer data, shopper copy, and product measurement before expanding claims or adding new signals.

### Amplitude reference: existing make/model pages

Readout window: the 30 days ending December 12, 2026. These measures describe existing vehicle pages; they are not Hub adoption or outcome measures.

- [Make and Model Page Activity by Content Type](https://app.amplitude.com/analytics/motortrend/chart/new/e3al8pi8): approximately 3,086,948 unique users on Model Pages, 338,318 on Used Model Pages, and 11,674 on Make Pages.
- [Model Page Engagement Duration by Page Type](https://app.amplitude.com/analytics/motortrend/chart/new/cf3e9hzx): average recorded `view_duration` values were 48.5959 for Model Pages and 41.8295 for Used Model Pages. Units were not verified; treat as relative raw values only.
- [Vehicle Page Cox Marketplace Engagement by Page Type](https://app.amplitude.com/analytics/motortrend/chart/new/m32529cl): `cox_marketplace_widget_viewed=true` appeared 1,486,626 times for Model Pages and 128,258 times for Used Model Pages. These counts are not click-through rates. `(none)` is missing data, not `false`, and there is no reliable exposure denominator.
- [Make/Model Page to Dealer Lead Submission Journey](https://app.amplitude.com/analytics/motortrend/chart/wta4xlw0): the starting cohort includes Model, Used Model, Make, News, rankings, deals, and section collection pages. Do not report it as a Model Page-only conversion journey.

**Product implications to discuss:** maintain clear Hub entry points from both new and used vehicle research; retain separate condition-specific comparisons; instrument Hub exposure, successful local searches, listing detail opens, compare actions, and dealer contact intent as a dedicated funnel; and define denominators and data-quality guardrails before evaluating conversion. The figures above provide context for existing vehicle-page traffic but do not establish Hub adoption or impact.

## Shopper-facing explanation

The local route includes a “How the Local Market Hub works” page at `/:year/:make/:model/local-market-hub/how-it-works`. It explains current listings, local scope, new-versus-used comparisons, MSRP versus asking price, comparable samples, missing-data handling, chart axes, and when the Hub or ChatGPT is useful. A collapsed Amplitude reference summarizes dated vehicle-page analytics with interpretation caveats; it does not expose credentials or claim these are Hub results.
