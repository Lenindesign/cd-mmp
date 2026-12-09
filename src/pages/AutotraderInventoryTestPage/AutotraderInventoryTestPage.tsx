import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Image as ImageIcon, LoaderCircle, Search } from 'lucide-react';
import type { LiveInventoryDealer, LiveInventoryResponse, LiveInventoryVehicle } from '../../services/liveInventoryService';
import OfficialELotCarousel from '../../components/OfficialELotCarousel';
import type { Listing } from '../../services/listingsService';
import './AutotraderInventoryTestPage.css';

type ListingType = 'NEW' | 'USED' | 'CERTIFIED';
type RequestState = 'idle' | 'loading' | 'success' | 'error';

interface SearchValues {
  make: string;
  model: string;
  year: string;
  zip: string;
  radius: string;
  listingTypes: ListingType[];
  numRecords: string;
}

interface InventoryApiPayload extends Partial<LiveInventoryResponse> {
  error?: string;
  details?: string;
}

interface ListingPhotoProps {
  src: string;
  alt: string;
}

const listingTypeOptions: Array<{ value: ListingType; label: string }> = [
  { value: 'NEW', label: 'New' },
  { value: 'USED', label: 'Used' },
  { value: 'CERTIFIED', label: 'Certified' },
];

const currency = (value?: number) => typeof value === 'number'
  ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value)
  : 'Price unavailable';

const ListingPhoto = ({ src, alt }: ListingPhotoProps) => {
  const [loadState, setLoadState] = useState<'loading' | 'loaded' | 'error'>('loading');

  if (loadState === 'error') {
    return <div className="autotrader-test__photo-missing" role="img" aria-label={`${alt}: photo unavailable`}>Photo unavailable</div>;
  }

  return (
    <div className="autotrader-test__photo-wrap">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onLoad={() => setLoadState('loaded')}
        onError={() => setLoadState('error')}
      />
      <span className={`autotrader-test__photo-loaded${loadState === 'loaded' ? ' autotrader-test__photo-loaded--ready' : ''}`}>
        {loadState === 'loaded' ? 'Photo loaded' : 'Loading photo…'}
      </span>
    </div>
  );
};

