import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { getListingsNearYou, type Listing } from '../../services/listingsService';
import type { LiveInventoryResponse } from '../../services/liveInventoryService';
import { OptimizedImage } from '../OptimizedImage';
import './OfficialELotCarousel.css';

type OfficialELotListing = Listing & {
  priceBadge?: 'Great Price' | 'Good Price';
};

interface OfficialELotCarouselProps {
  year: string | number;
  make: string;
  model: string;
  bodyStyle: string;
  location?: string;
  priceThreshold?: number;
  className?: string;
  title?: string;
  resultsLinkLabel?: string;
  resultsLinkPrefix?: string;
  resultsLinkAnchorLabel?: string;
  resultsLinkSuffix?: string;
  resultsLinkHref?: string;
  listings?: Listing[];
  liveInventory?: LiveInventoryResponse | null;
  liveInventoryStatus?: 'loading' | 'ready' | 'error';
}

type InventoryCondition = 'new' | 'used';

const formatCurrency = (value: number) => (
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value)
);

const getMarketplaceUrl = (year: string | number, make: string, model: string, condition: InventoryCondition = 'used') => {
  const params = new URLSearchParams({
    year: String(year),
    make,
    model,
  });

  return `https://www.caranddriver.com/cars-for-sale/${condition}?${params.toString()}`;
};

const getListingMarketplaceUrl = (listing: Listing) => {
  const condition = listing.isNew ? 'new' : 'used';
  const params = new URLSearchParams({
    year: String(listing.year),
    make: listing.make,
    model: listing.model,
  });

  if (listing.isCertified) {
    params.set('certified', 'true');
  }

  return `https://www.caranddriver.com/cars-for-sale/${condition}?${params.toString()}`;
};

const getListingConditionLabel = (listing: Listing) => {
  if (listing.isCertified) return `Certified ${listing.year}`;
  return `${listing.isNew ? 'New' : 'Used'} ${listing.year}`;
};

