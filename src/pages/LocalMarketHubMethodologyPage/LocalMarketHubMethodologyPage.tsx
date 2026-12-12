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
          <p>Widening the radius searches farther from your ZIP code. Inventory feeds can return only part of a large search, so the Hub may label coverage as partial; more matching listings could be available.</p>
          <p>Changing a filter narrows the dealer list, map pins, and chart together. Clear filters to return to the broader results for that ZIP code and radius.</p>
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

        <Link className="local-hub-methodology__back local-hub-methodology__back--bottom" to={hubPath}>Return to the Local Market Hub</Link>
      </div>
    </main>
  );
};

export default LocalMarketHubMethodologyPage;