const ListingCard = ({ dealer, vehicle }: { dealer: LiveInventoryDealer; vehicle: LiveInventoryVehicle }) => {
  const photos = vehicle.imageUrls?.length ? vehicle.imageUrls : vehicle.imageUrl ? [vehicle.imageUrl] : [];
  const condition = vehicle.isNew ? 'New' : vehicle.isCertified ? 'Certified' : 'Used';
  const title = `${vehicle.year} ${vehicle.make} ${vehicle.model}${vehicle.trim ? ` ${vehicle.trim}` : ''}`;
  const specs: Array<[string, string | undefined]> = [
    ['Trim', vehicle.trim],
    ['Body style', vehicle.bodyStyle],
    ['Fuel type', vehicle.fuelType],
    ['Mileage', vehicle.mileage !== undefined ? `${vehicle.mileage.toLocaleString()} mi` : undefined],
    ['Exterior', vehicle.exteriorColor],
    ['Interior', vehicle.interiorColor],
    ['MSRP', vehicle.msrp !== undefined ? currency(vehicle.msrp) : undefined],
    ['Days on site', vehicle.daysOnLot !== undefined ? String(vehicle.daysOnLot) : undefined],
    ['History', vehicle.owners === 1 ? 'One owner reported' : undefined],
    ['Accidents', vehicle.accidents === 0 ? 'No accidents reported' : undefined],
    ['Title', vehicle.titleStatus === 'Clean' ? 'No salvage title reported' : undefined],
  ].filter((spec): spec is [string, string] => Boolean(spec[1]));
  const featureCount = vehicle.vehicleFeatures?.reduce((count, group) => count + group.items.length, 0) ?? 0;

  return (
    <article className="autotrader-test__listing-card">
      {photos.length > 0 ? (
        <ListingPhoto src={photos[0]} alt={`${title}, listing photo 1`} />
      ) : (
        <div className="autotrader-test__photo-missing" role="img" aria-label={`${title}: no photo URL in API response`}>
          No photo URL returned
        </div>
      )}
      <div className="autotrader-test__listing-content">
        <div className="autotrader-test__listing-eyebrow">
          <span>{condition}</span>
          <span>{vehicle.mileage !== undefined ? `${vehicle.mileage.toLocaleString()} mi` : 'Mileage not provided'}</span>
        </div>
        <h3>{title}</h3>
        <p className="autotrader-test__listing-price">{currency(vehicle.price)}</p>
        <p className="autotrader-test__dealer-name">{dealer.name}</p>
        <p className="autotrader-test__listing-meta">
          {[dealer.distance !== undefined ? `${dealer.distance} mi away` : null, dealer.city && dealer.state ? `${dealer.city}, ${dealer.state}` : null]
            .filter(Boolean).join(' · ') || 'Dealer location unavailable'}
        </p>
        <section className="autotrader-test__specs" aria-label="Vehicle details from listing">
          <h4>Vehicle details</h4>
          {specs.length ? (
            <dl className="autotrader-test__spec-grid">
              {specs.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="autotrader-test__spec-empty">No specification fields were returned for this listing.</p>
          )}
          {featureCount ? (
            <details className="autotrader-test__features">
              <summary>Listing features ({featureCount})</summary>
              {vehicle.vehicleFeatures?.map(group => (
                <div key={group.category}>
                  <strong>{group.category}</strong>
                  <p>{group.items.join(' · ')}</p>
                </div>
              ))}
            </details>
          ) : null}
        </section>
        <div className="autotrader-test__photo-count">
          <ImageIcon size={15} aria-hidden="true" />
          {photos.length} {photos.length === 1 ? 'photo URL' : 'photo URLs'} in response
        </div>
        {photos.length > 1 ? (
          <details className="autotrader-test__additional-photos">
            <summary>Load {photos.length - 1} more photos</summary>
            <div className="autotrader-test__additional-grid">
              {photos.slice(1).map((photo, index) => (
                <ListingPhoto key={`${photo}-${index}`} src={photo} alt={`${title}, listing photo ${index + 2}`} />
              ))}
            </div>
          </details>
        ) : null}
        {vehicle.dealerUrl ? (
          <a className="autotrader-test__listing-link" href={vehicle.dealerUrl} target="_blank" rel="noreferrer">
            Open listing <ExternalLink size={14} aria-hidden="true" />
          </a>
        ) : null}
      </div>
    </article>
  );
};

const AutotraderInventoryTestPage = () => {
  const [values, setValues] = useState<SearchValues>({
    make: 'BMW',
    model: 'Z4',
    year: '2016',
    zip: '30328',
    radius: '0',
    listingTypes: ['USED', 'CERTIFIED'],
    numRecords: '100',
  });
  const [requestState, setRequestState] = useState<RequestState>('idle');
  const [result, setResult] = useState<LiveInventoryResponse | null>(null);
  const [requestError, setRequestError] = useState('');
  const [responseStatus, setResponseStatus] = useState<number | null>(null);
  const [requestUrl, setRequestUrl] = useState('');

  const listings = useMemo(() => (result?.dealers ?? []).flatMap(dealer =>
    dealer.inventory.map(vehicle => ({ dealer, vehicle }))
  ), [result]);
  const elotListings = useMemo<Listing[]>(() => listings.map(({ dealer, vehicle }, index) => {
    const indicator = vehicle.dealIndicator?.toLowerCase() ?? '';
    const priceBadge = indicator.includes('great')
      ? 'Great Price' as const
      : indicator.includes('good')
        ? 'Good Price' as const
        : undefined;

    return {
      id: vehicle.vin || vehicle.stockNumber || `${dealer.dealerId}-${index}`,
      year: vehicle.year,
      make: vehicle.make,
      model: vehicle.model,
      trim: vehicle.trim,
      price: vehicle.price,
      priceBadge,
      mileage: vehicle.mileage ?? 0,
      image: vehicle.imageUrl ?? '',
      slug: `${vehicle.year}-${vehicle.make}-${vehicle.model}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      dealerUrl: vehicle.dealerUrl,
      bodyStyle: vehicle.bodyStyle ?? '',
      features: vehicle.vehicleFeatures?.flatMap(group => group.items).slice(0, 3) ?? [],
      dealerName: dealer.name,
      dealerPhone: dealer.phone,
      dealerAddress: dealer.address,
      dealerRating: dealer.rating,
      distance: dealer.distance ?? 0,
      isNew: vehicle.isNew,
      isCertified: vehicle.isCertified,
      priceReduced: vehicle.isReducedPrice,
    };
  }), [listings]);
  const totalPhotoUrls = listings.reduce((count, listing) => {
    return count + (listing.vehicle.imageUrls?.length ?? (listing.vehicle.imageUrl ? 1 : 0));
  }, 0);
  const queryString = useMemo(() => {
    const params = new URLSearchParams({
      make: values.make.trim(),
      model: values.model.trim(),
      year: values.year,
      zip: values.zip,
      radius: values.radius,
      startYear: values.year,
      endYear: values.year,
      numRecords: values.numRecords,
      firstRecord: '0',
      sortBy: 'distanceASC',
    });
    values.listingTypes.forEach(type => params.append('listingType', type));
    return params.toString();
  }, [values]);

  const updateField = <K extends keyof SearchValues>(key: K, value: SearchValues[K]) => {
    setValues(current => ({ ...current, [key]: value }));
  };

  const toggleListingType = (type: ListingType) => {
    setValues(current => ({
      ...current,
      listingTypes: current.listingTypes.includes(type)
        ? current.listingTypes.filter(item => item !== type)
        : [...current.listingTypes, type],
    }));
  };

  const handleSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRequestError('');
    setResult(null);
    setResponseStatus(null);

    if (values.listingTypes.length === 0) {
      setRequestError('Choose at least one listing type.');
      setRequestState('error');
      return;
    }
    if (!/^\d{5}$/.test(values.zip)) {
      setRequestError('Enter a five-digit US ZIP code.');
      setRequestState('error');
      return;
    }

    const path = `/.netlify/functions/live-inventory?${queryString}`;
    setRequestUrl(path);
    setRequestState('loading');

    try {
      const response = await fetch(path, { cache: 'no-store' });
      setResponseStatus(response.status);
      const payload = await response.json() as InventoryApiPayload;
      if (!response.ok) {
        throw new Error(payload.details || payload.error || `Request failed with HTTP ${response.status}`);
      }
      setResult(payload as LiveInventoryResponse);
      setRequestState('success');
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The request could not be completed.');
      setRequestState('error');
    }
  };

  const accessBlocked = /\b(401|403)\b/.test(requestError);
  const canRenderAutotraderElot = requestState === 'success' && result?.source === 'autotrader' && elotListings.length > 0;
  const renderedListingCount = listings.length;
  const returnedListingCount = result?.totalResultCount ?? renderedListingCount;
  const requestRange = values.radius === '0' ? 'Any distance' : `${values.radius} miles`;

  return (
    <div className="autotrader-test-page">
      <div className="autotrader-test-page__banner">
        <div className="autotrader-test-page__banner-inner">
          <span className="autotrader-test-page__tag">API sandbox</span>
          <span>Autotrader inventory and photo diagnostics</span>
        </div>
      </div>

      <div className="autotrader-test">
        <header className="autotrader-test__header">
          <p className="autotrader-test__eyebrow">Car &amp; Driver · Autotrader integration</p>
          <h1>Inventory &amp; photo test</h1>
          <p>Run a documented search, inspect the listing fields returned by the server integration, and confirm which Autotrader photos load.</p>
        </header>

        <section className="autotrader-test__panel" aria-labelledby="autotrader-test-search-title">
          <div className="autotrader-test__panel-heading">
            <div>
              <h2 id="autotrader-test-search-title">Search parameters</h2>
              <p>The BMW Z4, 2016, ZIP 30328 values match the sample request you shared.</p>
            </div>
            <span className="autotrader-test__secure-note">Credentials stay server-side</span>
          </div>

          <form className="autotrader-test__form" onSubmit={handleSearch}>
            <label>
              Make
              <input value={values.make} onChange={event => updateField('make', event.target.value)} required />
            </label>
            <label>
              Model
              <input value={values.model} onChange={event => updateField('model', event.target.value)} required />
            </label>
            <label>
              Model year
              <input type="number" min="1990" max="2035" value={values.year} onChange={event => updateField('year', event.target.value)} required />
            </label>
            <label>
              ZIP code
              <input inputMode="numeric" pattern="\d{5}" maxLength={5} value={values.zip} onChange={event => updateField('zip', event.target.value.replace(/\D/g, '').slice(0, 5))} required />
            </label>
            <label>
              Search radius
              <select value={values.radius} onChange={event => updateField('radius', event.target.value)}>
                <option value="0">Any distance</option>
                {[10, 25, 50, 75, 100, 200, 300, 500].map(radius => <option key={radius} value={radius}>{radius} miles</option>)}
              </select>
            </label>
            <label>
              Listings per request
              <select value={values.numRecords} onChange={event => updateField('numRecords', event.target.value)}>
                {[10, 25, 50, 100].map(count => <option key={count} value={count}>{count}</option>)}
              </select>
            </label>
            <fieldset className="autotrader-test__listing-types">
              <legend>Listing type</legend>
              {listingTypeOptions.map(option => (
                <label key={option.value}>
                  <input type="checkbox" checked={values.listingTypes.includes(option.value)} onChange={() => toggleListingType(option.value)} />
                  {option.label}
                </label>
              ))}
            </fieldset>
            <button className="autotrader-test__submit" type="submit" disabled={requestState === 'loading'}>
              {requestState === 'loading' ? <LoaderCircle className="autotrader-test__spinner" size={17} aria-hidden="true" /> : <Search size={17} aria-hidden="true" />}
              {requestState === 'loading' ? 'Loading listings…' : 'Run Autotrader search'}
            </button>
          </form>
        </section>

        <section className="autotrader-test__panel autotrader-test__api-notes" aria-labelledby="autotrader-test-flow-title">
          <div className="autotrader-test__panel-heading">
            <div>
              <h2 id="autotrader-test-flow-title">Request flow and photo fields</h2>
              <p>Based on the API guide and the server adapter already used by Local Signals.</p>
            </div>
          </div>
          <div className="autotrader-test__flow-grid">
            <article>
              <span className="autotrader-test__flow-number">01</span>
              <h3>Resolve vehicle codes</h3>
              <code>GET api-prod.autotrader.com/rest/v0/searchoptions</code>
              <p>Server sends <code>X-CoxAuto-Caller-Id: car-and-driver</code>, then matches make and model codes.</p>
            </article>
            <article>
              <span className="autotrader-test__flow-number">02</span>
              <h3>Fetch listings</h3>
              <code>GET autotrader.com/rest/lsc/listing/car-and-driver</code>
              <p>Year, ZIP, radius, listing types, page size, and offset are passed to the server-side adapter.</p>
            </article>
            <article>
              <span className="autotrader-test__flow-number">03</span>
              <h3>Load listing photos</h3>
              <code>images.sources[].src</code>
              <p>Photo URLs are normalized by the server and loaded directly from the image host. Missing or blocked photos show text only.</p>
            </article>
          </div>
          <p className="autotrader-test__privacy-note">The browser calls the same-origin inventory function. Any Autotrader Cookie is read only by the server and never placed in page code or request logs.</p>
        </section>

        {canRenderAutotraderElot ? (
          <OfficialELotCarousel
            year={values.year}
            make={values.make}
            model={values.model}
            bodyStyle={elotListings[0].bodyStyle}
            location={`ZIP ${values.zip}`}
            listings={elotListings}
            title="For Sale Near You"
            resultsLinkLabel={`See all ${returnedListingCount} Autotrader results for ${values.year} ${values.make} ${values.model}`}
          />
        ) : (
          <section className="autotrader-test__elot-placeholder" aria-labelledby="autotrader-test-elot-title">
            <p className="autotrader-test__eyebrow">ELOT carousel preview</p>
            <h2 id="autotrader-test-elot-title">For Sale Near You</h2>
            <p>
              {requestState === 'error'
                ? 'Waiting for an authorized Autotrader response. The carousel will use only listings and photo URLs returned by the API.'
                : requestState === 'success' && result?.source !== 'autotrader'
                  ? 'This response came from fallback dealer feeds, not Autotrader. Run with the live Autotrader source to populate this carousel.'
                  : requestState === 'success'
                    ? 'Autotrader returned no listings for this search.'
                    : 'Run the search above to populate this carousel with returned Autotrader listings and their photos.'}
            </p>
          </section>
        )}

        {requestState === 'loading' ? (
          <div className="autotrader-test__status autotrader-test__status--loading" role="status">
            <LoaderCircle className="autotrader-test__spinner" size={20} aria-hidden="true" />
            Resolving the model and fetching listings…
          </div>
        ) : null}

        {requestState === 'error' ? (
          <div className="autotrader-test__error" role="alert">
            <AlertTriangle size={21} aria-hidden="true" />
            <div>
              <h2>{accessBlocked ? 'Autotrader rejected the listing request' : 'Inventory request failed'}</h2>
              <p>{requestError}</p>
              {accessBlocked ? (
                <p>This environment needs authorized listing access configured as <code>AUTOTRADER_COOKIE</code> on the server. The search-options request and cookie-protected listing request are separate; the cookie must not be added to browser code.</p>
              ) : null}
            </div>
            {responseStatus !== null ? <span className="autotrader-test__http-status">HTTP {responseStatus}</span> : null}
          </div>
        ) : null}

        {requestState === 'success' && result ? (
          <section className="autotrader-test__results" aria-labelledby="autotrader-test-results-title">
            <div className="autotrader-test__results-heading">
              <div>
                <p className="autotrader-test__eyebrow">{result.source === 'autotrader' ? 'Live Autotrader response' : 'Fallback inventory response'}</p>
                <h2 id="autotrader-test-results-title">{values.year} {values.make} {values.model}</h2>
                <p>{values.zip} · {requestRange} · {values.listingTypes.join(' + ')}</p>
              </div>
              <span className={`autotrader-test__source-badge${result.source === 'autotrader' ? ' autotrader-test__source-badge--live' : ''}`}>
                {result.source === 'autotrader' ? <CheckCircle2 size={15} aria-hidden="true" /> : <AlertTriangle size={15} aria-hidden="true" />}
                {result.source === 'autotrader' ? 'Autotrader' : 'Not Autotrader'}
              </span>
            </div>

            <div className="autotrader-test__stats" aria-label="Response summary">
              <div><span>Matched listings</span><strong>{returnedListingCount.toLocaleString()}</strong></div>
              <div><span>Returned in page</span><strong>{renderedListingCount.toLocaleString()}</strong></div>
              <div><span>Dealers</span><strong>{(result.dealers ?? []).length.toLocaleString()}</strong></div>
              <div><span>Photo URLs</span><strong>{totalPhotoUrls.toLocaleString()}</strong></div>
              <div><span>HTTP status</span><strong>{responseStatus ?? '—'}</strong></div>
            </div>

            {result.source !== 'autotrader' ? (
              <div className="autotrader-test__fallback-note" role="status">This response came from the fallback dealer feeds, so it does not confirm the Autotrader listing API or its images.</div>
            ) : null}

            {requestUrl ? (
              <details className="autotrader-test__request-details">
                <summary>Inspect request and response</summary>
                <div className="autotrader-test__request-grid">
                  <div>
                    <h3>Same-origin request</h3>
                    <code>{requestUrl}</code>
                  </div>
                  <div>
                    <h3>Search settings sent upstream</h3>
                    <code>startYear={values.year} · endYear={values.year} · searchRadius={values.radius} · listingType={values.listingTypes.join(',')} · numRecords={values.numRecords} · firstRecord=0 · sortBy=distanceASC</code>
                  </div>
                </div>
                <details className="autotrader-test__json-details">
                  <summary>Show normalized response JSON</summary>
                  <pre>{JSON.stringify(result, null, 2)}</pre>
                </details>
              </details>
            ) : null}

            {listings.length > 0 ? (
              <div className="autotrader-test__listing-grid">
                {listings.slice(0, 18).map(({ dealer, vehicle }, index) => (
                  <ListingCard key={`${vehicle.vin ?? vehicle.dealerUrl ?? index}-${index}`} dealer={dealer} vehicle={vehicle} />
                ))}
              </div>
            ) : (
              <div className="autotrader-test__empty">The API returned no matching dealer listings for these search parameters.</div>
            )}
            {listings.length > 18 ? <p className="autotrader-test__limit-note">Showing the first 18 of {listings.length} returned listings. The JSON panel includes the full page.</p> : null}
          </section>
        ) : null}

        {requestState === 'idle' ? (
          <div className="autotrader-test__idle">
            <ImageIcon size={24} aria-hidden="true" />
            <div>
              <strong>Ready to test the sample request</strong>
              <span>Searches through the existing server-side inventory adapter and checks actual image URLs in the browser.</span>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default AutotraderInventoryTestPage;