const OfficialELotCarousel = ({
  year,
  make,
  model,
  bodyStyle,
  location = 'Miami, FL',
  priceThreshold,
  className = '',
  title = 'For Sale Near You',
  resultsLinkLabel,
  resultsLinkPrefix,
  resultsLinkAnchorLabel,
  resultsLinkSuffix,
  resultsLinkHref,
  listings: suppliedListings,
  liveInventory,
  liveInventoryStatus,
}: OfficialELotCarouselProps) => {
  const headingId = useId();
  const carouselRef = useRef<HTMLDivElement>(null);
  const [carouselState, setCarouselState] = useState({
    canScrollPrevious: false,
    canScrollNext: false,
  });
  const [inventoryCondition, setInventoryCondition] = useState<InventoryCondition>('new');

  useEffect(() => {
    setInventoryCondition('new');
  }, [make, model, year]);

  const isLiveMode = liveInventoryStatus !== undefined;
  const listings = useMemo<OfficialELotListing[]>(() => {
    if (suppliedListings) {
      const greatPriceThreshold = priceThreshold ?? Number.NaN;
      return suppliedListings.slice(0, 8).map((listing) => ({
        ...listing,
        priceBadge: listing.priceBadge ?? (
          Number.isFinite(greatPriceThreshold)
            ? listing.price <= greatPriceThreshold ? 'Great Price' : 'Good Price'
            : undefined
        ),
      }));
    }

    if (isLiveMode) {
      if (liveInventory?.source !== 'autotrader') return [];
      const modelYear = Number(year);
      return liveInventory.dealers.flatMap((dealer) => dealer.inventory
        .filter((vehicle) => (
          vehicle.isNew === (inventoryCondition === 'new') &&
          (inventoryCondition === 'new'
            ? vehicle.year === modelYear
            : vehicle.year <= modelYear && vehicle.year >= modelYear - 2) &&
          vehicle.make.toLowerCase() === make.toLowerCase() &&
          vehicle.model.toLowerCase() === model.toLowerCase() &&
          Number.isFinite(vehicle.price) && vehicle.price > 0
        ))
        .map((vehicle): Listing => ({
          id: vehicle.vin ?? vehicle.stockNumber ?? `${dealer.dealerId}-${vehicle.year}-${vehicle.trim}-${vehicle.price}`,
          year: vehicle.year,
          make: vehicle.make,
          model: vehicle.model,
          trim: vehicle.trim,
          price: vehicle.price,
          msrp: vehicle.msrp,
          originalPrice: vehicle.recentPriceDropAmount ? vehicle.price + vehicle.recentPriceDropAmount : undefined,
          mileage: vehicle.mileage ?? 0,
          image: vehicle.imageUrl ?? vehicle.imageUrls?.[0] ?? '',
          slug: `${vehicle.year}/${vehicle.make}/${vehicle.model}`,
          dealerUrl: vehicle.dealerUrl,
          bodyStyle: vehicle.bodyStyle ?? bodyStyle,
          features: [
            ...(vehicle.owners === 1 ? ['One owner'] : []),
            ...(vehicle.accidents === 0 ? ['No accidents reported'] : []),
            ...(vehicle.exteriorColor ? [vehicle.exteriorColor] : []),
          ],
          dealerName: dealer.name,
          dealerPhone: dealer.phone,
          dealerAddress: `${dealer.address}, ${dealer.city}, ${dealer.state} ${dealer.zipCode}`,
          dealerRating: dealer.rating,
          distance: dealer.distance ?? 0,
          isNew: vehicle.isNew,
          isCertified: vehicle.isCertified,
          priceReduced: vehicle.isReducedPrice,
        })))
        .sort((a, b) => a.price - b.price)
        .slice(0, 8);
    }

    const nearbyListings = getListingsNearYou({
      make,
      model,
      bodyStyle,
      location,
    });
    const preferredListings = nearbyListings.filter((listing) => (
      listing.make === make &&
      listing.model === model
    ));
    const sortedListings = [
      ...preferredListings.filter((listing) => !listing.isNew),
      ...preferredListings.filter((listing) => listing.isNew),
    ];
    const uniqueListings = sortedListings.filter((listing, index, allListings) => (
      allListings.findIndex((item) => item.id === listing.id) === index
    ));
    const greatPriceThreshold = priceThreshold ?? Number.POSITIVE_INFINITY;

    return uniqueListings.slice(0, 8).map((listing) => ({
      ...listing,
      priceBadge: listing.price <= greatPriceThreshold ? 'Great Price' : 'Good Price',
    }));
  }, [bodyStyle, inventoryCondition, isLiveMode, liveInventory, location, make, model, priceThreshold, suppliedListings, year]);

  const liveConditionCounts = useMemo(() => {
    if (liveInventory?.source !== 'autotrader') return null;
    const modelYear = Number(year);
    const counts: Record<InventoryCondition, number> = { new: 0, used: 0 };
    const seen = new Set<string>();
    for (const dealer of liveInventory.dealers) {
      for (const vehicle of dealer.inventory) {
        if (vehicle.make.toLowerCase() !== make.toLowerCase() || vehicle.model.toLowerCase() !== model.toLowerCase()) continue;
        const condition = vehicle.isNew ? 'new' : 'used';
        const inYearRange = condition === 'new'
          ? vehicle.year === modelYear
          : vehicle.year <= modelYear && vehicle.year >= modelYear - 2;
        if (!inYearRange) continue;
        const key = vehicle.vin?.trim().toLowerCase()
          || vehicle.stockNumber?.trim().toLowerCase()
          || `${dealer.dealerId}-${vehicle.year}-${vehicle.trim}-${vehicle.price}`;
        if (seen.has(key)) continue;
        seen.add(key);
        counts[condition] += 1;
      }
    }
    return counts;
  }, [liveInventory, make, model, year]);

  const updateCarouselState = useCallback(() => {
    const carousel = carouselRef.current;
    if (!carousel) return;

    const maxScrollLeft = carousel.scrollWidth - carousel.clientWidth;
    setCarouselState({
      canScrollPrevious: carousel.scrollLeft > 1,
      canScrollNext: carousel.scrollLeft < maxScrollLeft - 1,
    });
  }, []);

  useEffect(() => {
    const carousel = carouselRef.current;
    if (!carousel) return undefined;

    updateCarouselState();
    carousel.addEventListener('scroll', updateCarouselState, { passive: true });
    window.addEventListener('resize', updateCarouselState);

    return () => {
      carousel.removeEventListener('scroll', updateCarouselState);
      window.removeEventListener('resize', updateCarouselState);
    };
  }, [listings.length, updateCarouselState]);

  const scrollListings = (direction: 'previous' | 'next') => {
    const carousel = carouselRef.current;
    if (!carousel) return;

    carousel.scrollBy({
      left: direction === 'next' ? carousel.clientWidth * 0.9 : -carousel.clientWidth * 0.9,
      behavior: 'smooth',
    });
  };

  if (listings.length === 0 && !isLiveMode) {
    return null;
  }

  const sectionClassName = [
    'aio-payment__light-affordable-section',
    'aio-payment__light-elot-section',
    'official-elot-section',
    className,
  ].filter(Boolean).join(' ');
  const allResultsHref = resultsLinkHref ?? getMarketplaceUrl(year, make, model, inventoryCondition);
  const searchLabel = `${inventoryCondition} ${year} ${make} ${model}`;
  const resultsText = resultsLinkLabel ?? `See all results for ${searchLabel} for sale near ${location}`;
  const hasInlineResultsLink = Boolean(resultsLinkAnchorLabel);

  return (
    <section className={sectionClassName}>
      <div className="container">
        <section className="aio-payment__light-elot" aria-labelledby={headingId}>
          <div className="aio-payment__light-elot-head">
            <h2 id={headingId}>{title}</h2>
            {hasInlineResultsLink ? (
              <p className="aio-payment__light-elot-results-line">
                {resultsLinkPrefix ?? 'See all results for'}{' '}
                <a className="aio-payment__light-elot-results-link" href={allResultsHref}>
                  {resultsLinkAnchorLabel}
                </a>
                {resultsLinkSuffix ? ` ${resultsLinkSuffix}` : null}
                <ArrowRight size={18} aria-hidden="true" />
              </p>
            ) : (
              <a className="aio-payment__light-elot-results-link" href={allResultsHref}>
                <span>{resultsText}</span>
                <ArrowRight size={18} aria-hidden="true" />
              </a>
            )}
          </div>

          {isLiveMode ? (
            <div className="official-elot-condition-switch ui-segmented-control" role="group" aria-label="Choose new or used listings">
              {(['new', 'used'] as const).map((conditionOption) => {
                const count = liveConditionCounts?.[conditionOption];
                return (
                  <button
                    key={conditionOption}
                    type="button"
                    aria-pressed={inventoryCondition === conditionOption}
                    className={inventoryCondition === conditionOption ? 'official-elot-condition-switch__button is-selected' : 'official-elot-condition-switch__button'}
                    onClick={() => setInventoryCondition(conditionOption)}
                  >
                    {conditionOption === 'new' ? 'New' : 'Used'}{count !== undefined ? ` (${count})` : ''}
                  </button>
                );
              })}
            </div>
          ) : null}

          {isLiveMode && liveInventoryStatus !== 'ready' ? (
            <p className="aio-payment__light-elot-live-status" role="status" aria-live="polite">
              {liveInventoryStatus === 'loading'
                ? 'Loading live Autotrader listings…'
                : 'Autotrader listings are temporarily unavailable.'}
            </p>
          ) : isLiveMode && liveInventory?.source !== 'autotrader' ? (
            <p className="aio-payment__light-elot-live-status" role="status">
              Live Autotrader listings were not returned for this search.
            </p>
          ) : isLiveMode && listings.length === 0 ? (
            <p className="aio-payment__light-elot-live-status" role="status">
              No used {year} {make} {model} listings were returned for this search.
            </p>
          ) : null}

          {listings.length > 0 && <div className="aio-payment__light-elot-carousel-wrap">
            <button
              type="button"
              className="aio-payment__light-elot-nav aio-payment__light-elot-nav--left"
              onClick={() => scrollListings('previous')}
              disabled={!carouselState.canScrollPrevious}
              aria-label="Show previous listings"
            >
              <ChevronLeft size={22} aria-hidden="true" />
            </button>

            <div ref={carouselRef} className="aio-payment__light-elot-carousel" role="list">
              {listings.map((listing) => {
                const listingMarketplaceHref = getListingMarketplaceUrl(listing);

                return (
                  <article key={listing.id} className="aio-payment__light-elot-card" role="listitem">
                    <a
                      href={listingMarketplaceHref}
                      className="aio-payment__light-elot-image-link"
                      aria-label={`Shop ${listing.year} ${listing.make} ${listing.model} ${listing.trim} in C/D Marketplace`}
                    >
                      {listing.image ? (
                        <OptimizedImage
                          src={listing.image}
                          alt={`${listing.year} ${listing.make} ${listing.model} ${listing.trim}`}
                          aspectRatio="4/3"
                          wrapperClassName="aio-payment__light-elot-image"
                        />
                      ) : (
                        <span className="aio-payment__light-elot-image aio-payment__light-elot-image--missing">Photo unavailable</span>
                      )}
                      {listing.priceBadge ? (
                        <span className={`aio-payment__light-elot-price-badge aio-payment__light-elot-price-badge--${listing.priceBadge === 'Great Price' ? 'great' : 'good'}`}>
                          {listing.priceBadge}
                        </span>
                      ) : null}
                    </a>
                    <div className="aio-payment__light-elot-card-body">
                      <p className="aio-payment__light-elot-kicker">{getListingConditionLabel(listing)}</p>
                      <h3 className="aio-payment__light-elot-card-title">
                        <a href={listingMarketplaceHref}>{listing.year} {listing.make} {listing.model} {listing.trim}</a>
                      </h3>
                      <p className="aio-payment__light-elot-card-price">
                        <span aria-hidden="true">$</span>
                        {formatCurrency(listing.price).replace('$', '')}
                      </p>
                      <p className="aio-payment__light-elot-dealer">{listing.dealerName}</p>
                    </div>
                  </article>
                );
              })}
            </div>

            <button
              type="button"
              className="aio-payment__light-elot-nav aio-payment__light-elot-nav--right"
              onClick={() => scrollListings('next')}
              disabled={!carouselState.canScrollNext}
              aria-label="Show more listings"
            >
              <ChevronRight size={22} aria-hidden="true" />
            </button>
          </div>}
        </section>
      </div>
    </section>
  );
};

export default OfficialELotCarousel;
