# Autotrader local inventory

The Local Signals market data route can use the Car & Driver Autotrader listing endpoint. The server resolves make and model codes from the search-options endpoint, searches the requested year, ZIP code, and radius, and converts listings into the existing market inventory shape.

## Enable the feed

Set these variables in the ignored local `.env.local` file for Vite, or in the deployment environment for the Netlify function:

```env
AUTOTRADER_LIVE_INVENTORY=true
AUTOTRADER_COOKIE=<current Autotrader request cookie, if required by the listing endpoint>
```

The cookie is optional in code because API access may be configured differently by environment. Keep it server-side and out of browser variables, logs, and source control. The provided production listings endpoint returned `403` without an authorized cookie in the development environment; the test host in the guide returned an unavailable page.

## Data used by the module

- Listing year, make, model, trim, current price, MSRP, images, colors, VIN, mileage, listing age, and listing type.
- Dealer name, address, phone, rating, review count, and reported distance from the requested ZIP.
- Price history for price-drop signals and VHR preview values for explicit one-owner, no-reported-accidents, and no-salvage-title signals. Missing history remains unknown.
- Dealer map positions are geocoded from the API-provided dealer address in the Google Maps view. A pin is omitted if the address cannot be resolved.

The frontend refetches when vehicle, ZIP, or radius changes. Results remain limited to the first 100 listings per request.
