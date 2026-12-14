import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { formatPrice } from '../../services/dealerService';
import { fetchLiveInventoryForVehicle, type LiveInventoryDealer, type LiveInventoryResponse, type LiveInventoryVehicle } from '../../services/liveInventoryService';
import type { Vehicle } from '../../services/vehicleService';

interface BudgetListing {
  dealer: LiveInventoryDealer;
  vehicle: LiveInventoryVehicle;
}

interface BudgetCrossShopProps {
  vehicle: Vehicle;
  zipCode: string;
  radiusMiles: number;
  budgetCap: number;
  budgetMode: string | null;
  budgetAmount: string | null;
  currentInventory?: LiveInventoryResponse | null;
}

const flattenInventory = (response: LiveInventoryResponse | null | undefined): BudgetListing[] =>
  (response?.dealers ?? []).flatMap((dealer) => dealer.inventory.map((vehicle) => ({ dealer, vehicle })));

const normalizeTrim = (trim: string) => trim.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const getTrimName = (trim: string) => trim.replace(/\s+/g, ' ').trim() || 'Trim not reported';

const BudgetListingCard = ({ listing, budgetCap, label }: { listing: BudgetListing; budgetCap: number; label?: string }) => {
  const { dealer, vehicle } = listing;
  const imageUrl = vehicle.imageUrl || vehicle.imageUrls?.find(Boolean) || '';
  const [imageUnavailable, setImageUnavailable] = useState(!imageUrl);
  const budgetHeadroom = Math.max(0, budgetCap - vehicle.price);
  return (
    <article className="market-snapshot__budget-listing">
      {imageUrl && !imageUnavailable ? (
        <img
          className="market-snapshot__budget-listing-photo"
          src={imageUrl}
          alt={`${vehicle.year} ${vehicle.make} ${vehicle.model} ${getTrimName(vehicle.trim)} listing`}
          loading="lazy"
          decoding="async"
          onError={() => setImageUnavailable(true)}
        />
      ) : (
        <div className="market-snapshot__budget-listing-photo-missing" role="img" aria-label="Listing photo unavailable">
          Photo unavailable
        </div>
      )}
      <div className="market-snapshot__budget-listing-main">
        <span className="market-snapshot__budget-listing-year">{vehicle.year} {vehicle.make} {vehicle.model}</span>
        <strong>{getTrimName(vehicle.trim)}</strong>
        <span>{dealer.name}{dealer.distance !== undefined ? ` · ${dealer.distance.toFixed(1)} mi away` : ''}</span>
        {!vehicle.isNew && (
          <span>{vehicle.mileage !== undefined ? `${vehicle.mileage.toLocaleString()} mi` : 'Mileage not reported'}{vehicle.isCertified ? ' · Certified' : ''}</span>
        )}
        {label && <em>{label}</em>}
      </div>
      <div className="market-snapshot__budget-listing-action">
        <strong>{formatPrice(vehicle.price)}</strong>
        <span className="market-snapshot__budget-headroom">{budgetHeadroom > 0 ? `${formatPrice(budgetHeadroom)} under budget` : 'At budget'}</span>
        {vehicle.dealerUrl ? (
          <a href={vehicle.dealerUrl} target="_blank" rel="noopener noreferrer">
            View listing <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        ) : <span className="market-snapshot__budget-listing-unavailable">Listing link unavailable</span>}
      </div>
    </article>
  );
};

