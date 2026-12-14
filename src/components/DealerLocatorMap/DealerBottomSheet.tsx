import { useEffect, useRef, useState } from 'react';
import { X, Phone, Navigation, Star, Clock, Award, ExternalLink, Bookmark, Check } from 'lucide-react';
import type { DealerWithScore, VehicleInventoryItem } from '../../services/dealerService';
import { formatPrice } from '../../services/dealerService';
import { useAuth } from '../../contexts/AuthContext';
import { useGoogleDealerRating } from '../../hooks/useGoogleDealerRating';
import ExitIntentModal from '../ExitIntentModal/ExitIntentModal';
import './DealerLocatorMap.css';

interface DealerDetailContentProps {
  dealer: DealerWithScore;
  vehicleModel: string;
  vehicleImage?: string;
  showDealerName?: boolean;
  averageLocalPrice?: number;
  onMakeOffer?: (dealer: DealerWithScore, vehicle: VehicleInventoryItem) => void;
  onCompareVehicle?: (vehicle: VehicleInventoryItem) => void;
  isVehicleCompared?: (vehicle: VehicleInventoryItem) => boolean;
  isVehicleCompareDisabled?: (vehicle: VehicleInventoryItem) => boolean;
  isMapActiveVehicle?: (vehicle: VehicleInventoryItem, listingIndex: number) => boolean;
  activeMapListingIndex?: number;
  isMapPreviewVehicle?: (vehicle: VehicleInventoryItem) => boolean;
  onPreviewMapVehicle?: (vehicle: VehicleInventoryItem | null) => void;
  onSelectMapVehicle?: (vehicle: VehicleInventoryItem, listingIndex: number) => void;
}

