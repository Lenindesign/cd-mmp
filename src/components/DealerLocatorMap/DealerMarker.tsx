import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InfoWindow, Marker, useMarkerRef } from '@vis.gl/react-google-maps';
import { createPortal } from 'react-dom';
import { Award, Star, ChevronLeft, ChevronRight, X, Images } from 'lucide-react';
import type { DealerWithScore, VehicleInventoryItem } from '../../services/dealerService';
import { formatPrice, formatDistance } from '../../services/dealerService';
import './DealerLocatorMap.css';

interface DealerMarkerProps {
  dealer: DealerWithScore;
  index?: number; // 1-based index for numbered markers
  isSelected?: boolean;
  isHovered?: boolean;
  onClick?: () => void;
  onHover?: (dealer: DealerWithScore | null) => void;
  onCloseDetails?: () => void;
  onActiveListingChange?: (dealerId: string, listing: VehicleInventoryItem) => void;
  activeMapListing?: { dealerId: string; item: VehicleInventoryItem } | null;
  hoveredMapListing?: { dealerId: string; item: VehicleInventoryItem } | null;
  vehicleName?: string;
}

const DealerMarker = ({
  dealer,
  index,
  isSelected = false,
  isHovered = false,
  onClick,
  onHover,
  onCloseDetails,
  onActiveListingChange,
  activeMapListing,
  hoveredMapListing,
  vehicleName,
}: DealerMarkerProps) => {
  const [markerRef, marker] = useMarkerRef();
  const [showInfoWindow, setShowInfoWindow] = useState(false);
  const [isInfoWindowDismissed, setIsInfoWindowDismissed] = useState(false);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [currentListingIndex, setCurrentListingIndex] = useState(0);
  const [hasImageError, setHasImageError] = useState(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const galleryTriggerRef = useRef<HTMLButtonElement>(null);
  const galleryCloseRef = useRef<HTMLButtonElement>(null);
  const infoWindowCloseTimer = useRef<number | null>(null);
  const skipStaleActiveListingRef = useRef(false);

  const dealerListings = useMemo(
    () => [...dealer.inventory].sort((a, b) => a.price - b.price),
    [dealer.inventory],
  );
  const matchingVehicleCount = dealer.inventory.length;
  const previewPrice = dealer.inventory
    .map(({ price }) => price)
    .filter((price) => Number.isFinite(price) && price > 0)
    .sort((a, b) => a - b)[0];
  const dealerInventorySignature = dealerListings
    .map((unit) => unit.vin ?? unit.stockNumber ?? `${unit.year}-${unit.trim}-${unit.price}`)
    .join('|');
  const activeListing = dealerListings[currentListingIndex] ?? dealerListings[0];
  const isBestDealListing = Boolean(
    activeListing && dealer.dealScore.isBestDeal && activeListing.price === dealer.lowestPrice,
  );
  const activeListingMissingData = activeListing ? [
    activeListing.daysOnLot === undefined ? 'days on lot' : null,
    !activeListing.isNew && activeListing.mileage === undefined ? 'mileage' : null,
    !activeListing.isNew && activeListing.owners === undefined ? 'owner history' : null,
    !activeListing.isNew && activeListing.accidents === undefined ? 'accident history' : null,
    !activeListing.isNew && activeListing.titleStatus === undefined ? 'title status' : null,
  ].filter((value): value is string => Boolean(value)) : [];
  const listingImages = activeListing
    ? Array.from(new Set([...(activeListing.imageUrls ?? []), activeListing.imageUrl].filter((image): image is string => Boolean(image))))
    : [];
  const allImages = listingImages;
  const listingUrl = activeListing?.dealerUrl ?? (activeListing?.vin
    ? `https://www.autotrader.com/cars-for-sale/all-cars?vin=${encodeURIComponent(activeListing.vin)}`
    : undefined);
  const imageSignature = allImages.join('|');
  const isCompactPreview = isHovered && !showInfoWindow && !isSelected;

  useEffect(() => {
    setCurrentListingIndex(0);
  }, [dealer.id, dealerInventorySignature]);

  useEffect(() => {
    const targetListing = hoveredMapListing?.dealerId === dealer.id
      ? hoveredMapListing.item
      : activeMapListing?.dealerId === dealer.id
        ? activeMapListing.item
        : null;
    if (!targetListing) return;
    const targetIndex = dealerListings.findIndex((listing) => (
      listing === targetListing
      || Boolean(listing.vin && targetListing.vin && listing.vin === targetListing.vin)
      || Boolean(listing.stockNumber && targetListing.stockNumber && listing.stockNumber === targetListing.stockNumber)
      || (
        listing.year === targetListing.year
        && listing.make === targetListing.make
        && listing.model === targetListing.model
        && listing.trim === targetListing.trim
        && listing.price === targetListing.price
        && listing.exteriorColor === targetListing.exteriorColor
        && listing.daysOnLot === targetListing.daysOnLot
      )
    ));
    if (targetIndex >= 0 && targetIndex !== currentListingIndex) {
      // The marker is catching up to the list's selected/previewed listing.
      // Its active-listing effect runs in this same commit, so don't let the
      // old index overwrite the newer selection before this update renders.
      skipStaleActiveListingRef.current = true;
      setCurrentListingIndex(targetIndex);
      setCurrentImageIndex(0);
    }
  }, [activeMapListing, currentListingIndex, dealer.id, dealerListings, hoveredMapListing]);

  useEffect(() => {
    if (skipStaleActiveListingRef.current) {
      skipStaleActiveListingRef.current = false;
      return;
    }
    if ((isSelected || showInfoWindow) && activeListing) {
      onActiveListingChange?.(dealer.id, activeListing);
    }
  }, [activeListing, dealer.id, isSelected, onActiveListingChange, showInfoWindow]);

  useEffect(() => {
    setCurrentImageIndex(0);
  }, [imageSignature]);

  useEffect(() => {
    setHasImageError(false);
  }, [allImages[currentImageIndex], imageSignature]);

  useEffect(() => () => {
    if (infoWindowCloseTimer.current !== null) {
      window.clearTimeout(infoWindowCloseTimer.current);
    }
  }, []);

  const handlePrevImage = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentImageIndex(prev => (prev === 0 ? allImages.length - 1 : prev - 1));
  }, [allImages.length]);

  const handleNextImage = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentImageIndex(prev => (prev === allImages.length - 1 ? 0 : prev + 1));
  }, [allImages.length]);

  const handleListingChange = useCallback((direction: -1 | 1, e: React.MouseEvent) => {
    e.stopPropagation();
    if (dealerListings.length < 2) return;
    setCurrentListingIndex((current) => (current + direction + dealerListings.length) % dealerListings.length);
    setCurrentImageIndex(0);
  }, [dealerListings.length]);

  const handleClick = useCallback(() => {
    onClick?.();
    setIsInfoWindowDismissed(false);
    setShowInfoWindow(true);
  }, [onClick]);

  const handleInfoWindowDismiss = useCallback((event: React.MouseEvent) => {
    event.stopPropagation();
    setIsInfoWindowDismissed(true);
    setShowInfoWindow(false);
    onHover?.(null);
    onCloseDetails?.();
  }, [onCloseDetails, onHover]);

  const handleInfoWindowClose = useCallback(() => {
    setShowInfoWindow(false);
  }, []);

  const handleMouseEnter = useCallback(() => {
    if (infoWindowCloseTimer.current !== null) {
      window.clearTimeout(infoWindowCloseTimer.current);
      infoWindowCloseTimer.current = null;
    }
    setIsInfoWindowDismissed(false);
    onHover?.(dealer);
  }, [dealer, onHover]);

  const handleMouseLeave = useCallback(() => {
    // Keep the popup alive briefly while the pointer travels from the map pin
    // into the InfoWindow. Without this bridge, the popup closes under the
    // pointer and appears to chase it.
    infoWindowCloseTimer.current = window.setTimeout(() => {
      onHover?.(null);
      setShowInfoWindow(false);
      infoWindowCloseTimer.current = null;
    }, 180);
  }, [onHover]);

  const handleInfoWindowEnter = useCallback(() => {
    if (infoWindowCloseTimer.current !== null) {
      window.clearTimeout(infoWindowCloseTimer.current);
      infoWindowCloseTimer.current = null;
    }
  }, []);

  const handleInfoWindowLeave = useCallback(() => {
    onHover?.(null);
    setShowInfoWindow(false);
  }, [onHover]);

  const closeGallery = useCallback(() => {
    setIsGalleryOpen(false);
    window.requestAnimationFrame(() => galleryTriggerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!isGalleryOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    galleryCloseRef.current?.focus();
    const handleGalleryKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeGallery();
      if (event.key === 'ArrowLeft' && allImages.length > 1) {
        setCurrentImageIndex((index) => (index + allImages.length - 1) % allImages.length);
      }
      if (event.key === 'ArrowRight' && allImages.length > 1) {
        setCurrentImageIndex((index) => (index + 1) % allImages.length);
      }
      if (event.key === 'PageUp' && dealerListings.length > 1) {
        event.preventDefault();
        setCurrentListingIndex((index) => (index + dealerListings.length - 1) % dealerListings.length);
        setCurrentImageIndex(0);
      }
      if (event.key === 'PageDown' && dealerListings.length > 1) {
        event.preventDefault();
        setCurrentListingIndex((index) => (index + 1) % dealerListings.length);
        setCurrentImageIndex(0);
      }
      if (event.key === 'Tab') {
        const dialog = document.querySelector<HTMLElement>('.dealer-photo-gallery');
        const focusable = dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]');
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleGalleryKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleGalleryKeyDown);
    };
  }, [isGalleryOpen, allImages.length, closeGallery, dealerListings.length]);

  // Determine marker style based on state
  const getMarkerStyle = () => {
    if (dealer.dealScore.isBestDeal) {
      return {
        background: '#DBCA8B',
        borderColor: '#A59143',
        scale: 1.1,
      };
    }
    if (isSelected) {
      return {
        background: '#1B5F8A',
        borderColor: '#154d70',
        scale: 1.3,
      };
    }
    return {
      background: '#1B5F8A',
      borderColor: '#154d70',
      scale: 1,
    };
  };

  const style = getMarkerStyle();
  const markerScale = style.scale >= 1.3 ? 1.1 : style.scale > 1 ? 1 : 0.92;
  const markerLabel = index !== undefined
    ? String(index)
    : dealer.dealScore.isBestDeal
      ? '★'
      : '';
  const markerIcon: google.maps.Symbol = {
    path: 'M 0,0 C -3,-4 -12,-11 -12,-17 A 12,12 0 1 1 12,-17 C 12,-11 3,-4 0,0 Z',
    fillColor: style.background,
    fillOpacity: 1,
    strokeColor: style.borderColor,
    strokeWeight: 2,
    scale: markerScale,
    anchor: { x: 0, y: 0 } as google.maps.Point,
    labelOrigin: { x: 0, y: -17 } as google.maps.Point,
  };

  return (
    <>
      <Marker
        ref={markerRef}
        position={{ lat: dealer.lat, lng: dealer.lng }}
        onClick={handleClick}
        onMouseOver={handleMouseEnter}
        onMouseOut={handleMouseLeave}
        title={dealer.name}
        zIndex={isSelected || isHovered ? 20 : dealer.dealScore.isBestDeal ? 10 : undefined}
        icon={markerIcon}
        label={{
          text: markerLabel,
          color: dealer.dealScore.isBestDeal ? '#222222' : '#ffffff',
          fontFamily: 'Arial, sans-serif',
          fontSize: '12px',
          fontWeight: '700',
        }}
      />

      {/* Show a compact text preview on hover; expand the listing card after selection or click. */}
      {!isInfoWindowDismissed && (showInfoWindow || isSelected || isHovered) && marker && (
        <InfoWindow
          anchor={marker}
          onCloseClick={handleInfoWindowClose}
          shouldFocus={false}
          // Clicking/selecting a marker lets Google pan the map enough to keep
          // the full listing card in view. Hover previews stay stationary.
          disableAutoPan={!isSelected}
          className="dealer-info-window"
        >
          <div
            className={`dealer-info-window__content${isCompactPreview ? ' dealer-info-window__content--preview' : ''}`}
            onMouseEnter={handleInfoWindowEnter}
            onMouseLeave={handleInfoWindowLeave}
          >
            {isCompactPreview ? (
              <button
                type="button"
                className="dealer-info-window__preview"
                onClick={(event) => {
                  event.stopPropagation();
                  handleClick();
                }}
                aria-label={`View ${matchingVehicleCount} matching ${matchingVehicleCount === 1 ? 'car' : 'cars'} at ${dealer.name}`}
              >
                <span className="dealer-info-window__preview-dealer">{dealer.name}</span>
                <strong className="dealer-info-window__preview-count">
                  {matchingVehicleCount} matching {matchingVehicleCount === 1 ? 'car' : 'cars'}
                </strong>
                {previewPrice !== undefined && (
                  <span className="dealer-info-window__preview-price">
                    <span className="dealer-info-window__preview-from">From</span> {formatPrice(previewPrice)}
                  </span>
                )}
                <span className="dealer-info-window__preview-hint">View matching cars <ChevronRight size={13} aria-hidden="true" /></span>
              </button>
            ) : (
              <>
            <button
              type="button"
              className="dealer-info-window__close"
              onClick={handleInfoWindowDismiss}
              aria-label="Close dealer details"
            >
              <X size={16} aria-hidden="true" />
            </button>
            {/* Vehicle Image Slideshow */}
            {allImages.length > 0 && !hasImageError && (
              <div className="dealer-info-window__slideshow">
                <img
                  src={allImages[currentImageIndex]} 
                  alt={`${activeListing ? `${activeListing.year} ${activeListing.make} ${activeListing.model}` : vehicleName || 'Vehicle'} - Photo ${currentImageIndex + 1}`}
                  className="dealer-info-window__slide-image"
                  onError={() => setHasImageError(true)}
                />
                <button
                  ref={galleryTriggerRef}
                  type="button"
                  className="dealer-info-window__gallery-open"
                  onClick={(event) => {
                    event.stopPropagation();
                    setIsGalleryOpen(true);
                  }}
                  aria-label={`Open photo gallery for ${activeListing ? `${activeListing.year} ${activeListing.make} ${activeListing.model}` : vehicleName || 'vehicle'}`}
                >
                  <Images size={14} aria-hidden="true" />
                  <span>View photos</span>
                </button>
                {allImages.length > 1 && (
                  <>
                    <button 
                      className="dealer-info-window__nav dealer-info-window__nav--prev"
                      onClick={handlePrevImage}
                      aria-label="Previous image"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <button 
                      className="dealer-info-window__nav dealer-info-window__nav--next"
                      onClick={handleNextImage}
                      aria-label="Next image"
                    >
                      <ChevronRight size={16} />
                    </button>
                    <div className="dealer-info-window__dots">
                      {allImages.map((_, idx) => (
                        <button
                          key={idx}
                          className={`dealer-info-window__dot ${idx === currentImageIndex ? 'dealer-info-window__dot--active' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setCurrentImageIndex(idx);
                          }}
                          aria-label={`Go to image ${idx + 1}`}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            {allImages.length > 0 && hasImageError && (
              <div className="dealer-info-window__image-missing" role="img" aria-label="Vehicle photo unavailable">
                Listing photo unavailable
              </div>
            )}
            {allImages.length === 0 && (
              <div className="dealer-info-window__image-missing" role="img" aria-label="Listing photo unavailable">
                Listing photo unavailable
              </div>
            )}
            
            <div className="dealer-info-window__body">
              <h3 className="dealer-info-window__name">{dealer.name}</h3>

              {activeListing && (
                <>
                  <div className="dealer-info-window__vehicle-heading">
                    <div className="dealer-info-window__vehicle-title">
                      {activeListing.year} {activeListing.make} {activeListing.model} {activeListing.trim}
                    </div>
                    {isBestDealListing && (
                      <span className="dealer-info-window__badge">
                        <Award size={10} />
                        Best Deal
                      </span>
                    )}
                  </div>
                  <div className="dealer-info-window__vehicle-mileage">
                    {activeListing.isNew
                      ? 'New vehicle'
                      : activeListing.mileage !== undefined
                        ? `Vehicle mileage: ${activeListing.mileage.toLocaleString()} mi`
                        : 'Vehicle mileage: not reported'}
                  </div>
                  {activeListingMissingData.length > 0 && (
                    <p className="dealer-info-window__data-note">
                      Not reported: {activeListingMissingData.join(', ')}
                    </p>
                  )}
                </>
              )}

              {dealerListings.length > 0 && (
                <div className="dealer-info-window__inventory-nav" aria-label="Dealer inventory">
                  <span>{dealerListings.length} {dealerListings.length === 1 ? 'matching car' : 'matching cars'}</span>
                  <div className="dealer-info-window__inventory-controls">
                    <button type="button" onClick={(e) => handleListingChange(-1, e)} disabled={dealerListings.length < 2} aria-label={`Previous vehicle at ${dealer.name}`}>
                      <ChevronLeft size={14} />
                    </button>
                    <span>{currentListingIndex + 1} of {dealerListings.length}</span>
                    <button type="button" onClick={(e) => handleListingChange(1, e)} disabled={dealerListings.length < 2} aria-label={`Next vehicle at ${dealer.name}`}>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
              
              <div className="dealer-info-window__meta">
                {dealer.rating > 0 && (
                  <div className="dealer-info-window__rating">
                    <Star size={14} fill="var(--color-gold)" stroke="var(--color-gold)" />
                    <span className="dealer-info-window__rating-value">{dealer.rating.toFixed(1)}</span>
                    <span className="dealer-info-window__rating-count">({dealer.reviewCount} reviews)</span>
                  </div>
                )}
                <span className="dealer-info-window__distance">
                  Dealer distance: {formatDistance(dealer.distance || 0)} away
                </span>
              </div>
              
              <div className="dealer-info-window__price-row">
                <span className="dealer-info-window__price">
                  {activeListing ? formatPrice(activeListing.price) : `from ${formatPrice(dealer.lowestPrice)}`}
                </span>
                {activeListing?.daysOnLot !== undefined && (
                  <span className="dealer-info-window__days-on-lot">
                    {activeListing.daysOnLot} {activeListing.daysOnLot === 1 ? 'day' : 'days'} on lot
                  </span>
                )}
              </div>
              <div className="dealer-info-window__actions">
                {listingUrl && (
                  <a
                    href={listingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="dealer-info-window__action dealer-info-window__action--primary"
                  >
                    View listing
                  </a>
                )}
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${dealer.address}, ${dealer.city}, ${dealer.state}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="dealer-info-window__action dealer-info-window__action--secondary"
                >
                  Directions
                </a>
              </div>
            </div>
              </>
            )}
          </div>
        </InfoWindow>
      )}

      {isGalleryOpen && allImages.length > 0 && !hasImageError && createPortal(
        <div
          className="dealer-photo-gallery"
          role="dialog"
          aria-modal="true"
          aria-label={`${activeListing ? `${activeListing.year} ${activeListing.make} ${activeListing.model}` : vehicleName || 'Vehicle'} photo gallery`}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeGallery();
          }}
        >
          <button ref={galleryCloseRef} type="button" className="dealer-photo-gallery__close" onClick={closeGallery} aria-label="Close photo gallery">
            <X size={22} aria-hidden="true" />
          </button>
          <div className="dealer-photo-gallery__vehicle-bar">
            <div className="dealer-photo-gallery__vehicle-info">
              <strong>{activeListing ? `${activeListing.year} ${activeListing.make} ${activeListing.model} ${activeListing.trim}` : vehicleName || 'Vehicle photos'}</strong>
              <div className="dealer-photo-gallery__dealer-row">
                <span>{dealer.name}</span>
                <div className="dealer-photo-gallery__listing-switcher" aria-label="Browse vehicles at this dealer">
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentListingIndex((index) => (index + dealerListings.length - 1) % dealerListings.length);
                      setCurrentImageIndex(0);
                    }}
                    disabled={dealerListings.length < 2}
                    aria-label="Previous vehicle at this dealer"
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <span aria-live="polite">Vehicle {currentListingIndex + 1} of {dealerListings.length}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentListingIndex((index) => (index + 1) % dealerListings.length);
                      setCurrentImageIndex(0);
                    }}
                    disabled={dealerListings.length < 2}
                    aria-label="Next vehicle at this dealer"
                  >
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="dealer-photo-gallery__vehicle-meta">
                {activeListing && <span>{formatPrice(activeListing.price)}</span>}
                <span>{activeListing?.isNew ? 'New vehicle' : activeListing?.mileage !== undefined ? `${activeListing.mileage.toLocaleString()} vehicle miles` : 'Vehicle mileage not reported'}</span>
                <span>{formatDistance(dealer.distance || 0)} dealer distance</span>
                <span>{currentImageIndex + 1} of {allImages.length} photos</span>
              </div>
              {listingUrl && (
                <a className="dealer-photo-gallery__listing-link" href={listingUrl} target="_blank" rel="noopener noreferrer">
                  Open this listing
                </a>
              )}
            </div>
          </div>
          <div className="dealer-photo-gallery__stage">
            {allImages.length > 1 && (
              <button type="button" className="dealer-photo-gallery__nav dealer-photo-gallery__nav--prev" onClick={() => setCurrentImageIndex((index) => (index + allImages.length - 1) % allImages.length)} aria-label="Previous photo">
                <ChevronLeft size={28} aria-hidden="true" />
              </button>
            )}
            <img
              className="dealer-photo-gallery__image"
              src={allImages[currentImageIndex]}
              alt={`${activeListing ? `${activeListing.year} ${activeListing.make} ${activeListing.model}` : vehicleName || 'Vehicle'} photo ${currentImageIndex + 1}`}
              onError={() => setHasImageError(true)}
            />
            {allImages.length > 1 && (
              <button type="button" className="dealer-photo-gallery__nav dealer-photo-gallery__nav--next" onClick={() => setCurrentImageIndex((index) => (index + 1) % allImages.length)} aria-label="Next photo">
                <ChevronRight size={28} aria-hidden="true" />
              </button>
            )}
          </div>
          {allImages.length > 1 && (
            <div className="dealer-photo-gallery__thumbnails" aria-label="Choose a photo">
              {allImages.map((image, imageIndex) => (
                <button
                  key={`${image}-${imageIndex}`}
                  type="button"
                  className={`dealer-photo-gallery__thumbnail${imageIndex === currentImageIndex ? ' dealer-photo-gallery__thumbnail--active' : ''}`}
                  onClick={() => setCurrentImageIndex(imageIndex)}
                  aria-label={`Show photo ${imageIndex + 1}`}
                  aria-current={imageIndex === currentImageIndex ? 'true' : undefined}
                >
                  <img src={image} alt="" />
                </button>
              ))}
            </div>
          )}
        </div>,
        document.body,
      )}
    </>
  );
};

export default DealerMarker;
