# Live inventory normalization

This specification separates the vehicle identity a shopper requested from the identifiers used by each inventory provider. It is intentionally conservative: an alias may widen a provider search, but normalized inventory must still satisfy the requested identity before it is counted or shown.

## Identifier sources

- **Cox/VDAT crosswalk:** No authoritative VDAT/Cox make/model crosswalk was found in the repository during this implementation. The project currently resolves Autotrader make and model codes from Autotrader's own search-options response in `server/liveInventory.ts`. Those are provider lookup identifiers; they are not VDAT identifiers and must not be treated as canonical vehicle IDs.
- **Canonical identity:** Preserve requested make, model, model year, condition, and powertrain as the shopper-facing identity. Normalize spelling/punctuation for comparison, but do not infer a trim or powertrain from a broad model family.
- **Provider identity:** Store the exact provider make/model key separately. Provider aliases only select which provider catalog search runs; they do not determine eligibility.

## Exception records

`src/data/inventory-normalization-exceptions.json` is the versioned exception fixture. Its structure is validated by `src/data/inventory-normalization-exceptions.schema.json`. Every active exception must have a source note and bounded scope. Matching rules must use structured identity fields; dealer name, photo, price, or free-text headline alone are not identity evidence.

The current verified exception is limited to 2026 Toyota RAV4 Hybrid: Autotrader's catalog does not expose the exact editorial alias, so request its base RAV4 key and retain only records whose structured model, trim, or fuel type verifies a non-plug-in hybrid. Explicit gasoline-only, plug-in/PHEV, and ambiguous records are excluded. The filtered response count is the number of eligible returned listings, not the partner-reported total.

The U.S. 2026 Kia Telluride is marked unsupported, not mapped to a neighboring year. The valid 2025 Telluride remains a separate canonical model-year record.

## Coverage audit

Before adding an alias, confirm that the provider search key exists, observe the provider's structured response fields, and verify positive and negative examples. A read-only coverage review should report canonical catalog rows as `exact`, `exception`, `unsupported`, `missing`, or `ambiguous`. `missing` and `ambiguous` rows must not silently fall back to another year, fuel type, or model. Keep partner-reported totals labeled separately from returned, normalized, VIN-deduplicated, eligible listings and distinct dealers.

## Known integration dependency

The active development browser may route inventory requests through `AUTOTRADER_INVENTORY_PROXY_URL`. In that configuration it exercises the configured upstream function rather than the local adapter, so local code changes cannot be considered live-verified from that browser response. A local adapter test and a deployed-function test are separate verification steps.
