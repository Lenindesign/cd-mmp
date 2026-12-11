import { MapPin, Star, Phone, Navigation, Award, ChevronRight, DollarSign } from 'lucide-react';
import type { DealerWithScore } from '../../services/dealerService';
import { formatPrice, formatDistance, getPriceRange } from '../../services/dealerService';
import './DealerLocatorMap.css';

interface DealerCardProps {
  dealer: DealerWithScore;
  vehicleModel: string;
  index?: number; // 1-based index for numbered markers
  isSelected?: boolean;
  isHovered?: boolean;
  variant?: 'full' | 'compact';
  onSelect?: (dealer: DealerWithScore) => void;
  onHover?: (dealer: DealerWithScore | null) => void;
  onCallClick?: (dealer: DealerWithScore) => void;
  onDirectionsClick?: (dealer: DealerWithScore) => void;
  onMakeOfferClick?: (dealer: DealerWithScore) => void;
}

const DealerCard = ({
  dealer,
  vehicleModel,
  index,
  isSelected = false,
  isHovered = false,
  variant = 'full',
  onSelect,
  onHover,
  onCallClick,
  onDirectionsClick,
  onMakeOfferClick,
}: DealerCardProps) => {
  const handleCardClick = () => {
    onSelect?.(dealer);
  };

  const handleCallClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onCallClick?.(dealer);
  };

  const handleDirectionsClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onDirectionsClick?.(dealer);
  };

  const handleMakeOfferClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onMakeOfferClick?.(dealer);
  };

  const renderStars = (rating: number) => {
    return (
      <span className="dealer-card__stars">
        <Star size={14} fill="var(--color-gold)" stroke="var(--color-gold)" />
        <span>{rating.toFixed(1)}</span>
      </span>
    );
  };

  const reportedListingAges = dealer.inventory
    .map((item) => item.daysOnLot)
    .filter((days): days is number => days !== undefined && Number.isFinite(days));
  const averageDaysOnLot = reportedListingAges.length
    ? Math.round(reportedListingAges.reduce((total, days) => total + days, 0) / reportedListingAges.length)
    : undefined;

  if (variant === 'compact') {
    return (
      <button
        className={`dealer-card dealer-card--compact ${isSelected ? 'dealer-card--selected' : ''} ${isHovered ? 'dealer-card--hovered' : ''}`}
        onClick={handleCardClick}
        onMouseEnter={() => onHover?.(dealer)}
        onMouseLeave={() => onHover?.(null)}
        aria-pressed={isSelected}
        aria-label={`${dealer.name}. ${dealer.inventoryCount} ${vehicleModel} vehicles available. Select to view all vehicles.`}
      >
        {/* Number Badge */}
        {index !== undefined && (
          <span className={`dealer-card__number ${dealer.dealScore.isBestDeal ? 'dealer-card__number--best' : ''}`}>
            {index}
          </span>
        )}
        
        <div className="dealer-card__info">
          {dealer.dealScore.isBestDeal && (
            <span className="dealer-card__badge dealer-card__badge--best">
              <Award size={12} />
              Best Deal
            </span>
          )}
          
          <div className="dealer-card__header">
            <h3 className="dealer-card__name">{dealer.name}</h3>
          </div>
          
          <div className="dealer-card__meta">
            <span className="dealer-card__inventory">
              {dealer.inventoryCount} in stock · {formatPrice(dealer.lowestPrice)}
            </span>
            {dealer.inventorySource === 'live' && (
              <span className="dealer-card__live-badge">Live</span>
            )}
            <span className="dealer-card__inventory-open">
              Browse all {dealer.inventoryCount} vehicles <ChevronRight size={12} aria-hidden="true" />
            </span>
            <span className="dealer-card__rating-distance">
              {renderStars(dealer.rating)} · Dealer distance: {formatDistance(dealer.distance || 0)} away
            </span>
            {averageDaysOnLot !== undefined && <span className="dealer-card__days-on-lot">Avg. {averageDaysOnLot} days on lot</span>}
          </div>
        </div>
        
        <ChevronRight size={16} className="dealer-card__chevron" />
      </button>
    );
  }

  return (
    <article
      className={`dealer-card ${isSelected ? 'dealer-card--selected' : ''} ${isHovered ? 'dealer-card--hovered' : ''} ${dealer.dealScore.isBestDeal ? 'dealer-card--best-deal' : ''}`}
      onClick={handleCardClick}
      onMouseEnter={() => onHover?.(dealer)}
      onMouseLeave={() => onHover?.(null)}
      role="button"
      tabIndex={0}
      aria-pressed={isSelected}
      aria-label={`${dealer.name}. ${dealer.inventoryCount} ${vehicleModel} vehicles available. Select to view all vehicles.`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCardClick();
        }
      }}
    >
      <div className="dealer-card__content">
        <div className="dealer-card__header">
          {index !== undefined && (
            <span className={`dealer-card__number ${dealer.dealScore.isBestDeal ? 'dealer-card__number--best' : ''}`}>
              {index}
            </span>
          )}
          <h3 className="dealer-card__name">{dealer.name}</h3>
          {dealer.dealScore.isBestDeal && (
            <span className="dealer-card__badge dealer-card__badge--best">
              <Award size={14} />
              Best Deal
            </span>
          )}
        </div>
        
        {dealer.inventorySource === 'live' && (
          <div className="dealer-card__inventory-row">
            <span className="dealer-card__live-badge">Live inventory</span>
          </div>
        )}

        <span className="dealer-card__inventory-open">
          Browse {dealer.inventoryCount} available vehicles <ChevronRight size={14} aria-hidden="true" />
        </span>
        
        <div className="dealer-card__price-row">
          <span className="dealer-card__price">
            {getPriceRange(dealer.lowestPrice, dealer.highestPrice)}
          </span>
        </div>
        
        <div className="dealer-card__meta-row">
          {dealer.rating > 0 && (
            <span className="dealer-card__rating">
              {renderStars(dealer.rating)}
              <span className="dealer-card__review-count">({dealer.reviewCount})</span>
            </span>
          )}
          <span className="dealer-card__distance">
            <MapPin size={14} />
            Dealer distance: {formatDistance(dealer.distance || 0)} away
          </span>
          {averageDaysOnLot !== undefined && <span className="dealer-card__days-on-lot">Avg. {averageDaysOnLot} days on lot</span>}
        </div>
        
        <div className="dealer-card__address">
          <span>{dealer.address}</span>
          <span>{dealer.city}, {dealer.state} {dealer.zipCode}</span>
        </div>
        
        <div className="dealer-card__actions">
          <a
            href={`tel:${dealer.phone.replace(/[^0-9]/g, '')}`}
            className="dealer-card__action dealer-card__action--call"
            onClick={handleCallClick}
            aria-label={`Call ${dealer.name}`}
          >
            <Phone size={16} />
            <span>Call</span>
          </a>
          
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${dealer.address}, ${dealer.city}, ${dealer.state} ${dealer.zipCode}`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="dealer-card__action dealer-card__action--directions"
            onClick={handleDirectionsClick}
            aria-label={`Get directions to ${dealer.name}`}
          >
            <Navigation size={16} />
            <span>Directions</span>
          </a>
          
          {onMakeOfferClick && (
            <button
              className="dealer-card__action dealer-card__action--offer"
              onClick={handleMakeOfferClick}
              aria-label={`Make an offer at ${dealer.name}`}
            >
              <DollarSign size={16} />
              <span>Make Offer</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
};

export default DealerCard;