const BudgetCrossShop = ({
  vehicle,
  zipCode,
  radiusMiles,
  budgetCap,
  budgetMode,
  budgetAmount,
  currentInventory,
}: BudgetCrossShopProps) => {
  const year = Number.parseInt(vehicle.year, 10);
  const usedStartYear = Math.max(2018, year - 5);
  const canReuseCurrentInventory = currentInventory?.source === 'autotrader'
    && currentInventory.zip?.replace(/\D/g, '').slice(0, 5) === zipCode.replace(/\D/g, '').slice(0, 5)
    && (currentInventory.searchRadius ?? 0) >= radiusMiles;
  const [refreshKey, setRefreshKey] = useState(0);
  const [inventory, setInventory] = useState<{ newResults: LiveInventoryResponse; usedResults: LiveInventoryResponse } | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    if (!zipCode || !Number.isFinite(year)) return;
    const controller = new AbortController();
    setStatus('loading');
    setInventory(null);
    const newInventoryRequest = canReuseCurrentInventory
      ? Promise.resolve(currentInventory as LiveInventoryResponse)
      : fetchLiveInventoryForVehicle({
          make: vehicle.make,
          model: vehicle.model,
          year,
          startYear: year,
          endYear: year,
          listingTypes: ['NEW'],
          zip: zipCode,
          radius: radiusMiles,
          signal: controller.signal,
        });
    const usedInventoryRequest = fetchLiveInventoryForVehicle({
      make: vehicle.make,
      model: vehicle.model,
      year,
      startYear: usedStartYear,
      endYear: year,
      listingTypes: ['USED', 'CERTIFIED'],
      zip: zipCode,
      radius: radiusMiles,
      signal: controller.signal,
    });

    Promise.all([newInventoryRequest, usedInventoryRequest])
      .then(([newResults, usedResults]) => {
        if (controller.signal.aborted) return;
        setInventory({ newResults, usedResults });
        setStatus('ready');
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setStatus('error');
      });
    return () => controller.abort();
  }, [canReuseCurrentInventory, currentInventory, radiusMiles, refreshKey, usedStartYear, vehicle.make, vehicle.model, year, zipCode]);

  const { newListings, usedListings, higherTrimRank } = useMemo(() => {
    const allNew = flattenInventory(inventory?.newResults)
      .filter(({ vehicle: item }) => item.isNew && item.year === year);
    const affordableNew = allNew
      .filter(({ vehicle: item }) => item.price <= budgetCap)
      .sort((left, right) => left.vehicle.price - right.vehicle.price);
    const allUsed = flattenInventory(inventory?.usedResults)
      .filter(({ vehicle: item }) => !item.isNew && item.year >= usedStartYear && item.year <= year);
    const affordableUsed = allUsed.filter(({ vehicle: item }) => item.price <= budgetCap);

    const currentTrimPrices = new Map<string, number[]>();
    allNew.forEach(({ vehicle: item }) => {
      const key = normalizeTrim(item.trim);
      if (!key) return;
      const prices = currentTrimPrices.get(key) ?? [];
      prices.push(item.msrp ?? item.price);
      currentTrimPrices.set(key, prices);
    });
    const trimRank = new Map([...currentTrimPrices.entries()]
      .map(([trim, prices]) => [trim, prices.reduce((sum, price) => sum + price, 0) / prices.length] as const)
      .sort((left, right) => left[1] - right[1])
      .map(([trim], index) => [trim, index] as const));
    const entryTrimRank = trimRank.size ? Math.min(...trimRank.values()) : Number.POSITIVE_INFINITY;
    const usedAboveEntryTrim = affordableUsed
      .filter(({ vehicle: item }) => (trimRank.get(normalizeTrim(item.trim)) ?? -1) > entryTrimRank)
      .sort((left, right) => {
        const trimDifference = (trimRank.get(normalizeTrim(right.vehicle.trim)) ?? -1) - (trimRank.get(normalizeTrim(left.vehicle.trim)) ?? -1);
        return trimDifference || (left.vehicle.mileage ?? Number.POSITIVE_INFINITY) - (right.vehicle.mileage ?? Number.POSITIVE_INFINITY);
      });
    const lowMileageUsed = [...affordableUsed]
      .filter(({ vehicle: item }) => item.mileage !== undefined)
      .sort((left, right) => (left.vehicle.mileage ?? 0) - (right.vehicle.mileage ?? 0));

    return {
      newListings: affordableNew.slice(0, 3),
      usedListings: (usedAboveEntryTrim.length ? usedAboveEntryTrim : lowMileageUsed).slice(0, 3),
      higherTrimRank: usedAboveEntryTrim.length > 0,
    };
  }, [budgetCap, inventory, usedStartYear, year]);

  const coverageIsPartial = Boolean(inventory && (
    inventory.newResults.coverage?.complete === false || inventory.usedResults.coverage?.complete === false
  ));
  const paymentCopy = budgetMode === 'monthly' && budgetAmount
    ? `A ${formatPrice(Number(budgetAmount))}/month payment maps to this estimated vehicle-price cap at 6.9% APR, 72 months, and 10% down. Taxes and fees are excluded.`
    : 'Using your maximum vehicle price; taxes and fees are excluded.';

  return (
    <section className="market-snapshot__budget-compare" aria-labelledby="market-snapshot-budget-title" aria-busy={status === 'loading'}>
      <header className="market-snapshot__budget-heading">
        <div>
          <span className="market-snapshot__budget-kicker">Budget cross-shop</span>
          <h3 id="market-snapshot-budget-title">Compare new &amp; used under {formatPrice(budgetCap)}</h3>
          <p>{paymentCopy} Autotrader listings for {vehicle.year} new and {usedStartYear}–{year} used {vehicle.make} {vehicle.model} models near {zipCode}, within {radiusMiles} miles.</p>
        </div>
        {status === 'error' && (
          <button type="button" className="market-snapshot__budget-retry" onClick={() => setRefreshKey((current) => current + 1)}>
            <RefreshCw size={14} aria-hidden="true" /> Retry
          </button>
        )}
      </header>

      <p className="market-snapshot__budget-method">
        <strong>Same comparison basis</strong>
        <span>Same {vehicle.make} {vehicle.model}, ZIP code, radius, and budget on both sides; only condition and model year change.</span>
      </p>

      {status === 'loading' && <p className="market-snapshot__budget-status" role="status"><span className="market-snapshot__budget-spinner" /> Searching Autotrader for new and used listings…</p>}
      {status === 'error' && <p className="market-snapshot__budget-status market-snapshot__budget-status--error" role="alert">The broader Autotrader comparison could not be loaded. Your current Hub listings are still available.</p>}
      {status === 'ready' && (
        <>
          <div className="market-snapshot__budget-groups">
            <section className="market-snapshot__budget-group" aria-labelledby="market-snapshot-budget-new-title">
              <header>
                <h4 id="market-snapshot-budget-new-title">New · {newListings.length} picks shown</h4>
                <span>{vehicle.year} model year</span>
              </header>
              {newListings.length ? newListings.map((listing) => (
                <BudgetListingCard key={listing.vehicle.vin ?? `${listing.dealer.dealerId}-${listing.vehicle.price}-${listing.vehicle.trim}`} listing={listing} budgetCap={budgetCap} />
              )) : <p className="market-snapshot__budget-empty">No current-year new listings were found at or under this amount.</p>}
            </section>
            <section className="market-snapshot__budget-group" aria-labelledby="market-snapshot-budget-used-title">
              <header>
                <h4 id="market-snapshot-budget-used-title">Used · {higherTrimRank ? 'higher-trim candidates' : 'lower-mileage picks'}</h4>
                <span>{usedStartYear}–{year} model years</span>
              </header>
              {usedListings.length ? usedListings.map((listing) => (
                <BudgetListingCard
                  key={listing.vehicle.vin ?? `${listing.dealer.dealerId}-${listing.vehicle.price}-${listing.vehicle.trim}`}
                  listing={listing}
                  budgetCap={budgetCap}
                  label={higherTrimRank ? 'Trim price ranks above current-year entry trim; verify equipment' : 'Sorted by lowest reported mileage'}
                />
              )) : <p className="market-snapshot__budget-empty">No used listings with reported mileage were found at or under this amount.</p>}
            </section>
          </div>
          {coverageIsPartial && <p className="market-snapshot__budget-coverage" role="note">Autotrader returned partial coverage for this search. More listings may be available.</p>}
          <p className="market-snapshot__budget-disclaimer">Prices are asking prices and exclude taxes and fees. Trim and mileage are shown as reported in the listing; equipment can vary by model year.</p>
        </>
      )}
    </section>
  );
};

export default BudgetCrossShop;
