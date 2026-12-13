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
