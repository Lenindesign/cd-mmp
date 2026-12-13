import { Link, useParams } from 'react-router-dom';
import { getVehicleBySlug } from '../../services/vehicleService';
import './LocalMarketHubMethodologyPage.css';

const LocalMarketHubMethodologyPage = () => {
  const { year, make, model } = useParams<{ year: string; make: string; model: string }>();
  const vehicle = year && make && model ? getVehicleBySlug(`${year}/${make}/${model}`) : undefined;
  const hubPath = vehicle ? `/${vehicle.slug}/local-market-hub` : '/vehicles';

  return (
    <main className="local-hub-methodology" id="main-content">
      <div className="local-hub-methodology__inner">
        <Link className="local-hub-methodology__back" to={hubPath}>← Back to Local Market Hub</Link>
        <p className="local-hub-methodology__eyebrow">CAR AND DRIVER · SHOPPER GUIDE</p>
        <h1>How the Local Market Hub works</h1>
        <p className="local-hub-methodology__intro">
          {vehicle ? `A clear guide to the local listings and price comparisons for the ${vehicle.year} ${vehicle.make} ${vehicle.model}.` : 'A clear guide to the local listings and price comparisons.'}
          {' '}Asking prices and availability can change. Contact the seller to confirm the vehicle and request a complete out-the-door quote.
        </p>

        <section className="local-hub-methodology__tour" aria-labelledby="local-hub-methodology-tour-title">
          <div className="local-hub-methodology__tour-heading">
            <p className="local-hub-methodology__eyebrow">A tour of the Hub</p>
            <h2 id="local-hub-methodology-tour-title">Each view answers a different question.</h2>
            <p>These examples show what each module is for and how the views work together. The sample values are illustrative, not live listings.</p>
          </div>

          <div className="local-hub-methodology__tour-grid">
            <article className="local-hub-methodology__tour-card local-hub-methodology__tour-card--scope">
              <div className="local-hub-methodology__sample local-hub-methodology__sample--scope" aria-hidden="true">
                <div className="local-hub-methodology__sample-vehicle">{vehicle ? `${vehicle.year} ${vehicle.make} ${vehicle.model}` : 'Selected vehicle'}</div>
                <div className="local-hub-methodology__sample-controls">
                  <span><small>ZIP code</small><strong>33101</strong></span>
                  <span><small>Distance</small><strong>25 miles⌄</strong></span>
                  <span className="local-hub-methodology__sample-toggle"><b>New</b><i>Used</i></span>
                </div>
                <div className="local-hub-methodology__sample-summary"><b>34 matching listings</b><span>2 nearby dealers · Updated recently</span></div>
              </div>
              <div className="local-hub-methodology__tour-copy">
                <p className="local-hub-methodology__tour-label">Search scope and market snapshot</p>
                <h3>What inventory is in this search?</h3>
                <p>ZIP, distance, model year, and New or Used define the search. The snapshot summarizes returned matches and asking-price context; it gives you a quick read before you explore individual listings.</p>
                <p className="local-hub-methodology__tour-note"><strong>Why it exists:</strong> to make the search area and inventory size clear, so you can tell what the market summary includes.</p>
              </div>
            </article>

            <article className="local-hub-methodology__tour-card">
              <div className="local-hub-methodology__sample local-hub-methodology__sample--map" aria-hidden="true">
                <div className="local-hub-methodology__map-water" />
                <div className="local-hub-methodology__map-road local-hub-methodology__map-road--one" />
                <div className="local-hub-methodology__map-road local-hub-methodology__map-road--two" />
                <div className="local-hub-methodology__map-radius" />
                <span className="local-hub-methodology__map-pin local-hub-methodology__map-pin--one">1</span>
                <span className="local-hub-methodology__map-pin local-hub-methodology__map-pin--two">2</span>
                <span className="local-hub-methodology__map-label local-hub-methodology__map-label--one">Nearby dealer</span>
                <span className="local-hub-methodology__map-label local-hub-methodology__map-label--two">Your search area</span>
              </div>
              <div className="local-hub-methodology__tour-copy">
                <p className="local-hub-methodology__tour-label">Map</p>
                <h3>Where are the sellers?</h3>
                <p>Dealer pins show where matching inventory is located within your radius. Selecting a pin connects the location to its dealer and available vehicles.</p>
                <p className="local-hub-methodology__tour-note"><strong>Why it exists:</strong> to help you judge travel distance and see whether listings are clustered nearby. A map pin represents a seller with at least one matching listing.</p>
              </div>
            </article>

            <article className="local-hub-methodology__tour-card">
              <div className="local-hub-methodology__sample local-hub-methodology__sample--list" aria-hidden="true">
                <div className="local-hub-methodology__list-heading"><b>Dealers</b><span>34 listings · 2 dealers</span></div>
                <div className="local-hub-methodology__list-item"><span className="local-hub-methodology__list-rank">1</span><div><b>Nearby Mazda dealer</b><small>1.0 mi away · 22 vehicles</small><strong>$33,480–$53,610</strong></div><span className="local-hub-methodology__list-chevron">›</span></div>
                <div className="local-hub-methodology__list-item"><span className="local-hub-methodology__list-rank">2</span><div><b>Local auto center</b><small>9.6 mi away · 12 vehicles</small><strong>$41,773–$56,394</strong></div><span className="local-hub-methodology__list-chevron">›</span></div>
              </div>
              <div className="local-hub-methodology__tour-copy">
                <p className="local-hub-methodology__tour-label">Dealer list</p>
                <h3>Which dealers have matching cars?</h3>
                <p>The list groups matching vehicles by dealer and shows useful context such as price range, distance, and number of vehicles. Open a dealer to compare its individual listings.</p>
                <p className="local-hub-methodology__tour-note"><strong>Why it exists:</strong> to scan sellers and compare inventory without relying on map position alone. Sorting changes the order, not the underlying search.</p>
              </div>
            </article>

            <article className="local-hub-methodology__tour-card">
              <div className="local-hub-methodology__sample local-hub-methodology__sample--chart" aria-hidden="true">
                <div className="local-hub-methodology__chart-title"><b>Asking price vs. local context</b><span>Illustrative listing positions</span></div>
                <div className="local-hub-methodology__chart-plot">
                  <span className="local-hub-methodology__chart-y">MSRP gap (new) / mileage (used)</span>
                  <i className="local-hub-methodology__chart-dot" style={{ left: '17%', top: '28%' }} />
                  <i className="local-hub-methodology__chart-dot" style={{ left: '31%', top: '56%' }} />
                  <i className="local-hub-methodology__chart-dot local-hub-methodology__chart-dot--green" style={{ left: '52%', top: '38%' }} />
                  <i className="local-hub-methodology__chart-dot local-hub-methodology__chart-dot--red" style={{ left: '71%', top: '67%' }} />
                  <i className="local-hub-methodology__chart-dot local-hub-methodology__chart-dot--green" style={{ left: '83%', top: '22%' }} />
                  <span className="local-hub-methodology__chart-x">Lower asking price <span>Asking price →</span> Higher asking price</span>
                </div>
                <div className="local-hub-methodology__chart-legend"><span><i />Below typical</span><span><i />Typical range</span><span><i />Above typical</span></div>
              </div>
              <div className="local-hub-methodology__tour-copy">
                <p className="local-hub-methodology__tour-label">Price comparison chart</p>
                <h3>How does each asking price compare?</h3>
                <p>Each dot is one listing. Left to right is asking price. New-vehicle charts use reported MSRP gap vertically; used-vehicle charts use mileage. Colors show the listing’s position against like-for-like local comparables when enough data is available.</p>
                <p className="local-hub-methodology__tour-note"><strong>Why it exists:</strong> to reveal price and value patterns across the returned listings. Focus a dot to read its details; use the arrow keys to move between listings by price.</p>
              </div>
            </article>

            <article className="local-hub-methodology__tour-card">
              <div className="local-hub-methodology__sample local-hub-methodology__sample--benchmark" aria-hidden="true">
                <div className="local-hub-methodology__benchmark-row"><span><b>Typical local asking price</b><small>Illustrative market reference</small></span><strong>$40,750</strong></div>
                <div className="local-hub-methodology__benchmark-row"><span><b>Additional context</b><small>MSRP for new · mileage/history for used</small></span><strong>Compare</strong></div>
                <p>Asking price is not the final out-the-door price.</p>
              </div>
              <div className="local-hub-methodology__tour-copy">
                <p className="local-hub-methodology__tour-label">Price context</p>
                <h3>What do the asking prices mean?</h3>
                <p>The asking-price snapshot gives a local baseline. New-vehicle context can include reported MSRP; used-vehicle comparisons focus on similar asking prices, mileage, and reported history.</p>
                <p className="local-hub-methodology__tour-note"><strong>Why it exists:</strong> to give each listing a reference point while keeping MSRP, advertised price, and your final negotiated cost distinct.</p>
              </div>
            </article>

            <article className="local-hub-methodology__tour-card">
              <div className="local-hub-methodology__sample local-hub-methodology__sample--guidance" aria-hidden="true">
                <span className="local-hub-methodology__guidance-kicker">C/D EXPERT TIP</span>
                <b>Walk in with a plan, not just a price.</b>
                <div><span>Start with a value-ranked listing</span><span>Ask for the out-the-door total</span></div>
                <small>Confirm availability, equipment, fees, and incentives with the seller.</small>
              </div>
              <div className="local-hub-methodology__tour-copy">
                <p className="local-hub-methodology__tour-label">Buyer guidance</p>
                <h3>What should I ask the dealer?</h3>
                <p>Prompts turn a comparison into a practical next step: ask about listing age or price changes, request an itemized quote, and verify the details that affect the vehicle’s value.</p>
                <p className="local-hub-methodology__tour-note"><strong>Why it exists:</strong> to help you use the listing data in a conversation, while making clear that a signal is not a promised discount.</p>
              </div>
            </article>

            <article className="local-hub-methodology__tour-card">
              <div className="local-hub-methodology__sample local-hub-methodology__sample--movement" aria-hidden="true">
                <div className="local-hub-methodology__movement-tabs"><span>30 days</span><b>90 days</b><span>12 months</span></div>
                <div className="local-hub-methodology__movement-card"><b>Asking price movement · 90 days</b><span>NOT REPORTED</span><p>No dated price changes in the selected window.</p></div>
                <small>Listing-specific history when available</small>
              </div>
              <div className="local-hub-methodology__tour-copy">
                <p className="local-hub-methodology__tour-label">Market movement</p>
                <h3>Has an asking price changed?</h3>
                <p>This module shows dated listing-price changes when the feed provides them. Select a time window to review the available history for the current search.</p>
                <p className="local-hub-methodology__tour-note"><strong>Why it exists:</strong> to add negotiation context. “Not reported” means there are no dated changes in the feed, not that the price never changed.</p>
              </div>
            </article>

            <article className="local-hub-methodology__tour-card">
              <div className="local-hub-methodology__sample local-hub-methodology__sample--coverage" aria-hidden="true">
                <div><span className="local-hub-methodology__coverage-dot local-hub-methodology__coverage-dot--ready" /><b>Results available</b><small>Matching listings returned</small></div>
                <div><span className="local-hub-methodology__coverage-dot local-hub-methodology__coverage-dot--partial" /><b>Partial coverage</b><small>More matching results may exist</small></div>
                <div><span className="local-hub-methodology__coverage-dot local-hub-methodology__coverage-dot--empty" /><b>No matching listings</b><small>Search completed with no matches</small></div>
              </div>
              <div className="local-hub-methodology__tour-copy">
                <p className="local-hub-methodology__tour-label">Coverage and data quality</p>
                <h3>How complete and current is the result?</h3>
                <p>Coverage status distinguishes returned results from a partial feed, and from a completed search with no matches. Listing facts such as mileage, MSRP, and vehicle history can also be missing.</p>
                <p className="local-hub-methodology__tour-note"><strong>Why it exists:</strong> to show the limits of the available data. Missing details stay unknown; “no matches” and “could not load” are different states.</p>
              </div>
            </article>

            <article className="local-hub-methodology__tour-card">
              <div className="local-hub-methodology__sample local-hub-methodology__sample--dealer-detail" aria-hidden="true">
                <div className="local-hub-methodology__dealer-detail-head"><span>‹ Back to dealers</span><b>Nearby dealer</b><small>Address and contact details</small><div><i>Directions</i><i>Call</i></div></div>
                <div className="local-hub-methodology__dealer-vehicle"><span>INVENTORY FOR {vehicle?.model.toUpperCase() ?? 'YOUR VEHICLE'}</span><b>{vehicle ? `${vehicle.year} ${vehicle.make} ${vehicle.model}` : 'Matching vehicle'}</b><small>Trim and listing details · Mileage/history where reported</small><strong>$45,300 <em>Reported MSRP $52,400</em></strong><i>View Autotrader listing ↗</i></div>
              </div>
              <div className="local-hub-methodology__tour-copy">
                <p className="local-hub-methodology__tour-label">Dealer and vehicle details</p>
                <h3>What is available at this seller?</h3>
                <p>Choose a dealer to see its address, contact options, and matching vehicles. Each vehicle row brings together its asking price and reported details, with a path to the source listing.</p>
                <p className="local-hub-methodology__tour-note"><strong>Why it exists:</strong> to move from a nearby seller to a specific vehicle you can verify. Inventory and availability can change, so confirm details with the dealer.</p>
              </div>
            </article>
          </div>
        </section>

        <section className="local-hub-methodology__validation" aria-labelledby="local-hub-methodology-validation-title">
          <p className="local-hub-methodology__eyebrow">Product validation</p>
          <h2 id="local-hub-methodology-validation-title">Keep each module tied to a shopper task.</h2>
          <p>A module earns its place when it helps someone answer a distinct question with the same search data.</p>
          <dl>
            <div><dt>Find</dt><dd>Can shoppers spot nearby sellers and understand travel distance?</dd></div>
            <div><dt>Compare</dt><dd>Can they scan listings and understand price positions without confusing asking price, MSRP, or mileage?</dd></div>
            <div><dt>Verify</dt><dd>Can they move from a dealer to a specific listing and confirm its reported details?</dd></div>
            <div><dt>Trust</dt><dd>Do counts, filters, map pins, chart points, freshness, and coverage describe the same returned inventory?</dd></div>
          </dl>
        </section>

        <section className="local-hub-methodology__opportunities" aria-labelledby="local-hub-methodology-opportunities-title">
          <p className="local-hub-methodology__eyebrow">Local market opportunities</p>
          <h2 id="local-hub-methodology-opportunities-title">What else could the listings help shoppers understand?</h2>
          <p className="local-hub-methodology__opportunities-intro">These ideas use fields returned with Autotrader listings. Each one should answer a distinct shopping question, show its sample size, and make missing or partial data clear.</p>
          <div className="local-hub-methodology__opportunity-grid">
            <article>
              <span className="local-hub-methodology__opportunity-status">Possible with current fields</span>
              <h3>Is a lower price worth a longer drive?</h3>
              <p>Compare asking price and dealer distance for similar vehicles, then show the price difference alongside the extra miles to the seller.</p>
              <dl><div><dt>Autotrader fields</dt><dd>Asking price, dealer distance, trim, condition</dd></div><div><dt>Shopper value</dt><dd>Weigh nearby convenience against a lower advertised price.</dd></div></dl>
            </article>
            <article>
              <span className="local-hub-methodology__opportunity-status">Possible, with careful wording</span>
              <h3>Which listings have been on the lot longer?</h3>
              <p>Show listing-age ranges and whether a vehicle is flagged as price reduced. This is context for a dealer conversation, not proof that the seller will negotiate.</p>
              <dl><div><dt>Autotrader fields</dt><dd>Days on lot, current asking price, reduction flag</dd></div><div><dt>Data limit</dt><dd>A reduction flag does not provide the dated prices or amount of each change.</dd></div></dl>
            </article>
            <article>
              <span className="local-hub-methodology__opportunity-status">Useful for used vehicles</span>
              <h3>How do mileage and reported history vary?</h3>
              <p>Summarize mileage and reported ownership, title, accident, or certification details across comparable used listings. Keep unknown history separate from clean history.</p>
              <dl><div><dt>Autotrader fields</dt><dd>Mileage, owners, title status, accidents, certification</dd></div><div><dt>Shopper value</dt><dd>See what differs among the listings behind a price comparison.</dd></div></dl>
            </article>
            <article>
              <span className="local-hub-methodology__opportunity-status">Useful when inventory is broad</span>
              <h3>Where is the choice—and where are the gaps?</h3>
              <p>Count matching listings by trim, exterior color, and dealer, and show whether a search has enough returned inventory to make a comparison.</p>
              <dl><div><dt>Autotrader fields</dt><dd>Trim, exterior color, dealer, returned listings, coverage</dd></div><div><dt>Shopper value</dt><dd>Understand local selection and whether a preferred configuration is scarce.</dd></div></dl>
            </article>
          </div>
          <div className="local-hub-methodology__opportunity-guardrail">
            <strong>Keep the signal honest</strong>
            <p>Autotrader returns current advertised listings, not completed sale prices. Our live Trax response includes a price-history field, but it is empty in the results inspected. A true price-trend feature needs dated price events; the ideas above use current listing facts only.</p>
          </div>
        </section>

        <section>
          <h2>Where listings come from</h2>
          <p>The Hub uses current dealer listings supplied through Autotrader. Results can change as listings are added, updated, sold, or removed. The total shown reflects matching listings returned for the selected vehicle, ZIP code, radius, and filters.</p>
          <p>The map, dealer list, and chart use the same matching inventory. A dealer is counted when it has at least one listing that matches the current search.</p>
        </section>

        <section>
          <h2>Location, model, and filters</h2>
          <p>Your ZIP code and selected radius define the search area. Results are limited to the selected model year, make, model, new or used condition, and any filters you choose. A listing without a verifiable location or vehicle identity is not treated as a confirmed local match.</p>
          <p>Use the New and Used controls to switch between separate searches. New listings are compared with other new listings, and used listings with other used listings; the Hub does not combine the two conditions into one price comparison.</p>
          <p>Widening the radius searches farther from your ZIP code. Inventory feeds can return only part of a large search, so the Hub may label coverage as partial; more matching listings could be available.</p>
          <p>Changing a filter narrows the dealer list, map pins, and chart together. Clear filters to return to the broader results for that ZIP code and radius.</p>
        </section>

        <section>
          <h2>New and used vehicles need different comparisons</h2>
          <p>For new vehicles, compare the same model year and trim, then check equipment, the window sticker, reported MSRP, and current incentives. MSRP and advertised price are separate figures; neither tells you the final out-the-door price.</p>
          <p>For used vehicles, mileage, condition, ownership, and reported title or accident history matter. Missing details remain unknown; they are not treated as clean history. Review a vehicle history report and have the car inspected before buying.</p>
          <p>In either search, ask the seller for an itemized out-the-door quote and confirm the listing is still available. Incentives, fees, taxes, equipment, and financing can change the total.</p>
        </section>

        <section>
          <h2>How value matches are ranked</h2>
          <p>The list can surface up to 10 value-ranked vehicles first. It ranks a listing only when there are at least five like-for-like local price comparables and the condition-specific details below are reported. This is a transparent ordering aid, not a guaranteed best buy or a prediction of the final price.</p>
          <p>For new vehicles, the order starts with asking price versus comparable listings for the same model year, trim, and known equipment, then uses reported MSRP as a secondary signal. Current incentives are shown separately because they may depend on eligibility and are not consistently tied to each listing.</p>
          <p>For used vehicles, the order starts with comparable asking price for similar mileage and matching reported title and accident-history states. A listing must report mileage, a clean title, and no accidents to receive a full value ranking. Certification, one-owner history, and mileage help break ties when reported.</p>
          <p>Missing or conflicting details are not treated as favorable. Those vehicles remain in the results with a limited-data label; when no listing meets the comparison requirements, the list falls back to lowest asking price. Days on lot and price changes are negotiation context, while distance and dealer ratings are shown separately and do not make a vehicle a better value.</p>
          <p>The ranking uses the returned live listings and the current filters. It does not include final dealer fees, financing, trade-in value, vehicle inspection findings, or buyer-specific needs. Open the listing and confirm details with the seller before deciding.</p>
        </section>

        <section>
          <h2>When to use the Hub or ChatGPT</h2>
          <p>The Hub is for comparing current local listings in one consistent ZIP code and radius. Its map, list, filters, and price chart help you inspect where vehicles are, what sellers are asking, and how comparable listings relate.</p>
          <p>ChatGPT can help explain trade-offs, organize your priorities, or prepare questions for a dealer. Unless it is connected to a live inventory source, it may not have the Hub’s current local listings. Use the Hub to check listings, and verify availability and final terms with the seller.</p>
        </section>

        <section>
          <h2>Asking prices and price context</h2>
          <p>Asking price is the seller’s current listed price, not a sale price or a prediction of what you will pay. Taxes, registration, dealer fees, incentives, equipment, and financing can change the final amount.</p>
          <p>For new vehicles, reported MSRP is shown separately from asking price. The difference is a listing-to-MSRP comparison; trim, equipment, and window-sticker details can affect MSRP.</p>
          <p>Where enough comparable live listings exist, the chart compares a vehicle’s asking price with the median and middle 50% range of local listings for the same model year, make, model, trim, and condition. Verified equipment differences are excluded. If equipment is missing, the comparison calls that out. At least five comparable listings are required. Otherwise, the Hub says there are not enough comparables and does not claim a price position.</p>
          <p>Used-vehicle comparisons also require reported mileage within a similar range and matching reported title and accident-history states. Unknown history is not treated as clean. Owner count only narrows the comparison when enough same-owner-count listings remain; it does not add a fixed price premium.</p>
        </section>

        <section>
          <h2>What the chart shows</h2>
          <p>Asking price runs left to right. For new listings, the vertical measure is the reported MSRP gap. For used listings, it is mileage. Missing MSRP or mileage is left out of the plotted scale rather than treated as zero. Days on lot is shown separately and does not change the comparable-price estimate.</p>
          <p>Each dot represents a matching listing. Select a dot to see its price context and open the seller’s listing. The comparison is based on advertised prices, not negotiated or completed sales.</p>
        </section>

        <section>
          <h2>When information is missing</h2>
          <p>A missing mileage, MSRP, equipment detail, owner count, or vehicle-history field stays unknown. The Hub does not fill in missing facts with zero or assume a vehicle has clean history. If listings cannot be loaded, the Hub shows an unavailable state; if the search succeeds but returns no matching listings, it shows an empty-results state.</p>
          <p>Dealer-reported details and availability should be confirmed directly with the seller before you travel or make a decision.</p>
        </section>

        <details className="local-hub-methodology__analytics">
          <summary>Product analytics reference (Amplitude)</summary>
          <div className="local-hub-methodology__analytics-content">
            <p>These figures describe existing make and model pages over the 30 days ending December 12, 2026. They are context for product decisions, not Hub usage or proof that the Hub improves shopping outcomes.</p>
            <ul>
              <li><a href="https://app.amplitude.com/analytics/motortrend/chart/new/e3al8pi8" target="_blank" rel="noreferrer">Page activity by content type</a>: about 3.09 million unique users on Model Pages, 338,000 on Used Model Pages, and 11,700 on Make Pages.</li>
              <li><a href="https://app.amplitude.com/analytics/motortrend/chart/new/cf3e9hzx" target="_blank" rel="noreferrer">Engagement duration</a>: the recorded average values were 48.6 for Model Pages and 41.8 for Used Model Pages. The property’s unit was not verified, so compare these as raw values only.</li>
              <li><a href="https://app.amplitude.com/analytics/motortrend/chart/new/m32529cl" target="_blank" rel="noreferrer">Cox marketplace widget event</a>: the event was present 1,486,626 times on Model Pages and 128,258 times on Used Model Pages. This is not a click-through rate; missing values are not evidence that the widget was unseen.</li>
              <li><a href="https://app.amplitude.com/analytics/motortrend/chart/wta4xlw0" target="_blank" rel="noreferrer">Dealer lead journey</a>: the start group includes several page types, so it cannot be read as a Model Page-only conversion rate.</li>
            </ul>
            <p>Product implication: preserve clear entry from both new and used vehicle research, keep the Hub’s condition-specific comparisons, and measure Hub search, listing detail, comparison, and dealer-contact steps directly before drawing conclusions about Hub performance.</p>
          </div>
        </details>

        <Link className="local-hub-methodology__back local-hub-methodology__back--bottom" to={hubPath}>Return to the Local Market Hub</Link>
      </div>
    </main>
  );
};

export default LocalMarketHubMethodologyPage;
