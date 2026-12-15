import { useMemo, useState } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import { formatPrice } from '../../services/dealerService';
import { getVehicleTrims, hasSpecificTrims } from '../../services/trimService';
import type { Vehicle } from '../../services/vehicleService';
import './TrimPriceByTrim.css';

export interface TrimPriceRange {
  trim: string;
  minimum: number;
  median: number;
  maximum: number;
  listingCount: number;
  dealerCount: number;
  dealerName: string;
  lowerQuarterCount: number;
  middleHalfCount: number;
  upperQuarterCount: number;
}

interface TrimPriceByTrimProps {
  vehicle: Vehicle;
  locationLabel: string;
  radiusMiles: number;
  condition: 'new' | 'used';
  isLive: boolean;
  ranges: TrimPriceRange[];
}

const INITIAL_TRIM_COUNT = 8;

const normalizeTrimName = (trim: string) => trim
  .replace(/\b(fwd|rwd|awd|4wd|4x4)\b/gi, '')
  .toLowerCase()
  .replace(/[^a-z0-9]/g, '');

const TrimPriceByTrim = ({
  vehicle,
  locationLabel,
  radiusMiles,
  condition,
  isLive,
  ranges,
}: TrimPriceByTrimProps) => {
  const [showAllTrims, setShowAllTrims] = useState(false);
  const [openTrimTooltip, setOpenTrimTooltip] = useState<string | null>(null);
  const trimHighlights = useMemo(() => {
    if (!hasSpecificTrims(vehicle.make, vehicle.model)) return new Map<string, { names: string[]; features: string[] }>();
    const catalog = getVehicleTrims(vehicle.make, vehicle.model, vehicle.priceMin, vehicle.priceMax);
    return new Map(ranges.map(({ trim }) => {
      const normalizedName = normalizeTrimName(trim);
      let matchingTrims = catalog.filter(({ name }) => normalizeTrimName(name) === normalizedName);
      if (matchingTrims.length === 0 && normalizedName === 'rs') {
        matchingTrims = catalog.filter(({ name }) => normalizeTrimName(name.replace(/^[12]/, '')) === normalizedName);
      }
      return [trim, {
        names: matchingTrims.map(({ name }) => name),
        features: [...new Set(matchingTrims.flatMap(({ features }) => features.filter((feature) => !/^all .* features/i.test(feature))))].slice(0, 5),
      }];
    }));
  }, [ranges, vehicle.make, vehicle.model, vehicle.priceMax, vehicle.priceMin]);
  const visibleRanges = showAllTrims ? ranges : ranges.slice(0, INITIAL_TRIM_COUNT);
  const vehicleName = `${vehicle.year} ${vehicle.make} ${vehicle.model}`;

  return (
    <section
      className="market-intelligence-modal__section trim-price-by-trim"
      id="market-intelligence-trim-prices"
      aria-labelledby="market-intelligence-trim-prices-title"
    >
      <div className="market-intelligence-modal__section-head">
        <div>
          <p className="market-intelligence-modal__section-kicker">Local price by trim · {condition}</p>
          <h3 className="market-intelligence-modal__section-title" id="market-intelligence-trim-prices-title">
            Compare asking prices across trims.
          </h3>
          <p className="market-intelligence-modal__source-note">
            {isLive ? 'Current Autotrader listings' : 'Sample inventory preview'} for {vehicleName} within {radiusMiles} miles of {locationLabel}.
          </p>
        </div>
      </div>

      {ranges.length > 0 ? (
        <div className="trim-price-by-trim__table-wrap">
          <table className="trim-price-by-trim__table">
            <thead>
              <tr>
                <th scope="col">Trim</th>
                <th scope="col">Local listings</th>
                <th scope="col">Lowest ask</th>
                <th scope="col" className="trim-price-by-trim__median-heading">Median ask</th>
                <th scope="col">Highest ask</th>
              </tr>
            </thead>
            <tbody>
              {visibleRanges.map((range) => (
                <tr key={range.trim}>
                  <th scope="row">
                    <span className="trim-price-by-trim__trim-name">
                      {range.trim}
                      <span
                        className="trim-price-by-trim__tooltip-wrap"
                        onMouseEnter={() => setOpenTrimTooltip(range.trim)}
                        onMouseLeave={() => setOpenTrimTooltip((current) => current === range.trim ? null : current)}
                        onFocus={() => setOpenTrimTooltip(range.trim)}
                        onBlur={(event) => {
                          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                            setOpenTrimTooltip((current) => current === range.trim ? null : current);
                          }
                        }}
                      >
                        <button
                          className="trim-price-by-trim__tooltip-trigger"
                          type="button"
                          aria-label={`What is different about the ${range.trim} trim?`}
                          aria-describedby={`trim-details-${normalizeTrimName(range.trim)}`}
                          aria-controls={`trim-details-${normalizeTrimName(range.trim)}`}
                          aria-expanded={openTrimTooltip === range.trim}
                          onClick={() => setOpenTrimTooltip((current) => current === range.trim ? null : range.trim)}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') setOpenTrimTooltip(null);
                          }}
                        >
                          <Info size={15} aria-hidden="true" />
                        </button>
                        <span
                          className={`trim-price-by-trim__tooltip${openTrimTooltip === range.trim ? ' trim-price-by-trim__tooltip--open' : ''}`}
                          id={`trim-details-${normalizeTrimName(range.trim)}`}
                          role="tooltip"
                          aria-hidden={openTrimTooltip !== range.trim}
                        >
                          <strong>{range.trim} trim highlights</strong>
                          {trimHighlights.get(range.trim)?.features.length ? (
                            <>
                              {(trimHighlights.get(range.trim)?.names.length ?? 0) > 1 && (
                                <span className="trim-price-by-trim__tooltip-variants">
                                  The guide has {trimHighlights.get(range.trim)?.names.join(' and ')} entries; local listings use the broader {range.trim} label.
                                </span>
                              )}
                              <ul>
                                {trimHighlights.get(range.trim)?.features.map((feature) => <li key={feature}>{feature}</li>)}
                              </ul>
                            </>
                          ) : (
                            <span className="trim-price-by-trim__tooltip-variants">
                              Equipment details for this trim are not available in our guide yet. Check the listing or window sticker for its features.
                            </span>
                          )}
                          <span className="trim-price-by-trim__tooltip-note">
                            Trim guide highlights may vary by model year and package. Confirm equipment for the exact vehicle.
                          </span>
                        </span>
                      </span>
                    </span>
                  </th>
                  <td className="trim-price-by-trim__coverage" data-label="Local listings">
                    {range.listingCount} {range.listingCount === 1 ? 'listing' : 'listings'}
                    <span>{range.dealerCount} {range.dealerCount === 1 ? 'dealer' : 'dealers'}</span>
                  </td>
                  <td data-label="Lowest ask">{formatPrice(range.minimum)}</td>
                  <td data-label="Median ask" className="trim-price-by-trim__median">{formatPrice(range.median)}</td>
                  <td data-label="Highest ask">{formatPrice(range.maximum)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {ranges.length > INITIAL_TRIM_COUNT && (
            <button
              className="trim-price-by-trim__expand"
              type="button"
              aria-expanded={showAllTrims}
              onClick={() => setShowAllTrims((shown) => !shown)}
            >
              {showAllTrims ? 'Show fewer trims' : `Show all ${ranges.length} trims`}
              <ChevronDown size={16} aria-hidden="true" className={showAllTrims ? 'trim-price-by-trim__expand-icon--open' : undefined} />
            </button>
          )}
          <p className="trim-price-by-trim__note">
            Asking prices are not sale prices. Small listing counts can make a trim’s range less representative; taxes, fees, incentives, and equipment are not included.
          </p>
        </div>
      ) : (
        <p className="trim-price-by-trim__empty" role="status">
          Trim-level prices aren’t available for the returned local listings yet. Try a wider search area or check back later.
        </p>
      )}
    </section>
  );
};

export default TrimPriceByTrim;
