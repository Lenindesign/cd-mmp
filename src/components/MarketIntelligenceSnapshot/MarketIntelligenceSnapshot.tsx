import { Fragment, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation as useRouterLocation, useSearchParams } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { Award, Bookmark, ChevronLeft, ChevronRight, Images, X } from 'lucide-react';
import { ListBullets, MapTrifold } from '@phosphor-icons/react';
import GoogleMapView from '../DealerLocatorMap/GoogleMapView';
import DealerCard from '../DealerLocatorMap/DealerCard';
import { DealerDetailContent } from '../DealerLocatorMap/DealerBottomSheet';
import { Badge } from '../Badge';
import { Button } from '../Button';
import { OptimizedImage } from '../OptimizedImage';
import MarketFilterSelect, { type MarketFilterOption } from './MarketFilterSelect';
import BudgetCrossShop from './BudgetCrossShop';
import { formatPrice, type VehicleInventoryItem } from '../../services/dealerService';
import factorInfoIcon from '../../assets/market-intelligence/info.svg';
import {
  geocodeMarketLocationFromZip,
  compareMarketValueMatches,
  getVehicleMarketInventory,
  type DealerRadius,
  type MarketLocation,
  type MarketInventoryMatch,
  type VehicleMarketStatistics,
} from '../../services/marketIntelligenceService';
import type { LiveInventoryResponse } from '../../services/liveInventoryService';
import type { Vehicle } from '../../services/vehicleService';
import { getVehicleIncentives } from '../../services/incentiveAdapter';
import { useAuth } from '../../contexts/AuthContext';
import SignInToSaveModal from '../SignInToSaveModal';
import './MarketIntelligenceSnapshot.css';

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const LOCAL_INVENTORY_VIEW_STORAGE_KEY = 'cd-mmp-local-inventory-view-v2';

interface MarketIntelligenceSnapshotProps {
  vehicle: Vehicle;
  location: MarketLocation;
  radiusMiles: DealerRadius;
  onLocationChange: (location: MarketLocation) => void;
  onRadiusChange: (radiusMiles: DealerRadius) => void;
  onSeeLocalInventory: () => void;
  liveInventory?: LiveInventoryResponse | null;
  liveInventoryStatus?: 'loading' | 'ready' | 'error';
  onLoadMoreInventory?: () => void;
  isLoadingMoreInventory?: boolean;
  showLocalComparison?: boolean;
  /**
   * 'full' shows the four market factor cards above the price comparison.
   * 'compact' drops them so the price comparison graphic carries the market read.
   */
  variant?: MarketSnapshotVariant;
  idPrefix?: string;
  /** Controls the current, decision-support, or unified inventory presentation. */
  experience?: MarketSnapshotExperience;
  onFilteredInventorySummaryChange?: (summary: MarketSnapshotFilteredInventorySummary) => void;
}

export type MarketSnapshotVariant = 'full' | 'compact' | 'modal';
export type MarketSnapshotExperience = 'current' | 'decision-support' | 'unified';

export interface MarketSnapshotFilteredInventorySummary {
  count: number;
  dealerCount: number;
  bestPrice: number | null;
  medianPrice: number | null;
  highestPrice: number | null;
  averageDaysOnLot: number | null;
  potentialSavings: number | null;
  isFiltered: boolean;
}

const DEALER_RADIUS_OPTIONS: DealerRadius[] = [10, 25, 50, 75];
type LocalDealSort = 'deal' | 'price' | 'savings' | 'distance' | 'mileage' | 'days';
type LocalDealPriceFilter = 'any' | 'below-typical' | 'within-typical' | 'above-typical' | 'not-enough' | 'at-or-under-market' | 'below-target' | 'great-price';
type LocalDealQualityFilter = 'all' | 'one-owner' | 'no-accidents' | 'one-owner,no-accidents';
type LocalDealMileageFilter = 'all' | 'under-30000' | '30000-60000' | '60000-100000' | 'over-100000' | 'not-reported';
type LocalDealDaysFilter = 'any' | 'under-30' | '30-60' | 'over-60' | 'not-reported';
type ExteriorColorFamily = 'Black' | 'Blue' | 'Brown' | 'Gold' | 'Gray' | 'Green' | 'Orange' | 'Purple' | 'Red' | 'Silver' | 'White' | 'Yellow' | 'Other' | 'Unknown';
interface LocalDealFilterDraft {
  sort: LocalDealSort;
  trim: string;
  price: LocalDealPriceFilter;
  days: LocalDealDaysFilter;
  color: ExteriorColorFamily | 'all';
  quality: LocalDealQualityFilter;
  mileage: LocalDealMileageFilter;
}

const EXTERIOR_COLOR_ORDER: ExteriorColorFamily[] = ['Black', 'Blue', 'Brown', 'Gold', 'Gray', 'Green', 'Orange', 'Purple', 'Red', 'Silver', 'White', 'Yellow', 'Other', 'Unknown'];
const getExteriorColorFamily = (value?: string): ExteriorColorFamily => {
  const color = (value ?? '').trim().toLowerCase();
  if (!color) return 'Unknown';
  if (color.includes('black')) return 'Black';
  if (color.includes('blue')) return 'Blue';
  if (color.includes('brown') || color.includes('bronze')) return 'Brown';
  if (color.includes('gold')) return 'Gold';
  if (color.includes('gray') || color.includes('grey')) return 'Gray';
  if (color.includes('green')) return 'Green';
  if (color.includes('orange')) return 'Orange';
  if (color.includes('purple') || color.includes('violet')) return 'Purple';
  if (color.includes('red') || color.includes('burgundy')) return 'Red';
  if (color.includes('silver')) return 'Silver';
  if (color.includes('white') || color.includes('pearl') || color.includes('ivory')) return 'White';
  if (color.includes('yellow')) return 'Yellow';
  return 'Other';
};

interface MarketSignalBadge {
  label: string;
  variant: 'primary' | 'success' | 'info' | 'dark' | 'neutral';
}

interface FactorItem {
  label: string;
  value: string;
  description: string;
  help: {
    why: string;
    action: string;
  };
  tone?: 'success' | 'dark' | 'link';
  indicatorTone?: 'success' | 'fair' | 'weak';
  nowrap?: boolean;
  onValueClick?: () => void;
  onDescriptionClick?: () => void;
}

interface PriceAssessment {
  tone: 'opportunity' | 'market' | 'over';
}

interface BuyerGuidance {
  position: string;
  positionCopy: string;
}

const DEAL_RANGE_OPTIONS: Array<{ value: LocalDealPriceFilter; label: string; tone?: string }> = [
  { value: 'any', label: 'Any' },
  { value: 'below-typical', label: 'Below Typical Asking Price', tone: 'great' },
  { value: 'within-typical', label: 'Within Typical Range', tone: 'fair' },
  { value: 'above-typical', label: 'Above Typical Asking Price', tone: 'above' },
  { value: 'not-enough', label: 'Not Enough Comparables', tone: 'unrated' },
];

const DEAL_RANGE_FILTER_OPTIONS: MarketFilterOption[] = DEAL_RANGE_OPTIONS.map((option) => ({
  value: option.value,
  label: option.label,
  ...(option.value === 'below-typical' ? { indicatorTone: 'below' as const } : {}),
  ...(option.value === 'within-typical' ? { indicatorTone: 'within' as const } : {}),
  ...(option.value === 'above-typical' ? { indicatorTone: 'above' as const } : {}),
  ...(option.value === 'not-enough' ? { indicatorTone: 'limited' as const } : {}),
}));

const formatMileageValue = (mileage?: number) =>
  mileage !== undefined ? `${mileage.toLocaleString()} mi` : 'Mileage not reported';

const formatPriceRange = (low: number, high: number) =>
  low === high ? formatPrice(low) : `${formatPrice(low)}-${formatPrice(high)}`;

const getPriceQuantile = (prices: number[], quantile: number, fallback: number) => {
  const sorted = prices.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return fallback;
  const index = (sorted.length - 1) * quantile;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return Math.round(sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower));
};

const normalizeTrim = (trim?: string) =>
  (trim ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const toVehicleSlug = (value: string) =>
  value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const getMatchTrimLabel = (match: MarketInventoryMatch) => {
  const vehicleTitle = `${match.unit.year} ${match.unit.make} ${match.unit.model}`;
  return match.unit.trim.replace(vehicleTitle, '').replace(/\s+/g, ' ').trim();
};

const getDisplayMsrp = (match: MarketInventoryMatch) =>
  match.unit.msrp ?? match.unit.price;

const getMatchPriceContext = (match: MarketInventoryMatch, localAveragePrice: number) => {
  if (match.unit.isNew) {
    if (match.unit.msrp === undefined || match.unit.msrp <= 0) return 'MSRP not reported';
    const difference = match.unit.msrp - match.unit.price;
    if (difference > 0) return `${formatPrice(difference)} below reported MSRP`;
    if (difference < 0) return `${formatPrice(Math.abs(difference))} above reported MSRP`;
    return 'At reported MSRP';
  }

  const difference = localAveragePrice - match.unit.price;
  if (difference > 0) return `${formatPrice(difference)} below local average`;
  if (difference < 0) return `${formatPrice(Math.abs(difference))} above local average`;
  return 'At local average';
};

const isGoodOrGreatPrice = (match: MarketInventoryMatch, averagePrice: number) =>
  match.unit.price <= averagePrice * 0.985;

const isGreatPrice = (match: MarketInventoryMatch, averagePrice: number) =>
  match.unit.price <= averagePrice * 0.94;

const getVehicleMatchTitle = ({ unit }: MarketInventoryMatch) =>
  `${unit.year} ${unit.make} ${unit.model} ${unit.trim}`.replace(/\s+/g, ' ').trim();

const getPriceAssessment = ({
  askingPrice,
  targetLow,
  targetHigh,
}: {
  askingPrice: number;
  targetLow: number;
  targetHigh: number;
}): PriceAssessment => {
  const isInsideTargetRange = askingPrice >= targetLow && askingPrice <= targetHigh;

  if (askingPrice < targetLow) {
    return {
      tone: 'opportunity',
    };
  }

  if (isInsideTargetRange) {
    return {
      tone: 'market',
    };
  }

  return {
    tone: 'over',
  };
};

const getPriceRelationshipCopy = ({
  askingPrice,
  targetLow,
  targetHigh,
}: {
  askingPrice: number;
  targetLow: number;
  targetHigh: number;
}) => {
  if (askingPrice < targetLow) {
    return `${formatPrice(targetLow - askingPrice)} below the low end of the typical local range`;
  }

  if (askingPrice <= targetHigh) {
    return 'within the typical local asking range';
  }

  return `${formatPrice(askingPrice - targetHigh)} above the high end of the typical local range`;
};

const getInventorySignalCopy = (inventoryCount: number) => {
  if (inventoryCount >= 24) return 'Strong selection';
  if (inventoryCount >= 10) return 'Healthy selection';
  return 'Limited choices';
};

const getDaysOnLotSignalCopy = (daysOnLot: number) => {
  if (daysOnLot >= 60) return 'Aged inventory';
  if (daysOnLot >= 30) return 'Normal timing';
  return 'Fresh inventory';
};

const capitalizeFirst = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

const getChoiceNearbyCopy = ({
  statistics,
  inventoryCount,
  isUsed,
}: {
  statistics: VehicleMarketStatistics;
  inventoryCount: number;
  isUsed: boolean;
}) => {
  const parts: string[] = [];

  if (isUsed) {
    if (statistics.oneOwnerCount > 0) parts.push(`${statistics.oneOwnerCount} with one owner`);
    if (statistics.noAccidentCount > 0) parts.push('no accidents');
    if (statistics.lowMileage !== undefined) parts.push('low miles');
  } else {
    if (statistics.goodGreatPriceCount > 0) parts.push(`${statistics.goodGreatPriceCount} priced to move`);
    if (statistics.priceDropCount > 0) parts.push('recent price drops');
    if (statistics.newlyListedCount > 0) parts.push('newly listed');
  }

  if (parts.length === 0) return getInventorySignalCopy(inventoryCount);

  return capitalizeFirst(parts.join(', '));
};

const getBottomLineCopy = (hasHistoryRisk: boolean) => {
  const historyNote = hasHistoryRisk ? 'Review the reported vehicle history and confirm the listing details.' : 'Compare trim and equipment across listings.';
  return `${historyNote} Request an itemized out-the-door quote; asking prices are not transaction prices.`;
};

const getBuyerGuidance = ({
  priceAssessment,
}: {
  priceAssessment: PriceAssessment;
}): BuyerGuidance => {
  if (priceAssessment.tone === 'opportunity') {
    return {
      position: 'Below the local asking range',
      positionCopy: 'Compare the exact trim and equipment, then request an itemized out-the-door quote.',
    };
  }

  if (priceAssessment.tone === 'market') {
    return {
      position: 'Within the local asking range',
      positionCopy: 'Compare matching trim and equipment across sellers. Listed prices do not show the final out-the-door cost.',
    };
  }

  return {
    position: 'Above the local asking range',
    positionCopy: 'Use comparable listings to ask questions, and confirm equipment, incentives, and itemized fees with the seller.',
  };
};

const getListingUrl = ({ unit }: MarketInventoryMatch) => {
  // Live inventory carries a listing-specific Autotrader URL. Prefer it so a
  // click opens this exact vehicle instead of a generic make/model results page.
  if (unit.dealerUrl) return unit.dealerUrl;

  const params = new URLSearchParams({
    year: String(unit.year),
    make: unit.make,
    model: unit.model,
  });

  if (unit.isCertified) params.set('certified', 'true');

  return `https://www.caranddriver.com/cars-for-sale/${unit.isNew ? 'new' : 'used'}?${params.toString()}`;
};

const getLocalDealKey = ({ dealer, unit }: MarketInventoryMatch) => {
  if (unit.vin) return `vin-${unit.vin.trim().toUpperCase()}`;
  if (unit.dealerUrl) return `url-${unit.dealerUrl}`;
  if (unit.stockNumber) return `${dealer.id}-stock-${unit.stockNumber.trim().toUpperCase()}`;
  return [
    dealer.id,
    unit.year,
    unit.make,
    unit.model,
    unit.trim,
    unit.price,
    unit.msrp ?? 'msrp',
    unit.mileage ?? 'mileage',
    unit.exteriorColor ?? 'color',
    dealer.distance ?? 'distance',
  ].join('-');
};

const getVehicleSignalBadges = ({
  match,
  averagePrice,
  averageMileage,
}: {
  match: MarketInventoryMatch;
  averagePrice: number;
  averageMileage?: number;
}): MarketSignalBadge[] => {
  const badges: MarketSignalBadge[] = [];
  const daysOnLot = match.unit.daysOnLot ?? 0;
  const isUsedListing = !match.unit.isNew;

  if (isGreatPrice(match, averagePrice)) {
    badges.push({ label: 'Below local average ask', variant: 'success' });
  } else if (isGoodOrGreatPrice(match, averagePrice)) {
    badges.push({ label: 'Below local average ask', variant: 'success' });
  }

  if ((match.unit.recentPriceDropAmount ?? 0) > 0) {
    badges.push({ label: 'Price Drop', variant: 'primary' });
  }

  if (daysOnLot <= 30) {
    badges.push({ label: 'Newly Listed', variant: 'info' });
  }

  if (isUsedListing && match.unit.owners === 1) {
    badges.push({ label: 'One-Owner', variant: 'dark' });
  }

  if (
    isUsedListing &&
    averageMileage !== undefined &&
    (match.unit.mileage ?? Number.POSITIVE_INFINITY) < averageMileage
  ) {
    badges.push({ label: 'Low Mileage', variant: 'dark' });
  }

  if (isUsedListing && match.unit.carfaxScore) {
    badges.push({ label: 'Free History Report', variant: 'neutral' });
  }

  if (daysOnLot >= 50) {
    badges.push({ label: '50+ Days on Lot', variant: 'neutral' });
  } else if (daysOnLot >= 40) {
    badges.push({ label: '40+ Days on Lot', variant: 'neutral' });
  } else if (daysOnLot >= 30) {
    badges.push({ label: '30+ Days on Lot', variant: 'neutral' });
  }

  return badges.slice(0, 4);
};

const getVehicleQualitySignals = ({
  match,
  averageMileage,
}: {
  match: MarketInventoryMatch;
  averageMileage?: number;
}) => {
  if (match.unit.isNew) {
    return [
      match.unit.daysOnLot !== undefined && match.unit.daysOnLot <= 14 ? 'New arrival' : null,
      (match.unit.recentPriceDropAmount ?? 0) > 0 ? 'Recent price drop' : null,
      match.unit.isCertified ? 'Certified' : null,
    ].filter(Boolean).slice(0, 3) as string[];
  }

  return [
    match.unit.accidents === 0 ? 'No accidents' : null,
    match.unit.owners === 1 ? 'One owner' : null,
    averageMileage !== undefined && (match.unit.mileage ?? Number.POSITIVE_INFINITY) < averageMileage
      ? 'Low mileage'
      : null,
    match.unit.titleStatus === 'Clean' ? 'Clean title' : null,
  ].filter(Boolean).slice(0, 3) as string[];
};

const getComparableFitLabel = ({
  match,
  leadMatch,
  vehicle,
  index,
}: {
  match: MarketInventoryMatch;
  leadMatch?: MarketInventoryMatch;
  vehicle: Vehicle;
  index: number;
}) => {
  const matchTrim = normalizeTrim(getMatchTrimLabel(match) || match.unit.trim);
  const leadTrim = normalizeTrim(leadMatch ? getMatchTrimLabel(leadMatch) || leadMatch.unit.trim : vehicle.trim);
  const sameTrim = matchTrim !== '' && leadTrim !== '' && matchTrim === leadTrim;

  if (sameTrim && index === 0) return 'Same trim / closest match';
  if (sameTrim) return 'Same trim / strong match';
  return 'Similar trim / supporting match';
};

const getPrioritizedMatches = ({
  matches,
  condition,
  dataSource,
  limit = 3,
}: {
  matches: MarketInventoryMatch[];
  condition: 'new' | 'used';
  dataSource: 'live' | 'sample';
  limit?: number;
}) => {
  return [...matches]
    .sort((a, b) => compareMarketValueMatches(a, b, condition, dataSource))
    .slice(0, limit);
};

const getRepresentativeChartMatches = ({
  matches,
  leadMatch,
  limit = 6,
}: {
  matches: MarketInventoryMatch[];
  leadMatch?: MarketInventoryMatch;
  limit?: number;
}) => {
  const sortedByPrice = [...matches].sort((a, b) => a.unit.price - b.unit.price);
  const selected = new Map<string, MarketInventoryMatch>();

  const addMatch = (match?: MarketInventoryMatch) => {
    if (!match) return;
    selected.set(getLocalDealKey(match), match);
  };

  addMatch(leadMatch);

  if (sortedByPrice.length <= limit) {
    sortedByPrice.forEach(addMatch);
    return Array.from(selected.values());
  }

  const sampleIndexes = [0, 0.25, 0.5, 0.75, 1]
    .map((step) => Math.round((sortedByPrice.length - 1) * step));

  sampleIndexes.forEach((index) => addMatch(sortedByPrice[index]));

  for (const match of sortedByPrice) {
    if (selected.size >= limit) break;
    addMatch(match);
  }

  return Array.from(selected.values()).slice(0, limit);
};

const getPercentWithinRange = (value: number, low: number, high: number) => {
  if (high <= low) return 0;
  const percent = ((value - low) / (high - low)) * 100;
  return Math.min(100, Math.max(0, percent));
};

const getConditionLabel = (match: MarketInventoryMatch) => {
  if (match.unit.isNew) return 'New';
  if (match.unit.isCertified) return 'Certified used';
  return 'Used';
};

const getPriceBandTone = ({
  price,
  targetLow,
  targetHigh,
}: {
  price: number;
  targetLow: number;
  targetHigh: number;
}) => {
  if (price < targetLow) return 'great';
  if (price <= targetHigh) return 'fair';
  return 'above';
};

const getRecommendationSignals = ({
  match,
  averageMileage,
  demandLabel,
  inventoryLabel,
  isUsed,
}: {
  match?: MarketInventoryMatch;
  averageMileage?: number;
  demandLabel: string;
  inventoryLabel: string;
  isUsed: boolean;
}) => {
  if (!match) return ['local inventory benchmark'];

  const signals = [
    demandLabel === 'High' ? 'high demand' : null,
    inventoryLabel === 'Limited' ? 'limited local supply' : null,
    isUsed && match.unit.accidents === 0 ? 'no accidents' : null,
    isUsed && match.unit.owners === 1 ? 'one owner' : null,
    isUsed && averageMileage !== undefined && (match.unit.mileage ?? Number.POSITIVE_INFINITY) < averageMileage
      ? 'low mileage'
      : null,
    match.unit.daysOnLot !== undefined && match.unit.daysOnLot <= 14 ? 'newly listed' : null,
    (match.unit.recentPriceDropAmount ?? 0) > 0 ? 'recent price drop' : null,
  ].filter(Boolean) as string[];

  return signals.length > 0 ? signals.slice(0, 3) : ['local inventory benchmark'];
};

interface HorizontalFilterRailProps {
  className: string;
  children: ReactNode;
  role?: string;
  ariaLabel?: string;
  tabIndex?: number;
}

function HorizontalFilterRail({ className, children, role, ariaLabel, tabIndex }: HorizontalFilterRailProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const [hasMoreToScroll, setHasMoreToScroll] = useState(false);

  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail) return undefined;

    const updateScrollHint = () => {
      const maxScrollLeft = rail.scrollWidth - rail.clientWidth;
      setHasMoreToScroll(maxScrollLeft > 1 && rail.scrollLeft < maxScrollLeft - 2);
    };

    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateScrollHint);
    const observeContents = () => {
      if (!resizeObserver) return;
      resizeObserver.disconnect();
      resizeObserver.observe(rail);
      Array.from(rail.children).forEach((child) => resizeObserver.observe(child));
    };
    const mutationObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => {
      observeContents();
      updateScrollHint();
    });

    observeContents();
    mutationObserver?.observe(rail, { childList: true, subtree: true, characterData: true });
    rail.addEventListener('scroll', updateScrollHint, { passive: true });
    window.addEventListener('resize', updateScrollHint);
    updateScrollHint();

    return () => {
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      rail.removeEventListener('scroll', updateScrollHint);
      window.removeEventListener('resize', updateScrollHint);
    };
  }, []);

  return (
    <div ref={railRef} className={className} role={role} aria-label={ariaLabel} tabIndex={tabIndex}>
      {children}
      {hasMoreToScroll && <span className="market-snapshot__local-deal-filter-scroll-hint" aria-hidden="true">›</span>}
    </div>
  );
}