// Reusable dealer detail content component (without modal wrapper)
export const DealerDetailContent = ({
  dealer,
  vehicleModel,
  vehicleImage,
  showDealerName = true,
  averageLocalPrice,
  onMakeOffer,
  onCompareVehicle,
  isVehicleCompared,
  isVehicleCompareDisabled,
  isMapActiveVehicle,
  activeMapListingIndex,
  isMapPreviewVehicle,
  onPreviewMapVehicle,
  onSelectMapVehicle,
}: DealerDetailContentProps) => {
  const { user, isAuthenticated, addSavedVehicle, removeSavedVehicle } = useAuth();
  const [showSignUpModal, setShowSignUpModal] = useState(false);
  const [pendingSaveItem, setPendingSaveItem] = useState<VehicleInventoryItem | null>(null);
  const activeMapListingRef = useRef<HTMLLIElement | null>(null);
  const { rating: googleRating, isLoading: isLoadingGoogleRating } = useGoogleDealerRating(dealer, true);

  useEffect(() => {
    if (activeMapListingIndex === undefined || activeMapListingIndex < 0) return;

    const listing = activeMapListingRef.current;
    const scrollContainer = listing?.closest<HTMLElement>('.google-map-view__sidebar-content');
    if (!listing || !scrollContainer) return;

    const containerBounds = scrollContainer.getBoundingClientRect();
    const listingBounds = listing.getBoundingClientRect();
    let scrollDelta = 0;

    if (listingBounds.top < containerBounds.top) {
      scrollDelta = listingBounds.top - containerBounds.top;
    } else if (listingBounds.bottom > containerBounds.bottom) {
      scrollDelta = listingBounds.bottom - containerBounds.bottom;
    }

    if (scrollDelta !== 0) {
      scrollContainer.scrollTo({ top: scrollContainer.scrollTop + scrollDelta, behavior: 'smooth' });
    }
  }, [activeMapListingIndex]);

  const isVehicleSaved = (item: VehicleInventoryItem) => {
    const vehicleName = `${item.year} ${item.make} ${item.model} ${item.trim}`;
    return user?.savedVehicles?.some(v => v.name === vehicleName) || false;
  };

  const handleSaveClick = (item: VehicleInventoryItem) => {
    if (!isAuthenticated) {
      setPendingSaveItem(item);
      setShowSignUpModal(true);
      return;
    }
    
    const vehicleName = `${item.year} ${item.make} ${item.model} ${item.trim}`;
    const vehicleId = `${item.year}-${item.make}-${item.model}-${item.trim}`.toLowerCase().replace(/\s+/g, '-');
    
    if (isVehicleSaved(item)) {
      const savedVehicle = user?.savedVehicles?.find(v => v.name === vehicleName);
      if (savedVehicle) {
        removeSavedVehicle(savedVehicle.id);
      }
    } else {
      addSavedVehicle({
        id: vehicleId,
        name: vehicleName,
        ownership: 'want',
      });
    }
  };

  const handleCloseSignUpModal = () => {
    setShowSignUpModal(false);
    setPendingSaveItem(null);
  };

  const getTodayHours = () => {
    if (googleRating?.todayHours) {
      const openStatus = googleRating.isOpen === undefined
        ? ''
        : googleRating.isOpen ? 'Open now · ' : 'Closed · ';
      return `${openStatus}${googleRating.todayHours}`;
    }
    if (!dealer.hours) return 'Hours not available';
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const today = days[new Date().getDay()];
    return dealer.hours[today as keyof typeof dealer.hours] || 'Closed';
  };

  return (
    <>
      {/* Header */}
      <header className="bottom-sheet__header">
        {dealer.dealScore.isBestDeal && (
          <span className="bottom-sheet__badge">
            <Award size={14} />
            Best Deal
          </span>
        )}
        
        {showDealerName && (
          <h2 className="bottom-sheet__title">
            {dealer.name}
          </h2>
        )}
        
        <div className="bottom-sheet__address-row">
          <address className="bottom-sheet__address">
            {dealer.address}, {dealer.city}, {dealer.state} {dealer.zipCode}
          </address>
          
          <div className="bottom-sheet__quick-actions">
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${dealer.address}, ${dealer.city}, ${dealer.state} ${dealer.zipCode}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="bottom-sheet__quick-badge bottom-sheet__quick-badge--directions"
              aria-label="Get directions"
            >
              <Navigation size={12} />
              <span>Directions</span>
            </a>
            <a
              href={`tel:${dealer.phone.replace(/[^0-9]/g, '')}`}
              className="bottom-sheet__quick-badge bottom-sheet__quick-badge--call"
              aria-label="Call dealer"
            >
              <Phone size={12} />
              <span>Call</span>
            </a>
          </div>
        </div>
        
        <div className="bottom-sheet__rating">
          {googleRating && googleRating.rating > 0 ? (
            <>
              <Star size={16} fill="var(--color-gold)" stroke="var(--color-gold)" />
              <span className="bottom-sheet__rating-value">{googleRating.rating.toFixed(1)}</span>
              {googleRating.mapsUrl ? (
                <a
                  className="bottom-sheet__rating-count bottom-sheet__rating-count--source"
                  href={googleRating.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Google Maps{googleRating.reviewCount > 0 ? ` · ${googleRating.reviewCount.toLocaleString()} reviews` : ''}
                </a>
              ) : (
                <span className="bottom-sheet__rating-count">
                  Google Maps{googleRating.reviewCount > 0 ? ` · ${googleRating.reviewCount.toLocaleString()} reviews` : ''}
                </span>
              )}
            </>
          ) : isLoadingGoogleRating ? (
            <span className="bottom-sheet__rating-value">Loading Google Maps rating…</span>
          ) : (
            <>
              <span className="bottom-sheet__rating-value">
                {isLoadingGoogleRating ? 'Loading Google Maps rating…' : 'Google Maps rating unavailable'}
              </span>
              {!isLoadingGoogleRating && (
                <a
                  className="bottom-sheet__rating-count bottom-sheet__rating-count--source"
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${dealer.name}, ${dealer.address}, ${dealer.city}, ${dealer.state} ${dealer.zipCode}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Find dealer on Google Maps
                </a>
              )}
            </>
          )}
        </div>
      </header>

      {/* Hours */}
      <div className="bottom-sheet__hours">
        <Clock size={16} />
        <span>Today: {getTodayHours()}</span>
      </div>

      {/* Inventory Section */}
      <section className="bottom-sheet__inventory">
        <h3 className="bottom-sheet__section-title">
          Inventory for {vehicleModel}
          <span className="bottom-sheet__inventory-count">{dealer.inventory.length} results</span>
        </h3>
        
        <ul className="bottom-sheet__inventory-list">
          {dealer.inventory.map((item, index) => {
            const saved = isVehicleSaved(item);
            const missingVehicleData = [
              item.daysOnLot === undefined ? 'listing age' : null,
              !item.isNew && item.mileage === undefined ? 'mileage' : null,
              !item.isNew && item.owners === undefined ? 'owner history' : null,
              !item.isNew && item.accidents === undefined ? 'accident history' : null,
              !item.isNew && item.titleStatus === undefined ? 'title status' : null,
            ].filter((value): value is string => Boolean(value));
            const priceContext = item.isNew
              ? item.msrp && item.msrp > 0
                ? item.msrp > item.price
                  ? `${formatPrice(item.msrp - item.price)} below MSRP`
                  : item.msrp < item.price
                    ? `${formatPrice(item.price - item.msrp)} above MSRP`
                    : 'At MSRP'
                : 'MSRP not reported'
              : averageLocalPrice !== undefined
                ? averageLocalPrice > item.price
                  ? `${formatPrice(averageLocalPrice - item.price)} below local average`
                  : averageLocalPrice < item.price
                    ? `${formatPrice(item.price - averageLocalPrice)} above local average`
                    : 'At local average'
                : 'Local comparison unavailable';
            const isPriceContextFavorable = item.isNew
              ? item.msrp !== undefined && item.msrp > item.price
              : averageLocalPrice !== undefined && averageLocalPrice > item.price;
            const isMapActive = isMapActiveVehicle?.(item, index) ?? false;
            const vehicleName = `${item.year} ${item.make} ${item.model} ${item.trim}`;
            const visuallySimilarListings = dealer.inventory.filter((candidate) => (
              candidate.year === item.year
              && candidate.make === item.make
              && candidate.model === item.model
              && candidate.trim === item.trim
              && candidate.price === item.price
              && candidate.exteriorColor === item.exteriorColor
              && candidate.daysOnLot === item.daysOnLot
              && candidate.mileage === item.mileage
              && candidate.isNew === item.isNew
            ));
            const similarListingPosition = visuallySimilarListings.indexOf(item);
            const listingDisambiguator = !item.vin && !item.stockNumber && visuallySimilarListings.length > 1
              ? `Listing ${similarListingPosition + 1} of ${visuallySimilarListings.length}`
              : null;
            const listingIdentifier = item.stockNumber
              ? `Stock ${item.stockNumber}`
              : item.vin
                ? `VIN ending ${item.vin.slice(-6).toUpperCase()}`
                : listingDisambiguator;
            return (
              <li
                key={index}
                ref={index === activeMapListingIndex ? activeMapListingRef : null}
                className={`bottom-sheet__inventory-item${isMapActiveVehicle?.(item, index) ? ' bottom-sheet__inventory-item--map-active' : ''}${isMapPreviewVehicle?.(item) ? ' bottom-sheet__inventory-item--map-preview' : ''}`}
                onMouseEnter={() => onPreviewMapVehicle?.(item)}
                onMouseLeave={() => onPreviewMapVehicle?.(null)}
              >
                <button
                  type="button"
                  className="bottom-sheet__inventory-select"
                  aria-pressed={isMapActive}
                  onClick={() => onSelectMapVehicle?.(item, index)}
                  aria-label={`Show ${vehicleName}${item.exteriorColor ? `, ${item.exteriorColor}` : ''}, asking ${formatPrice(item.price)}${listingIdentifier ? `, ${listingIdentifier}` : ''}, on the map`}
                >
                  <span className="bottom-sheet__inventory-row">
                    <span className="bottom-sheet__inventory-details">
                      <span className="bottom-sheet__inventory-trim">
                        {item.isNew ? 'New' : 'Used'} {vehicleName}
                      </span>
                      <span className="bottom-sheet__inventory-meta">
                        {item.exteriorColor || 'Color not listed'}
                        {listingIdentifier && <> · {listingIdentifier}</>}
                        {!item.isNew && item.mileage && (
                          <> · {item.mileage.toLocaleString()} mi</>
                        )}
                        {item.daysOnLot !== undefined && (
                          <> · {item.daysOnLot} {item.daysOnLot === 1 ? 'day' : 'days'} on lot</>
                        )}
                        {isMapActive && (
                          <span className="bottom-sheet__inventory-map-active">
                            <Check size={12} aria-hidden="true" /> On map
                          </span>
                        )}
                      </span>
                      <span className={`bottom-sheet__inventory-price-context${isPriceContextFavorable ? ' bottom-sheet__inventory-price-context--favorable' : ''}`}>
                        {priceContext}
                      </span>
                      {missingVehicleData.length > 0 && (
                        <span className="bottom-sheet__inventory-data-note">Not reported: {missingVehicleData.join(', ')}</span>
                      )}
                    </span>
                    <span className="bottom-sheet__inventory-price">
                      {formatPrice(item.price)}
                    </span>
                  </span>
                </button>
                <div className="bottom-sheet__inventory-actions">
                  {onCompareVehicle && (
                    <button
                      type="button"
                      className={`bottom-sheet__inventory-offer bottom-sheet__inventory-offer--secondary${isVehicleCompared?.(item) ? ' bottom-sheet__inventory-offer--compared' : ''}`}
                      aria-pressed={isVehicleCompared?.(item) ?? false}
                      aria-label={`${isVehicleCompared?.(item) ? 'Remove' : 'Add'} ${item.year} ${item.make} ${item.model} ${item.trim} ${isVehicleCompared?.(item) ? 'from' : 'to'} comparison`}
                      disabled={isVehicleCompareDisabled?.(item) ?? false}
                      onClick={() => onCompareVehicle(item)}
                    >
                      {isVehicleCompared?.(item) ? 'Added to compare' : 'Compare'}
                    </button>
                  )}
                  {item.dealerUrl && (
                    <a
                      className="bottom-sheet__inventory-offer bottom-sheet__inventory-offer--primary"
                      href={item.dealerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      View Details
                    </a>
                  )}
                  {onMakeOffer && (
                    <button
                      className="bottom-sheet__inventory-offer"
                      onClick={() => onMakeOffer(dealer, item)}
                    >
                      Make an Offer
                    </button>
                  )}
                  <button
                    className={`bottom-sheet__inventory-save ${saved ? 'bottom-sheet__inventory-save--saved' : ''}`}
                    onClick={() => handleSaveClick(item)}
                    aria-label={saved ? 'Remove from saved' : 'Save vehicle'}
                    title={saved ? 'Remove from saved' : 'Save vehicle'}
                  >
                    <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Certifications */}
      {dealer.certifications && dealer.certifications.length > 0 && (
        <section className="bottom-sheet__certifications">
          <h3 className="bottom-sheet__section-title">Certifications</h3>
          <ul className="bottom-sheet__cert-list">
            {dealer.certifications.map((cert, index) => (
              <li key={index} className="bottom-sheet__cert">
                {cert}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Actions */}
      <div className="bottom-sheet__actions">
        <a
          href={`tel:${dealer.phone.replace(/[^0-9]/g, '')}`}
          className="bottom-sheet__action bottom-sheet__action--primary"
        >
          <Phone size={18} />
          <span>Call Dealer</span>
        </a>
        
        <a
          href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${dealer.address}, ${dealer.city}, ${dealer.state} ${dealer.zipCode}`)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="bottom-sheet__action bottom-sheet__action--secondary"
        >
          <Navigation size={18} />
          <span>Get Directions</span>
        </a>
      </div>

      {/* Website Link */}
      {dealer.website && (
        <a
          href={dealer.website}
          target="_blank"
          rel="noopener noreferrer"
          className="bottom-sheet__website"
        >
          Visit Dealer Website
          <ExternalLink size={14} />
        </a>
      )}

      {/* Sign Up Modal for non-authenticated users */}
      <ExitIntentModal
        isOpen={showSignUpModal}
        onClose={handleCloseSignUpModal}
        vehicleName={pendingSaveItem ? `${pendingSaveItem.year} ${pendingSaveItem.make} ${pendingSaveItem.model} ${pendingSaveItem.trim}` : vehicleModel}
        vehicleImage={pendingSaveItem?.imageUrl ?? pendingSaveItem?.imageUrls?.[0] ?? vehicleImage}
        animationStyle="elegant"
      />
    </>
  );
};

interface DealerBottomSheetProps {
  dealer: DealerWithScore;
  vehicleModel: string;
  vehicleImage?: string;
  isOpen: boolean;
  onClose: () => void;
  onMakeOffer?: (dealer: DealerWithScore, vehicle: VehicleInventoryItem) => void;
}

const DealerBottomSheet = ({
  dealer,
  vehicleModel,
  vehicleImage,
  isOpen,
  onClose,
  onMakeOffer,
}: DealerBottomSheetProps) => {
  const sheetRef = useRef<HTMLDivElement>(null);

  // Handle escape key
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [isOpen, onClose]);

  // Note: We don't lock body scroll here because this is an inline panel,
  // not a full-page modal. The parent component (DealerLocatorMap) handles
  // its own scrolling within its container.

  // Focus trap
  useEffect(() => {
    if (isOpen && sheetRef.current) {
      const focusableElements = sheetRef.current.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      const firstElement = focusableElements[0] as HTMLElement;
      firstElement?.focus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <>
      {/* Backdrop */}
      <div 
        className="bottom-sheet__backdrop"
        onClick={onClose}
        aria-hidden="true"
      />
      
      {/* Sheet */}
      <div 
        ref={sheetRef}
        className="bottom-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dealer-sheet-title"
      >
        {/* Drag Handle */}
        <div className="bottom-sheet__handle" />
        
        {/* Close Button */}
        <button 
          className="bottom-sheet__close"
          onClick={onClose}
          aria-label="Close dealer details"
        >
          <X size={20} />
        </button>

        {/* Content */}
        <div className="bottom-sheet__content">
          <DealerDetailContent
            dealer={dealer}
            vehicleModel={vehicleModel}
            vehicleImage={vehicleImage}
            onMakeOffer={onMakeOffer}
          />
        </div>
      </div>
    </>
  );
};

export default DealerBottomSheet;
