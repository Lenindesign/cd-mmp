import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, MapPin } from 'lucide-react';
import { vehicleDatabase } from '../../data/vehicles';
import type { Vehicle } from '../../types/vehicle';
import { fetchLiveInventoryForVehicle, type LiveInventoryResponse, type LiveInventoryVehicle } from '../../services/liveInventoryService';
import type { MarketLocation } from '../../services/marketIntelligenceService';
import { formatPrice } from '../../services/dealerService';
import { OptimizedImage } from '../OptimizedImage';
import './SimilarLocalModels.css';

interface SimilarLocalModelsProps {
  vehicle: Vehicle;
  location: MarketLocation;
  radiusMiles: number;
  condition: 'new' | 'used';
  currentMedian: number | null;
}

interface ModelMarketResult {
  model: Vehicle;
  inventory: LiveInventoryResponse;
  listingCount: number;
  dealerCount: number;
  medianPrice: number;
  lowestPrice: number;
  highestPrice: number;
  sampleListings: Array<{ vehicle: LiveInventoryVehicle; dealerName: string; dealerId: string }>;
}

const getSimilarModels = (vehicle: Vehicle): Vehicle[] => {
  const year = Number(vehicle.year);
  const byModel = new Map<string, Vehicle>();
  const candidates = vehicleDatabase
    .filter((candidate) => candidate.make !== vehicle.make || candidate.model !== vehicle.model)
    .filter((candidate) => candidate.bodyStyle.toLowerCase() === vehicle.bodyStyle.toLowerCase())
    .sort((left, right) => {
      const leftYearDistance = Math.abs(Number(left.year) - year);
      const rightYearDistance = Math.abs(Number(right.year) - year);
      if (leftYearDistance !== rightYearDistance) return leftYearDistance - rightYearDistance;
      const leftPriceDistance = Math.abs(left.priceMin - vehicle.priceMin);
      const rightPriceDistance = Math.abs(right.priceMin - vehicle.priceMin);
      if (leftPriceDistance !== rightPriceDistance) return leftPriceDistance - rightPriceDistance;
      return right.staffRating - left.staffRating;
    });

  for (const candidate of candidates) {
    const key = `${candidate.make}-${candidate.model}`.toLowerCase();
    if (!byModel.has(key)) byModel.set(key, candidate);
  }

  return [...byModel.values()].slice(0, 4);
};

const summarizeInventory = (model: Vehicle, inventory: LiveInventoryResponse, condition: 'new' | 'used'): ModelMarketResult | null => {
  // This module is specifically for verified Autotrader comparisons. Do not
  // turn fixtures or other fallback data into apparent live market evidence.
  if (inventory.source !== 'autotrader') return null;
  const dealers = inventory.dealers.map((dealer) => ({
    ...dealer,
    inventory: dealer.inventory.filter((listing) => listing.isNew === (condition === 'new')),
  })).filter((dealer) => dealer.inventory.length > 0);
  const listings = dealers.flatMap((dealer) => dealer.inventory.map((vehicle) => ({ vehicle, dealerName: dealer.name, dealerId: dealer.dealerId })));
  if (listings.length === 0) return null;
  const prices = listings.map(({ vehicle }) => vehicle.price).filter((price) => Number.isFinite(price) && price > 0).sort((a, b) => a - b);
  if (prices.length === 0) return null;
  const middle = Math.floor(prices.length / 2);
  const medianPrice = prices.length % 2 ? prices[middle] : Math.round((prices[middle - 1] + prices[middle]) / 2);
  const sampleListings = [...listings]
    .sort((left, right) => Math.abs(left.vehicle.price - medianPrice) - Math.abs(right.vehicle.price - medianPrice))
    .slice(0, 3);
  return {
    model,
    inventory,
    listingCount: listings.length,
    dealerCount: dealers.length,
    medianPrice,
    lowestPrice: prices[0],
    highestPrice: prices[prices.length - 1],
    sampleListings,
  };
};

const getLocalHubHref = (model: Vehicle, location: MarketLocation, radiusMiles: number, condition: 'new' | 'used', dealerId?: string) => {
  const params = new URLSearchParams({ radius: String(radiusMiles), condition });
  if (location.zipCode) params.set('zip', location.zipCode);
  if (dealerId) params.set('dealerId', dealerId);
  return `/${model.slug}/local-market-hub?${params.toString()}`;
};