const MarketIntelligenceSnapshot = ({
  vehicle,
  location,
  radiusMiles,
  onLocationChange,
  onRadiusChange,
  onSeeLocalInventory,
  liveInventory = null,
  liveInventoryStatus = 'loading',
  onLoadMoreInventory,
  isLoadingMoreInventory = false,
  showLocalComparison = true,
  variant = 'full',
  idPrefix = 'market-snapshot',
  experience = 'current',
  onFilteredInventorySummaryChange,
}: MarketIntelligenceSnapshotProps) => {
  const { user, isAuthenticated, addSavedVehicle, removeSavedVehicle } = useAuth();
  const [showSaveSignInModal, setShowSaveSignInModal] = useState(false);
  const savedVehicleName = `${vehicle.year} ${vehicle.make} ${vehicle.model}`;
  const isVehicleSaved = user?.savedVehicles?.some((savedVehicle) => savedVehicle.name === savedVehicleName) ?? false;
  const handleSaveVehicle = () => {
    if (!isAuthenticated) {
      setShowSaveSignInModal(true);
      return;
    }
    const savedVehicle = user?.savedVehicles?.find((item) => item.name === savedVehicleName);
    if (savedVehicle) {
      void removeSavedVehicle(savedVehicle.id);
    } else {
      void addSavedVehicle({ id: vehicle.id, name: savedVehicleName, ownership: 'want' });
    }
  };
  const inventoryCoverageIsPartial = liveInventoryStatus === 'ready' && liveInventory?.coverage?.complete === false;
  const canLoadMoreInventory = liveInventoryStatus === 'ready'
    && liveInventory?.coverage?.pageOnly === true
    && liveInventory.coverage.hasMore === true
    && Boolean(onLoadMoreInventory);
  const renderLoadMoreInventory = () => canLoadMoreInventory && (
    <button
      type="button"
      className="market-snapshot__load-more-inventory"
      onClick={onLoadMoreInventory}
      disabled={isLoadingMoreInventory}
      aria-busy={isLoadingMoreInventory}
    >
      {isLoadingMoreInventory ? 'Loading more listings…' : 'Load more listings'}
    </button>
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const routerLocation = useRouterLocation();
  const syncFiltersWithUrl = experience === 'unified' && routerLocation.pathname.endsWith('/local-market-hub');
  const getUrlFilter = (key: string, allowed: readonly string[], fallback: string) => {
    const value = syncFiltersWithUrl ? searchParams.get(key) : null;
    return value && allowed.includes(value) ? value : fallback;
  };
  const getUrlMaxPrice = () => {
    const value = syncFiltersWithUrl ? Number(searchParams.get('maxPrice')) : NaN;
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
  };
  const writeUrlFilter = (key: string, value: string, defaultValue: string) => {
    if (!syncFiltersWithUrl) return;
    const nextParams = new URLSearchParams(searchParams);
    if (value === defaultValue) nextParams.delete(key);
    else nextParams.set(key, value);
    setSearchParams(nextParams, { replace: true });
  };
  const showFactorGrid = variant !== 'compact';
  const zipErrorId = useId();
  const factorHelpId = useId();
  const currentLocationZipCode = location.zipCode ?? '';
  const zipInputRef = useRef<HTMLInputElement>(null);
  const [isResolvingZip, setIsResolvingZip] = useState(false);
  const [pendingSearchZip, setPendingSearchZip] = useState('');
  const [zipError, setZipError] = useState('');
  const [activeLocalDealKey, setActiveLocalDealKey] = useState<string | null>(null);
  const [activeInventoryChartDealKey, setActiveInventoryChartDealKey] = useState<string | null>(null);
  const [pinnedInventoryChartDealKey, setPinnedInventoryChartDealKey] = useState<string | null>(null);
  const [chartDisplayMode, setChartDisplayMode] = useState<'listings' | 'clusters'>('listings');
  const [selectedChartClusterKey, setSelectedChartClusterKey] = useState<string | null>(null);
  const [activeChartImageIndex, setActiveChartImageIndex] = useState(0);
  const [hasActiveChartImageError, setHasActiveChartImageError] = useState(false);
  const [failedChartThumbnailIndexes, setFailedChartThumbnailIndexes] = useState<number[]>([]);
  const [isChartGalleryOpen, setIsChartGalleryOpen] = useState(false);
  const chartGalleryReturnFocusRef = useRef<HTMLElement | null>(null);
  const chartGalleryCloseRef = useRef<HTMLButtonElement>(null);
  const activeChartThumbnailRef = useRef<HTMLButtonElement>(null);
  const [localGalleryMatchOverride, setLocalGalleryMatchOverride] = useState<MarketInventoryMatch | null>(null);
  const [localDealSort, setLocalDealSort] = useState<LocalDealSort>(() => getUrlFilter(
    'sort', experience === 'unified'
      ? ['deal', 'price', 'distance', 'mileage']
      : ['deal', 'price', 'savings', 'distance', 'mileage', 'days'], experience === 'unified' ? 'deal' : 'price'
  ) as LocalDealSort);
  const [localDealTrim, setLocalDealTrim] = useState(() => (
    syncFiltersWithUrl ? searchParams.get('trim') || 'all' : 'all'
  ));
  const [localDealPriceFilter, setLocalDealPriceFilter] = useState<LocalDealPriceFilter>(() => getUrlFilter(
    'price', experience === 'unified'
      ? ['any', 'below-typical', 'within-typical', 'above-typical', 'not-enough']
      : ['any', 'at-or-under-market', 'below-target', 'great-price'], 'any'
  ) as LocalDealPriceFilter);
  const [localDealMaxPrice, setLocalDealMaxPrice] = useState<number | null>(() => getUrlMaxPrice());
  const [localDealQualityFilter, setLocalDealQualityFilter] = useState<LocalDealQualityFilter>(() => getUrlFilter(
    'quality', ['all', 'one-owner', 'no-accidents', 'one-owner,no-accidents'], 'all'
  ) as LocalDealQualityFilter);
  const [localDealMileageFilter, setLocalDealMileageFilter] = useState<LocalDealMileageFilter>(() => getUrlFilter(
    'mileage', ['all', 'under-30000', '30000-60000', '60000-100000', 'over-100000', 'not-reported'],
    syncFiltersWithUrl && searchParams.get('quality') === 'under-30000-miles' ? 'under-30000' : 'all'
  ) as LocalDealMileageFilter);
  const [localDealDaysFilter, setLocalDealDaysFilter] = useState<LocalDealDaysFilter>(() => getUrlFilter(
    'days', ['any', 'under-30', '30-60', 'over-60', 'not-reported'], 'any'
  ) as LocalDealDaysFilter);
  const [localDealColor, setLocalDealColor] = useState<ExteriorColorFamily | 'all'>(() => {
    const color = syncFiltersWithUrl ? searchParams.get('color')?.split(',')[0] : undefined;
    return EXTERIOR_COLOR_ORDER.includes(color as ExteriorColorFamily) ? color as ExteriorColorFamily : 'all';
  });
  const [mobileFilterDraft, setMobileFilterDraft] = useState<LocalDealFilterDraft>({
    sort: localDealSort,
    trim: localDealTrim,
    price: localDealPriceFilter,
    days: localDealDaysFilter,
    color: localDealColor,
    quality: localDealQualityFilter,
    mileage: localDealMileageFilter,
  });
  const [isMobileFilterDrawerOpen, setIsMobileFilterDrawerOpen] = useState(false);
  const mobileFilterTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileFilterCloseRef = useRef<HTMLButtonElement>(null);
  const mobileFilterDrawerRef = useRef<HTMLDivElement>(null);
  const [activeModalView, setActiveModalView] = useState<'overview' | 'listings' | 'chart' | 'map' | 'top-deals'>(() => {
    if (experience !== 'unified') return 'overview';

    if (typeof window !== 'undefined') {
      try {
        const savedView = window.sessionStorage.getItem(LOCAL_INVENTORY_VIEW_STORAGE_KEY);
        if (savedView === 'listings' || savedView === 'map' || savedView === 'top-deals') return savedView;
      } catch {
        // Keep the default usable when browser storage is unavailable.
      }
    }

    return 'top-deals';
  });
  const [hasMountedMap, setHasMountedMap] = useState(() => experience === 'unified' || activeModalView === 'map');

  const setActiveLocalInventoryView = (view: 'top-deals' | 'listings' | 'map') => {
    try {
      window.sessionStorage.setItem(LOCAL_INVENTORY_VIEW_STORAGE_KEY, view);
    } catch {
      // The current view still updates when browser storage is unavailable.
    }
    setActiveModalView(view);
  };

  useEffect(() => {
    if (activeModalView === 'map') setHasMountedMap(true);
  }, [activeModalView]);

  const [selectedMapDealerId, setSelectedMapDealerId] = useState<string | null>(null);
  const [selectedListDealerId, setSelectedListDealerId] = useState<string | null>(null);
  const requestedDealerId = syncFiltersWithUrl ? searchParams.get('dealerId') : null;
  useEffect(() => {
    setSelectedListDealerId(requestedDealerId);
  }, [requestedDealerId]);
  const [expandedLocalDealKey, setExpandedLocalDealKey] = useState<string | null>(null);
  const [activeTopDealIndex, setActiveTopDealIndex] = useState(0);
  const [topDealPhotoRatio, setTopDealPhotoRatio] = useState<{ src: string; value: string } | null>(null);
  const topDealPhotoOpenRef = useRef<HTMLButtonElement>(null);
  const [showTopDealReason, setShowTopDealReason] = useState(false);
  const [activeMapSelection, setActiveMapSelection] = useState<{ dealerId: string; listingIndex: number } | null>(null);
  const handleActiveMapListingChange = useCallback((dealerId: string, listingIndex: number) => {
    setActiveMapSelection((current) => (
      current?.dealerId === dealerId && current.listingIndex === listingIndex
        ? current
        : { dealerId, listingIndex }
    ));
  }, []);
  const handleSelectMapListing = useCallback((dealerId: string, listingIndex: number) => {
    setActiveMapSelection({ dealerId, listingIndex });
  }, []);
  const [hoveredMapDealerId, setHoveredMapDealerId] = useState<string | null>(null);
  const [compareLocalMatches, setCompareLocalMatches] = useState<MarketInventoryMatch[]>([]);
  const activeLocalDealTimeoutRef = useRef<number | null>(null);
  const inventoryChartTimeoutRef = useRef<number | null>(null);
  const chartClusterAwaitingPointerMoveRef = useRef(false);
  const zipLookupRequestRef = useRef(0);
  const zipLookupTimeoutRef = useRef<number | null>(null);
  const inventoryChartPlotRef = useRef<HTMLDivElement>(null);
  const inventoryChartDotRefs = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    if (pendingSearchZip && pendingSearchZip === currentLocationZipCode && liveInventoryStatus !== 'loading') {
      setPendingSearchZip('');
    }
  }, [currentLocationZipCode, liveInventoryStatus, pendingSearchZip]);

  useEffect(() => {
    if (!syncFiltersWithUrl) return;
    const read = (key: string, allowed: readonly string[], fallback: string) => {
      const value = searchParams.get(key);
      return value && allowed.includes(value) ? value : fallback;
    };
    setLocalDealSort(read('sort', experience === 'unified'
      ? ['deal', 'price', 'distance', 'mileage']
      : ['deal', 'price', 'savings', 'distance', 'mileage', 'days'], 'deal') as LocalDealSort);
    setLocalDealTrim(searchParams.get('trim') || 'all');
    const priceFilter = read('price', ['any', 'below-typical', 'within-typical', 'above-typical', 'not-enough', 'at-or-under-market', 'below-target', 'great-price'], 'any');
    setLocalDealPriceFilter(experience === 'unified' && ['at-or-under-market', 'below-target', 'great-price'].includes(priceFilter)
      ? 'any'
      : priceFilter as LocalDealPriceFilter);
    const urlMaxPrice = Number(searchParams.get('maxPrice'));
    const maxPrice = Number.isFinite(urlMaxPrice) && urlMaxPrice > 0 ? Math.floor(urlMaxPrice) : null;
    setLocalDealMaxPrice(maxPrice);
    const hasLegacyMileageFilter = searchParams.get('quality') === 'under-30000-miles';
    const quality = searchParams.get('quality');
    const allowedQuality = ['one-owner', 'no-accidents'];
    const isUsedCondition = searchParams.get('condition') === 'used'
      || (!searchParams.has('condition') && vehicle.condition === 'used');
    const normalizedQuality = !isUsedCondition || quality === 'all' || !quality
      ? 'all'
      : allowedQuality.filter((filter) => quality.split(',').includes(filter)).join(',') || 'all';
    setLocalDealQualityFilter(normalizedQuality as LocalDealQualityFilter);
    setLocalDealMileageFilter(isUsedCondition
      ? read('mileage', ['all', 'under-30000', '30000-60000', '60000-100000', 'over-100000', 'not-reported'], hasLegacyMileageFilter ? 'under-30000' : 'all') as LocalDealMileageFilter
      : 'all');
    setLocalDealDaysFilter(read('days', ['any', 'under-30', '30-60', 'over-60', 'not-reported'], 'any') as LocalDealDaysFilter);
    const color = searchParams.get('color')?.split(',')[0];
    setLocalDealColor(EXTERIOR_COLOR_ORDER.includes(color as ExteriorColorFamily) ? color as ExteriorColorFamily : 'all');
    const hasUsedOnlyFiltersOnNew = !isUsedCondition && (searchParams.has('quality') || searchParams.has('mileage'));
    if (syncFiltersWithUrl && (hasLegacyMileageFilter || hasUsedOnlyFiltersOnNew)) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('quality');
      if (isUsedCondition && !nextParams.has('mileage')) nextParams.set('mileage', 'under-30000');
      if (!isUsedCondition) nextParams.delete('mileage');
      setSearchParams(nextParams, { replace: true });
    }
  }, [experience, searchParams, setSearchParams, syncFiltersWithUrl, vehicle.condition]);

  const updateLocalFilterPreservingScroll = (update: () => void) => {
    const modalBody = document.querySelector<HTMLElement>('.market-intelligence-modal__body');
    const scrollTop = modalBody?.scrollTop;
    update();

    if (!modalBody || scrollTop === undefined) return;
    window.requestAnimationFrame(() => {
      if (!modalBody.isConnected) return;
      modalBody.scrollTop = scrollTop;
      window.requestAnimationFrame(() => {
        if (modalBody.isConnected) modalBody.scrollTop = scrollTop;
      });
    });
  };
  const changeLocalDealSort = (value: LocalDealSort) => updateLocalFilterPreservingScroll(() => {
    setLocalDealSort(value);
    writeUrlFilter('sort', value, 'deal');
  });
  const changeLocalDealTrim = (value: string) => updateLocalFilterPreservingScroll(() => {
    setLocalDealTrim(value);
    writeUrlFilter('trim', value, 'all');
  });
  const changeLocalDealPriceFilter = (value: LocalDealPriceFilter) => updateLocalFilterPreservingScroll(() => {
    setLocalDealPriceFilter(value);
    writeUrlFilter('price', value, 'any');
  });
  const changeLocalDealQualityFilter = (value: LocalDealQualityFilter) => updateLocalFilterPreservingScroll(() => {
    setLocalDealQualityFilter(value);
    writeUrlFilter('quality', value, 'all');
  });
  const changeLocalDealMileageFilter = (value: LocalDealMileageFilter) => updateLocalFilterPreservingScroll(() => {
    setLocalDealMileageFilter(value);
    writeUrlFilter('mileage', value, 'all');
  });
  const changeLocalDealDaysFilter = (value: LocalDealDaysFilter) => updateLocalFilterPreservingScroll(() => {
    setLocalDealDaysFilter(value);
    writeUrlFilter('days', value, 'any');
  });
  const changeLocalDealColor = (value: ExteriorColorFamily | 'all') => updateLocalFilterPreservingScroll(() => {
    setLocalDealColor(value);
    writeUrlFilter('color', value, 'all');
  });
  const clearLocalDealFilters = () => updateLocalFilterPreservingScroll(() => {
    setLocalDealTrim('all');
    setLocalDealPriceFilter('any');
    setLocalDealMaxPrice(null);
    setLocalDealQualityFilter('all');
    setLocalDealMileageFilter('all');
    setLocalDealDaysFilter('any');
    setLocalDealColor('all');
    setSelectedMapDealerId(null);
    setSelectedListDealerId(null);
    setExpandedLocalDealKey(null);

    if (syncFiltersWithUrl) {
      const nextParams = new URLSearchParams(searchParams);
      ['trim', 'price', 'maxPrice', 'budgetMode', 'budgetAmount', 'quality', 'mileage', 'days', 'color'].forEach((key) => nextParams.delete(key));
      setSearchParams(nextParams, { replace: true });
    }
  });

  const openMobileFilters = (trigger?: HTMLButtonElement) => {
    mobileFilterTriggerRef.current = trigger ?? null;
    setMobileFilterDraft({
      sort: localDealSort,
      trim: localDealTrim,
      price: localDealPriceFilter,
      days: localDealDaysFilter,
      color: localDealColor,
      quality: localDealQualityFilter,
      mileage: localDealMileageFilter,
    });
    setIsMobileFilterDrawerOpen(true);
  };

  const applyMobileFilters = () => {
    setLocalDealSort(mobileFilterDraft.sort);
    setLocalDealTrim(mobileFilterDraft.trim);
    setLocalDealPriceFilter(mobileFilterDraft.price);
    setLocalDealDaysFilter(mobileFilterDraft.days);
    setLocalDealColor(mobileFilterDraft.color);
    setLocalDealQualityFilter(mobileFilterDraft.quality);
    setLocalDealMileageFilter(mobileFilterDraft.mileage);
    setSelectedMapDealerId(null);
    setSelectedListDealerId(null);
    setExpandedLocalDealKey(null);

    if (syncFiltersWithUrl) {
      const nextParams = new URLSearchParams(searchParams);
      const filters: Array<[string, string, string]> = [
        ['sort', mobileFilterDraft.sort, 'deal'],
        ['trim', mobileFilterDraft.trim, 'all'],
        ['price', mobileFilterDraft.price, 'any'],
        ['days', mobileFilterDraft.days, 'any'],
        ['color', mobileFilterDraft.color, 'all'],
        ['quality', mobileFilterDraft.quality, 'all'],
        ['mileage', mobileFilterDraft.mileage, 'all'],
      ];
      filters.forEach(([key, value, defaultValue]) => {
        if (value === defaultValue) nextParams.delete(key);
        else nextParams.set(key, value);
      });
      setSearchParams(nextParams, { replace: true });
    }

    setIsMobileFilterDrawerOpen(false);
  };

  useEffect(() => {
    if (!isMobileFilterDrawerOpen) return undefined;

    const focusableSelector = 'button:not([disabled]), select:not([disabled])';
    let focusFrame = 0;
    const focusableElements = () => Array.from(
      mobileFilterDrawerRef.current?.querySelectorAll<HTMLElement>(focusableSelector) ?? []
    ).filter((element) => element.getClientRects().length > 0);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setIsMobileFilterDrawerOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;

      const elements = focusableElements();
      if (elements.length === 0) return;
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    focusFrame = window.requestAnimationFrame(() => mobileFilterCloseRef.current?.focus());
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', handleKeyDown, true);
      if (mobileFilterTriggerRef.current?.isConnected) {
        mobileFilterTriggerRef.current.focus({ preventScroll: true });
      }
    };
  }, [isMobileFilterDrawerOpen]);

  useEffect(() => () => {
    if (activeLocalDealTimeoutRef.current !== null) {
      window.clearTimeout(activeLocalDealTimeoutRef.current);
    }
    if (inventoryChartTimeoutRef.current !== null) {
      window.clearTimeout(inventoryChartTimeoutRef.current);
    }
    if (zipLookupTimeoutRef.current !== null) {
      window.clearTimeout(zipLookupTimeoutRef.current);
    }
  }, []);

  useEffect(() => {
    const zipInput = zipInputRef.current;
    if (zipInput && document.activeElement !== zipInput) {
      zipInput.value = currentLocationZipCode;
    }
  }, [currentLocationZipCode]);

  const resolveZipCode = (value: string) => {
    const nextZipCode = value.replace(/\D/g, '').slice(0, 5);
    if (zipLookupTimeoutRef.current !== null) {
      window.clearTimeout(zipLookupTimeoutRef.current);
      zipLookupTimeoutRef.current = null;
    }
    if (nextZipCode.length !== 5) return;
    if (nextZipCode === currentLocationZipCode) {
      setZipError('');
      return;
    }

    const requestId = ++zipLookupRequestRef.current;
    setIsResolvingZip(true);
    setPendingSearchZip(nextZipCode);
    setZipError('');
    geocodeMarketLocationFromZip(nextZipCode, GOOGLE_MAPS_API_KEY)
      .then((nextLocation) => {
        if (requestId !== zipLookupRequestRef.current) return;
        setIsResolvingZip(false);
        if (nextLocation) {
          onLocationChange(nextLocation);
          return;
        }
        setPendingSearchZip('');
        setZipError('Enter a valid U.S. 5-digit ZIP code.');
      })
      .catch(() => {
        if (requestId !== zipLookupRequestRef.current) return;
        setIsResolvingZip(false);
        setPendingSearchZip('');
        setZipError('ZIP lookup is unavailable right now. Please try again.');
      });
  };

  const showActiveLocalDeal = (localDealKey: string) => {
    if (pinnedInventoryChartDealKey && pinnedInventoryChartDealKey !== localDealKey) return;

    if (activeLocalDealTimeoutRef.current !== null) {
      window.clearTimeout(activeLocalDealTimeoutRef.current);
      activeLocalDealTimeoutRef.current = null;
    }

    setActiveLocalDealKey(localDealKey);
  };

  const scheduleClearActiveLocalDeal = () => {
    if (pinnedInventoryChartDealKey) return;

    if (activeLocalDealTimeoutRef.current !== null) {
      window.clearTimeout(activeLocalDealTimeoutRef.current);
    }

    activeLocalDealTimeoutRef.current = window.setTimeout(() => {
      setActiveLocalDealKey(null);
      activeLocalDealTimeoutRef.current = null;
    }, 220);
  };

  const pinInventoryChartDeal = (localDealKey: string) => {
    chartClusterAwaitingPointerMoveRef.current = false;
    if (activeLocalDealTimeoutRef.current !== null) {
      window.clearTimeout(activeLocalDealTimeoutRef.current);
      activeLocalDealTimeoutRef.current = null;
    }
    setPinnedInventoryChartDealKey(localDealKey);
    setActiveInventoryChartDealKey(localDealKey);
    setActiveLocalDealKey(localDealKey);
  };

  const dismissInventoryChartDeal = () => {
    chartClusterAwaitingPointerMoveRef.current = false;
    setPinnedInventoryChartDealKey(null);
    setActiveInventoryChartDealKey(null);
    setActiveLocalDealKey(null);
  };

  const showInventoryChartDeal = (localDealKey: string, force = false) => {
    if (!force && pinnedInventoryChartDealKey && pinnedInventoryChartDealKey !== localDealKey) return;
    if (!force && selectedChartClusterKey && chartClusterAwaitingPointerMoveRef.current) return;
    if (inventoryChartTimeoutRef.current !== null) {
      window.clearTimeout(inventoryChartTimeoutRef.current);
      inventoryChartTimeoutRef.current = null;
    }
    if (force) {
      chartClusterAwaitingPointerMoveRef.current = false;
      setPinnedInventoryChartDealKey(null);
    }
    setActiveInventoryChartDealKey(localDealKey);
    showActiveLocalDeal(localDealKey);
  };

  const clearInventoryChartDeal = () => {
    if (inventoryChartTimeoutRef.current !== null) {
      window.clearTimeout(inventoryChartTimeoutRef.current);
    }
    if (!pinnedInventoryChartDealKey) {
      inventoryChartTimeoutRef.current = window.setTimeout(() => {
        setActiveInventoryChartDealKey(null);
        inventoryChartTimeoutRef.current = null;
      }, 220);
    }
    scheduleClearActiveLocalDeal();
  };

  const market = useMemo(
    () => getVehicleMarketInventory({ vehicle, location, radiusMiles, liveInventory }),
    [location, liveInventory, radiusMiles, vehicle]
  );
  const tooltipGalleryImages = useMemo(() => {
    const images = [vehicle.image, ...(vehicle.galleryImages ?? [])].filter(Boolean);

    return Array.from(new Set(images));
  }, [vehicle.galleryImages, vehicle.image]);
  const { statistics } = market;
  const isUsed = market.condition === 'used';
  useEffect(() => {
    if (isUsed) return;
    if (localDealMileageFilter !== 'all') setLocalDealMileageFilter('all');
    if (syncFiltersWithUrl && searchParams.has('mileage')) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('mileage');
      setSearchParams(nextParams, { replace: true });
    }
  }, [isUsed, localDealMileageFilter, searchParams, setSearchParams, syncFiltersWithUrl]);
  const marketDataSourceCopy = liveInventoryStatus === 'error'
    ? 'Live listings unavailable · no inventory shown'
    : liveInventoryStatus === 'loading' && market.dataSource === 'live'
      ? 'Searching live dealer listings…'
    : market.dataSource === 'live'
    ? `Live dealer listings · Updated ${market.fetchedAt ? new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(market.fetchedAt)) : 'recently'}`
    : liveInventoryStatus === 'loading'
      ? 'Sample preview · checking available live listings'
      : isUsed
        ? 'Sample preview · live used vehicle history is not connected'
        : 'Sample preview · no live listings returned for this area';
  const prioritizedMatches = getPrioritizedMatches({
    matches: market.matches,
    condition: market.condition,
    dataSource: market.dataSource,
  });
  const leadMatch = market.bestValueMatch ?? prioritizedMatches[0];
  const plottedMatchesBase = getPrioritizedMatches({
    matches: market.matches,
    condition: market.condition,
    dataSource: market.dataSource,
    limit: 10,
  });
  const plottedMatches = leadMatch && !plottedMatchesBase.some((match) => getLocalDealKey(match) === getLocalDealKey(leadMatch))
    ? [leadMatch, ...plottedMatchesBase].slice(0, 10)
    : plottedMatchesBase;
  const currentAskingPrices = market.matches.map(({ unit }) => unit.price);
  const targetLow = getPriceQuantile(currentAskingPrices, 0.25, market.averagePrice);
  const targetHigh = getPriceQuantile(currentAskingPrices, 0.75, market.averagePrice);
  const askingPrice = leadMatch ? leadMatch.unit.price : market.averagePrice;
  const chartMatches = getRepresentativeChartMatches({
    matches: plottedMatches,
    leadMatch,
  });
  const plottedPrices = plottedMatches.map((match) => match.unit.price);
  const lowestPlottedPrice = plottedPrices.length > 0 ? Math.min(...plottedPrices) : askingPrice;
  const highestPlottedPrice = plottedPrices.length > 0 ? Math.max(...plottedPrices) : askingPrice;
  const rangeLow = Math.min(targetLow * 0.93, askingPrice * 0.93, lowestPlottedPrice * 0.96);
  const rangeHigh = Math.max(targetHigh * 1.08, askingPrice * 1.08, highestPlottedPrice * 1.04);
  const targetStart = getPercentWithinRange(targetLow, rangeLow, rangeHigh);
  const targetEnd = getPercentWithinRange(targetHigh, rangeLow, rangeHigh);
  const askingPosition = getPercentWithinRange(askingPrice, rangeLow, rangeHigh);
  const targetCenter = targetStart + (targetEnd - targetStart) / 2;
  const askingTone = getPriceBandTone({
    price: askingPrice,
    targetLow,
    targetHigh,
  });
  const axisTickPrices = [rangeLow, rangeLow + (rangeHigh - rangeLow) / 3, rangeLow + ((rangeHigh - rangeLow) * 2) / 3, rangeHigh]
    .map((price) => Math.round(price / 500) * 500);
  const priceRangeStyle = {
    '--target-start': `${targetStart}%`,
    '--target-end': `${targetEnd}%`,
    '--target-width': `${Math.max(8, targetEnd - targetStart)}%`,
    '--target-center': `${targetCenter}%`,
    '--asking-position': `${askingPosition}%`,
  } as CSSProperties;
  const priceDropMatches = market.matches.filter(({ unit }) =>
    unit.isReducedPrice === true || (unit.recentPriceDropAmount ?? 0) > 0
  );
  const averagePriceReduction = priceDropMatches.length
    ? Math.round(priceDropMatches.reduce((sum, { unit }) => sum + (unit.recentPriceDropAmount ?? 0), 0) / priceDropMatches.length)
    : 0;
  const inventoryLabel = market.inventoryCount >= 24 ? 'High Supply' : market.inventoryCount >= 10 ? 'Moderate' : 'Limited';
  const demandLabel = market.averageDaysOnLot <= 22 ? 'High' : market.averageDaysOnLot >= 45 ? 'Soft' : 'Moderate';
  const priceAssessment = getPriceAssessment({ askingPrice, targetLow, targetHigh });
  const priceRelationshipCopy = getPriceRelationshipCopy({ askingPrice, targetLow, targetHigh });
  const hasHistoryRisk = isUsed && Boolean(leadMatch) && (
    (leadMatch?.unit.accidents ?? 0) > 0 ||
    (leadMatch?.unit.titleStatus !== undefined && leadMatch.unit.titleStatus !== 'Clean')
  );
  const recommendationSignals = getRecommendationSignals({
    match: leadMatch,
    averageMileage: statistics.averageMileage,
    demandLabel,
    inventoryLabel,
    isUsed,
  });
  const recommendationSignalCopy = recommendationSignals.join(', ');
  const leadRecommendationLabel = 'Highlighted listing';
  const leadMarkerLabel = isUsed ? 'Highlighted listing' : 'Lowest asking price';
  const leadDotLabel = 'Highlighted listing';
  const chartDescription = isUsed
    ? 'Representative matches. The highlighted listing is selected from local asking prices, mileage, reported history, and listing age.'
    : 'Representative matches. The highlighted listing has the lowest asking price in this local result set; trim and equipment can differ.';
  const leadRecommendationCopy = priceAssessment.tone === 'over'
    ? `${leadRecommendationLabel} because of ${recommendationSignalCopy}, even though it is above the typical local range.`
    : `${leadRecommendationLabel} based on ${recommendationSignalCopy}.`;
  const buyerGuidance = getBuyerGuidance({
    priceAssessment,
  });
  const bottomLineCopy = getBottomLineCopy(hasHistoryRisk);
  const bottomLineDetailCopy = bottomLineCopy.replace(/^Bottom line:\s*/, '');
  const listingCoverageLabel = market.inventoryCount >= 24 ? 'Broad' : market.inventoryCount >= 10 ? 'Moderate' : 'Limited';
  const listingCoverageCopy = `${market.inventoryCount} comparable local listings within ${radiusMiles} miles.`;
  const comparablePriceSummary = statistics.lowPrice !== undefined && statistics.highPrice !== undefined
    ? `Similar vehicles are currently listed from ${formatPrice(statistics.lowPrice)} to ${formatPrice(statistics.highPrice)}.`
    : 'Comparable listings are limited for this search.';
  const whyPriceFactors = [
    'comparable local listings',
    statistics.averageMileage !== undefined ? 'mileage' : null,
    'vehicle configuration',
    isUsed ? 'condition history' : null,
    'inventory',
    'demand',
    'recent price trends',
  ].filter(Boolean).join(', ');

  const typicalPriceNearYou = Math.round(market.averagePrice / 50) * 50;
  const typicalPriceRangeCopy =
    statistics.lowPrice !== undefined && statistics.highPrice !== undefined
      ? `Range ${formatPrice(statistics.lowPrice)} to ${formatPrice(statistics.highPrice)}`
      : 'Based on nearby listings';
  const choiceNearbyCopy = getChoiceNearbyCopy({
    statistics,
    inventoryCount: market.inventoryCount,
    isUsed,
  });
  const marketSnapshotPills = [
    market.inventoryCount > 0 ? `${market.inventoryCount} local matches give you real choice` : null,
    isUsed && statistics.oneOwnerCount > 0 && statistics.noAccidentCount > 0
      ? `${statistics.oneOwnerCount} of ${market.inventoryCount} are one-owner and ${statistics.noAccidentCount} report no accidents`
      : !isUsed && statistics.goodGreatPriceCount > 0
        ? `${statistics.goodGreatPriceCount} local asks are below the local average`
        : null,
  ].filter(Boolean) as string[];
  const modelYear = parseInt(vehicle.year, 10);
  const getModelYearStatus = (count: number) => count >= 24 ? 'Strong' : count >= 10 ? 'Fair' : 'Weak';
  const recentPriceCutsFactor: FactorItem = {
    label: 'Recent Price Cuts',
    value: `${statistics.priceDropCount} listings`,
    description: averagePriceReduction > 0
      ? `Average reduction ${formatPrice(averagePriceReduction)}`
      : 'Reported by local listings',
    help: {
      why: 'Autotrader reports price reductions and may include previous asking prices for a listing.',
      action: 'Compare the current ask with the previous listing price, then request the current out-the-door price.',
    },
    indicatorTone: statistics.priceDropCount > 0 ? 'success' : 'fair',
  };
  const incentiveOffers = isUsed ? [] : getVehicleIncentives(vehicle.make, vehicle.model).incentives;
  const currentTime = Date.now();
  const incentiveOffer = incentiveOffers
    .filter((offer) => Number.isFinite(Date.parse(offer.expirationDate)))
    .sort((a, b) => {
      const priority = (type: string) => type === 'cash' ? 0 : type === 'finance' ? 1 : type === 'lease' ? 2 : 3;
      return priority(a.type) - priority(b.type) || Date.parse(b.expirationDate) - Date.parse(a.expirationDate);
    })[0];
  const incentiveIsCurrent = Boolean(incentiveOffer && Date.parse(incentiveOffer.expirationDate) >= currentTime);
  const newVehicleIncentiveFactor: FactorItem = {
    label: 'Special Offer',
    value: incentiveOffer
      ? incentiveOffer.title
      : 'No current offer listed',
    description: incentiveOffer
      ? `${incentiveOffer.programName ?? 'Manufacturer offer'} · ${incentiveIsCurrent ? `through ${new Date(incentiveOffer.expirationDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : `expired ${new Date(incentiveOffer.expirationDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`}`
      : 'No matching offer in the incentive database',
    help: {
      why: 'Manufacturer incentives can reduce the cost of a new vehicle, but programs have dates, eligibility rules, and trim restrictions.',
      action: incentiveOffer?.programDescription ?? 'Check with a participating dealer for current offers and eligibility before buying.',
    },
    indicatorTone: 'success',
  };

  const factors: FactorItem[] = [
    {
      label: 'Typical Price Near You',
      value: formatPrice(typicalPriceNearYou),
      description: typicalPriceRangeCopy,
      help: {
        why: 'A typical local asking price for this vehicle, based on comparable nearby listings.',
        action: isUsed
          ? 'Use it as a benchmark, then confirm condition, mileage, fees, and history.'
          : 'Use it as a benchmark, then compare MSRP, incentives, and dealer fees before deciding.',
      },
      indicatorTone: priceAssessment.tone === 'opportunity' ? 'success' : priceAssessment.tone === 'market' ? 'fair' : 'weak',
    },
    {
      label: 'For Sale Nearby',
      value: `${market.inventoryCount} available`,
      description: market.statistics.newlyListedCount > 0
        ? `${market.statistics.newlyListedCount} newly listed`
        : choiceNearbyCopy,
      help: {
        why: 'How many comparable vehicles are listed near you right now.',
        action: isUsed
          ? 'More choice means more leverage — compare trims and dealers before committing.'
          : 'More choice means more leverage — compare trims, incentives, and dealers before committing.',
      },
      tone: 'link',
      indicatorTone: market.inventoryCount >= 10 ? 'success' : 'weak',
      onValueClick: onSeeLocalInventory,
      onDescriptionClick: onSeeLocalInventory,
    },
    isUsed ? recentPriceCutsFactor : newVehicleIncentiveFactor,
      {
        label: 'Typical Days on Lot',
      value: market.averageDaysOnLot > 0 ? `${Math.round(market.averageDaysOnLot)} days` : 'Not provided',
      description: market.averageDaysOnLot > 0 ? getDaysOnLotSignalCopy(market.averageDaysOnLot) : 'Not included in the live feed',
      help: {
        why: isUsed
          ? 'Older inventory can mean the dealer has more reason to make a deal.'
          : 'Older new-car inventory can give a dealer more reason to adjust the offer.',
        action: isUsed
          ? 'Use longer days on lot to ask for a better price or added value.'
          : 'Use longer days on lot to ask for a better price, incentives, or added equipment.',
      },
      indicatorTone: market.averageDaysOnLot === 0 ? 'fair' : market.averageDaysOnLot >= 45 ? 'success' : market.averageDaysOnLot <= 20 ? 'weak' : 'fair',
    },
  ];

  const modelYearOptions = Array.from({ length: 5 }, (_, index) => {
    const year = modelYear - 4 + index;
    const count = year === modelYear ? statistics.currentYearCount
      : year === modelYear - 1 ? statistics.previousYearCount
        : year === modelYear - 2 ? statistics.twoYearsAgoCount
          : 0;
    return { year, count };
  });

  const localDealTrims = Array.from(new Set(market.matches.map((match) => getMatchTrimLabel(match) || match.unit.trim)));
  const localColorCounts = market.matches.reduce((counts, match) => {
    const color = getExteriorColorFamily(match.unit.exteriorColor);
    counts.set(color, (counts.get(color) ?? 0) + 1);
    return counts;
  }, new Map<ExteriorColorFamily, number>());
  const localColorOptions = EXTERIOR_COLOR_ORDER
    .filter((color) => localColorCounts.has(color))
    .map((color) => ({ color, count: localColorCounts.get(color) ?? 0 }));
  const comparableAskingPrices = useMemo(() => new Map(market.matches.flatMap((match) => (
    match.comparablePrice ? [[getLocalDealKey(match), match.comparablePrice] as const] : []
  ))), [market.matches]);
  const sortedLocalMatches = [...market.matches]
    .filter((match) => localDealTrim === 'all' || (getMatchTrimLabel(match) || match.unit.trim) === localDealTrim)
    .filter((match) => {
      const comparable = comparableAskingPrices.get(getLocalDealKey(match));
      return localDealPriceFilter === 'any'
        || (localDealPriceFilter === 'below-typical' && comparable?.priceLabel === 'Below typical asking price')
        || (localDealPriceFilter === 'within-typical' && comparable?.priceLabel === 'Within typical asking range')
        || (localDealPriceFilter === 'above-typical' && comparable?.priceLabel === 'Above typical asking price')
        || (localDealPriceFilter === 'not-enough' && comparable?.status !== 'ready')
        || (localDealPriceFilter === 'at-or-under-market' && match.unit.price <= market.averagePrice)
        || (localDealPriceFilter === 'below-target' && match.unit.price <= targetHigh)
        || (localDealPriceFilter === 'great-price' && getPriceBandTone({ price: match.unit.price, targetLow, targetHigh }) === 'great');
    })
    .filter((match) => localDealMaxPrice === null || match.unit.price <= localDealMaxPrice)
    .filter((match) => !isUsed || localDealQualityFilter === 'all' || (
      (!localDealQualityFilter.includes('one-owner') || match.unit.owners === 1)
      && (!localDealQualityFilter.includes('no-accidents') || match.unit.accidents === 0)
    ))
    .filter((match) => !isUsed || localDealMileageFilter === 'all'
      || (localDealMileageFilter === 'under-30000' && match.unit.mileage !== undefined && match.unit.mileage < 30000)
      || (localDealMileageFilter === '30000-60000' && match.unit.mileage !== undefined && match.unit.mileage >= 30000 && match.unit.mileage < 60000)
      || (localDealMileageFilter === '60000-100000' && match.unit.mileage !== undefined && match.unit.mileage >= 60000 && match.unit.mileage <= 100000)
      || (localDealMileageFilter === 'over-100000' && match.unit.mileage !== undefined && match.unit.mileage > 100000)
      || (localDealMileageFilter === 'not-reported' && match.unit.mileage === undefined))
    .filter((match) => localDealDaysFilter === 'any'
      || (localDealDaysFilter === 'under-30' && match.unit.daysOnLot !== undefined && match.unit.daysOnLot < 30)
      || (localDealDaysFilter === '30-60' && match.unit.daysOnLot !== undefined && match.unit.daysOnLot >= 30 && match.unit.daysOnLot <= 60)
      || (localDealDaysFilter === 'over-60' && match.unit.daysOnLot !== undefined && match.unit.daysOnLot > 60)
      || (localDealDaysFilter === 'not-reported' && match.unit.daysOnLot === undefined))
    .filter((match) => localDealColor === 'all' || localDealColor === getExteriorColorFamily(match.unit.exteriorColor))
    .sort((a, b) => {
      if (localDealSort === 'distance') return (a.dealer.distance ?? radiusMiles) - (b.dealer.distance ?? radiusMiles);
      if (localDealSort === 'mileage') return (a.unit.mileage ?? Number.POSITIVE_INFINITY) - (b.unit.mileage ?? Number.POSITIVE_INFINITY);
      if (localDealSort === 'days') return (b.unit.daysOnLot ?? -1) - (a.unit.daysOnLot ?? -1);
      if (localDealSort === 'savings') {
        const aSavings = isUsed ? market.averagePrice - a.unit.price : getDisplayMsrp(a) - a.unit.price;
        const bSavings = isUsed ? market.averagePrice - b.unit.price : getDisplayMsrp(b) - b.unit.price;
        return bSavings - aSavings;
      }
      if (localDealSort === 'deal') {
        return compareMarketValueMatches(a, b, market.condition, market.dataSource);
      }
      return a.unit.price - b.unit.price;
    });
  const confidentValueCount = sortedLocalMatches.filter((match) => match.valueRankable).length;
  const filteredInventorySummary = useMemo<MarketSnapshotFilteredInventorySummary>(() => {
    const prices = sortedLocalMatches.map(({ unit }) => unit.price).sort((a, b) => a - b);
    const daysOnLot = sortedLocalMatches
      .map(({ unit }) => unit.daysOnLot)
      .filter((value): value is number => value !== undefined && Number.isFinite(value));
    const bestPrice = prices.length ? Math.min(...prices) : null;
    const highestPrice = prices.length ? Math.max(...prices) : null;
    const medianPrice = prices.length
      ? prices.length % 2 === 0
        ? Math.round((prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2)
        : prices[Math.floor(prices.length / 2)]
      : null;
    const averageFilteredPrice = prices.length
      ? prices.reduce((sum, price) => sum + price, 0) / prices.length
      : null;

    return {
      count: prices.length,
      dealerCount: new Set(sortedLocalMatches.map(({ dealer }) => dealer.name)).size,
      bestPrice,
      medianPrice,
      highestPrice,
      averageDaysOnLot: daysOnLot.length
        ? Math.round(daysOnLot.reduce((sum, days) => sum + days, 0) / daysOnLot.length)
        : null,
      potentialSavings: bestPrice !== null && averageFilteredPrice !== null
        ? Math.max(0, Math.round(averageFilteredPrice - bestPrice))
        : null,
      isFiltered: localDealTrim !== 'all'
        || localDealPriceFilter !== 'any'
        || localDealMaxPrice !== null
        || (isUsed && localDealQualityFilter !== 'all')
        || (isUsed && localDealMileageFilter !== 'all')
        || localDealDaysFilter !== 'any'
        || localDealColor !== 'all',
    };
  }, [isUsed, localDealColor, localDealDaysFilter, localDealMaxPrice, localDealMileageFilter, localDealPriceFilter, localDealQualityFilter, localDealTrim, sortedLocalMatches]);

  const activeLocalFilterChips: Array<{ key: string; label: string; remove: () => void }> = [];
  if (localDealTrim !== 'all') {
    activeLocalFilterChips.push({ key: 'trim', label: `Trim: ${localDealTrim}`, remove: () => changeLocalDealTrim('all') });
  }
  if (localDealColor !== 'all') {
    activeLocalFilterChips.push({
      key: 'color',
      label: `Exterior color: ${localDealColor}`,
      remove: () => changeLocalDealColor('all'),
    });
  }
  if (localDealPriceFilter !== 'any') {
    const priceLabels: Record<LocalDealPriceFilter, string> = {
      any: 'Any',
      'below-typical': 'Below typical asking price',
      'within-typical': 'Within typical range',
      'above-typical': 'Above typical asking price',
      'not-enough': 'Not enough comparables',
      'great-price': 'Below local range',
      'at-or-under-market': 'At or under market',
      'below-target': 'At or below typical range',
    };
    activeLocalFilterChips.push({ key: 'price', label: `Deal range: ${priceLabels[localDealPriceFilter]}`, remove: () => changeLocalDealPriceFilter('any') });
  }
  if (localDealMaxPrice !== null) {
    activeLocalFilterChips.push({ key: 'max-price', label: `Max price: ${formatPrice(localDealMaxPrice)}`, remove: () => updateLocalFilterPreservingScroll(() => {
      setLocalDealMaxPrice(null);
      if (syncFiltersWithUrl) {
        const nextParams = new URLSearchParams(searchParams);
        ['maxPrice', 'budgetMode', 'budgetAmount'].forEach((key) => nextParams.delete(key));
        setSearchParams(nextParams, { replace: true });
      }
    }) });
  }
  if (localDealDaysFilter !== 'any') {
    const daysLabels: Record<LocalDealDaysFilter, string> = {
      any: 'Any',
      'under-30': 'Under 30 days',
      '30-60': '30–60 days',
      'over-60': 'Over 60 days',
      'not-reported': 'Not reported',
    };
    activeLocalFilterChips.push({ key: 'days', label: `Days on lot: ${daysLabels[localDealDaysFilter]}`, remove: () => changeLocalDealDaysFilter('any') });
  }
  if (isUsed && localDealQualityFilter !== 'all') {
    const qualityLabel = [
      localDealQualityFilter.includes('one-owner') ? 'One owner' : null,
      localDealQualityFilter.includes('no-accidents') ? 'No reported accidents' : null,
    ].filter(Boolean).join(' · ');
    activeLocalFilterChips.push({ key: 'quality', label: `History: ${qualityLabel}`, remove: () => changeLocalDealQualityFilter('all') });
  }
  if (isUsed && localDealMileageFilter !== 'all') {
    const mileageLabels: Record<Exclude<LocalDealMileageFilter, 'all'>, string> = {
      'under-30000': 'Under 30,000 mi',
      '30000-60000': '30,000–59,999 mi',
      '60000-100000': '60,000–100,000 mi',
      'over-100000': 'Over 100,000 mi',
      'not-reported': 'Not reported',
    };
    activeLocalFilterChips.push({ key: 'mileage', label: `Mileage: ${mileageLabels[localDealMileageFilter]}`, remove: () => changeLocalDealMileageFilter('all') });
  }

  const nextDealerRadius = DEALER_RADIUS_OPTIONS.find((option) => option > radiusMiles);
  const renderMarketLocationForm = () => (
    <div className={`market-snapshot__market-form${experience === 'unified' ? ' market-snapshot__market-form--toolbar' : ''}`}>
      <div className="market-snapshot__field">
        <label htmlFor={`${idPrefix}-zip`}>Zip Code</label>
        <input
          ref={zipInputRef}
          id={`${idPrefix}-zip`}
          defaultValue={currentLocationZipCode}
          type="text"
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={5}
          pattern="[0-9]*"
          aria-invalid={zipError ? 'true' : undefined}
          aria-describedby={zipError ? zipErrorId : undefined}
          onChange={(event) => {
            const nextZipCode = event.target.value.replace(/\D/g, '').slice(0, 5);
            if (event.target.value !== nextZipCode) event.target.value = nextZipCode;
            if (zipLookupTimeoutRef.current !== null) {
              window.clearTimeout(zipLookupTimeoutRef.current);
            }
            if (nextZipCode.length === 5) {
              zipLookupTimeoutRef.current = window.setTimeout(() => {
                resolveZipCode(nextZipCode);
              }, 500);
            }
          }}
          onBlur={(event) => resolveZipCode(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              resolveZipCode(event.currentTarget.value);
            }
          }}
        />
      </div>

      {experience === 'unified' ? (
        <MarketFilterSelect
          label="Distance"
          className="market-snapshot__field market-filter-select--distance"
          value={String(radiusMiles)}
          options={DEALER_RADIUS_OPTIONS.map((radius) => ({ value: String(radius), label: `${radius} miles` }))}
          onChange={(value) => onRadiusChange(Number(value) as DealerRadius)}
        />
      ) : (
        <div className="market-snapshot__field">
          <label htmlFor={`${idPrefix}-radius`}>Distance</label>
          <select
            id={`${idPrefix}-radius`}
            value={radiusMiles}
            onChange={(event) => onRadiusChange(Number(event.target.value) as DealerRadius)}
          >
            {DEALER_RADIUS_OPTIONS.map((radius) => (
              <option key={radius} value={radius}>
                {radius} miles
              </option>
            ))}
          </select>
        </div>
      )}

      {zipError && (
        <p id={zipErrorId} className="market-snapshot__error" role="alert">
          {zipError}
        </p>
      )}
      {isResolvingZip && (
        <p className="market-snapshot__zip-status" role="status" aria-live="polite">
          Checking ZIP code… Current results stay visible until the new location is confirmed.
        </p>
      )}
    </div>
  );

  const isUnifiedLoadingState = experience === 'unified' && (isResolvingZip || liveInventoryStatus === 'loading');
  const isUnifiedErrorState = experience === 'unified' && liveInventoryStatus === 'error';

  const renderLocalFilterEmptyState = () => (
    <div
      className="market-snapshot__filter-empty-state"
      role="status"
      aria-live="polite"
      aria-busy={isUnifiedLoadingState}
    >
      <div className="market-snapshot__filter-empty-message">
        {isUnifiedLoadingState && <span className="market-snapshot__loading-indicator" aria-hidden="true" />}
        <p>
          {isUnifiedLoadingState
            ? `Searching live listings near ZIP ${pendingSearchZip || currentLocationZipCode} within ${radiusMiles} miles…`
            : isUnifiedErrorState
              ? `Live listings could not be loaded for ZIP ${currentLocationZipCode} within ${radiusMiles} miles. Change the ZIP code or radius to search again.`
              : market.inventoryCount > 0
                ? `No cars meet all of these filters. ${market.inventoryCount} listings are available before filters.`
                : `No listings were found within ${radiusMiles} miles of ${location.zipCode ? `ZIP ${location.zipCode}` : location.label}. Try a wider search radius or another ZIP code.`}
        </p>
      </div>
      {!isUnifiedLoadingState && !isUnifiedErrorState && market.inventoryCount > 0 && filteredInventorySummary.isFiltered && (
        <button type="button" onClick={clearLocalDealFilters}>Clear filters</button>
      )}
      {!isUnifiedLoadingState && !isUnifiedErrorState && market.inventoryCount === 0 && nextDealerRadius !== undefined && (
        <button type="button" onClick={() => onRadiusChange(nextDealerRadius)}>
          Search within {nextDealerRadius} miles
        </button>
      )}
      {((!isUnifiedLoadingState && !isUnifiedErrorState && market.inventoryCount === 0 && nextDealerRadius === undefined) || isUnifiedErrorState) && (
        <button
          type="button"
          onClick={() => {
            zipInputRef.current?.focus();
            zipInputRef.current?.select();
          }}
        >
          {isUnifiedErrorState ? 'Change search area' : 'Change ZIP code'}
        </button>
      )}
    </div>
  );

  useEffect(() => {
    onFilteredInventorySummaryChange?.({
      count: filteredInventorySummary.count,
      dealerCount: filteredInventorySummary.dealerCount,
      bestPrice: filteredInventorySummary.bestPrice,
      medianPrice: filteredInventorySummary.medianPrice,
      highestPrice: filteredInventorySummary.highestPrice,
      averageDaysOnLot: filteredInventorySummary.averageDaysOnLot,
      potentialSavings: filteredInventorySummary.potentialSavings,
      isFiltered: filteredInventorySummary.isFiltered,
    });
  }, [
    filteredInventorySummary.count,
    filteredInventorySummary.dealerCount,
    filteredInventorySummary.bestPrice,
    filteredInventorySummary.medianPrice,
    filteredInventorySummary.highestPrice,
    filteredInventorySummary.averageDaysOnLot,
    filteredInventorySummary.isFiltered,
    filteredInventorySummary.potentialSavings,
    onFilteredInventorySummaryChange,
  ]);

  const listLocalMatches = selectedListDealerId
    ? sortedLocalMatches.filter((match) => match.dealer.id === selectedListDealerId)
    : sortedLocalMatches;
  const visibleLocalMatches = listLocalMatches;
  const topDealMatches = [...sortedLocalMatches]
    .filter((match) => Boolean(match.unit.imageUrl || match.unit.imageUrls?.some(Boolean)))
    .sort((a, b) => compareMarketValueMatches(a, b, market.condition, market.dataSource))
    .slice(0, 5);
  const activeTopDeal = topDealMatches.length
    ? topDealMatches[Math.min(activeTopDealIndex, topDealMatches.length - 1)]
    : undefined;
  const chartMetricLabel = isUsed ? 'Mileage' : 'Reported MSRP gap';
  const chartMetricValues = sortedLocalMatches
    .map((match) => isUsed ? match.unit.mileage : (match.unit.msrp && match.unit.msrp > 0 ? match.unit.msrp - match.unit.price : undefined))
    .filter((value): value is number => value !== undefined);
  const chartPriceValues = sortedLocalMatches.map((match) => match.unit.price);
  const chartPriceMinimum = chartPriceValues.length ? Math.floor(Math.min(...chartPriceValues) / 1000) * 1000 : 0;
  const chartPriceMaximumValue = chartPriceValues.length ? Math.ceil(Math.max(...chartPriceValues) / 1000) * 1000 : 1000;
  const chartPriceMaximum = chartPriceMaximumValue <= chartPriceMinimum ? chartPriceMinimum + 1000 : chartPriceMaximumValue;
  const chartMetricMinimum = isUsed ? 0 : Math.min(0, ...(chartMetricValues.length ? chartMetricValues : [0]));
  const chartMetricMaximumValue = Math.max(0, ...(chartMetricValues.length ? chartMetricValues : [0]));
  const chartMetricMaximum = chartMetricMaximumValue <= chartMetricMinimum
    ? chartMetricMinimum + (isUsed ? 10000 : 1000)
    : chartMetricMaximumValue;
  const localChartPoints = sortedLocalMatches.flatMap((match) => {
    const metricValue = isUsed ? match.unit.mileage : (match.unit.msrp && match.unit.msrp > 0 ? match.unit.msrp - match.unit.price : undefined);
    if (metricValue === undefined) return [];
    const comparablePrice = comparableAskingPrices.get(getLocalDealKey(match));
    const pricePercent = getPercentWithinRange(match.unit.price, chartPriceMinimum, chartPriceMaximum);
    const metricPercent = getPercentWithinRange(metricValue, chartMetricMinimum, chartMetricMaximum);
    return [{
      match,
      metricValue,
      comparablePrice,
      left: 10 + pricePercent * 0.84,
      top: 8 + (100 - metricPercent) * 0.76,
      tone: comparablePrice?.status === 'ready'
        ? comparablePrice.priceLabel === 'Below typical asking price'
          ? 'great' as const
          : comparablePrice.priceLabel === 'Above typical asking price'
            ? 'above' as const
            : 'fair' as const
        : 'unrated' as const,
      key: getLocalDealKey(match),
    }];
  });
  const chartPointGroups = new Map<string, typeof localChartPoints>();
  localChartPoints.forEach((point) => {
    const column = Math.floor(point.left / 9);
    const row = Math.floor(point.top / 11);
    const key = `${column}-${row}`;
    const points = chartPointGroups.get(key) ?? [];
    points.push(point);
    chartPointGroups.set(key, points);
  });
  const localChartClusters = Array.from(chartPointGroups, ([key, points]) => {
    const toneCounts = points.reduce<Record<string, number>>((counts, point) => {
      counts[point.tone] = (counts[point.tone] ?? 0) + 1;
      return counts;
    }, {});
    const tone = Object.entries(toneCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'unrated';
    const prices = points.map((point) => point.match.unit.price).sort((a, b) => a - b);
    const metrics = points.map((point) => point.metricValue).sort((a, b) => a - b);
    const medianPrice = prices[Math.floor(prices.length / 2)];
    return {
      key,
      points,
      count: points.length,
      left: points.reduce((sum, point) => sum + point.left, 0) / points.length,
      top: points.reduce((sum, point) => sum + point.top, 0) / points.length,
      tone,
      size: Math.min(52, 18 + Math.sqrt(points.length) * 6),
      priceMinimum: prices[0],
      priceMaximum: prices[prices.length - 1],
      medianPrice,
      metricMinimum: metrics[0],
      metricMaximum: metrics[metrics.length - 1],
      dealerCount: new Set(points.map((point) => point.match.dealer.id)).size,
    };
  });
  const selectedChartCluster = localChartClusters.find(({ key }) => key === selectedChartClusterKey);
  const getClusterMetricRangeCopy = (cluster: typeof localChartClusters[number]) => {
    if (isUsed) {
      return `Mileage: ${formatMileageValue(cluster.metricMinimum)}–${formatMileageValue(cluster.metricMaximum)}`;
    }
    const minimum = cluster.metricMinimum;
    const maximum = cluster.metricMaximum;
    if (minimum >= 0) return `MSRP gap: ${formatPrice(minimum)}–${formatPrice(maximum)} below MSRP`;
    if (maximum <= 0) return `MSRP gap: ${formatPrice(Math.abs(maximum))}–${formatPrice(Math.abs(minimum))} above MSRP`;
    return `MSRP gap: ${formatPrice(Math.abs(minimum))} above to ${formatPrice(maximum)} below MSRP`;
  };
  const priceOrderedChartPoints = [...localChartPoints].sort((a, b) => (
    a.match.unit.price - b.match.unit.price || a.key.localeCompare(b.key)
  ));
  const chartTabStopKey = priceOrderedChartPoints.some(({ key }) => key === activeInventoryChartDealKey)
    ? activeInventoryChartDealKey
    : priceOrderedChartPoints[0]?.key;
  const handleInventoryChartDotKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, currentKey: string) => {
    const direction = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(direction)) return;

    const currentPoint = localChartPoints.find(({ key }) => key === currentKey);
    const plot = inventoryChartPlotRef.current;
    if (!currentPoint || !plot) return;

    if (direction === 'ArrowLeft' || direction === 'ArrowRight') {
      const currentIndex = priceOrderedChartPoints.findIndex(({ key }) => key === currentKey);
      const nextPoint = priceOrderedChartPoints[currentIndex + (direction === 'ArrowRight' ? 1 : -1)];
      const nextButton = nextPoint ? inventoryChartDotRefs.current.get(nextPoint.key) : undefined;
      if (!nextButton) return;
      event.preventDefault();
      nextButton.focus();
      return;
    }

    const plotRect = plot.getBoundingClientRect();
    const candidates = localChartPoints.flatMap((point) => {
      if (point.key === currentKey) return [];
      const deltaX = ((point.left - currentPoint.left) / 100) * plotRect.width;
      const deltaY = ((point.top - currentPoint.top) / 100) * plotRect.height;
      const primaryDistance = direction === 'ArrowRight' ? deltaX
        : direction === 'ArrowLeft' ? -deltaX
          : direction === 'ArrowDown' ? deltaY
            : -deltaY;
      if (primaryDistance <= 0) return [];
      const crossDistance = direction === 'ArrowLeft' || direction === 'ArrowRight'
        ? Math.abs(deltaY)
        : Math.abs(deltaX);
      return [{ point, score: primaryDistance + crossDistance * 1.75 }];
    }).sort((a, b) => a.score - b.score);

    const nextPoint = candidates[0]?.point;
    const nextButton = nextPoint ? inventoryChartDotRefs.current.get(nextPoint.key) : undefined;
    if (!nextButton) return;

    event.preventDefault();
    nextButton.focus();
  };
  const activeChartPoint = localChartPoints.find(({ key }) => key === activeInventoryChartDealKey);
  const activeGalleryMatch = localGalleryMatchOverride ?? activeChartPoint?.match ?? null;
  const chartGalleryListings = activeGalleryMatch
    ? sortedLocalMatches
      .filter((match) => (
        match.dealer.id === activeGalleryMatch.dealer.id
        && Boolean(match.unit.imageUrl || match.unit.imageUrls?.some(Boolean))
      ))
      .map((match) => ({ key: getLocalDealKey(match), match }))
      .sort((a, b) => a.match.unit.price - b.match.unit.price || a.key.localeCompare(b.key))
    : [];
  const activeChartGalleryListingIndex = chartGalleryListings.findIndex(({ key }) => key === activeInventoryChartDealKey);
  const activeChartImages = activeGalleryMatch
    ? Array.from(new Set([...(activeGalleryMatch.unit.imageUrls ?? []), activeGalleryMatch.unit.imageUrl].filter((image): image is string => Boolean(image))))
    : [];
  const activeChartImageSignature = activeChartImages.join('|');
  const activeChartImageUrl = activeChartImages[activeChartImageIndex];
  useEffect(() => {
    setActiveChartImageIndex(0);
    setHasActiveChartImageError(false);
    setFailedChartThumbnailIndexes([]);
  }, [activeChartPoint?.key, activeChartImageSignature]);

  useEffect(() => {
    if (!isChartGalleryOpen) return;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    activeChartThumbnailRef.current?.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  }, [activeChartImageIndex, isChartGalleryOpen]);

  const changeActiveChartImage = useCallback((offset: number) => {
    if (activeChartImages.length < 2) return;
    setHasActiveChartImageError(false);
    setActiveChartImageIndex((current) => (current + offset + activeChartImages.length) % activeChartImages.length);
  }, [activeChartImages.length]);
  const changeActiveChartListing = (offset: number) => {
    const nextListing = chartGalleryListings[activeChartGalleryListingIndex + offset];
    if (nextListing) {
      setLocalGalleryMatchOverride(nextListing.match);
      setActiveInventoryChartDealKey(nextListing.key);
    }
  };
  const closeChartGallery = useCallback(() => {
    setIsChartGalleryOpen(false);
    setLocalGalleryMatchOverride(null);
    window.requestAnimationFrame(() => chartGalleryReturnFocusRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!isChartGalleryOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    chartGalleryCloseRef.current?.focus();
    const handleGalleryKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeChartGallery();
      if (event.key === 'ArrowLeft' && activeChartImages.length > 1) {
        event.preventDefault();
        changeActiveChartImage(-1);
      }
      if (event.key === 'ArrowRight' && activeChartImages.length > 1) {
        event.preventDefault();
        changeActiveChartImage(1);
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
  }, [isChartGalleryOpen, activeChartImages.length, changeActiveChartImage, closeChartGallery]);
  const bestOpportunityPoint = [...localChartPoints]
    .filter(({ metricValue, comparablePrice }) => metricValue !== undefined && (!isUsed || comparablePrice?.status === 'ready'))
    .sort((a, b) => {
      const aOpportunity = isUsed ? -(a.comparablePrice?.gapFromMedian ?? 0) : (a.match.unit.msrp ?? a.match.unit.price) - a.match.unit.price;
      const bOpportunity = isUsed ? -(b.comparablePrice?.gapFromMedian ?? 0) : (b.match.unit.msrp ?? b.match.unit.price) - b.match.unit.price;
      return bOpportunity - aOpportunity;
    })[0];
  const bestOpportunityValue = bestOpportunityPoint
    ? isUsed
      ? -(bestOpportunityPoint.comparablePrice?.gapFromMedian ?? 0)
      : (bestOpportunityPoint.match.unit.msrp ?? bestOpportunityPoint.match.unit.price) - bestOpportunityPoint.match.unit.price
    : 0;
  const favorableListingCount = localChartPoints.filter(({ tone }) => tone === 'great').length;
  const typicalRangeListingCount = localChartPoints.filter(({ tone }) => tone === 'fair').length;
  const aboveRangeListingCount = localChartPoints.filter(({ tone }) => tone === 'above').length;
  const limitedComparisonCount = localChartPoints.filter(({ tone }) => tone === 'unrated').length;
  const listingsWithoutChartMetric = Math.max(0, sortedLocalMatches.length - localChartPoints.length);
  const comparisonCoverageCopy = limitedComparisonCount > 0
    ? `${limitedComparisonCount} listings have limited price comparisons and are excluded from the range counts.`
    : 'All plotted listings have enough price-comparison data for the range counts.';

  useEffect(() => {
    if (pinnedInventoryChartDealKey && (
      (activeModalView !== 'chart' && !(experience === 'unified' && (activeModalView === 'map' || activeModalView === 'listings'))) ||
      !localChartPoints.some(({ key }) => key === pinnedInventoryChartDealKey)
    )) {
      setPinnedInventoryChartDealKey(null);
      setActiveInventoryChartDealKey(null);
      setActiveLocalDealKey(null);
    }
  }, [activeModalView, experience, localChartPoints, pinnedInventoryChartDealKey]);
  const comparedLocalMatches = compareLocalMatches.filter((match) => market.matches.includes(match));
  const isLocalMatchCompared = (match: MarketInventoryMatch) => compareLocalMatches.includes(match);
  useEffect(() => {
    setCompareLocalMatches((current) => {
      const available = current.filter((match) => market.matches.includes(match));
      return available.length === current.length ? current : available;
    });
  }, [market.matches]);
  const toggleCompareLocalMatch = (match: MarketInventoryMatch) => {
    setCompareLocalMatches((current) => current.includes(match)
      ? current.filter((item) => item !== match)
      : current.length < 3 ? [...current, match] : current);
  };
  const getMatchForDealerInventoryItem = (dealerId: string, unit: VehicleInventoryItem) =>
    market.matches.find((match) => match.dealer.id === dealerId && match.unit === unit);
  const mapMatchesByDealer = new Map<string, MarketInventoryMatch[]>();
  sortedLocalMatches.forEach((match) => {
    const matches = mapMatchesByDealer.get(match.dealer.id) ?? [];
    matches.push(match);
    mapMatchesByDealer.set(match.dealer.id, matches);
  });
  const filteredMapDealers = Array.from(mapMatchesByDealer.values()).map((matches) => {
    const dealer = matches[0].dealer;
    const inventory = matches.map(({ unit }) => unit);
    const prices = inventory.map(({ price }) => price);
    return {
      ...dealer,
      inventory,
      inventoryCount: inventory.length,
      lowestPrice: Math.min(...prices),
      highestPrice: Math.max(...prices),
    };
  });
  const isUnifiedSearchPending = experience === 'unified' && liveInventoryStatus === 'loading';
  const isUnifiedSearchError = experience === 'unified' && !isUnifiedSearchPending && liveInventoryStatus === 'error';
  const visibleMapDealers = isUnifiedSearchPending || isUnifiedSearchError ? [] : filteredMapDealers;
  const selectedMapDealer = visibleMapDealers.find((dealer) => dealer.id === selectedMapDealerId) ?? null;

  const renderInventoryChartDot = (
    point: typeof localChartPoints[number],
    expansionOrigin?: { left: number; top: number; delay: number },
  ) => {
    const { match, metricValue, comparablePrice, left, top, tone, key } = point;
    const listingIdentifiers = [
      match.unit.exteriorColor?.trim(),
      match.unit.stockNumber?.trim()
        ? `Stock ${match.unit.stockNumber.trim()}`
        : match.unit.daysOnLot !== undefined ? `${match.unit.daysOnLot} days on lot` : undefined,
    ].filter(Boolean).join(', ');

    return (
      <button
        key={`${key}-chart-dot`}
        ref={(element) => {
          if (element) inventoryChartDotRefs.current.set(key, element);
          else inventoryChartDotRefs.current.delete(key);
        }}
        type="button"
        className={`market-snapshot__inventory-chart-dot market-snapshot__inventory-chart-dot--${tone}${activeInventoryChartDealKey === key ? ' market-snapshot__inventory-chart-dot--active' : ''}${expansionOrigin ? ' market-snapshot__inventory-chart-dot--cluster-expanding' : ''}`}
        style={{
          left: `${left}%`,
          top: `${top}%`,
          ...(expansionOrigin ? {
            '--cluster-origin-left': `${expansionOrigin.left}%`,
            '--cluster-origin-top': `${expansionOrigin.top}%`,
            '--chart-point-left': `${left}%`,
            '--chart-point-top': `${top}%`,
            '--cluster-expand-delay': `${expansionOrigin.delay}ms`,
          } : {}),
        } as CSSProperties}
        aria-label={`Pin listing: ${getVehicleMatchTitle(match)}, asking price ${formatPrice(match.unit.price)}, ${match.dealer.name}${listingIdentifiers ? `, ${listingIdentifiers}` : ''}, ${isUsed ? `vehicle mileage ${formatMileageValue(metricValue)}` : `reported MSRP gap ${formatPrice(metricValue)}`}, ${comparablePrice?.status === 'ready' ? `${comparablePrice.priceLabel}, based on ${comparablePrice.count} local comparable listings` : 'not enough comparable listings'}`}
        aria-describedby={activeInventoryChartDealKey === key ? `${idPrefix}-chart-card` : undefined}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
        aria-pressed={pinnedInventoryChartDealKey === key}
        tabIndex={chartTabStopKey === key ? 0 : -1}
        onKeyDown={(event) => handleInventoryChartDotKeyDown(event, key)}
        onClick={() => pinInventoryChartDeal(key)}
        onMouseEnter={() => showInventoryChartDeal(key)}
        onPointerMove={(event) => {
          if (event.pointerType === 'mouse' && chartClusterAwaitingPointerMoveRef.current) {
            chartClusterAwaitingPointerMoveRef.current = false;
            showInventoryChartDeal(key);
          }
        }}
        onMouseLeave={clearInventoryChartDeal}
        onFocus={() => showInventoryChartDeal(key, true)}
        onBlur={(event) => {
          const detailsCard = document.getElementById(`${idPrefix}-chart-card`);
          if (event.relatedTarget && detailsCard?.contains(event.relatedTarget as Node)) return;
          clearInventoryChartDeal();
        }}
      >
        <span className="market-snapshot__inventory-chart-dot-center" />
      </button>
    );
  };

  useEffect(() => {
    if (!selectedMapDealerId) return;
    const sidebar = document
      .getElementById(`${idPrefix}-local-matches`)
      ?.querySelector<HTMLElement>('.google-map-view__sidebar-content');
    if (sidebar) sidebar.scrollTop = 0;
  }, [idPrefix, selectedMapDealerId]);

  const photoGalleryPortal = (
    isChartGalleryOpen && activeGalleryMatch && activeChartImages.length > 0 && createPortal(
                    <div
                      className="dealer-photo-gallery"
                      role="dialog"
                      aria-modal="true"
                      aria-label={`${getVehicleMatchTitle(activeGalleryMatch)} photo gallery`}
                      onMouseDown={(event) => {
                        if (event.target === event.currentTarget) closeChartGallery();
                      }}
                    >
                      <button ref={chartGalleryCloseRef} type="button" className="dealer-photo-gallery__close" onClick={closeChartGallery} aria-label="Close photo gallery">
                        <X size={22} aria-hidden="true" />
                      </button>
                      <div className="dealer-photo-gallery__vehicle-bar">
                        <div className="dealer-photo-gallery__vehicle-info">
                          <strong>{getVehicleMatchTitle(activeGalleryMatch)}</strong>
                          <div className="dealer-photo-gallery__dealer-row">
                            <span>{activeGalleryMatch.dealer.name}</span>
                            {chartGalleryListings.length > 1 && (
                              <div className="dealer-photo-gallery__listing-switcher" aria-label="Browse vehicle listings">
                                <button
                                  type="button"
                                  onClick={() => changeActiveChartListing(-1)}
                                  disabled={activeChartGalleryListingIndex <= 0}
                                  aria-label="Previous vehicle at this dealer"
                                >
                                  <ChevronLeft size={16} aria-hidden="true" />
                                </button>
                                <span aria-live="polite">Vehicle {activeChartGalleryListingIndex + 1} of {chartGalleryListings.length}</span>
                                <button
                                  type="button"
                                  onClick={() => changeActiveChartListing(1)}
                                  disabled={activeChartGalleryListingIndex < 0 || activeChartGalleryListingIndex >= chartGalleryListings.length - 1}
                                  aria-label="Next vehicle at this dealer"
                                >
                                  <ChevronRight size={16} aria-hidden="true" />
                                </button>
                              </div>
                            )}
                          </div>
                          <div className="dealer-photo-gallery__vehicle-meta">
                            <span>{formatPrice(activeGalleryMatch.unit.price)}</span>
                            <span>{activeGalleryMatch.unit.isNew ? 'New vehicle' : formatMileageValue(activeGalleryMatch.unit.mileage)}</span>
                            {activeGalleryMatch.unit.daysOnLot !== undefined && <span>{activeGalleryMatch.unit.daysOnLot} days on lot</span>}
                            <span aria-live="polite">{activeChartImageIndex + 1} of {activeChartImages.length} photos</span>
                          </div>
                          <a className="dealer-photo-gallery__listing-link" href={getListingUrl(activeGalleryMatch)} target="_blank" rel="noopener noreferrer">
                            Open this listing
                          </a>
                        </div>
                      </div>
                      <div className="dealer-photo-gallery__stage">
                        {activeChartImages.length > 1 && (
                          <button type="button" className="dealer-photo-gallery__nav dealer-photo-gallery__nav--prev" onClick={() => changeActiveChartImage(-1)} aria-label="Previous photo">
                            <ChevronLeft size={28} aria-hidden="true" />
                          </button>
                        )}
                        {hasActiveChartImageError ? (
                          <p className="dealer-photo-gallery__missing" role="status">Photo unavailable</p>
                        ) : (
                          <img
                            className="dealer-photo-gallery__image"
                            src={activeChartImageUrl}
                            alt={`${getVehicleMatchTitle(activeGalleryMatch)} photo ${activeChartImageIndex + 1}`}
                            onError={() => setHasActiveChartImageError(true)}
                          />
                        )}
                        {activeChartImages.length > 1 && (
                          <button type="button" className="dealer-photo-gallery__nav dealer-photo-gallery__nav--next" onClick={() => changeActiveChartImage(1)} aria-label="Next photo">
                            <ChevronRight size={28} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      {activeChartImages.length > 1 && (
                        <div className="dealer-photo-gallery__thumbnails" aria-label="Choose a photo">
                          {activeChartImages.map((imageUrl, index) => (
                            <button
                              key={`${imageUrl}-${index}`}
                              ref={index === activeChartImageIndex ? activeChartThumbnailRef : undefined}
                              type="button"
                              className={`dealer-photo-gallery__thumbnail${index === activeChartImageIndex ? ' dealer-photo-gallery__thumbnail--active' : ''}`}
                              onClick={() => {
                                setHasActiveChartImageError(false);
                                setActiveChartImageIndex(index);
                              }}
                              aria-label={`Show photo ${index + 1}`}
                              aria-current={index === activeChartImageIndex ? 'true' : undefined}
                            >
                              {failedChartThumbnailIndexes.includes(index) ? (
                                <span className="dealer-photo-gallery__thumbnail-missing">Photo unavailable</span>
                              ) : (
                                <img
                                  src={imageUrl}
                                  alt=""
                                  onError={() => setFailedChartThumbnailIndexes((current) => (
                                    current.includes(index) ? current : [...current, index]
                                  ))}
                                />
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>,
                    document.body,
                  )
  );

  const inventoryChart = (
                <section id={`${idPrefix}-inventory-chart`} className="market-snapshot__inventory-chart" aria-labelledby={`${idPrefix}-inventory-chart-title`}>
                  <div className="market-snapshot__inventory-chart-heading">
                    <div>
                      <h3 id={`${idPrefix}-inventory-chart-title`}>{isUsed ? 'Used prices and mileage' : 'New prices vs. reported MSRP'}</h3>
                      {sortedLocalMatches.length > 0 && (
                        <p>{isUsed
                          ? `Each dot is a local listing. Compare asking price with mileage; ${comparisonCoverageCopy} Select a dot for its details.`
                          : `Each dot compares asking price with reported MSRP. ${comparisonCoverageCopy} Dots near $0 are listed close to MSRP; incentives are separate.`}</p>
                      )}
                    </div>
                  </div>
                  <div className="market-snapshot__inventory-chart-insights" aria-label="Local deal insights">
                    <div><span>Below-range asks</span><strong><i className="market-snapshot__inventory-chart-insight-dot market-snapshot__inventory-chart-insight-dot--great" aria-hidden="true" />{favorableListingCount}</strong></div>
                    <div><span>Within typical range</span><strong><i className="market-snapshot__inventory-chart-insight-dot market-snapshot__inventory-chart-insight-dot--fair" aria-hidden="true" />{typicalRangeListingCount}</strong></div>
                    <div><span>Above typical asks</span><strong><i className="market-snapshot__inventory-chart-insight-dot market-snapshot__inventory-chart-insight-dot--above" aria-hidden="true" />{aboveRangeListingCount}</strong></div>
                    <div>
                      <span>{isUsed ? 'Lowest ask vs. typical local ask' : 'Largest reported MSRP gap'}</span>
                      <strong>
                        {isUsed
                          ? bestOpportunityPoint
                            ? bestOpportunityValue > 0
                              ? `${formatPrice(bestOpportunityValue)} below median ask`
                              : bestOpportunityValue < 0
                                ? `${formatPrice(Math.abs(bestOpportunityValue))} above median ask`
                                : 'At median asking price'
                            : 'Not enough comparable listings'
                          : sortedLocalMatches.length === 0
                            ? 'No matching listings'
                            : bestOpportunityValue > 0
                              ? `${formatPrice(bestOpportunityValue)} below reported MSRP`
                              : 'No discount reported'}
                      </strong>
                      {bestOpportunityPoint && <small>{bestOpportunityPoint.match.dealer.name}</small>}
                    </div>
                  </div>
                  {localChartPoints.length > 0 ? (
                    <div
                      ref={inventoryChartPlotRef}
                      className={`market-snapshot__inventory-chart-plot${localChartPoints.length <= 18 ? ' market-snapshot__inventory-chart-plot--sparse' : ''}`}
                      role="group"
                      aria-label={`Vehicle price compared with ${chartMetricLabel.toLowerCase()}`}
                      aria-describedby={`${idPrefix}-chart-keyboard-help`}
                      onPointerMove={(event) => {
                        if (event.pointerType === 'mouse') chartClusterAwaitingPointerMoveRef.current = false;
                      }}
                    >
                      <span id={`${idPrefix}-chart-keyboard-help`} className="sr-only">{chartDisplayMode === 'clusters'
                        ? 'Select a cluster bubble to see the grouped listing price and comparison ranges. Larger bubbles represent more listings.'
                        : 'Focus a listing dot, then use the left and right arrow keys to move through listings from lower to higher asking price. Use the up and down arrow keys to move to the nearest listing in that direction. Listing details update as you move.'}</span>
                      <div className="market-snapshot__inventory-chart-display market-snapshot__inventory-chart-display--plot ui-segmented-control" role="group" aria-label="Chart display">
                        <button
                          type="button"
                          aria-pressed={chartDisplayMode === 'listings'}
                          onClick={() => {
                            chartClusterAwaitingPointerMoveRef.current = false;
                            setChartDisplayMode('listings');
                            setSelectedChartClusterKey(null);
                          }}
                        >Vehicles</button>
                        <button
                          type="button"
                          aria-pressed={chartDisplayMode === 'clusters'}
                          onClick={() => {
                            chartClusterAwaitingPointerMoveRef.current = false;
                            setChartDisplayMode('clusters');
                            setActiveInventoryChartDealKey(null);
                            setPinnedInventoryChartDealKey(null);
                            setSelectedChartClusterKey(null);
                          }}
                        >Clusters</button>
                      </div>
                      <span className="market-snapshot__inventory-chart-y-title">{chartMetricLabel}</span>
                      <div className="market-snapshot__inventory-chart-y-ticks" aria-hidden="true">
                        {[1, 0.5, 0].map((fraction) => {
                          const value = chartMetricMinimum + (chartMetricMaximum - chartMetricMinimum) * fraction;
                          const tickTone = isUsed
                            ? fraction === 0 ? ' market-snapshot__inventory-chart-y-tick--good' : ''
                            : value > 0 ? ' market-snapshot__inventory-chart-y-tick--good' : value < 0 ? ' market-snapshot__inventory-chart-y-tick--poor' : '';
                          const directionLabel = isUsed
                            ? fraction === 0 ? 'Fewer miles' : ''
                            : value > 0 ? 'Below MSRP' : '';
                          return (
                            <span key={fraction} className={`market-snapshot__inventory-chart-y-tick${tickTone}`}>
                              <strong>{isUsed ? formatMileageValue(Math.round(value)) : formatPrice(value)}</strong>
                              {directionLabel && <small>{directionLabel}</small>}
                            </span>
                          );
                        })}
                      </div>
                      <div className="market-snapshot__inventory-chart-grid" aria-hidden="true">
                        {[0, 1, 2].map((line) => <span key={line} />)}
                      </div>
                      {chartDisplayMode === 'clusters' ? localChartClusters.map((cluster) => {
                        const isExpanded = selectedChartClusterKey === cluster.key;
                        return (
                          <Fragment key={`cluster-${cluster.key}`}>
                            {!isExpanded && (
                              <button
                                type="button"
                                className={`market-snapshot__inventory-chart-cluster market-snapshot__inventory-chart-cluster--${cluster.tone}`}
                                style={{ left: `${cluster.left}%`, top: `${cluster.top}%`, '--cluster-size': `${cluster.size}px` } as CSSProperties}
                                aria-label={`Expand ${cluster.count} ${cluster.count === 1 ? 'listing' : 'listings'} into chart dots. Asking prices ${formatPrice(cluster.priceMinimum)} to ${formatPrice(cluster.priceMaximum)}; ${cluster.dealerCount} ${cluster.dealerCount === 1 ? 'dealer' : 'dealers'}.`}
                                aria-pressed={false}
                                aria-expanded={false}
                                title={`${cluster.count} ${cluster.count === 1 ? 'listing' : 'listings'} · ${formatPrice(cluster.priceMinimum)}–${formatPrice(cluster.priceMaximum)}`}
                                onClick={() => {
                                  chartClusterAwaitingPointerMoveRef.current = true;
                                  setSelectedChartClusterKey(cluster.key);
                                  setActiveInventoryChartDealKey(null);
                                  setPinnedInventoryChartDealKey(null);
                                  setActiveLocalDealKey(null);
                                }}
                              >
                                <span className="market-snapshot__inventory-chart-cluster-count">{cluster.count}</span>
                              </button>
                            )}
                            {isExpanded && (
                              <span
                                className={`market-snapshot__inventory-chart-cluster market-snapshot__inventory-chart-cluster--${cluster.tone} market-snapshot__inventory-chart-cluster--expanding`}
                                style={{ left: `${cluster.left}%`, top: `${cluster.top}%`, '--cluster-size': `${cluster.size}px` } as CSSProperties}
                                aria-hidden="true"
                              >
                                <span className="market-snapshot__inventory-chart-cluster-count">{cluster.count}</span>
                              </span>
                            )}
                            {isExpanded && (
                              <span
                                className="market-snapshot__inventory-chart-cluster-confetti"
                                style={{ left: `${cluster.left}%`, top: `${cluster.top}%` }}
                                aria-hidden="true"
                              >
                                {Array.from({ length: 10 }, (_, index) => <i key={index} />)}
                              </span>
                            )}
                            {isExpanded && cluster.points.map((point, index) => renderInventoryChartDot(point, {
                              left: cluster.left,
                              top: cluster.top,
                              delay: index * 8,
                            }))}
                          </Fragment>
                        );
                      }) : localChartPoints.map((point) => renderInventoryChartDot(point))}
                      {selectedChartCluster && chartDisplayMode === 'clusters' && !activeChartPoint && (
                        <article className="market-snapshot__inventory-chart-cluster-card" aria-live="polite">
                          <button
                            type="button"
                            aria-label="Collapse expanded cluster"
                            onClick={() => {
                              chartClusterAwaitingPointerMoveRef.current = false;
                              setSelectedChartClusterKey(null);
                            }}
                          >×</button>
                          <strong>{selectedChartCluster.count} nearby {selectedChartCluster.count === 1 ? 'listing' : 'listings'}</strong>
                          <span>Asking prices: {formatPrice(selectedChartCluster.priceMinimum)}–{formatPrice(selectedChartCluster.priceMaximum)}</span>
                          <span>{getClusterMetricRangeCopy(selectedChartCluster)}</span>
                          <span>{selectedChartCluster.dealerCount} {selectedChartCluster.dealerCount === 1 ? 'dealer' : 'dealers'} · Mostly {selectedChartCluster.tone === 'great' ? 'below typical' : selectedChartCluster.tone === 'above' ? 'above typical' : selectedChartCluster.tone === 'fair' ? 'within typical range' : 'limited comparisons'}</span>
                          <small>Select an expanded dot to inspect a vehicle. Close this card to collapse the dots.</small>
                        </article>
                      )}
                      {selectedChartCluster && activeChartPoint && chartDisplayMode === 'clusters' && (
                        <button
                          type="button"
                          className="market-snapshot__inventory-chart-collapse-cluster"
                          onClick={() => {
                            chartClusterAwaitingPointerMoveRef.current = false;
                            setSelectedChartClusterKey(null);
                            setActiveInventoryChartDealKey(null);
                            setPinnedInventoryChartDealKey(null);
                          }}
                        >Collapse {selectedChartCluster.count} dots</button>
                      )}
                      {(chartDisplayMode === 'listings' || selectedChartClusterKey !== null) && activeChartPoint && (
                        <article
                          id={`${idPrefix}-chart-card`}
                          className={`market-snapshot__inventory-chart-card dealer-info-window__content market-snapshot__inventory-chart-card--${activeChartPoint.left > 50 ? 'left' : 'right'}`}
                          style={{ '--chart-point-left': `${activeChartPoint.left}%`, '--chart-point-top': `${activeChartPoint.top}%` } as CSSProperties}
                          onMouseEnter={() => showInventoryChartDeal(activeChartPoint.key)}
                          onMouseLeave={clearInventoryChartDeal}
                          onBlurCapture={(event) => {
                            const plot = event.currentTarget.closest('.market-snapshot__inventory-chart-plot');
                            if (!event.relatedTarget || !plot?.contains(event.relatedTarget as Node)) clearInventoryChartDeal();
                          }}
                        >
                          {pinnedInventoryChartDealKey === activeChartPoint.key && (
                            <button
                              className="market-snapshot__inventory-chart-card-close"
                              type="button"
                              aria-label="Close listing details"
                              onClick={dismissInventoryChartDeal}
                            >×</button>
                          )}
                          {activeChartImageUrl && !hasActiveChartImageError ? (
                            <div className="dealer-info-window__slideshow">
                              <img
                                src={activeChartImageUrl}
                                alt={`${getVehicleMatchTitle(activeChartPoint.match)} listing photo ${activeChartImageIndex + 1}`}
                                className="dealer-info-window__slide-image"
                                onError={() => setHasActiveChartImageError(true)}
                              />
                              <button
                                type="button"
                                className="dealer-info-window__gallery-open"
                                aria-label={`Open photo gallery for ${getVehicleMatchTitle(activeChartPoint.match)}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  chartGalleryReturnFocusRef.current = event.currentTarget;
                                  setLocalGalleryMatchOverride(null);
                                  pinInventoryChartDeal(activeChartPoint.key);
                                  setIsChartGalleryOpen(true);
                                }}
                              >
                                <Images size={14} aria-hidden="true" />
                                <span>View photos</span>
                              </button>
                              {activeChartImages.length > 1 && (
                                <>
                                  <button
                                    type="button"
                                    className="dealer-info-window__nav dealer-info-window__nav--prev"
                                    aria-label="Previous listing photo"
                                    onClick={() => changeActiveChartImage(-1)}
                                  ><ChevronLeft size={16} /></button>
                                  <button
                                    type="button"
                                    className="dealer-info-window__nav dealer-info-window__nav--next"
                                    aria-label="Next listing photo"
                                    onClick={() => changeActiveChartImage(1)}
                                  ><ChevronRight size={16} /></button>
                                  <div className="dealer-info-window__dots" aria-label="Listing photos">
                                    {activeChartImages.map((imageUrl, index) => (
                                      <button
                                        key={`${imageUrl}-${index}`}
                                        type="button"
                                        className={`dealer-info-window__dot${index === activeChartImageIndex ? ' dealer-info-window__dot--active' : ''}`}
                                        aria-label={`Show listing photo ${index + 1}`}
                                        aria-pressed={index === activeChartImageIndex}
                                        onClick={() => {
                                          setHasActiveChartImageError(false);
                                          setActiveChartImageIndex(index);
                                        }}
                                      />
                                    ))}
                                  </div>
                                </>
                              )}
                            </div>
                          ) : (
                            <div className="dealer-info-window__image-missing" role="img" aria-label="Listing photo unavailable">
                              Listing photo unavailable
                            </div>
                          )}
                          <div className="dealer-info-window__body">
                            {activeChartPoint.tone === 'great' && (
                              <span className="dealer-info-window__badge"><Award size={10} />{isUsed ? 'Highlighted listing' : 'Lowest current ask'}</span>
                            )}
                            <h3 className="market-snapshot__inventory-chart-vehicle">{getVehicleMatchTitle(activeChartPoint.match)}</h3>
                            <div className="dealer-info-window__vehicle-mileage">
                              {activeChartPoint.match.unit.isNew
                                ? 'New vehicle'
                                : activeChartPoint.match.unit.mileage !== undefined
                                  ? `Vehicle mileage: ${activeChartPoint.match.unit.mileage.toLocaleString()} mi`
                                  : 'Vehicle mileage: not reported'}
                            </div>
                            {(activeChartPoint.match.unit.exteriorColor?.trim() || activeChartPoint.match.unit.stockNumber?.trim()) && (
                              <div className="market-snapshot__inventory-chart-identifiers">
                                {[
                                  activeChartPoint.match.unit.exteriorColor?.trim(),
                                  activeChartPoint.match.unit.stockNumber?.trim()
                                    ? `Stock ${activeChartPoint.match.unit.stockNumber.trim()}`
                                    : undefined,
                                ].filter(Boolean).join(' · ')}
                              </div>
                            )}
                            <div className="dealer-info-window__price-row">
                              <span className="dealer-info-window__price">{formatPrice(activeChartPoint.match.unit.price)}</span>
                              {activeChartPoint.match.unit.daysOnLot !== undefined && (
                                <span className="dealer-info-window__days-on-lot">{activeChartPoint.match.unit.daysOnLot} {activeChartPoint.match.unit.daysOnLot === 1 ? 'day' : 'days'} on lot</span>
                              )}
                            </div>
                            {market.dataSource !== 'live' || liveInventoryStatus !== 'ready' ? (
                              <div className="market-snapshot__chart-comparable-context">
                                <span className="market-snapshot__chart-price-position" data-tone="unrated">
                                  {liveInventoryStatus === 'loading'
                                    ? 'Checking current local comparables…'
                                    : liveInventoryStatus === 'error'
                                      ? 'Current local comparables are unavailable because the listing feed could not be loaded.'
                                      : 'Live comparable prices are not available for this sample inventory.'}
                                </span>
                              </div>
                            ) : activeChartPoint.comparablePrice?.status === 'ready' ? (
                              <div className="market-snapshot__chart-comparable-context">
                                <span
                                  className="market-snapshot__chart-price-position"
                                  data-tone={activeChartPoint.comparablePrice.priceLabel === 'Below typical asking price'
                                    ? 'great'
                                    : activeChartPoint.comparablePrice.priceLabel === 'Above typical asking price'
                                      ? 'above'
                                      : 'fair'}
                                >
                                  {activeChartPoint.comparablePrice.priceLabel}
                                </span>
                              </div>
                            ) : (
                              <div className="market-snapshot__chart-comparable-context">
                                <span className="market-snapshot__chart-price-position" data-tone="unrated">
                                  {activeChartPoint.comparablePrice?.status === 'missing-mileage'
                                    ? 'Mileage is not reported; no comparable price baseline is shown.'
                                    : activeChartPoint.comparablePrice?.status === 'missing-trim'
                                      ? 'Trim is not reported; no comparable price baseline is shown.'
                                      : `Not enough comparable listings (${activeChartPoint.comparablePrice?.count ?? 0} of ${activeChartPoint.comparablePrice?.minimumSampleSize ?? 5}).`}
                                </span>
                              </div>
                            )}
                            <div className="dealer-info-window__actions">
                              <a href={getListingUrl(activeChartPoint.match)} target="_blank" rel="noopener noreferrer" className="dealer-info-window__action dealer-info-window__action--primary">View listing</a>
                            </div>
                          </div>
                        </article>
                      )}
                      <div className="market-snapshot__inventory-chart-x-ticks" aria-hidden="true">
                        {[0, 0.5, 1].map((fraction) => <span key={fraction}>{formatPrice(chartPriceMinimum + (chartPriceMaximum - chartPriceMinimum) * fraction)}</span>)}
                      </div>
                      <span className="market-snapshot__inventory-chart-x-title">Asking price</span>
                    </div>
                  ) : (
                    <div className="market-snapshot__inventory-chart-empty">
                      {sortedLocalMatches.length > 0
                        ? `No listings are plotted because ${isUsed ? 'vehicle mileage' : 'reported MSRP'} is missing.`
                        : renderLocalFilterEmptyState()}
                    </div>
                  )}
                  <div className="market-snapshot__inventory-chart-legend market-snapshot__inventory-chart-legend--above-note" aria-label="Deal price legend">
                    <span title="Below typical asking price" className="market-snapshot__inventory-chart-legend-item market-snapshot__inventory-chart-legend-item--great">Below typical</span>
                    <span title="Within typical asking price range" className="market-snapshot__inventory-chart-legend-item market-snapshot__inventory-chart-legend-item--fair">Typical range</span>
                    <span title="Above typical asking price" className="market-snapshot__inventory-chart-legend-item market-snapshot__inventory-chart-legend-item--above">Above typical</span>
                    <span title="Not enough comparable listings" className="market-snapshot__inventory-chart-legend-item market-snapshot__inventory-chart-legend-item--unrated">Limited comps</span>
                  </div>
                  <p className="market-snapshot__inventory-chart-note">
                    {isUsed
                      ? `Lower asking prices appear to the left; lower vehicle mileage appears near the bottom and is generally preferable. ${listingsWithoutChartMetric > 0 ? `${listingsWithoutChartMetric} listings are omitted because mileage was not reported. ` : ''}Price comparisons use local comparable asking prices, not sale prices.`
                      : `Lower asking prices appear to the left; positive MSRP gaps mean the asking price is below MSRP, and larger gaps are a stronger discount. Dots at $0 are listed at reported MSRP. ${listingsWithoutChartMetric > 0 ? `${listingsWithoutChartMetric} listings are omitted because MSRP was not reported. ` : ''}Available incentives can change the final price and are not included in this comparison.`}
                  </p>
                </section>
  );

  const renderLocalViewToggle = () => (
    <nav className="market-snapshot__modal-views market-snapshot__modal-views--unified market-snapshot__modal-views--toolbar ui-segmented-control" aria-label="Local inventory view">
      <button
        type="button"
        aria-pressed={activeModalView === 'top-deals'}
        className={activeModalView === 'top-deals' ? 'market-snapshot__modal-view--active' : undefined}
        onClick={() => { setActiveLocalInventoryView('top-deals'); setActiveTopDealIndex(0); }}
      >
        <Award size={14} aria-hidden="true" />
        <span>Top deals</span>
      </button>
      <button
        type="button"
        aria-pressed={activeModalView === 'listings'}
        className={activeModalView === 'listings' ? 'market-snapshot__modal-view--active' : undefined}
        onClick={() => setActiveLocalInventoryView('listings')}
      >
        <ListBullets size={14} aria-hidden="true" />
        <span>List</span>
      </button>
      <button
        type="button"
        aria-pressed={activeModalView === 'map'}
        className={activeModalView === 'map' ? 'market-snapshot__modal-view--active' : undefined}
        onClick={() => setActiveLocalInventoryView('map')}
      >
        <MapTrifold size={14} aria-hidden="true" />
        <span>Map</span>
      </button>
    </nav>
  );

  const renderTopDeals = () => {
    if (isUnifiedSearchPending || isUnifiedSearchError) return renderLocalFilterEmptyState();
    if (!activeTopDeal) {
      return (
        <section className="market-snapshot__top-deals" aria-labelledby={`${idPrefix}-top-deals-title`}>
          <div className="market-snapshot__top-deals-heading">
            <div>
              <p className="market-snapshot__section-kicker">Best local deals</p>
              <h3 id={`${idPrefix}-top-deals-title`}>No listing photos available</h3>
              <p>All matching vehicles remain available in the full listing view.</p>
            </div>
            <button type="button" className="market-snapshot__top-deal-action" onClick={() => setActiveLocalInventoryView('listings')}>View listings</button>
          </div>
        </section>
      );
    }

    const match = activeTopDeal;
    const comparable = comparableAskingPrices.get(getLocalDealKey(match));
    const isComparable = comparable?.status === 'ready';
    const savings = isUsed ? market.averagePrice - match.unit.price : getDisplayMsrp(match) - match.unit.price;
    const hasReportedMsrp = !isUsed && match.unit.msrp !== undefined && match.unit.msrp > 0;
    const evidence = isComparable
      ? comparable.gapFromMedian === undefined || comparable.gapFromMedian === 0
        ? 'Near the local median asking price'
        : comparable.gapFromMedian < 0
          ? `${formatPrice(Math.abs(comparable.gapFromMedian))} below the local median`
          : `${formatPrice(comparable.gapFromMedian)} above the local median`
      : match.valueRankable
        ? 'Ranked using reported price and vehicle details'
        : 'Limited comparable data; confirm details with the dealer';
    const rankLabel = `${Math.min(activeTopDealIndex + 1, topDealMatches.length)} of ${topDealMatches.length}`;
    const listingUrl = getListingUrl(match);
    const title = getVehicleMatchTitle(match);
    const imageUrl = match.unit.imageUrls?.[0] ?? match.unit.imageUrl ?? '';

    const additionalHighlights = [
      hasReportedMsrp && savings > 0 ? { value: formatPrice(savings), label: 'below reported MSRP' } : null,
      isUsed && match.unit.mileage !== undefined ? { value: match.unit.mileage.toLocaleString(), label: 'miles' } : null,
      match.unit.daysOnLot !== undefined ? { value: `${match.unit.daysOnLot} days`, label: 'on lot' } : null,
    ].filter((highlight): highlight is { value: string; label: string } => Boolean(highlight));

    return (
      <section className="market-snapshot__top-deals" aria-labelledby={`${idPrefix}-top-deals-title`}>
        <div className="market-snapshot__top-deals-heading">
          <h3 id={`${idPrefix}-top-deals-title`}>Top Local Deals</h3>
        </div>
        <article className="market-snapshot__top-deal-card" aria-label={`Top deal ${rankLabel}: ${title} at ${match.dealer.name}`}>
          <div
            className="market-snapshot__top-deal-photo"
            style={{ aspectRatio: topDealPhotoRatio?.src === imageUrl ? topDealPhotoRatio.value : undefined }}
          >
            {imageUrl ? (
              <button
                ref={topDealPhotoOpenRef}
                type="button"
                className="market-snapshot__top-deal-photo-open"
                aria-label={`Open photo gallery for ${title} at ${match.dealer.name}`}
                onClick={(event) => {
                  chartGalleryReturnFocusRef.current = event.currentTarget;
                  setLocalGalleryMatchOverride(match);
                  setActiveInventoryChartDealKey(getLocalDealKey(match));
                  setActiveChartImageIndex(0);
                  setHasActiveChartImageError(false);
                  setIsChartGalleryOpen(true);
                }}
              >
                <OptimizedImage
                  src={imageUrl}
                  alt={`${title} at ${match.dealer.name}`}
                  onImageLoad={() => {
                    const image = topDealPhotoOpenRef.current?.querySelector('img');
                    if (image?.naturalWidth && image.naturalHeight) {
                      setTopDealPhotoRatio({ src: imageUrl, value: `${image.naturalWidth} / ${image.naturalHeight}` });
                    }
                  }}
                />
              </button>
            ) : <p role="img" aria-label="Listing photo unavailable">Photo unavailable</p>}
            <button
              type="button"
              className="market-snapshot__top-deal-photo-nav market-snapshot__top-deal-photo-nav--previous"
              aria-label="Previous deal"
              disabled={activeTopDealIndex <= 0}
              onClick={() => { setActiveTopDealIndex((index) => Math.max(0, index - 1)); setShowTopDealReason(false); }}
            >
              <ChevronLeft size={22} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="market-snapshot__top-deal-photo-nav market-snapshot__top-deal-photo-nav--next"
              aria-label="Next deal"
              disabled={activeTopDealIndex >= topDealMatches.length - 1}
              onClick={() => { setActiveTopDealIndex((index) => Math.min(topDealMatches.length - 1, index + 1)); setShowTopDealReason(false); }}
            >
              <ChevronRight size={22} aria-hidden="true" />
            </button>
            <span className="market-snapshot__top-deal-photo-count" aria-live="polite">{rankLabel}</span>
          </div>
          <div className="market-snapshot__top-deal-content">
            <div className="market-snapshot__top-deal-title">
              <span className="market-snapshot__top-deal-rank">Deal {rankLabel}</span>
              <h4>{title}</h4>
              <p>{match.dealer.name}{match.dealer.distance !== undefined ? ` · ${match.dealer.distance.toFixed(1)} mi away` : ''}</p>
            </div>
            <div className="market-snapshot__top-deal-price-panel">
              <strong className="market-snapshot__top-deal-price">{formatPrice(match.unit.price)}</strong>
              <span className="market-snapshot__top-deal-evidence">{evidence}</span>
              <a className="market-snapshot__top-deal-primary-action" href={listingUrl} target="_blank" rel="noopener noreferrer">View listing</a>
            </div>
            {additionalHighlights.length > 0 && (
              <div className="market-snapshot__top-deal-highlights" aria-label="Additional deal details">
                {additionalHighlights.map((highlight) => (
                  <div className="market-snapshot__top-deal-highlight" key={highlight.label}>
                    <strong>{highlight.value}</strong>
                    <span>{highlight.label}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="market-snapshot__top-deal-secondary-actions">
              <button type="button" onClick={() => toggleCompareLocalMatch(match)} disabled={!isLocalMatchCompared(match) && compareLocalMatches.length >= 3}>
                {isLocalMatchCompared(match) ? 'Remove from compare' : 'Compare'}
              </button>
              <button
                type="button"
                className="market-snapshot__top-deal-why-toggle"
                aria-expanded={showTopDealReason}
                onClick={() => setShowTopDealReason((shown) => !shown)}
              >
                {showTopDealReason ? 'Hide why' : 'Why this deal?'}
              </button>
            </div>
            {showTopDealReason && (
              <p className="market-snapshot__top-deal-reason">
                {isComparable
                  ? `This listing is ${evidence.toLowerCase()} among similar local vehicles. ${match.valueRankable ? 'Its reported vehicle details were sufficient for the value ranking.' : 'Some vehicle details are missing, so the ranking is limited.'}`
                  : 'There is not enough comparable local data for a full price comparison. It is shown as a starting point; verify the vehicle details, fees, and availability with the dealer.'}
              </p>
            )}
          </div>
        </article>
        <p className="market-snapshot__top-deals-note">A strong price signal is a shortlist cue, not a guarantee. Confirm availability, equipment, fees, and incentives with the seller.</p>
      </section>
    );
  };

  const renderExteriorColorFilter = () => (
    <MarketFilterSelect
      label="Exterior Color"
      className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter"
      value={localDealColor}
      options={[
        { value: 'all', label: 'All' },
        ...localColorOptions.map(({ color, count }) => ({ value: color, label: `${color === 'Other' ? 'Other Reported Color' : color} (${count})` })),
      ]}
      onChange={(value) => changeLocalDealColor(value as ExteriorColorFamily | 'all')}
    />
  );

  const renderUnifiedSortFilter = () => (
    <div className="market-snapshot__sort-with-help">
      <MarketFilterSelect
        label="Sort By"
        className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-sort-select"
        value={localDealSort}
        options={[
          { value: 'deal', label: 'Best Overall Value' },
          { value: 'price', label: 'Lowest Asking Price' },
          { value: 'distance', label: 'Closest Dealer' },
          ...(isUsed ? [{ value: 'mileage', label: 'Lowest Vehicle Mileage' }] : []),
        ]}
        onChange={(value) => changeLocalDealSort(value as LocalDealSort)}
      />
    </div>
  );

  const renderUnifiedFilterRail = () => (
    <HorizontalFilterRail className="market-snapshot__local-deal-filter-rail" role="group" ariaLabel="Filter local inventory" tabIndex={0}>
      <MarketFilterSelect
        label="Trim"
        className="market-snapshot__local-deal-trim-filter"
        value={localDealTrim}
        options={[{ value: 'all', label: 'All' }, ...localDealTrims.map((trim) => ({ value: trim, label: trim }))]}
        onChange={changeLocalDealTrim}
      />
      <MarketFilterSelect
        label="Deal Range"
        className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter"
        value={localDealPriceFilter}
        options={DEAL_RANGE_FILTER_OPTIONS}
        onChange={(value) => changeLocalDealPriceFilter(value as LocalDealPriceFilter)}
      />
      <MarketFilterSelect
        label="Days On Lot"
        className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter market-snapshot__local-deal-days-filter"
        value={localDealDaysFilter}
        options={[
          { value: 'any', label: 'Any' },
          { value: 'under-30', label: 'Under 30 Days' },
          { value: '30-60', label: '30–60 Days' },
          { value: 'over-60', label: 'Over 60 Days' },
          { value: 'not-reported', label: 'Not Reported' },
        ]}
        onChange={(value) => changeLocalDealDaysFilter(value as LocalDealDaysFilter)}
      />
      {renderExteriorColorFilter()}
      {isUsed && (
        <>
          <MarketFilterSelect
            label="Quality"
            className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter"
            value={localDealQualityFilter}
            multiple
            options={[
              { value: 'all', label: 'Any' },
              { value: 'one-owner', label: 'One Owner' },
              { value: 'no-accidents', label: 'No Reported Accidents' },
            ]}
            onChange={(value) => changeLocalDealQualityFilter(value as LocalDealQualityFilter)}
          />
          <MarketFilterSelect
            label="Mileage"
            className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter market-snapshot__local-deal-mileage-filter"
            value={localDealMileageFilter}
            options={[
              { value: 'all', label: 'Any' },
              { value: 'under-30000', label: 'Under 30,000 Mi' },
              { value: '30000-60000', label: '30,000–59,999 Mi' },
              { value: '60000-100000', label: '60,000–100,000 Mi' },
              { value: 'over-100000', label: 'Over 100,000 Mi' },
              { value: 'not-reported', label: 'Not Reported' },
            ]}
            onChange={(value) => changeLocalDealMileageFilter(value as LocalDealMileageFilter)}
          />
        </>
      )}
    </HorizontalFilterRail>
  );

  const renderMobileFilterTrigger = () => (
    <button
      ref={mobileFilterTriggerRef}
      type="button"
      className="market-snapshot__mobile-filter-trigger"
      aria-haspopup="dialog"
      aria-controls={`${idPrefix}-mobile-filter-drawer`}
      aria-expanded={isMobileFilterDrawerOpen}
      onClick={(event) => openMobileFilters(event.currentTarget)}
    >
      Filters{activeLocalFilterChips.length > 0 ? ` (${activeLocalFilterChips.length})` : ''}
    </button>
  );

  const mobileFilterDrawer = isMobileFilterDrawerOpen && experience === 'unified' ? createPortal(
    <div className="market-snapshot__mobile-filter-layer">
      <button
        type="button"
        className="market-snapshot__mobile-filter-backdrop"
        aria-label="Close filters"
        onClick={() => setIsMobileFilterDrawerOpen(false)}
      />
      <section
        ref={mobileFilterDrawerRef}
        id={`${idPrefix}-mobile-filter-drawer`}
        className="market-snapshot__mobile-filter-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${idPrefix}-mobile-filter-title`}
      >
        <header className="market-snapshot__mobile-filter-header">
          <h2 id={`${idPrefix}-mobile-filter-title`}>Filter local inventory</h2>
          <button
            ref={mobileFilterCloseRef}
            type="button"
            className="market-snapshot__mobile-filter-close"
            aria-label="Close filters"
            onClick={() => setIsMobileFilterDrawerOpen(false)}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className="market-snapshot__mobile-filter-fields">
          <MarketFilterSelect
            label="Sort By"
            className="market-snapshot__mobile-filter-field"
            value={mobileFilterDraft.sort}
            options={[
              { value: 'deal', label: 'Best Overall Value' },
              { value: 'price', label: 'Lowest Asking Price' },
              { value: 'distance', label: 'Closest Dealer' },
              ...(isUsed ? [{ value: 'mileage', label: 'Lowest Vehicle Mileage' }] : []),
            ]}
            onChange={(value) => setMobileFilterDraft((draft) => ({ ...draft, sort: value as LocalDealSort }))}
          />
          <MarketFilterSelect
            label="Trim"
            className="market-snapshot__mobile-filter-field"
            value={mobileFilterDraft.trim}
            options={[{ value: 'all', label: 'All' }, ...localDealTrims.map((trim) => ({ value: trim, label: trim }))]}
            onChange={(value) => setMobileFilterDraft((draft) => ({ ...draft, trim: value }))}
          />
          <MarketFilterSelect
            label="Deal Range"
            className="market-snapshot__mobile-filter-field"
            value={mobileFilterDraft.price}
            options={DEAL_RANGE_FILTER_OPTIONS}
            onChange={(value) => setMobileFilterDraft((draft) => ({ ...draft, price: value as LocalDealPriceFilter }))}
          />
          <MarketFilterSelect
            label="Days On Lot"
            className="market-snapshot__mobile-filter-field"
            value={mobileFilterDraft.days}
            options={[
              { value: 'any', label: 'Any' },
              { value: 'under-30', label: 'Under 30 Days' },
              { value: '30-60', label: '30–60 Days' },
              { value: 'over-60', label: 'Over 60 Days' },
              { value: 'not-reported', label: 'Not Reported' },
            ]}
            onChange={(value) => setMobileFilterDraft((draft) => ({ ...draft, days: value as LocalDealDaysFilter }))}
          />
          <MarketFilterSelect
            label="Exterior Color"
            className="market-snapshot__mobile-filter-field"
            value={mobileFilterDraft.color}
            options={[
              { value: 'all', label: 'All' },
              ...localColorOptions.map(({ color, count }) => ({ value: color, label: `${color === 'Other' ? 'Other reported color' : color} (${count})` })),
            ]}
            onChange={(value) => setMobileFilterDraft((draft) => ({ ...draft, color: value as ExteriorColorFamily | 'all' }))}
          />
          {isUsed && (
            <>
              <MarketFilterSelect
                label="History"
                className="market-snapshot__mobile-filter-field"
                value={mobileFilterDraft.quality}
                multiple
                options={[
                  { value: 'all', label: 'Any' },
                  { value: 'one-owner', label: 'One Owner' },
                  { value: 'no-accidents', label: 'No Reported Accidents' },
                ]}
                onChange={(value) => setMobileFilterDraft((draft) => ({ ...draft, quality: value as LocalDealQualityFilter }))}
              />
              <MarketFilterSelect
                label="Mileage"
                className="market-snapshot__mobile-filter-field"
                value={mobileFilterDraft.mileage}
                options={[
                  { value: 'all', label: 'Any' },
                  { value: 'under-30000', label: 'Under 30,000 Mi' },
                  { value: '30000-60000', label: '30,000–59,999 Mi' },
                  { value: '60000-100000', label: '60,000–100,000 Mi' },
                  { value: 'over-100000', label: 'Over 100,000 Mi' },
                  { value: 'not-reported', label: 'Not Reported' },
                ]}
                onChange={(value) => setMobileFilterDraft((draft) => ({ ...draft, mileage: value as LocalDealMileageFilter }))}
              />
            </>
          )}
        </div>
        <footer className="market-snapshot__mobile-filter-actions">
          <button
            type="button"
            className="market-snapshot__mobile-filter-clear"
            onClick={() => setMobileFilterDraft((draft) => ({ ...draft, trim: 'all', price: 'any', days: 'any', color: 'all', quality: 'all', mileage: 'all' }))}
          >
            Clear all
          </button>
          <Button type="button" variant="primary" size="medium" onClick={applyMobileFilters}>
            Apply filters
          </Button>
        </footer>
      </section>
    </div>,
    document.body,
  ) : null;

  const renderUnifiedToolbarUtilities = (includeMobileFilterTrigger = true) => (
    <div className="market-snapshot__local-deal-toolbar-utilities">
      {includeMobileFilterTrigger && renderMobileFilterTrigger()}
      {renderMarketLocationForm()}
      {renderLocalViewToggle()}
    </div>
  );

  const localDealToolbar = (
    <div className="market-snapshot__local-deal-toolbar market-snapshot__local-deal-toolbar--fullscreen">
      {experience === 'unified' ? (
        <>
          {renderUnifiedSortFilter()}
          {renderUnifiedFilterRail()}
          {renderUnifiedToolbarUtilities(false)}
        </>
      ) : (
        <div className="market-snapshot__local-deal-sort" role="group" aria-label="Sort local matches">
          <span>Sort</span>
          {([['price', 'Price'], ['savings', 'Savings'], ['distance', 'Distance']] as const).map(([sort, label]) => (
            <button
              key={sort}
              type="button"
              className={localDealSort === sort ? 'market-snapshot__local-deal-sort-button--active' : undefined}
              aria-pressed={localDealSort === sort}
              onClick={() => changeLocalDealSort(sort)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {experience !== 'unified' && <>
        <label className="market-snapshot__local-deal-trim-filter">
          <span>Trim</span>
          <select value={localDealTrim} onChange={(event) => changeLocalDealTrim(event.target.value)}>
            <option value="all">All</option>
            {localDealTrims.map((trim) => <option key={trim} value={trim}>{trim}</option>)}
          </select>
        </label>
        <label className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter">
          <span>Deal range</span>
          <select value={localDealPriceFilter} onChange={(event) => changeLocalDealPriceFilter(event.target.value as LocalDealPriceFilter)}>
            <option value="any">Any</option>
            <option value="great-price">Below local range</option>
            <option value="at-or-under-market">At or under market</option>
            <option value="below-target">At or below typical range</option>
          </select>
        </label>
        <label className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter market-snapshot__local-deal-days-filter">
          <span>Days on lot</span>
          <select value={localDealDaysFilter} onChange={(event) => changeLocalDealDaysFilter(event.target.value as LocalDealDaysFilter)}>
            <option value="any">Any</option>
            <option value="under-30">Under 30 days</option>
            <option value="30-60">30–60 days</option>
            <option value="over-60">Over 60 days</option>
            <option value="not-reported">Not reported</option>
          </select>
        </label>
        {isUsed && (
          <div className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter">
            <MarketFilterSelect
              label="Quality"
              value={localDealQualityFilter}
              multiple
              options={[
                { value: 'all', label: 'Any' },
                { value: 'one-owner', label: 'One Owner' },
                { value: 'no-accidents', label: 'No Reported Accidents' },
              ]}
              onChange={(value) => changeLocalDealQualityFilter(value as LocalDealQualityFilter)}
            />
          </div>
        )}
      </>}
    </div>
  );

  return (
    <>
    <section
      id={idPrefix === 'market-snapshot' ? 'market-intelligence-snapshot' : `${idPrefix}-section`}
      className={`market-snapshot market-snapshot--${market.condition} market-snapshot--${variant}${experience === 'unified' ? ' market-snapshot--unified' : ''}${variant === 'modal' ? ' container' : ''}`}
      aria-labelledby={`${idPrefix}-title`}
    >
      <div className="market-snapshot__inner">
        {experience === 'unified' ? (
          <h2 id={`${idPrefix}-title`} className="sr-only">Local Signals</h2>
        ) : (
          <header className="market-snapshot__header">
            <div className="market-snapshot__header-copy">
              <p className="market-snapshot__eyebrow">{vehicle.year} {vehicle.make} {vehicle.model}</p>
              <div className="market-snapshot__title-row">
                <h2 id={`${idPrefix}-title`}>{variant === 'modal' ? 'Local Signals' : 'Local market snapshot'}</h2>
                <p className={`market-snapshot__data-source${market.dataSource === 'live' ? ' market-snapshot__data-source--live' : ''}`}>
                  {marketDataSourceCopy}
                </p>
              </div>
            </div>

            {renderMarketLocationForm()}
          </header>
        )}

        {variant === 'modal' && experience !== 'unified' && (
          <nav className="market-snapshot__modal-views ui-segmented-control" aria-label="Local market views">
            {([
              ['overview', 'Overview'],
              ['listings', 'Listings'],
              ['chart', 'Chart'],
              ['map', 'Map'],
            ] as const).map(([view, label]) => (
              <button
                key={view}
                type="button"
                aria-pressed={activeModalView === view}
                className={activeModalView === view ? 'market-snapshot__modal-view--active' : undefined}
                onClick={() => setActiveModalView(view)}
              >
                {label}
              </button>
            ))}
          </nav>
        )}

        {variant !== 'modal' && <section className="market-snapshot__price-context-panel" aria-label="Local asking price context">
          <div>
            <span className="market-snapshot__section-kicker">Local asking prices</span>
            <h3>{market.inventoryCount ? `${formatPrice(statistics.lowPrice ?? market.averagePrice)}–${formatPrice(statistics.highPrice ?? market.averagePrice)}` : 'No local listings found'}</h3>
            <p>{market.inventoryCount} matching listings within {radiusMiles} miles. These are asking prices, not sale prices; compare trim, equipment, fees, and incentives before deciding.</p>
          </div>
          {market.inventoryCount <= 3 && (
            <p className="market-snapshot__price-context-note">Limited listings make local comparisons less representative. Expand the radius to see more vehicles.</p>
          )}
        </section>}

        <section
          className="market-snapshot__price-range"
          aria-label={`Typical local asking range ${formatPrice(targetLow)} to ${formatPrice(targetHigh)}, ${leadMarkerLabel.toLowerCase()} ${formatPrice(askingPrice)}`}
          style={priceRangeStyle}
        >
          {activeModalView === 'overview' && variant !== 'full' && marketSnapshotPills.length > 0 && (
            <div className="market-snapshot__evidence-pills" aria-label="Local market evidence">
              {marketSnapshotPills.map((pill) => (
                <span key={pill} className="market-snapshot__evidence-pill">
                  <span aria-hidden="true">+</span>
                  {pill}
                </span>
              ))}
            </div>
          )}

          {showFactorGrid && (variant !== 'modal' || activeModalView === 'overview') && <div className="market-snapshot__factor-grid" role="group" aria-label="Local market signal summary">
            {factors.map((factor, index) => {
              const factorValueClassName = [
                'market-snapshot__factor-value',
                factor.tone ? `market-snapshot__factor-value--${factor.tone}` : null,
                factor.nowrap ? 'market-snapshot__factor-value--nowrap' : null,
              ].filter(Boolean).join(' ') || undefined;
              const tooltipId = `${factorHelpId}-factor-${index}`;

              return (
                <div key={factor.label} className="market-snapshot__factor">
                  <div className="market-snapshot__factor-head">
                    <span className="market-snapshot__factor-heading">
                      {factor.indicatorTone && <span className={`market-snapshot__factor-indicator market-snapshot__factor-indicator--${factor.indicatorTone}`} aria-hidden="true" />}
                      <span className="market-snapshot__factor-label">{factor.label}</span>
                    </span>
                    <span className="market-snapshot__factor-help">
                      <button
                        type="button"
                        className="market-snapshot__factor-help-trigger"
                        aria-label={`What to know about ${factor.label}`}
                        aria-describedby={tooltipId}
                      >
                        <img src={factorInfoIcon} alt="" aria-hidden="true" />
                      </button>
                      <span id={tooltipId} className="market-snapshot__factor-tooltip" role="tooltip">
                        <span>
                          <strong>Why it matters</strong>
                          {factor.help.why}
                        </span>
                        <span>
                          <strong>What to do</strong>
                          {factor.help.action}
                        </span>
                      </span>
                    </span>
                  </div>
                  {factor.onValueClick ? (
                    <button
                      type="button"
                      className={factorValueClassName}
                      onClick={factor.onValueClick}
                    >
                      {factor.value}
                    </button>
                  ) : (
                    <strong className={factorValueClassName}>
                      {factor.value}
                    </strong>
                  )}
                  {factor.onDescriptionClick ? (
                    <button type="button" className="market-snapshot__factor-description-link" onClick={factor.onDescriptionClick}>
                      {factor.description}
                    </button>
                  ) : <p>{factor.description}</p>}
                </div>
              );
            })}
          </div>}

          {variant !== 'full' && showLocalComparison && (variant !== 'modal' || activeModalView === 'overview') && <div
            className="market-snapshot__price-visual"
            role="region"
            aria-labelledby={`${idPrefix}-price-comparison-title`}
            aria-label={`Car and Driver price read plotting ${chartMatches.length} representative deals from ${plottedMatches.length} local matches against the typical local asking range`}
          >
            <div className="market-snapshot__price-visual-head">
              <div className="market-snapshot__price-visual-copy">
                <h3 id={`${idPrefix}-price-comparison-title`}>{variant === 'modal' ? 'Local Price Comparison' : 'How local asking prices compare'}</h3>
                <p className="market-snapshot__price-visual-prompt">Select a dot to view vehicle details.</p>
              </div>
            </div>
            <div className="market-snapshot__price-band-chart">
              <div className="market-snapshot__price-zone-labels" aria-hidden="true">
                <span className="market-snapshot__price-zone-label market-snapshot__price-zone-label--great">Looks favorable</span>
                <span className="market-snapshot__price-zone-label market-snapshot__price-zone-label--fair">
                  Typical local asking range
                  <span>{formatPriceRange(targetLow, targetHigh)}</span>
                </span>
                <span className="market-snapshot__price-zone-label market-snapshot__price-zone-label--above">Above typical ask range</span>
              </div>
              <div className="market-snapshot__price-zones" aria-hidden="true">
                <span className="market-snapshot__price-zone market-snapshot__price-zone--great" />
                <span className="market-snapshot__price-zone market-snapshot__price-zone--fair" />
                <span className="market-snapshot__price-zone market-snapshot__price-zone--above" />
              </div>
              <span className="market-snapshot__price-axis-line" />
              <div className={`market-snapshot__price-points ${activeLocalDealKey ? 'market-snapshot__price-points--has-active' : ''}`}>
                {chartMatches.map((match, index) => {
                  const dotPosition = getPercentWithinRange(match.unit.price, rangeLow, rangeHigh);
                  const dotTone = getPriceBandTone({
                    price: match.unit.price,
                    targetLow,
                    targetHigh,
                  });
                  const tooltipAlign = dotPosition < 18 ? 'start' : dotPosition > 82 ? 'end' : 'center';
                  const dotStyle = {
                    '--dot-position': `${dotPosition}%`,
                    '--dot-offset': `${index % 2 === 0 ? -1 : 1}px`,
                  } as CSSProperties;
                  const localDealKey = getLocalDealKey(match);
                  const isLeadDot = leadMatch ? localDealKey === getLocalDealKey(leadMatch) : index === 0;
                  const isActiveDot = activeLocalDealKey === localDealKey;
                  const tooltipImageUrl =
                    match.unit.imageUrl ??
                    tooltipGalleryImages[index % tooltipGalleryImages.length] ??
                    vehicle.image;
                  const tooltipConditionSignals = getVehicleQualitySignals({
                    match,
                    averageMileage: statistics.averageMileage,
                  });
                  const tooltipHistorySignal = tooltipConditionSignals[0];
                  const tooltipHistoryLabel = tooltipHistorySignal ?? (match.unit.isNew ? 'New listing' : 'History unavailable');
                  const tooltipDaysOnLotCopy = match.unit.daysOnLot !== undefined
                    ? `${match.unit.daysOnLot} days on lot`
                    : 'Days on lot unavailable';
                  const tooltipMeta = [
                    formatMileageValue(match.unit.mileage),
                    match.dealer.distance !== undefined ? `${match.dealer.distance.toFixed(1)} mi away` : null,
                  ].filter(Boolean).join(' | ');
                  const tooltipConditionLabel = getConditionLabel(match);
                  const tooltipBadgeLabel = isLeadDot
                    ? leadDotLabel
                    : dotTone === 'great'
                      ? 'Looks favorable'
                      : dotTone === 'fair'
                        ? 'Typical locally'
                        : 'Above typical ask range';

                  return (
                    <div
                      key={`${localDealKey}-dot`}
                      className={`market-snapshot__price-point market-snapshot__price-point--${dotTone} ${isLeadDot ? 'market-snapshot__price-point--lead' : ''} ${isActiveDot ? 'market-snapshot__price-point--active' : ''}`}
                      style={dotStyle}
                      onMouseEnter={() => showActiveLocalDeal(localDealKey)}
                      onMouseLeave={scheduleClearActiveLocalDeal}
                      onFocus={() => showActiveLocalDeal(localDealKey)}
                      onBlur={scheduleClearActiveLocalDeal}
                    >
                      <a
                        className="market-snapshot__price-dot-link"
                        href={getListingUrl(match)}
                        aria-label={`Shop ${getVehicleMatchTitle(match)} at ${match.dealer.name} for ${formatPrice(match.unit.price)}`}
                      >
                        <span className="market-snapshot__price-dot" aria-hidden="true" />
                      </a>
                      <a
                        className={`market-snapshot__price-tooltip market-snapshot__price-tooltip--${tooltipAlign}`}
                        href={getListingUrl(match)}
                        tabIndex={-1}
                        aria-label={`Shop ${getVehicleMatchTitle(match)} at ${match.dealer.name} for ${formatPrice(match.unit.price)}`}
                        onMouseEnter={() => showActiveLocalDeal(localDealKey)}
                        onMouseLeave={scheduleClearActiveLocalDeal}
                      >
                        <div className="market-snapshot__price-tooltip-main">
                          <OptimizedImage
                            src={tooltipImageUrl}
                            alt={getVehicleMatchTitle(match)}
                            aspectRatio="3/2"
                            wrapperClassName="market-snapshot__price-tooltip-media"
                          />
                          <div className="market-snapshot__price-tooltip-body">
                            <strong className="market-snapshot__price-tooltip-price">
                              {formatPrice(match.unit.price)}
                            </strong>
                            <span className="market-snapshot__price-tooltip-dealer">{match.dealer.name}</span>
                            <span className="market-snapshot__price-tooltip-meta">{tooltipMeta}</span>
                          </div>
                        </div>
                        <div className="market-snapshot__price-tooltip-stats" aria-label="Vehicle value signals">
                          <span>{tooltipConditionLabel}</span>
                          <span>{tooltipDaysOnLotCopy}</span>
                          <span>{tooltipHistoryLabel}</span>
                        </div>
                        <div className="market-snapshot__price-tooltip-actions">
                          <span className={`market-snapshot__price-tooltip-badge ${tooltipBadgeLabel === 'Highlighted listing' ? 'market-snapshot__price-tooltip-badge--solid' : ''}`}>
                            {tooltipBadgeLabel}
                          </span>
                          <span className="market-snapshot__price-tooltip-cta">View listing</span>
                        </div>
                      </a>
                    </div>
                  );
                })}
              </div>
              <span className={`market-snapshot__your-car-marker market-snapshot__your-car-marker--${askingTone}`}>
                <span className="market-snapshot__your-car-stem" />
                <strong className="market-snapshot__recommendation-label">{leadMarkerLabel}: {formatPrice(askingPrice)}</strong>
              </span>
              <div className="market-snapshot__price-axis">
                {axisTickPrices.map((price, index) => (
                  <span key={`${price}-${index}`}>{formatPrice(price)}</span>
                ))}
              </div>
            </div>
            <p className="market-snapshot__price-visual-note">{chartDescription}</p>
          </div>}

          {variant === 'modal' && showLocalComparison && activeModalView !== 'overview' && (
            <div id={`${idPrefix}-local-matches`} className="market-snapshot__local-deals-panel">
              <div className="market-snapshot__local-deal-toolbar">
                {experience === 'unified' ? (
                  <>
                  <div className="market-snapshot__sort-with-help">
                    <MarketFilterSelect
                      label="Sort By"
                      className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-sort-select"
                      value={localDealSort}
                      options={[
                        { value: 'deal', label: 'Best Overall Value' },
                        { value: 'price', label: 'Lowest Asking Price' },
                        { value: 'distance', label: 'Closest Dealer' },
                        ...(isUsed ? [{ value: 'mileage', label: 'Lowest Vehicle Mileage' }] : []),
                      ]}
                      onChange={(value) => changeLocalDealSort(value as LocalDealSort)}
                    />
                  </div>
                  </>
                ) : (
                  <div className="market-snapshot__local-deal-sort" role="group" aria-label="Sort local matches">
                    <span>Sort</span>
                    {([
                      ['price', 'Price'],
                      ['savings', 'Savings'],
                      ['distance', 'Distance'],
                    ] as const).map(([sort, label]) => (
                      <button
                        key={sort}
                        type="button"
                        className={localDealSort === sort ? 'market-snapshot__local-deal-sort-button--active' : undefined}
                        aria-pressed={localDealSort === sort}
                        onClick={() => changeLocalDealSort(sort)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <HorizontalFilterRail
                  className={experience === 'unified'
                    ? 'market-snapshot__local-deal-filter-rail'
                    : 'market-snapshot__local-deal-filter-rail market-snapshot__local-deal-filter-rail--inline'}
                  role={experience === 'unified' ? 'group' : undefined}
                  ariaLabel={experience === 'unified' ? 'Filter local inventory' : undefined}
                  tabIndex={experience === 'unified' ? 0 : undefined}
                >
                {experience === 'unified' ? (
                  <MarketFilterSelect
                    label="Trim"
                    className="market-snapshot__local-deal-trim-filter"
                    value={localDealTrim}
                    options={[{ value: 'all', label: 'All' }, ...localDealTrims.map((trim) => ({ value: trim, label: trim }))]}
                    onChange={changeLocalDealTrim}
                  />
                ) : (
                  <label className="market-snapshot__local-deal-trim-filter">
                    <span>Trim</span>
                    <select value={localDealTrim} onChange={(event) => changeLocalDealTrim(event.target.value)}>
                      <option value="all">All</option>
                      {localDealTrims.map((trim) => <option key={trim} value={trim}>{trim}</option>)}
                    </select>
                  </label>
                )}
                {experience === 'unified' ? (
                  <MarketFilterSelect
                    label="Deal Range"
                    className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter"
                    value={localDealPriceFilter}
                    options={DEAL_RANGE_FILTER_OPTIONS}
                    onChange={(value) => changeLocalDealPriceFilter(value as LocalDealPriceFilter)}
                  />
                ) : (
                  <label className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter">
                    <span>Deal Range</span>
                    <select value={localDealPriceFilter} onChange={(event) => changeLocalDealPriceFilter(event.target.value as LocalDealPriceFilter)}>
                      <option value="any">Any</option>
                      <option value="great-price">Below local range</option>
                      <option value="at-or-under-market">At or under market</option>
                      <option value="below-target">At or below typical range</option>
                    </select>
                  </label>
                )}
                <MarketFilterSelect
                  label="Days On Lot"
                  className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter market-snapshot__local-deal-days-filter"
                  value={localDealDaysFilter}
                  options={[
                    { value: 'any', label: 'Any' },
                    { value: 'under-30', label: 'Under 30 Days' },
                    { value: '30-60', label: '30–60 Days' },
                    { value: 'over-60', label: 'Over 60 Days' },
                    { value: 'not-reported', label: 'Not Reported' },
                  ]}
                  onChange={(value) => changeLocalDealDaysFilter(value as LocalDealDaysFilter)}
                />
                {experience === 'unified' && renderExteriorColorFilter()}
                {isUsed && (
                  <MarketFilterSelect
                    label="Quality"
                    className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter"
                    value={localDealQualityFilter}
                    multiple
                    options={[
                      { value: 'all', label: 'Any' },
                      { value: 'one-owner', label: 'One Owner' },
                      { value: 'no-accidents', label: 'No Reported Accidents' },
                    ]}
                    onChange={(value) => changeLocalDealQualityFilter(value as LocalDealQualityFilter)}
                  />
                )}
                {isUsed && (
                  <MarketFilterSelect
                    label="Mileage"
                    className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter market-snapshot__local-deal-mileage-filter"
                    value={localDealMileageFilter}
                    options={[
                      { value: 'all', label: 'Any' },
                      { value: 'under-30000', label: 'Under 30,000 Mi' },
                      { value: '30000-60000', label: '30,000–59,999 Mi' },
                      { value: '60000-100000', label: '60,000–100,000 Mi' },
                      { value: 'over-100000', label: 'Over 100,000 Mi' },
                      { value: 'not-reported', label: 'Not Reported' },
                    ]}
                    onChange={(value) => changeLocalDealMileageFilter(value as LocalDealMileageFilter)}
                  />
                )}
                </HorizontalFilterRail>
                {experience === 'unified' && (
                  renderUnifiedToolbarUtilities()
                )}
              </div>

              <div className="market-snapshot__local-deals-content">
              {experience === 'unified' && activeLocalFilterChips.length > 0 && (
                <div className="market-snapshot__results-context">
                  {activeLocalFilterChips.length > 0 && (
                    <div className="market-snapshot__active-filter-chips" role="group" aria-label="Active filters">
                      <span className="market-snapshot__active-filter-heading">Filters</span>
                      {activeLocalFilterChips.map((chip) => (
                        <button
                          type="button"
                          key={chip.key}
                          aria-label={`Remove ${chip.label} filter`}
                          onClick={chip.remove}
                        >
                          {chip.label}<span aria-hidden="true">×</span>
                        </button>
                      ))}
                      <button type="button" className="market-snapshot__active-filter-clear" onClick={clearLocalDealFilters}>
                        Clear all
                      </button>
                    </div>
                  )}
                </div>
              )}

              {compareLocalMatches.length > 0 && (
                <div className="market-snapshot__compare-status" role="status" aria-live="polite">
                  <span>
                    {compareLocalMatches.length === 1
                      ? '1 car selected. Add another to compare side by side.'
                      : `${compareLocalMatches.length} cars selected for comparison.`}
                  </span>
                  <button
                    type="button"
                    onClick={() => document.getElementById(`${idPrefix}-compare-tray`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  >
                    Review comparison
                  </button>
                </div>
              )}

              {(activeModalView === 'map' || hasMountedMap) && (
                <div
                  className={`market-snapshot__map-chart-stack${activeModalView === 'map' ? '' : ' market-snapshot__map-chart-stack--persistent-hidden'}`}
                  aria-hidden={activeModalView !== 'map'}
                  inert={activeModalView !== 'map'}
                >
                  <div className="market-snapshot__map-view">
                    <GoogleMapView
                      dealers={visibleMapDealers}
                      center={{ lat: location.lat, lng: location.lng }}
                      selectedDealerId={selectedMapDealerId}
                      hoveredDealerId={hoveredMapDealerId}
                      onDealerSelect={(dealer) => {
                        setSelectedMapDealerId(dealer.id);
                        setActiveMapSelection({ dealerId: dealer.id, listingIndex: 0 });
                      }}
                      onDealerHover={(dealer) => setHoveredMapDealerId(dealer?.id ?? null)}
                      onCloseDealerDetail={() => setSelectedMapDealerId(null)}
                      onActiveListingIndexChange={handleActiveMapListingChange}
                      activeMapSelection={activeMapSelection}
                      apiKey={GOOGLE_MAPS_API_KEY}
                      vehicleImage={vehicle.image}
                      vehicleImages={vehicle.galleryImages}
                      vehicleName={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                      searchRadiusMiles={radiusMiles}
                      listingPhotosOnly
                      showInlineSidebar
                      sidebarHeadingMetric={!isUnifiedSearchPending && !isUnifiedSearchError
                        ? filteredInventorySummary.isFiltered
                          ? `${sortedLocalMatches.length} filtered ${sortedLocalMatches.length === 1 ? 'listing' : 'listings'}`
                          : `${market.inventoryCount} live ${market.inventoryCount === 1 ? 'listing' : 'listings'}`
                        : undefined}
                      sidebarSummary={(
                        <>
                          {liveInventory?.source === 'test-fixture' && <span className="market-snapshot__fixture-label">Controlled test data · local QA</span>}
                          {(isUnifiedSearchPending || isUnifiedSearchError) && <span>{isUnifiedSearchPending
                            ? `Searching near ZIP ${pendingSearchZip || currentLocationZipCode}…`
                            : `Live listings unavailable near ZIP ${currentLocationZipCode}. Try again shortly.`}</span>}
                          {(inventoryCoverageIsPartial || canLoadMoreInventory) && (
                            <p className="market-snapshot__coverage-note">
                              {inventoryCoverageIsPartial && 'Coverage may be partial; additional matching listings may be available.'}
                              {liveInventory?.coverage?.stopReason === 'page-request-failed' && (
                                <span className="market-snapshot__load-more-error" role="status" aria-live="polite">
                                  {' '}We couldn’t load more listings. Try again.
                                </span>
                              )}
                              {canLoadMoreInventory && <>{' '}{renderLoadMoreInventory()}</>}
                            </p>
                          )}
                        </>
                      )}
                      sidebarTitle={isUnifiedSearchPending || isUnifiedSearchError
                        ? 'Dealers'
                        : `${visibleMapDealers.length} ${visibleMapDealers.length === 1 ? 'Dealer' : 'Dealers'}`}
                      fullscreenControls={localDealToolbar}
                      sidebarDetailTitle={selectedMapDealer?.name ?? 'Selected dealer'}
                      sidebarDetailContent={selectedMapDealer ? (
                        <div className="market-snapshot__map-dealer-detail">
                          <button
                            type="button"
                            className="market-snapshot__map-dealer-back"
                            onClick={() => setSelectedMapDealerId(null)}
                          >
                            <ChevronLeft size={16} aria-hidden="true" />
                            Back to dealers
                          </button>
                          <div className="bottom-sheet__content">
                            <DealerDetailContent
                              dealer={selectedMapDealer}
                              vehicleModel={vehicle.model}
                              vehicleImage={vehicle.image ?? undefined}
                              showDealerName
                              averageLocalPrice={market.averagePrice}
                              onCompareVehicle={(unit) => {
                                const match = getMatchForDealerInventoryItem(selectedMapDealer.id, unit);
                                if (match) toggleCompareLocalMatch(match);
                              }}
                              isVehicleCompared={(unit) => {
                                const match = getMatchForDealerInventoryItem(selectedMapDealer.id, unit);
                                return match ? isLocalMatchCompared(match) : false;
                              }}
                              isVehicleCompareDisabled={(unit) => {
                                const match = getMatchForDealerInventoryItem(selectedMapDealer.id, unit);
                                return Boolean(match && !isLocalMatchCompared(match) && compareLocalMatches.length >= 3);
                              }}
                              isMapActiveVehicle={(_unit, listingIndex) => (
                                activeMapSelection?.dealerId === selectedMapDealer.id
                                && activeMapSelection.listingIndex === listingIndex
                              )}
                              activeMapListingIndex={activeMapSelection?.dealerId === selectedMapDealer.id
                                ? activeMapSelection.listingIndex
                                : -1}
                              onSelectMapVehicle={(_unit, listingIndex) => handleSelectMapListing(selectedMapDealer.id, listingIndex)}
                          />
                        </div>
                      </div>
                    ) : undefined}
                    sidebarContent={visibleMapDealers.length === 0 ? (
                      <div className="dealer-locator__empty">{renderLocalFilterEmptyState()}</div>
                    ) : (
                      <>
                        <p className="market-snapshot__map-dealer-hint">Select a dealer to browse its available vehicles.</p>
                        <ul className="dealer-locator__dealers dealer-locator__dealers--polished market-snapshot__map-dealers" role="list">
                          {visibleMapDealers.map((dealer, index) => (
                            <li key={dealer.id}>
                              <DealerCard
                                dealer={dealer}
                                vehicleModel={vehicle.model}
                                index={index + 1}
                                variant="compact"
                                isSelected={selectedMapDealerId === dealer.id}
                                isHovered={hoveredMapDealerId === dealer.id}
                                onSelect={(selected) => {
                                  setSelectedMapDealerId(selected.id);
                                  setActiveMapSelection({ dealerId: selected.id, listingIndex: 0 });
                                }}
                                onHover={(hovered) => setHoveredMapDealerId(hovered?.id ?? null)}
                              />
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    />
                  </div>
                  {experience === 'unified' && activeModalView === 'map' && inventoryChart}
                </div>
              )}
              {photoGalleryPortal}
              {activeModalView === 'map' ? null : activeModalView === 'top-deals' ? (
                renderTopDeals()
              ) : activeModalView === 'chart' ? (
                isUnifiedSearchPending || isUnifiedSearchError ? renderLocalFilterEmptyState() : inventoryChart
              ) : (
              isUnifiedSearchPending || isUnifiedSearchError ? renderLocalFilterEmptyState() :
              <>
              <div className="market-snapshot__list-dealer-layout">
              <aside className="market-snapshot__list-dealer-sidebar" aria-label="Filter listings by dealer">
                <div className="market-snapshot__list-dealer-sidebar-heading">
                  <strong>Dealers</strong>
                  <span>{visibleMapDealers.length}</span>
                </div>
                <button
                  type="button"
                  className={`market-snapshot__list-dealer-all${selectedListDealerId === null ? ' is-selected' : ''}`}
                  aria-pressed={selectedListDealerId === null}
                  onClick={() => { setSelectedListDealerId(null); setExpandedLocalDealKey(null); }}
                >
                  All vehicles <span>{sortedLocalMatches.length}</span>
                </button>
                {selectedListDealerId && (
                  <p className="market-snapshot__list-dealer-filter-status" role="status">
                    Showing {listLocalMatches.length} {listLocalMatches.length === 1 ? 'listing' : 'listings'} from {visibleMapDealers.find((dealer) => dealer.id === selectedListDealerId)?.name ?? 'selected dealer'}.
                  </p>
                )}
                {visibleMapDealers.length > 0 ? (
                  <ul className="dealer-locator__dealers dealer-locator__dealers--polished market-snapshot__map-dealers market-snapshot__list-dealers" role="list">
                    {visibleMapDealers.map((dealer, index) => (
                      <li key={dealer.id}>
                        <DealerCard
                          dealer={dealer}
                          vehicleModel={vehicle.model}
                          index={index + 1}
                          variant="compact"
                          isSelected={selectedListDealerId === dealer.id}
                          onSelect={(selected) => {
                            setSelectedListDealerId((current) => current === selected.id ? null : selected.id);
                            setExpandedLocalDealKey(null);
                          }}
                        />
                      </li>
                    ))}
                  </ul>
                ) : <p className="market-snapshot__list-dealer-empty">No dealers match these filters.</p>}
              </aside>
              <div className="market-snapshot__local-deal-table" role="table" aria-label="Local vehicle matches">
                {localDealSort === 'deal' && (
                  <div className="market-snapshot__value-ranking-note" role="note">
                    <span>
                      {confidentValueCount > 0
                        ? `${confidentValueCount} listings have enough local comparable data for value ranking. Other matches remain listed with limited data.`
                        : 'There is not enough comparable price and vehicle detail to identify top values. Listings remain available and are marked limited.'}
                    </span>
                    <details className="market-snapshot__value-ranking-help">
                      <summary>How ranking works</summary>
                      <p>Listings with enough comparable data are ordered by local price position, then by reported MSRP for new vehicles or vehicle history and mileage for used vehicles. Listings with missing details stay visible but aren’t ranked against the others.</p>
                    </details>
                  </div>
                )}
                <div className="market-snapshot__local-deal-header" role="row">
                  <span role="columnheader">Dealer</span>
                  <span role="columnheader">Trim</span>
                  <span role="columnheader">Price</span>
                  <span role="columnheader">{isUsed ? 'Mileage' : 'Reported MSRP'}</span>
                  <span role="columnheader">Price context</span>
                  <span role="columnheader">Compare</span>
                </div>
                {visibleLocalMatches.map((match, matchIndex) => {
                  const priceTone = getPriceBandTone({ price: match.unit.price, targetLow, targetHigh });
                  const savings = isUsed ? market.averagePrice - match.unit.price : getDisplayMsrp(match) - match.unit.price;
                  const hasPriceReference = isUsed || (match.unit.msrp !== undefined && match.unit.msrp > 0);
                  const trim = getMatchTrimLabel(match) || match.unit.trim;
                  const listingDetails = [
                    match.unit.exteriorColor?.trim(),
                    match.unit.stockNumber?.trim()
                      ? `Stock ${match.unit.stockNumber.trim()}`
                      : match.unit.daysOnLot !== undefined ? `${match.unit.daysOnLot} days on lot` : undefined,
                  ].filter((detail): detail is string => Boolean(detail));
                  const listingUrl = getListingUrl(match);
                  const localMatchKey = getLocalDealKey(match);
                  const comparablePrice = comparableAskingPrices.get(localMatchKey);
                  const hasReadyComparablePrice = comparablePrice?.status === 'ready';
                  const comparableMedianGap = comparablePrice?.gapFromMedian;
                  const comparableLabel = !hasReadyComparablePrice
                    ? 'Limited comparison'
                    : comparablePrice.priceLabel === 'Below typical asking price'
                      ? match.valueRankable ? 'Worth comparing' : 'Below typical asking price'
                      : comparablePrice.priceLabel === 'Above typical asking price'
                        ? 'Above typical range'
                        : 'Within typical range';
                  const comparableTone = !hasReadyComparablePrice
                    ? 'limited'
                    : comparablePrice.priceLabel === 'Below typical asking price'
                      ? 'below'
                      : comparablePrice.priceLabel === 'Above typical asking price'
                        ? 'above'
                        : 'within';
                  const comparableEvidence = hasReadyComparablePrice
                    ? comparableMedianGap === undefined
                      ? 'Local asking prices'
                      : comparableMedianGap < 0
                        ? `${formatPrice(Math.abs(comparableMedianGap))} below local median`
                        : comparableMedianGap > 0
                          ? `${formatPrice(comparableMedianGap)} above local median`
                          : 'At local median'
                    : comparablePrice?.status === 'not-enough'
                      ? `Need ${comparablePrice.minimumSampleSize} similar listings · found ${comparablePrice.count}`
                      : comparablePrice?.status === 'missing-mileage'
                        ? 'Mileage is not reported'
                        : comparablePrice?.status === 'missing-trim'
                          ? 'Trim is not reported'
                          : 'Local comparables unavailable';
                  const comparisonLimit = hasReadyComparablePrice && !match.valueRankable
                    ? `Full value check limited: ${match.valueLimitReason ?? 'Some vehicle details are missing.'}`
                    : null;
                  const detailsId = `${idPrefix}-local-deal-details-${matchIndex}`;
                  const hasListingPhotos = Boolean(match.unit.imageUrl || match.unit.imageUrls?.some(Boolean));
                  const valueRankability = { rankable: match.valueRankable, reason: match.valueLimitReason ?? 'Details are not sufficient for a full value ranking.' };
                  const featureGroups = (match.unit.vehicleFeatures ?? []).filter((group) => group.items.length > 0);
                  const visibleFeatureGroups = featureGroups.slice(0, 4);
                  const isDetailsExpanded = expandedLocalDealKey === localMatchKey;

                  return (
                    <Fragment key={`${localMatchKey}-${matchIndex}`}>
                    <div
                      className={`market-snapshot__local-deal-row market-snapshot__local-deal-row--${priceTone}`}
                      role="row"
                    >
                      <span className="market-snapshot__local-deal-dealer" role="cell">
                        <div className="market-snapshot__local-deal-link">
                          {hasListingPhotos ? (
                            <button
                              type="button"
                              className="market-snapshot__local-deal-photo-button"
                              aria-label={`View photos of ${getVehicleMatchTitle(match)}`}
                              onClick={(event) => {
                                chartGalleryReturnFocusRef.current = event.currentTarget;
                                setLocalGalleryMatchOverride(match);
                                setActiveInventoryChartDealKey(getLocalDealKey(match));
                                setIsChartGalleryOpen(true);
                              }}
                            >
                              <OptimizedImage
                                src={match.unit.imageUrls?.[0] ?? match.unit.imageUrl ?? ''}
                                alt=""
                                aspectRatio="4/3"
                                wrapperClassName="market-snapshot__local-deal-photo"
                              />
                            </button>
                          ) : (
                            <OptimizedImage
                              src=""
                              alt={`${getVehicleMatchTitle(match)} photo unavailable`}
                              aspectRatio="4/3"
                              wrapperClassName="market-snapshot__local-deal-photo"
                            />
                          )}
                          <a href={listingUrl} target="_blank" rel="noopener noreferrer" className="market-snapshot__local-deal-dealer-copy">
                            <strong>{match.dealer.name}</strong>
                            <em>{match.dealer.distance !== undefined ? `${match.dealer.distance.toFixed(1)} mi` : 'Distance unavailable'}</em>
                          </a>
                        </div>
                      </span>
                      <span className="market-snapshot__local-deal-trim" role="cell" data-label="Trim">
                        <span className="market-snapshot__local-deal-trim-heading">
                          <span className="market-snapshot__local-deal-trim-name">{trim}</span>
                          <button
                            type="button"
                            className={`market-snapshot__save-toggle${isVehicleSaved ? ' market-snapshot__save-toggle--saved' : ''}`}
                            aria-label={`${isVehicleSaved ? 'Remove' : 'Save'} ${savedVehicleName}`}
                            aria-pressed={isVehicleSaved}
                            title={`${isVehicleSaved ? 'Remove saved' : 'Save'} ${savedVehicleName}`}
                            onClick={handleSaveVehicle}
                          >
                            <Bookmark size={16} fill={isVehicleSaved ? 'currentColor' : 'none'} aria-hidden="true" />
                          </button>
                        </span>
                        {listingDetails.length > 0 && (
                          <span className="market-snapshot__local-deal-identifiers">
                            {listingDetails.join(' · ')}
                          </span>
                        )}
                        <div className="market-snapshot__local-deal-row-meta">
                          {localDealSort === 'deal' && (
                          <em
                            className={`market-snapshot__value-rankability${valueRankability.rankable ? ' market-snapshot__value-rankability--ready' : ' market-snapshot__value-rankability--limited'}`}
                            title={valueRankability.rankable ? 'Ranked by comparable asking price and condition-specific details.' : valueRankability.reason}
                            aria-label={valueRankability.rankable ? 'Value ranked using local comparable listings' : `Limited data: ${valueRankability.reason}`}
                          >
                            {valueRankability.rankable ? 'Value ranked' : 'Limited data'}
                          </em>
                          )}
                          <button
                            type="button"
                            className="market-snapshot__local-deal-details-toggle"
                            aria-expanded={isDetailsExpanded}
                            onClick={() => setExpandedLocalDealKey((current) => current === localMatchKey ? null : localMatchKey)}
                          >
                            {isDetailsExpanded ? 'Hide details' : 'Details'}
                          </button>
                        </div>
                      </span>
                      <strong className="market-snapshot__local-deal-price" role="cell" data-label="Asking price">
                        <a
                          href={listingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open listing for ${getVehicleMatchTitle(match)} at ${match.dealer.name}`}
                        >
                          {formatPrice(match.unit.price)}
                        </a>
                      </strong>
                      <span className="market-snapshot__local-deal-msrp" role="cell" data-label={isUsed ? 'Mileage' : 'Reported MSRP'}>
                        {isUsed ? formatMileageValue(match.unit.mileage) : match.unit.msrp && match.unit.msrp > 0 ? formatPrice(match.unit.msrp) : 'MSRP not reported'}
                      </span>
                      <strong className={`market-snapshot__local-deal-discount${!hasPriceReference ? ' market-snapshot__local-deal-discount--empty' : ''}${savings < 0 ? ' market-snapshot__local-deal-discount--over' : ''}`} role="cell" data-label="Price context">
                        {getMatchPriceContext(match, market.averagePrice)}
                        <span
                          className="market-snapshot__local-deal-verdict"
                          data-tone={comparableTone}
                          title={hasReadyComparablePrice ? `Compared with ${comparablePrice.count} similar listings; ${comparablePrice.scopeLabel}.` : undefined}
                        >
                          <span className="market-snapshot__local-deal-verdict-label">{comparableLabel}</span>
                          <span className="market-snapshot__local-deal-verdict-evidence">{comparableEvidence}</span>
                          {hasReadyComparablePrice && (
                            <span className="market-snapshot__local-deal-verdict-evidence">
                              {comparablePrice.count} similar {comparablePrice.count === 1 ? 'listing' : 'listings'}
                            </span>
                          )}
                          {comparisonLimit && <span className="market-snapshot__local-deal-verdict-limit">{comparisonLimit}</span>}
                        </span>
                      </strong>
                      <span className="market-snapshot__local-deal-compare-cell" role="cell">
                        <button
                          type="button"
                          className="market-snapshot__compare-toggle"
                          aria-pressed={isLocalMatchCompared(match)}
                          disabled={!isLocalMatchCompared(match) && compareLocalMatches.length >= 3}
                          onClick={() => toggleCompareLocalMatch(match)}
                        >
                          {isLocalMatchCompared(match) ? 'Added' : 'Compare'}
                        </button>
                      </span>
                    </div>
                    {isDetailsExpanded && (
                      <div id={detailsId} className="market-snapshot__local-deal-details-row" role="row">
                        <div className="market-snapshot__local-deal-details-cell" role="cell">
                          <section className="market-snapshot__local-deal-details-section">
                            <h4>Vehicle details</h4>
                            <dl>
                              <div><dt>Condition</dt><dd>{match.unit.isNew ? 'New' : 'Used'}{match.unit.isCertified ? ' · Certified pre-owned' : ''}</dd></div>
                              {match.unit.exteriorColor && <div><dt>Exterior</dt><dd>{match.unit.exteriorColor}</dd></div>}
                              {match.unit.interiorColor && <div><dt>Interior</dt><dd>{match.unit.interiorColor}</dd></div>}
                              {match.unit.bodyStyle && <div><dt>Body style</dt><dd>{match.unit.bodyStyle}</dd></div>}
                              {match.unit.fuelType && <div><dt>Fuel type</dt><dd>{match.unit.fuelType}</dd></div>}
                              {!match.unit.isNew && match.unit.mileage !== undefined && <div><dt>Mileage</dt><dd>{formatMileageValue(match.unit.mileage)}</dd></div>}
                              {match.unit.vin && <div><dt>VIN</dt><dd>{match.unit.vin}</dd></div>}
                              {match.unit.stockNumber && <div><dt>Stock</dt><dd>{match.unit.stockNumber}</dd></div>}
                            </dl>
                          </section>
                          <section className="market-snapshot__local-deal-details-section">
                            <h4>{featureGroups.length > 0 ? 'Equipment and history' : 'Reported history'}</h4>
                            {featureGroups.length > 0 && (
                              <div className="market-snapshot__local-deal-feature-groups">
                                {visibleFeatureGroups.map((group) => (
                                  <div className="market-snapshot__local-deal-feature-group" key={group.category}>
                                    <h5>{group.category}</h5>
                                    <p>{group.items.join(' · ')}</p>
                                  </div>
                                ))}
                                {featureGroups.length > visibleFeatureGroups.length && (
                                  <details className="market-snapshot__local-deal-more-features">
                                    <summary>Show {featureGroups.length - visibleFeatureGroups.length} more categories</summary>
                                    <div className="market-snapshot__local-deal-feature-groups-extra">
                                      {featureGroups.slice(visibleFeatureGroups.length).map((group) => (
                                        <div className="market-snapshot__local-deal-feature-group" key={group.category}>
                                          <h5>{group.category}</h5>
                                          <p>{group.items.join(' · ')}</p>
                                        </div>
                                      ))}
                                    </div>
                                  </details>
                                )}
                              </div>
                            )}
                            {!match.unit.isNew && (
                              <dl>
                                {match.unit.owners !== undefined && <div><dt>Previous owners</dt><dd>{match.unit.owners}</dd></div>}
                                {match.unit.accidents !== undefined && <div><dt>Reported accidents</dt><dd>{match.unit.accidents}</dd></div>}
                                {match.unit.titleStatus && <div><dt>Title status</dt><dd>{match.unit.titleStatus}</dd></div>}
                                {match.unit.serviceRecords !== undefined && <div><dt>Service records</dt><dd>{match.unit.serviceRecords}</dd></div>}
                              </dl>
                            )}
                            {featureGroups.length === 0 && match.unit.isNew && <p>No equipment details were provided with this listing.</p>}
                            {!match.unit.isNew && featureGroups.length === 0 && match.unit.owners === undefined && match.unit.accidents === undefined && !match.unit.titleStatus && match.unit.serviceRecords === undefined && <p>Vehicle history details were not provided with this listing.</p>}
                          </section>
                          <section className="market-snapshot__local-deal-details-section">
                            <h4>Dealer and listing</h4>
                            <p className="market-snapshot__local-deal-details-dealer">{match.dealer.name}</p>
                            <p>{[match.dealer.address, `${match.dealer.city}, ${match.dealer.state} ${match.dealer.zipCode}`].filter(Boolean).join(' · ')}</p>
                            {match.dealer.rating > 0 && <p>{match.dealer.rating.toFixed(1)} stars{match.dealer.reviewCount > 0 ? ` · ${match.dealer.reviewCount.toLocaleString()} reviews` : ''}</p>}
                            <a href={`tel:${match.dealer.phone}`}>{match.dealer.phone}</a>
                            <a href={listingUrl} target="_blank" rel="noopener noreferrer">Open full listing</a>
                          </section>
                        </div>
                      </div>
                    )}
                    </Fragment>
                  );
                })}
                {visibleLocalMatches.length === 0 && (
                  <div className="market-snapshot__local-deals-empty">{renderLocalFilterEmptyState()}</div>
                )}
              </div>
              </div>
              {experience === 'unified' && inventoryChart}
              </>
              )}
              {comparedLocalMatches.length > 0 && (
                <section id={`${idPrefix}-compare-tray`} className="market-snapshot__compare-tray" aria-label="Compare selected local vehicles">
                  <div className="market-snapshot__compare-tray-heading">
                    <div>
                      <h3>Compare listings</h3>
                      <p>
                        {comparedLocalMatches.length === 1
                          ? 'Add one more car to compare price, mileage, and dealer distance side by side.'
                          : `Comparing ${comparedLocalMatches.length} of 3 cars across price, mileage, time on lot, and dealer distance.`}
                      </p>
                    </div>
                    <button type="button" onClick={() => setCompareLocalMatches([])}>Clear all</button>
                  </div>
                  <div className="market-snapshot__compare-grid">
                    {comparedLocalMatches.map((match, matchIndex) => {
                      const key = `${getLocalDealKey(match)}-${matchIndex}`;
                      const reportedHistory = [
                        match.unit.owners !== undefined ? `${match.unit.owners} owner${match.unit.owners === 1 ? '' : 's'} reported` : 'Owner count not reported',
                        match.unit.accidents !== undefined
                          ? match.unit.accidents === 0 ? 'No accidents reported' : `${match.unit.accidents} accident${match.unit.accidents === 1 ? '' : 's'} reported`
                          : 'Accident history not reported',
                        match.unit.titleStatus ? `${match.unit.titleStatus} title reported` : 'Title status not reported',
                      ];
                      return (
                        <article className="market-snapshot__compare-card" key={key}>
                          <OptimizedImage
                            src={match.unit.imageUrl ?? match.unit.imageUrls?.[0] ?? ''}
                            alt={`${getVehicleMatchTitle(match)} listing photo`}
                            aspectRatio="16/9"
                            wrapperClassName="market-snapshot__compare-photo"
                          />
                          <div className="market-snapshot__compare-card-top">
                            <strong>{match.dealer.name}</strong>
                            <button type="button" aria-label={`Remove ${getVehicleMatchTitle(match)} from comparison`} onClick={() => toggleCompareLocalMatch(match)}>Remove</button>
                          </div>
                          <p>{getMatchTrimLabel(match) || match.unit.trim} · {getConditionLabel(match)}</p>
                          <dl>
                            <div><dt>Price</dt><dd>{formatPrice(match.unit.price)}</dd></div>
                            <div><dt>{isUsed ? 'Mileage' : 'Reported MSRP'}</dt><dd>{isUsed ? formatMileageValue(match.unit.mileage) : match.unit.msrp && match.unit.msrp > 0 ? formatPrice(match.unit.msrp) : 'Not reported'}</dd></div>
                            <div><dt>Price context</dt><dd>{getMatchPriceContext(match, market.averagePrice)}</dd></div>
                            <div><dt>Distance</dt><dd>{match.dealer.distance !== undefined ? `${match.dealer.distance.toFixed(1)} mi` : 'Unavailable'}</dd></div>
                            <div><dt>Days on lot</dt><dd>{match.unit.daysOnLot !== undefined ? `${match.unit.daysOnLot} days` : 'Not reported'}</dd></div>
                            {!isUsed && match.unit.msrp !== undefined && <div><dt>Discount vs. MSRP</dt><dd>{match.unit.msrp >= match.unit.price ? `${formatPrice(match.unit.msrp - match.unit.price)} off` : `${formatPrice(match.unit.price - match.unit.msrp)} over`}</dd></div>}
                            {isUsed && <div><dt>History</dt><dd>{reportedHistory.length ? reportedHistory.join(' · ') : 'Not reported'}</dd></div>}
                          </dl>
                          <a href={getListingUrl(match)} target="_blank" rel="noopener noreferrer">View listing</a>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}
              </div>
            </div>
          )}

          {variant === 'full' && (
            <div className="market-snapshot__actions">
              <Button
                variant="outline"
                size="small"
                className="market-snapshot__action market-snapshot__action--outline"
                onClick={onSeeLocalInventory}
              >
                Shop All {vehicle.make} {vehicle.model}
              </Button>
            </div>
          )}

          {variant !== 'modal' && <nav className="market-snapshot__model-years" aria-label="Other model years">
            <span className="market-snapshot__model-years-label">Buying climate by model year</span>
            <span className="market-snapshot__model-years-description">Select a year to see the local market snapshot for each model year.</span>
            <div className="market-snapshot__model-years-list">
              {modelYearOptions.map(({ year, count }) => {
                const isCurrentYear = year === modelYear;
                const yearPath = `/${year}/${toVehicleSlug(vehicle.make)}/${toVehicleSlug(vehicle.model)}`;
                const status = getModelYearStatus(count);
                const yearLabel = `${year} ${status}`;

                return isCurrentYear ? (
                  <span key={year} className={`market-snapshot__model-year market-snapshot__model-year--${status.toLowerCase()} market-snapshot__model-year--active`} aria-current="page" aria-label={yearLabel}>
                    {year} <strong>{status}</strong>
                  </span>
                ) : (
                  <Link key={year} to={yearPath} className={`market-snapshot__model-year market-snapshot__model-year--${status.toLowerCase()}`} aria-label={yearLabel}>
                    {year} <strong>{status}</strong>
                  </Link>
                );
              })}
            </div>
          </nav>}

          {variant === 'full' && (
            <Button
              variant="primary"
              size="medium"
              fullWidth
              className="market-snapshot__opportunities-link"
              onClick={onSeeLocalInventory}
            >
              Explore the in-depth Local Market Hub
            </Button>
          )}
        </section>

        {experience === 'unified' && localDealMaxPrice !== null && currentLocationZipCode && (
          <BudgetCrossShop
            vehicle={vehicle}
            zipCode={currentLocationZipCode}
            radiusMiles={radiusMiles}
            budgetCap={localDealMaxPrice}
            budgetMode={searchParams.get('budgetMode')}
            budgetAmount={searchParams.get('budgetAmount')}
            currentInventory={liveInventory}
          />
        )}

        <div className="market-snapshot__details-content" hidden>
          <details>
            <summary>
            <span>
              <strong>More market details</strong>
              <em>Buying guidance, price details, and comparable listings</em>
            </span>
            <span className="market-snapshot__details-icon" aria-hidden="true" />
            </summary>

          <div className="market-snapshot__details-content">
            <section className="market-snapshot__expert-tips" aria-labelledby={`${idPrefix}-expert-tips-title`}>
              <div className="market-snapshot__expert-tips-intro">
                <div className="market-snapshot__expert-tips-header">
                  <span className="market-snapshot__expert-tips-seal" aria-hidden="true" />
                  <h3 id={`${idPrefix}-expert-tips-title`}>C/D Expert Tips</h3>
                </div>
              </div>

              <ol className="market-snapshot__expert-tips-list">
                <li className="market-snapshot__expert-tips-item">
                  <span className="market-snapshot__expert-tips-index" aria-hidden="true">1</span>
                  <div>
                    <h4>Compare the asking range</h4>
                    <p><strong>{buyerGuidance.position}.</strong> {buyerGuidance.positionCopy}</p>
                  </div>
                </li>
                <li className="market-snapshot__expert-tips-item">
                  <span className="market-snapshot__expert-tips-index" aria-hidden="true">2</span>
                  <div>
                    <h4>Check the listing details</h4>
                    <p>Compare the exact trim and equipment, then review history, availability, and reported price changes with the seller.</p>
                  </div>
                </li>
                <li className="market-snapshot__expert-tips-item">
                  <span className="market-snapshot__expert-tips-index" aria-hidden="true">3</span>
                  <div>
                    <h4>Control the final number</h4>
                    <p>
                      Request an itemized out-the-door price and check taxes, fees, add-ons, incentives, and financing separately.
                    </p>
                  </div>
                </li>
              </ol>
            </section>

            <div className="market-snapshot__decision market-snapshot__decision--details">
              <div className="market-snapshot__decision-main">
                <h3>Bottom Line</h3>
                <p>
                  {formatPrice(askingPrice)} asking price is {priceRelationshipCopy.toLowerCase()}. {bottomLineDetailCopy}
                </p>
                <div className="market-snapshot__bottom-line-evidence">
                  <div>
                    <p className="market-snapshot__section-kicker">Why this price?</p>
                    <p>{market.inventoryCount} comparable listings, {whyPriceFactors}.</p>
                  </div>
                  <div>
                    <p className="market-snapshot__section-kicker">Listing coverage</p>
                    <p><strong>{listingCoverageLabel}</strong>. {listingCoverageCopy}</p>
                  </div>
                </div>
              </div>
            </div>

            {prioritizedMatches.length > 0 ? (
              <section className="market-snapshot__matches" aria-labelledby={`${idPrefix}-matches-title`}>
                <div className="market-snapshot__matches-head">
                  <h3 id={`${idPrefix}-matches-title`}>Closest comparable listings</h3>
                  <p>
                    {comparablePriceSummary} {leadRecommendationCopy}
                  </p>
                </div>

                <div className="market-snapshot__vehicle-picks" role="list">
                  {prioritizedMatches.map((match, index) => {
                    const signalBadges = getVehicleSignalBadges({
                      match,
                      averagePrice: market.averagePrice,
                      averageMileage: statistics.averageMileage,
                    });
                    const vehicleTitle = `${match.unit.year} ${match.unit.make} ${match.unit.model}`;
                    const trimLabel = getMatchTrimLabel(match);
                    const comparablePrice = comparableAskingPrices.get(getLocalDealKey(match));
                    const comparableFitLabel = getComparableFitLabel({ match, leadMatch, vehicle, index });
                    const qualitySignals = getVehicleQualitySignals({
                      match,
                      averageMileage: statistics.averageMileage,
                    });

                    return (
                      <article
                        key={`${match.dealer.id}-${match.unit.year}-${match.unit.trim}-${match.unit.price}`}
                        className={`market-snapshot__vehicle-pick ${index === 0 ? 'market-snapshot__vehicle-pick--lead' : ''}`}
                        role="listitem"
                      >
                        <a
                          className="market-snapshot__vehicle-pick-media-link"
                          href={getListingUrl(match)}
                          aria-label={`View listing for ${getVehicleMatchTitle(match)}`}
                        >
                          <OptimizedImage
                            src={vehicle.image}
                            alt={getVehicleMatchTitle(match)}
                            aspectRatio="4/3"
                            wrapperClassName="market-snapshot__vehicle-pick-media"
                          />
                          {index === 0 && <span className="market-snapshot__best-match">{leadRecommendationLabel}</span>}
                        </a>

                        <div className="market-snapshot__vehicle-pick-body">
                          <div className="market-snapshot__vehicle-pick-topline">
                            <span className="market-snapshot__comparison-copy">
                              <strong>{comparableFitLabel}</strong>
                              <em>{match.valueRankable ? `${comparablePrice?.count ?? 0} local comparables` : 'Limited comparison data'}</em>
                            </span>
                            <strong>{formatPrice(match.unit.price)}</strong>
                          </div>

                          <div className="market-snapshot__vehicle-pick-title">
                            <h4>{vehicleTitle}{trimLabel ? ` ${trimLabel}` : ''}</h4>
                            {qualitySignals.length > 0 && (
                              <div className="market-snapshot__quality-signals" aria-label="Vehicle quality signals">
                                {qualitySignals.map((signal) => (
                                  <span key={signal}>{signal}</span>
                                ))}
                              </div>
                            )}
                          </div>

                          <dl className="market-snapshot__vehicle-pick-metrics">
                            <div>
                              <dt>{isUsed ? 'Mileage' : 'MSRP'}</dt>
                              <dd>{isUsed ? formatMileageValue(match.unit.mileage) : formatPrice(getDisplayMsrp(match))}</dd>
                            </div>
                            <div>
                              <dt>Dealer</dt>
                              <dd>{match.dealer.name}</dd>
                            </div>
                            <div>
                              <dt>Distance</dt>
                              <dd>{match.dealer.distance !== undefined ? `${match.dealer.distance.toFixed(1)} mi` : 'Unavailable'}</dd>
                            </div>
                            <div>
                              <dt>Days on Lot</dt>
                              <dd>{match.unit.daysOnLot !== undefined ? `${match.unit.daysOnLot} days` : 'Unavailable'}</dd>
                            </div>
                          </dl>

                          <div className="market-snapshot__vehicle-pick-footer">
                            <div className="market-snapshot__vehicle-pick-badges" aria-label="Vehicle signals">
                              <Badge variant={match.unit.isNew ? 'info' : 'neutral'}>{getConditionLabel(match)}</Badge>
                              {signalBadges.map((badge) => (
                                <Badge key={badge.label} variant={badge.variant}>
                                  {badge.label}
                                </Badge>
                              ))}
                            </div>
                            <a className="market-snapshot__vehicle-pick-cta" href={getListingUrl(match)}>
                              {index === 0 ? 'View This Car' : 'Compare'}
                            </a>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>

                <button type="button" className="market-snapshot__all-results" onClick={onSeeLocalInventory}>
                  See all local matches
                </button>
              </section>
            ) : (
              <article className="market-snapshot__empty">
                <h3>No matching vehicles in this distance</h3>
                <p>Try a wider search radius or another market to see comparable local listings.</p>
              </article>
            )}

            <p className="market-snapshot__methodology">
              Estimated from modeled listings for this vehicle and selected area. Prices exclude taxes and fees; availability may change.
            </p>
          </div>
          </details>
        </div>
      </div>
    </section>

    <SignInToSaveModal
      isOpen={showSaveSignInModal}
      onClose={() => setShowSaveSignInModal(false)}
      itemType="vehicle"
      itemName={savedVehicleName}
      itemImage={vehicle.image}
    />
    {mobileFilterDrawer}
    </>
  );
};

export default MarketIntelligenceSnapshot;