const SimilarLocalModels = ({
  vehicle,
  location,
  radiusMiles,
  condition,
  currentMedian,
}: SimilarLocalModelsProps) => {
  const [results, setResults] = useState<ModelMarketResult[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const candidates = useMemo(() => getSimilarModels(vehicle), [vehicle]);

  useEffect(() => {
    // Similar-model inventory is an independent local search. A transient
    // failure loading the current model must not suppress these comparisons.
    if (!location.zipCode) {
      setResults([]);
      setStatus('ready');
      return;
    }

    const controller = new AbortController();
    setStatus('loading');
    setResults([]);
    void Promise.allSettled(candidates.map((candidate) => fetchLiveInventoryForVehicle({
      make: candidate.make,
      model: candidate.model,
      // Search each candidate model year in the selected Hub condition.
      year: Number(candidate.year),
      zip: location.zipCode,
      radius: radiusMiles,
      signal: controller.signal,
    }))).then((responses) => {
      if (controller.signal.aborted) return;
      const nextResults = responses.flatMap((response, index) => response.status === 'fulfilled'
        ? [summarizeInventory(candidates[index], response.value, condition)].filter((result): result is ModelMarketResult => result !== null)
        : []);
      nextResults.sort((left, right) => {
        const leftDistance = currentMedian === null ? Math.abs(left.medianPrice - vehicle.priceMin) : Math.abs(left.medianPrice - currentMedian);
        const rightDistance = currentMedian === null ? Math.abs(right.medianPrice - vehicle.priceMin) : Math.abs(right.medianPrice - currentMedian);
        return leftDistance - rightDistance;
      });
      setResults(nextResults.slice(0, 3));
      setStatus(responses.every((response) => response.status === 'rejected') ? 'error' : 'ready');
    });

    return () => controller.abort();
  }, [candidates, condition, currentMedian, location.zipCode, radiusMiles, vehicle.priceMin, vehicle.year]);

  const currentName = `${vehicle.year} ${vehicle.make} ${vehicle.model}`;
  const locationLabel = location.zipCode ? `ZIP ${location.zipCode}` : location.label;

  return (
    <section className="market-intelligence-modal__section similar-local-models" id="market-intelligence-similar-models" aria-labelledby="similar-local-models-title">
      <div className="market-intelligence-modal__section-head">
        <div>
          <p className="market-intelligence-modal__section-kicker">Local alternatives · {condition}</p>
          <h3 className="market-intelligence-modal__section-title" id="similar-local-models-title">Compare similar models nearby.</h3>
          <p className="market-intelligence-modal__source-note">
            Other models in the same body style, with local asking prices near {currentName}. Live {condition} Autotrader listings within {radiusMiles} miles of {locationLabel}; model years are shown for each option.
          </p>
        </div>
      </div>

      {status === 'loading' && (
        <div className="similar-local-models__status" role="status" aria-live="polite">
          Comparing nearby {condition} models…
        </div>
      )}

      {status === 'error' && (
        <div className="similar-local-models__status" role="status">
          Live comparisons are temporarily unavailable. Current model listings remain available above.
        </div>
      )}

      {status === 'ready' && results.length === 0 && (
        <div className="similar-local-models__status" role="status">
          Autotrader returned no comparable {condition} listings for this model year and search area.
        </div>
      )}

      {results.length > 0 && (
        <div className="similar-local-models__grid">
          {results.map((result) => {
            const difference = currentMedian === null ? null : result.medianPrice - currentMedian;
            return (
              <article className="similar-local-models__card" key={`${result.model.make}-${result.model.model}`}>
                <div className="similar-local-models__card-heading">
                  <div>
                    <p className="similar-local-models__model-meta">{result.model.bodyStyle} · {result.listingCount} listings</p>
                    <h4>{result.model.year} {result.model.make} {result.model.model}</h4>
                  </div>
                  <span className="similar-local-models__dealer-count">{result.dealerCount} {result.dealerCount === 1 ? 'dealer' : 'dealers'}</span>
                </div>
                <div className="similar-local-models__listings">
                  <h5>Local listings near the median</h5>
                  <ul>
                    {result.sampleListings.map(({ vehicle: listing, dealerName, dealerId }, index) => {
                      const listingLabel = `${listing.year} ${listing.make} ${listing.model}${listing.trim ? ` ${listing.trim}` : ''} at ${dealerName} for ${formatPrice(listing.price)}`;
                      const listingContent = (
                        <>
                          <OptimizedImage
                            src={listing.imageUrl ?? listing.imageUrls?.[0] ?? ''}
                            alt=""
                            aspectRatio="4/3"
                            wrapperClassName="similar-local-models__listing-photo"
                          />
                          <span className="similar-local-models__listing-copy">
                            <strong>{listing.trim || 'Trim not reported'}</strong>
                            <span>{dealerName}</span>
                          </span>
                          <strong className="similar-local-models__listing-price">{formatPrice(listing.price)}</strong>
                        </>
                      );

                      return (
                        <li key={`${listing.vin ?? listing.stockNumber ?? `${listing.trim}-${listing.price}`}-${index}`}>
                          {listing.dealerUrl ? (
                            <a
                              className="similar-local-models__listing-link"
                              href={listing.dealerUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open listing for ${listingLabel} in a new tab`}
                            >
                              {listingContent}
                            </a>
                          ) : (
                            <Link
                              className="similar-local-models__listing-link"
                              to={getLocalHubHref(result.model, location, radiusMiles, condition, dealerId)}
                              aria-label={`Browse ${dealerName} listings for ${result.model.year} ${result.model.make} ${result.model.model}`}
                            >
                              {listingContent}
                            </Link>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
                <div className="similar-local-models__median">
                  <span>Local median asking price</span>
                  <strong>{formatPrice(result.medianPrice)}</strong>
                </div>
                <div className="similar-local-models__comparison">
                  <span>Asking range</span>
                  <strong>{formatPrice(result.lowestPrice)}–{formatPrice(result.highestPrice)}</strong>
                </div>
                {difference !== null && (
                  <p className="similar-local-models__delta">
                    {difference === 0 ? 'Same median as' : `${formatPrice(Math.abs(difference))} ${difference < 0 ? 'below' : 'above'}`} {vehicle.make} {vehicle.model} local median
                  </p>
                )}
                <Link className="similar-local-models__link" to={getLocalHubHref(result.model, location, radiusMiles, condition)}>
                  <MapPin size={14} /> Explore local listings <ArrowUpRight size={14} />
                </Link>
              </article>
            );
          })}
        </div>
      )}
      <p className="similar-local-models__note">Asking prices are not sale prices. Availability and equipment can change; compare trim, mileage, fees, and incentives before deciding.</p>
    </section>
  );
};

export default SimilarLocalModels;
