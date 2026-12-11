import { type CSSProperties, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, ChevronLeft, ChevronRight, Star } from 'lucide-react';
import GoogleMapView from '../DealerLocatorMap/GoogleMapView';
import DealerCard from '../DealerLocatorMap/DealerCard';
import { DealerDetailContent } from '../DealerLocatorMap/DealerBottomSheet';
import { Badge } from '../Badge';
import { Button } from '../Button';
import { OptimizedImage } from '../OptimizedImage';
import { formatPrice } from '../../services/dealerService';
import buySignalStrongIcon from '../../assets/market-intelligence/buy-signal-strong.svg';
import buySignalFairIcon from '../../assets/market-intelligence/buy-signal-fair.svg';
import buySignalWeakIcon from '../../assets/market-intelligence/buy-signal-weak.svg';
import buySignalLimitedIcon from '../../assets/market-intelligence/buy-signal-limited.svg';
import factorInfoIcon from '../../assets/market-intelligence/info.svg';
import {
  geocodeMarketLocationFromZip,
  getVehicleMarketInventory,
  type DealerRadius,
  type MarketLocation,
  type MarketInventoryMatch,
  type VehicleMarketStatistics,
} from '../../services/marketIntelligenceService';
import type { LiveInventoryResponse } from '../../services/liveInventoryService';
import type { Vehicle } from '../../services/vehicleService';
import './MarketIntelligenceSnapshot.css';

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const GOOGLE_MAPS_MAP_ID = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID';

interface MarketIntelligenceSnapshotProps {
  vehicle: Vehicle;
  location: MarketLocation;
  radiusMiles: DealerRadius;
  onLocationChange: (location: MarketLocation) => void;
  onRadiusChange: (radiusMiles: DealerRadius) => void;
  onSeeLocalInventory: () => void;
  liveInventory?: LiveInventoryResponse | null;
  liveInventoryStatus?: 'loading' | 'ready' | 'error';
  showLocalComparison?: boolean;
  /**
   * 'full' shows the four market factor cards above the price comparison.
   * 'compact' drops them so the price comparison graphic carries the market read.
   */
  variant?: MarketSnapshotVariant;
  idPrefix?: string;
  /** Controls the current, decision-support, or unified inventory presentation. */
  experience?: MarketSnapshotExperience;
}

export type MarketSnapshotVariant = 'full' | 'compact' | 'modal';
export type MarketSnapshotExperience = 'current' | 'decision-support' | 'unified';

const DEALER_RADIUS_OPTIONS: DealerRadius[] = [10, 25, 50, 75];
type LocalDealSort = 'deal' | 'price' | 'savings' | 'distance' | 'mileage' | 'days';
type LocalDealPriceFilter = 'any' | 'at-or-under-market' | 'below-target' | 'great-price';
type LocalDealQualityFilter = 'all' | 'one-owner' | 'no-accidents' | 'under-30000-miles';
type LocalDealDaysFilter = 'any' | 'under-30' | '30-60' | 'over-60' | 'not-reported';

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

interface ZipInputState {
  sourceZipCode: string;
  value: string;
  error: string;
}

interface PriceAssessment {
  label: 'Great Price' | 'Good Price' | 'Fair Market Price' | 'Over Market';
  copy: string;
  tone: 'opportunity' | 'market' | 'over';
}

interface BuyerGuidance {
  targetCopy: string;
  closeCopy: string;
  position: 'Strong' | 'Moderate' | 'Limited';
  positionCopy: string;
  openingOffer?: string;
}

const formatMileageValue = (mileage?: number) =>
  mileage !== undefined ? `${mileage.toLocaleString()} mi` : 'New';

const formatPriceDelta = (amount: number) =>
  formatPrice(Math.round(amount / 100) * 100);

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
  const amountBelowTarget = Math.max(0, targetLow - askingPrice);
  const amountOverTarget = Math.max(0, askingPrice - targetHigh);
  const isInsideTargetRange = askingPrice >= targetLow && askingPrice <= targetHigh;
  const priceAdvantagePercent = amountBelowTarget / askingPrice;

  if (amountBelowTarget >= 750 || priceAdvantagePercent >= 0.04) {
    return {
      label: 'Great Price',
      copy: `About ${formatPriceDelta(amountBelowTarget)} below nearby asking prices`,
      tone: 'opportunity',
    };
  }

  if (amountBelowTarget > 0) {
    return {
      label: 'Good Price',
      copy: `About ${formatPriceDelta(amountBelowTarget)} below nearby asking prices`,
      tone: 'opportunity',
    };
  }

  if (isInsideTargetRange) {
    return {
      label: 'Fair Market Price',
      copy: 'Within the typical local asking range',
      tone: 'market',
    };
  }

  return {
    label: 'Over Market',
    copy: `About ${formatPriceDelta(amountOverTarget)} above nearby asking prices`,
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

const getDealChips = ({
  match,
  averageMileage,
}: {
  match: MarketInventoryMatch;
  averageMileage?: number;
}): string[] => {
  if (match.unit.isNew) {
    return [
      getDisplayMsrp(match) > match.unit.price ? 'Priced below MSRP' : null,
      (match.unit.recentPriceDropAmount ?? 0) > 0 ? 'Price dropped' : null,
      match.unit.daysOnLot !== undefined && match.unit.daysOnLot <= 30 ? 'Newly listed' : null,
      match.unit.isCertified ? 'Certified' : null,
    ].filter(Boolean) as string[];
  }

  return [
    match.unit.accidents === 0 ? 'No accidents reported' : null,
    match.unit.owners === 1 ? 'One owner' : null,
    (match.unit.recentPriceDropAmount ?? 0) > 0 ? 'Price dropped' : null,
    match.unit.carfaxScore ? 'Free history report' : null,
    averageMileage !== undefined && (match.unit.mileage ?? Number.POSITIVE_INFINITY) < averageMileage
      ? 'Low mileage'
      : null,
  ].filter(Boolean) as string[];
};

const getBottomLineCopy = (assessment: PriceAssessment, hasHistoryRisk: boolean) => {
  if (assessment.label === 'Great Price') {
    if (hasHistoryRisk) {
      return 'Bottom line: The price is strong, but check the vehicle history before treating it as a good buy.';
    }

    return 'Bottom line: This looks like a good buy at the current asking price.';
  }

  if (assessment.label === 'Good Price') {
    if (hasHistoryRisk) {
      return 'Bottom line: This is priced well, but the history should drive the final decision.';
    }

    return 'Bottom line: This is priced better than similar local listings.';
  }

  if (assessment.label === 'Fair Market Price') {
    return 'Bottom line: This price is in line with nearby asking prices.';
  }

  return 'Bottom line: This looks high compared with nearby asking prices, so compare carefully and negotiate.';
};

const getBuyerGuidance = ({
  askingPrice,
  targetLow,
  targetHigh,
  priceAssessment,
  negotiationLeverage,
}: {
  askingPrice: number;
  targetLow: number;
  targetHigh: number;
  priceAssessment: PriceAssessment;
  negotiationLeverage: 'High' | 'Moderate' | 'Low';
}): BuyerGuidance => {
  const targetMidpoint = Math.round(((targetLow + targetHigh) / 2) / 100) * 100;

  if (priceAssessment.tone === 'opportunity') {
    return {
      targetCopy: `At or below ${formatPrice(askingPrice)}`,
      closeCopy: `I'd aim to close around ${formatPrice(askingPrice)}. It is already below the typical local asking range.`,
      position: negotiationLeverage === 'Low' ? 'Moderate' : 'Strong',
      positionCopy: 'The current price is already favorable. Ask the dealer to itemize the out-the-door price before you commit.',
    };
  }

  if (priceAssessment.tone === 'market') {
    return {
      targetCopy: formatPriceRange(targetLow, targetHigh),
      closeCopy: `I'd aim to stay near ${formatPrice(targetMidpoint)} or lower.`,
      position: negotiationLeverage === 'High' ? 'Strong' : 'Moderate',
      positionCopy: 'The asking price is in line with nearby listings, but local supply and lot age may still give you room to negotiate.',
      openingOffer: negotiationLeverage !== 'Low' ? formatPrice(targetLow) : undefined,
    };
  }

  return {
    targetCopy: formatPriceRange(targetLow, targetHigh),
    closeCopy: `I'd try to bring this closer to ${formatPrice(targetHigh)} before moving forward.`,
    position: negotiationLeverage === 'High' ? 'Moderate' : 'Limited',
    positionCopy: 'The asking price is above the typical local range, so use comparable listings as your negotiation anchor.',
    openingOffer: formatPrice(targetHigh),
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

const getLocalDealKey = ({ dealer, unit }: MarketInventoryMatch) =>
  [
    dealer.id,
    unit.year,
    unit.make,
    unit.model,
    unit.trim,
    unit.price,
    unit.msrp ?? 'msrp',
    dealer.distance ?? 'distance',
  ].join('-');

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
    badges.push({ label: 'Great Price', variant: 'success' });
  } else if (isGoodOrGreatPrice(match, averagePrice)) {
    badges.push({ label: 'Good Price', variant: 'success' });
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

const getMatchScore = ({
  match,
  averagePrice,
  averageMileage,
  condition,
}: {
  match: MarketInventoryMatch;
  averagePrice: number;
  averageMileage?: number;
  condition: 'new' | 'used';
}) => {
  const daysOnLot = match.unit.daysOnLot ?? 0;
  let score = 68;

  if (isGreatPrice(match, averagePrice)) score += 13;
  else if (isGoodOrGreatPrice(match, averagePrice)) score += 9;

  if (condition === 'used') {
    if (match.unit.accidents === 0) score += 8;
    if (match.unit.owners === 1) score += 5;
    if (match.unit.carfaxScore) score += 4;
    if (averageMileage !== undefined && (match.unit.mileage ?? Number.POSITIVE_INFINITY) < averageMileage) score += 6;
  } else {
    if (daysOnLot >= 30) score += 6;
    if (daysOnLot <= 14) score += 4;
  }

  if ((match.unit.recentPriceDropAmount ?? 0) > 0) score += 3;
  return Math.min(score, 96);
};

const getPrioritizedMatches = ({
  matches,
  averagePrice,
  averageMileage,
  condition,
  limit = 3,
}: {
  matches: MarketInventoryMatch[];
  averagePrice: number;
  averageMileage?: number;
  condition: 'new' | 'used';
  limit?: number;
}) => {
  return [...matches]
    .sort((a, b) => {
      const bScore = getMatchScore({ match: b, averagePrice, averageMileage, condition });
      const aScore = getMatchScore({ match: a, averagePrice, averageMileage, condition });
      if (bScore !== aScore) return bScore - aScore;
      if (condition === 'used') {
        return (a.unit.mileage ?? Number.POSITIVE_INFINITY) - (b.unit.mileage ?? Number.POSITIVE_INFINITY);
      }
      return a.unit.price - b.unit.price;
    })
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

const getRankedDisplayScore = (score: number, index: number) => {
  if (index === 0) return score;
  return Math.max(70, Math.min(score, 95 - index * 4));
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

const getBuySignal = ({
  priceTone,
  inventoryLabel,
  demandLabel,
}: {
  priceTone: PriceAssessment['tone'];
  inventoryLabel: string;
  demandLabel: string;
}) => {
  const score =
    (priceTone === 'opportunity' ? 2 : priceTone === 'market' ? 1 : 0) +
    (inventoryLabel === 'High' ? 2 : inventoryLabel === 'Moderate' ? 1 : 0) +
    (demandLabel === 'Soft' ? 2 : demandLabel === 'Moderate' ? 1 : 0);

  if (score >= 4) return { label: 'Strong', level: 3 };
  if (score >= 2) return { label: 'Average', level: 2 };
  return { label: 'Limited', level: 1 };
};

const MarketIntelligenceSnapshot = ({
  vehicle,
  location,
  radiusMiles,
  onLocationChange,
  onRadiusChange,
  onSeeLocalInventory,
  liveInventory = null,
  liveInventoryStatus = 'loading',
  showLocalComparison = true,
  variant = 'full',
  idPrefix = 'market-snapshot',
  experience = 'current',
}: MarketIntelligenceSnapshotProps) => {
  const showFactorGrid = variant !== 'compact';
  const zipErrorId = useId();
  const factorHelpId = useId();
  const currentLocationZipCode = location.zipCode ?? '';
  const [zipInput, setZipInput] = useState<ZipInputState>({
    sourceZipCode: currentLocationZipCode,
    value: currentLocationZipCode,
    error: '',
  });
  const [isResolvingZip, setIsResolvingZip] = useState(false);
  const [activeLocalDealKey, setActiveLocalDealKey] = useState<string | null>(null);
  const [activeInventoryChartDealKey, setActiveInventoryChartDealKey] = useState<string | null>(null);
  const [pinnedInventoryChartDealKey, setPinnedInventoryChartDealKey] = useState<string | null>(null);
  const [activeChartImageIndex, setActiveChartImageIndex] = useState(0);
  const [hasActiveChartImageError, setHasActiveChartImageError] = useState(false);
  const [localDealSort, setLocalDealSort] = useState<LocalDealSort>(() => (
    experience === 'unified' ? 'deal' : 'price'
  ));
  const [localDealTrim, setLocalDealTrim] = useState('all');
  const [localDealPriceFilter, setLocalDealPriceFilter] = useState<LocalDealPriceFilter>('any');
  const [localDealQualityFilter, setLocalDealQualityFilter] = useState<LocalDealQualityFilter>('all');
  const [localDealDaysFilter, setLocalDealDaysFilter] = useState<LocalDealDaysFilter>('any');
  const [activeModalView, setActiveModalView] = useState<'overview' | 'listings' | 'chart' | 'map'>(() => (
    experience === 'unified' ? 'map' : 'overview'
  ));
  const [selectedMapDealerId, setSelectedMapDealerId] = useState<string | null>(null);
  const [hoveredMapDealerId, setHoveredMapDealerId] = useState<string | null>(null);
  const [compareLocalDealKeys, setCompareLocalDealKeys] = useState<string[]>([]);
  const [showAllLocalMatches, setShowAllLocalMatches] = useState(false);
  const activeLocalDealTimeoutRef = useRef<number | null>(null);
  const inventoryChartTimeoutRef = useRef<number | null>(null);
  const zipLookupRequestRef = useRef(0);
  const dealsScrollerRef = useRef<HTMLDivElement>(null);
  const zipCode = zipInput.sourceZipCode === currentLocationZipCode ? zipInput.value : currentLocationZipCode;
  const zipError = zipInput.sourceZipCode === currentLocationZipCode ? zipInput.error : '';

  useEffect(() => () => {
    if (activeLocalDealTimeoutRef.current !== null) {
      window.clearTimeout(activeLocalDealTimeoutRef.current);
    }
    if (inventoryChartTimeoutRef.current !== null) {
      window.clearTimeout(inventoryChartTimeoutRef.current);
    }
  }, []);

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
    if (activeLocalDealTimeoutRef.current !== null) {
      window.clearTimeout(activeLocalDealTimeoutRef.current);
      activeLocalDealTimeoutRef.current = null;
    }
    setPinnedInventoryChartDealKey(localDealKey);
    setActiveInventoryChartDealKey(localDealKey);
    setActiveLocalDealKey(localDealKey);
  };

  const dismissInventoryChartDeal = () => {
    setPinnedInventoryChartDealKey(null);
    setActiveInventoryChartDealKey(null);
    setActiveLocalDealKey(null);
  };

  const cycleInventoryChartDealerListing = (offset: -1 | 1) => {
    if (!activeChartPoint) return;
    const dealerMatches = localChartPoints.filter(({ match }) => match.dealer.id === activeChartPoint.match.dealer.id);
    if (dealerMatches.length < 2) return;
    const currentIndex = dealerMatches.findIndex(({ key }) => key === activeChartPoint.key);
    const nextPoint = dealerMatches[(currentIndex + offset + dealerMatches.length) % dealerMatches.length];
    pinInventoryChartDeal(nextPoint.key);
  };

  const showInventoryChartDeal = (localDealKey: string) => {
    if (pinnedInventoryChartDealKey && pinnedInventoryChartDealKey !== localDealKey) return;
    if (inventoryChartTimeoutRef.current !== null) {
      window.clearTimeout(inventoryChartTimeoutRef.current);
      inventoryChartTimeoutRef.current = null;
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
  const marketDataSourceCopy = market.dataSource === 'live'
    ? `Live dealer listings · Updated ${market.fetchedAt ? new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(market.fetchedAt)) : 'recently'}`
    : liveInventoryStatus === 'loading'
      ? 'Sample preview · checking available live listings'
      : liveInventoryStatus === 'error'
        ? 'Sample preview · live inventory feed unavailable'
        : isUsed
          ? 'Sample preview · live used vehicle history is not connected'
          : 'Sample preview · no live listings returned for this area';
  const prioritizedMatches = getPrioritizedMatches({
    matches: market.matches,
    averagePrice: market.averagePrice,
    averageMileage: statistics.averageMileage,
    condition: market.condition,
  });
  const leadMatch = isUsed
    ? prioritizedMatches[0]
    : market.bestPriceMatch ?? prioritizedMatches[0];
  const plottedMatchesBase = getPrioritizedMatches({
    matches: market.matches,
    averagePrice: market.averagePrice,
    averageMileage: statistics.averageMileage,
    condition: market.condition,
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
  const buySignalInventoryLabel = inventoryLabel === 'High Supply' ? 'High' : inventoryLabel;
  const buySignal = getBuySignal({
    priceTone: priceAssessment.tone,
    inventoryLabel: buySignalInventoryLabel,
    demandLabel,
  });
  const priceRelationshipCopy = getPriceRelationshipCopy({ askingPrice, targetLow, targetHigh });
  const hasHistoryRisk = isUsed && Boolean(leadMatch) && (
    (leadMatch?.unit.accidents ?? 0) > 0 ||
    (leadMatch?.unit.titleStatus !== undefined && leadMatch.unit.titleStatus !== 'Clean')
  );
  const leadDaysOnLot = leadMatch?.unit.daysOnLot ?? market.averageDaysOnLot;
  const hasLeadPriceDrop = (leadMatch?.unit.recentPriceDropAmount ?? 0) > 0;
  const hasHighNegotiationLeverage = leadDaysOnLot >= 90 || (leadDaysOnLot >= 45 && (hasLeadPriceDrop || demandLabel === 'Soft'));
  const hasModerateNegotiationLeverage = leadDaysOnLot >= 30 || hasLeadPriceDrop || demandLabel === 'Soft';
  const negotiationLeverage = hasHighNegotiationLeverage ? 'High' : hasModerateNegotiationLeverage ? 'Moderate' : 'Low';
  const recommendationSignals = getRecommendationSignals({
    match: leadMatch,
    averageMileage: statistics.averageMileage,
    demandLabel,
    inventoryLabel,
    isUsed,
  });
  const recommendationSignalCopy = recommendationSignals.join(', ');
  const leadRecommendationLabel = isUsed
    ? 'Best Value Match'
    : priceAssessment.tone === 'opportunity'
      ? 'Best Local Deal'
      : priceAssessment.tone === 'over'
        ? 'Best Available Match'
        : 'Best Balanced Match';
  const leadMarkerLabel = isUsed ? 'Best value' : 'Best price';
  const leadDotLabel = isUsed ? 'Best value' : 'Best local deal';
  const chartDescription = isUsed
    ? 'Representative matches. Best value balances price, mileage, history, and days on lot.'
    : 'Representative matches. Best price is the lowest comparable local listing for this trim.';
  const leadRecommendationCopy = priceAssessment.tone === 'over'
    ? `${leadRecommendationLabel} because of ${recommendationSignalCopy}, even though it is above the typical local range.`
    : `${leadRecommendationLabel} based on ${recommendationSignalCopy}.`;
  const buyerGuidance = getBuyerGuidance({
    askingPrice,
    targetLow,
    targetHigh,
    priceAssessment,
    negotiationLeverage,
  });
  const bottomLineCopy = getBottomLineCopy(priceAssessment, hasHistoryRisk);
  const bottomLineDetailCopy = bottomLineCopy.replace(/^Bottom line:\s*/, '');
  const confidenceLabel = market.inventoryCount >= 24 ? 'High' : market.inventoryCount >= 10 ? 'Moderate' : 'Limited';
  const confidenceCopy = `Based on ${market.inventoryCount} comparable local listings within ${radiusMiles} miles.`;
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
        ? `${statistics.goodGreatPriceCount} local matches are priced to move`
        : null,
  ].filter(Boolean) as string[];
  const modelYear = parseInt(vehicle.year, 10);
  const getModelYearStatus = (count: number) => count >= 24 ? 'Strong' : count >= 10 ? 'Fair' : 'Weak';
  const trendOrMileageFactor: FactorItem = isUsed
    ? {
        label: 'Typical Mileage',
        value: statistics.averageMileage !== undefined
          ? `${Math.round(statistics.averageMileage).toLocaleString()} mi`
          : '—',
        description: statistics.lowMileage !== undefined && statistics.highMileage !== undefined
          ? `Range ${Math.round(statistics.lowMileage).toLocaleString()} to ${Math.round(statistics.highMileage).toLocaleString()} mi`
          : 'Local mileage unavailable',
        help: {
          why: 'Used-car prices only make sense when you also account for how many miles are on the car.',
          action: 'Compare mileage against the typical local listing before judging the price.',
        },
      }
    : {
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
    isUsed
      ? { ...trendOrMileageFactor, indicatorTone: 'success' }
      : trendOrMileageFactor,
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

  const limitedLocalInventory = market.inventoryCount <= 3;
  const buySignalIcon = limitedLocalInventory
    ? buySignalLimitedIcon
    : buySignal.level === 3
      ? buySignalStrongIcon
      : buySignal.level === 2
        ? buySignalFairIcon
        : buySignalWeakIcon;
  const modelYearOptions = Array.from({ length: 5 }, (_, index) => {
    const year = modelYear - 4 + index;
    const count = year === modelYear ? statistics.currentYearCount
      : year === modelYear - 1 ? statistics.previousYearCount
        : year === modelYear - 2 ? statistics.twoYearsAgoCount
          : 0;
    return { year, count };
  });

  const strongDeals = plottedMatches
    .map((match) => ({ match, chips: getDealChips({ match, averageMileage: statistics.averageMileage }) }))
    .filter(({ match, chips }) => match.unit.price <= targetHigh && chips.length >= 2)
    .sort((a, b) => a.match.unit.price - b.match.unit.price)
    .slice(0, 8);

  const localDealTrims = Array.from(new Set(market.matches.map((match) => getMatchTrimLabel(match) || match.unit.trim)));
  const sortedLocalMatches = [...market.matches]
    .filter((match) => localDealTrim === 'all' || (getMatchTrimLabel(match) || match.unit.trim) === localDealTrim)
    .filter((match) => localDealPriceFilter === 'any'
      || (localDealPriceFilter === 'at-or-under-market' && match.unit.price <= market.averagePrice)
      || (localDealPriceFilter === 'below-target' && match.unit.price <= targetHigh)
      || (localDealPriceFilter === 'great-price' && getPriceBandTone({ price: match.unit.price, targetLow, targetHigh }) === 'great'))
    .filter((match) => localDealQualityFilter === 'all'
      || (localDealQualityFilter === 'one-owner' && match.unit.owners === 1)
      || (localDealQualityFilter === 'no-accidents' && match.unit.accidents === 0)
      || (localDealQualityFilter === 'under-30000-miles' && (match.unit.mileage ?? Infinity) <= 30000))
    .filter((match) => localDealDaysFilter === 'any'
      || (localDealDaysFilter === 'under-30' && match.unit.daysOnLot !== undefined && match.unit.daysOnLot < 30)
      || (localDealDaysFilter === '30-60' && match.unit.daysOnLot !== undefined && match.unit.daysOnLot >= 30 && match.unit.daysOnLot <= 60)
      || (localDealDaysFilter === 'over-60' && match.unit.daysOnLot !== undefined && match.unit.daysOnLot > 60)
      || (localDealDaysFilter === 'not-reported' && match.unit.daysOnLot === undefined))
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
        const aSavings = isUsed ? market.averagePrice - a.unit.price : getDisplayMsrp(a) - a.unit.price;
        const bSavings = isUsed ? market.averagePrice - b.unit.price : getDisplayMsrp(b) - b.unit.price;
        return bSavings - aSavings;
      }
      return a.unit.price - b.unit.price;
    });
  const visibleLocalMatches = showAllLocalMatches ? sortedLocalMatches : sortedLocalMatches.slice(0, 3);
  const hiddenLocalMatchCount = Math.max(0, sortedLocalMatches.length - visibleLocalMatches.length);
  const chartMetricLabel = isUsed ? 'Mileage' : 'Savings vs. MSRP';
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
  const localChartPoints = sortedLocalMatches.map((match) => {
    const metricValue = isUsed ? match.unit.mileage : (match.unit.msrp && match.unit.msrp > 0 ? match.unit.msrp - match.unit.price : undefined);
    const pricePercent = getPercentWithinRange(match.unit.price, chartPriceMinimum, chartPriceMaximum);
    const metricPercent = metricValue === undefined
      ? 0
      : getPercentWithinRange(metricValue, chartMetricMinimum, chartMetricMaximum);
    return {
      match,
      metricValue,
      left: 10 + pricePercent * 0.84,
      top: 9 + (100 - metricPercent) * 0.77,
      tone: getPriceBandTone({ price: match.unit.price, targetLow, targetHigh }),
      key: getLocalDealKey(match),
    };
  });
  const activeChartPoint = localChartPoints.find(({ key }) => key === activeInventoryChartDealKey);
  const activeChartImages = activeChartPoint
    ? Array.from(new Set([...(activeChartPoint.match.unit.imageUrls ?? []), activeChartPoint.match.unit.imageUrl].filter((image): image is string => Boolean(image))))
    : [];
  const activeChartImageSignature = activeChartImages.join('|');
  const activeChartImageUrl = activeChartImages[activeChartImageIndex];
  const activeChartDealerMatches = activeChartPoint
    ? localChartPoints.filter(({ match }) => match.dealer.id === activeChartPoint.match.dealer.id)
    : [];
  const activeChartDealerListingIndex = activeChartPoint
    ? activeChartDealerMatches.findIndex(({ key }) => key === activeChartPoint.key)
    : -1;

  useEffect(() => {
    setActiveChartImageIndex(0);
    setHasActiveChartImageError(false);
  }, [activeChartPoint?.key, activeChartImageSignature]);

  const changeActiveChartImage = (offset: number) => {
    if (activeChartImages.length < 2) return;
    setHasActiveChartImageError(false);
    setActiveChartImageIndex((current) => (current + offset + activeChartImages.length) % activeChartImages.length);
  };
  const bestOpportunityPoint = [...localChartPoints]
    .filter(({ metricValue }) => isUsed || metricValue !== undefined)
    .sort((a, b) => {
      const aOpportunity = isUsed ? market.averagePrice - a.match.unit.price : (a.match.unit.msrp ?? a.match.unit.price) - a.match.unit.price;
      const bOpportunity = isUsed ? market.averagePrice - b.match.unit.price : (b.match.unit.msrp ?? b.match.unit.price) - b.match.unit.price;
      return bOpportunity - aOpportunity;
    })[0];
  const bestOpportunityValue = bestOpportunityPoint
    ? isUsed
      ? market.averagePrice - bestOpportunityPoint.match.unit.price
      : (bestOpportunityPoint.match.unit.msrp ?? bestOpportunityPoint.match.unit.price) - bestOpportunityPoint.match.unit.price
    : 0;
  const favorableListingCount = localChartPoints.filter(({ tone }) => tone === 'great').length;
  const listingsWithoutChartMetric = localChartPoints.filter(({ metricValue }) => metricValue === undefined).length;

  useEffect(() => {
    if (pinnedInventoryChartDealKey && (
      (activeModalView !== 'chart' && !(experience === 'unified' && activeModalView === 'map')) ||
      !localChartPoints.some(({ key }) => key === pinnedInventoryChartDealKey)
    )) {
      setPinnedInventoryChartDealKey(null);
      setActiveInventoryChartDealKey(null);
      setActiveLocalDealKey(null);
    }
  }, [activeModalView, experience, localChartPoints, pinnedInventoryChartDealKey]);
  const comparedLocalMatches = compareLocalDealKeys
    .map((key) => market.matches.find((match) => getLocalDealKey(match) === key))
    .filter((match): match is MarketInventoryMatch => Boolean(match));
  const toggleCompareLocalMatch = (match: MarketInventoryMatch) => {
    const key = getLocalDealKey(match);
    setCompareLocalDealKeys((current) => current.includes(key)
      ? current.filter((item) => item !== key)
      : current.length < 3 ? [...current, key] : current);
  };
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
  const selectedMapDealer = filteredMapDealers.find((dealer) => dealer.id === selectedMapDealerId) ?? null;

  useEffect(() => {
    if (!selectedMapDealerId) return;
    const sidebar = document
      .getElementById(`${idPrefix}-local-matches`)
      ?.querySelector<HTMLElement>('.google-map-view__sidebar-content');
    if (sidebar) sidebar.scrollTop = 0;
  }, [idPrefix, selectedMapDealerId]);

  const scrollDeals = (direction: -1 | 1) => {
    const scroller = dealsScrollerRef.current;
    if (!scroller) return;
    scroller.scrollBy({ left: direction * scroller.clientWidth * 0.9, behavior: 'smooth' });
  };

  const inventoryChart = (
                <section className="market-snapshot__inventory-chart" aria-labelledby={`${idPrefix}-inventory-chart-title`}>
                  <div className="market-snapshot__inventory-chart-heading">
                    <div>
                      <h3 id={`${idPrefix}-inventory-chart-title`}>Local inventory at a glance</h3>
                      <p>Find lower prices and stronger value signals. Select a dot to keep its listing details open.</p>
                    </div>
                    <div className="market-snapshot__inventory-chart-legend" aria-label="Deal price legend">
                      <span className="market-snapshot__inventory-chart-legend-item market-snapshot__inventory-chart-legend-item--great">Best deal</span>
                      <span className="market-snapshot__inventory-chart-legend-item market-snapshot__inventory-chart-legend-item--fair">Typical price</span>
                      <span className="market-snapshot__inventory-chart-legend-item market-snapshot__inventory-chart-legend-item--above">Above local range</span>
                    </div>
                  </div>
                  <div className="market-snapshot__inventory-chart-insights" aria-label="Local deal insights">
                    <div><span>Listings in view</span><strong>{sortedLocalMatches.length}</strong></div>
                    <div><span>Promising prices</span><strong>{favorableListingCount}</strong></div>
                    <div>
                      <span>{isUsed ? 'Best price vs. local average' : 'Best reported discount'}</span>
                      <strong>
                        {bestOpportunityValue > 0
                          ? `${formatPrice(bestOpportunityValue)} ${isUsed ? 'below average' : 'under MSRP'}`
                          : 'No discount reported'}
                      </strong>
                      {bestOpportunityPoint && <small>{bestOpportunityPoint.match.dealer.name}</small>}
                    </div>
                    <div><span>Dealers nearby</span><strong>{filteredMapDealers.length}</strong></div>
                  </div>
                  {sortedLocalMatches.length ? (
                    <div className="market-snapshot__inventory-chart-plot" role="group" aria-label={`Vehicle price compared with ${chartMetricLabel.toLowerCase()}`}>
                      <span className="market-snapshot__inventory-chart-y-title">{chartMetricLabel}</span>
                      <div className="market-snapshot__inventory-chart-y-ticks" aria-hidden="true">
                        {[1, 0.5, 0].map((fraction) => {
                          const value = chartMetricMinimum + (chartMetricMaximum - chartMetricMinimum) * fraction;
                          return <span key={fraction}>{isUsed ? formatMileageValue(Math.round(value)) : formatPrice(value)}</span>;
                        })}
                      </div>
                      <div className="market-snapshot__inventory-chart-grid" aria-hidden="true">
                        {[0, 1, 2].map((line) => <span key={line} />)}
                      </div>
                      {localChartPoints.map(({ match, metricValue, left, top, tone, key }) => (
                        <button
                          key={`${key}-chart-dot`}
                          type="button"
                          className={`market-snapshot__inventory-chart-dot market-snapshot__inventory-chart-dot--${tone}${activeInventoryChartDealKey === key ? ' market-snapshot__inventory-chart-dot--active' : ''}`}
                          style={{ left: `${left}%`, top: `${top}%` }}
                          aria-label={`${getVehicleMatchTitle(match)}, ${formatPrice(match.unit.price)}, ${match.dealer.name}, ${isUsed ? metricValue === undefined ? 'mileage not reported' : `${formatMileageValue(metricValue)}` : metricValue === undefined ? 'MSRP savings not available' : `${formatPrice(metricValue)} under MSRP`}`}
                          aria-describedby={activeInventoryChartDealKey === key ? `${idPrefix}-chart-card` : undefined}
                          aria-pressed={pinnedInventoryChartDealKey === key}
                          onClick={() => pinInventoryChartDeal(key)}
                          onMouseEnter={() => showInventoryChartDeal(key)}
                          onMouseLeave={clearInventoryChartDeal}
                          onFocus={() => showInventoryChartDeal(key)}
                          onBlur={clearInventoryChartDeal}
                        >
                          <span className="market-snapshot__inventory-chart-dot-center" />
                        </button>
                      ))}
                      {activeChartPoint && (
                        <article
                          id={`${idPrefix}-chart-card`}
                          className={`market-snapshot__inventory-chart-card dealer-info-window__content market-snapshot__inventory-chart-card--${activeChartPoint.left > 50 ? 'left' : 'right'}`}
                          style={{ '--chart-point-left': `${activeChartPoint.left}%`, '--chart-point-top': `${activeChartPoint.top}%` } as CSSProperties}
                          onMouseEnter={() => showInventoryChartDeal(activeChartPoint.key)}
                          onMouseLeave={clearInventoryChartDeal}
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
                              <span className="dealer-info-window__badge"><Award size={10} />Best Deal</span>
                            )}
                            <h3 className="dealer-info-window__name">{activeChartPoint.match.dealer.name}</h3>
                            <div className="dealer-info-window__vehicle-title">{getVehicleMatchTitle(activeChartPoint.match)}</div>
                            <div className="dealer-info-window__vehicle-mileage">
                              {activeChartPoint.match.unit.isNew
                                ? 'New vehicle'
                                : activeChartPoint.match.unit.mileage !== undefined
                                  ? `Vehicle mileage: ${activeChartPoint.match.unit.mileage.toLocaleString()} mi`
                                  : 'Vehicle mileage: not reported'}
                            </div>
                            <div className="dealer-info-window__inventory-nav" aria-label="Filtered dealer inventory">
                              <span>{activeChartDealerMatches.length} {activeChartDealerMatches.length === 1 ? 'matching car' : 'matching cars'}</span>
                              {activeChartDealerMatches.length > 1 && (
                                <div className="dealer-info-window__inventory-controls">
                                  <button type="button" onClick={() => cycleInventoryChartDealerListing(-1)} aria-label={`Previous vehicle at ${activeChartPoint.match.dealer.name}`}><ChevronLeft size={14} /></button>
                                  <span>{activeChartDealerListingIndex + 1} of {activeChartDealerMatches.length}</span>
                                  <button type="button" onClick={() => cycleInventoryChartDealerListing(1)} aria-label={`Next vehicle at ${activeChartPoint.match.dealer.name}`}><ChevronRight size={14} /></button>
                                </div>
                              )}
                            </div>
                            <div className="dealer-info-window__meta">
                              {activeChartPoint.match.dealer.rating > 0 && (
                                <div className="dealer-info-window__rating">
                                  <Star size={14} fill="var(--color-gold)" stroke="var(--color-gold)" />
                                  <span className="dealer-info-window__rating-value">{activeChartPoint.match.dealer.rating.toFixed(1)}</span>
                                  <span className="dealer-info-window__rating-count">({activeChartPoint.match.dealer.reviewCount} reviews)</span>
                                </div>
                              )}
                              <span className="dealer-info-window__distance">
                                Dealer distance: {activeChartPoint.match.dealer.distance !== undefined ? `${activeChartPoint.match.dealer.distance.toFixed(1)} mi away` : 'unavailable'}
                              </span>
                            </div>
                            <div className="dealer-info-window__price-row">
                              <span className="dealer-info-window__price">{formatPrice(activeChartPoint.match.unit.price)}</span>
                              {activeChartPoint.match.unit.daysOnLot !== undefined && (
                                <span className="dealer-info-window__days-on-lot">{activeChartPoint.match.unit.daysOnLot} {activeChartPoint.match.unit.daysOnLot === 1 ? 'day' : 'days'} on lot</span>
                              )}
                            </div>
                            <div className="dealer-info-window__actions">
                              <a href={getListingUrl(activeChartPoint.match)} target="_blank" rel="noopener noreferrer" className="dealer-info-window__action dealer-info-window__action--primary">View listing</a>
                              <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${activeChartPoint.match.dealer.address}, ${activeChartPoint.match.dealer.city}, ${activeChartPoint.match.dealer.state}`)}`} target="_blank" rel="noopener noreferrer" className="dealer-info-window__action dealer-info-window__action--secondary">Directions</a>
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
                    <div className="market-snapshot__inventory-chart-empty">No listings match these filters. Try a different price, trim, days-on-lot, or quality filter.</div>
                  )}
                  <p className="market-snapshot__inventory-chart-note">
                    {isUsed
                      ? `Lower prices appear to the left; lower vehicle mileage appears near the bottom. ${listingsWithoutChartMetric} listings without reported mileage appear along the bottom edge.`
                      : `Lower prices appear to the left; larger discounts from MSRP appear higher. ${listingsWithoutChartMetric} listings without MSRP data appear along the bottom edge.`}
                  </p>
                </section>
  );

  const localDealToolbar = (
    <div className="market-snapshot__local-deal-toolbar market-snapshot__local-deal-toolbar--fullscreen">
      {experience === 'unified' ? (
        <label className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-sort-select">
          <span>Sort by</span>
          <select value={localDealSort} onChange={(event) => setLocalDealSort(event.target.value as LocalDealSort)}>
            <option value="deal">Best deal</option>
            <option value="price">Lowest price</option>
            <option value="distance">Closest dealer</option>
            {isUsed && <option value="mileage">Lowest vehicle mileage</option>}
            <option value="days">Most days on lot</option>
          </select>
        </label>
      ) : (
        <div className="market-snapshot__local-deal-sort" role="group" aria-label="Sort local matches">
          <span>Sort</span>
          {([['price', 'Price'], ['savings', 'Savings'], ['distance', 'Distance']] as const).map(([sort, label]) => (
            <button
              key={sort}
              type="button"
              className={localDealSort === sort ? 'market-snapshot__local-deal-sort-button--active' : undefined}
              aria-pressed={localDealSort === sort}
              onClick={() => setLocalDealSort(sort)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <label className="market-snapshot__local-deal-trim-filter">
        <span>Trim</span>
        <select value={localDealTrim} onChange={(event) => setLocalDealTrim(event.target.value)}>
          <option value="all">All trims</option>
          {localDealTrims.map((trim) => <option key={trim} value={trim}>{trim}</option>)}
        </select>
      </label>
      <label className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter">
        <span>Price</span>
        <select value={localDealPriceFilter} onChange={(event) => setLocalDealPriceFilter(event.target.value as LocalDealPriceFilter)}>
          <option value="any">Any price</option>
          <option value="great-price">Best deals</option>
          <option value="at-or-under-market">At or under market</option>
          <option value="below-target">Below target range</option>
        </select>
      </label>
      <label className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter">
        <span>Days on lot</span>
        <select value={localDealDaysFilter} onChange={(event) => setLocalDealDaysFilter(event.target.value as LocalDealDaysFilter)}>
          <option value="any">Any listing age</option>
          <option value="under-30">Under 30 days</option>
          <option value="30-60">30–60 days</option>
          <option value="over-60">Over 60 days</option>
          <option value="not-reported">Not reported</option>
        </select>
      </label>
      {isUsed && (
        <label className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter">
          <span>Quality</span>
          <select value={localDealQualityFilter} onChange={(event) => setLocalDealQualityFilter(event.target.value as LocalDealQualityFilter)}>
            <option value="all">Any history</option>
            <option value="one-owner">One owner</option>
            <option value="no-accidents">No reported accidents</option>
            <option value="under-30000-miles">Under 30,000 miles</option>
          </select>
        </label>
      )}
    </div>
  );

  return (
    <>
    <section
      id={idPrefix === 'market-snapshot' ? 'market-intelligence-snapshot' : `${idPrefix}-section`}
      className={`market-snapshot market-snapshot--${market.condition} market-snapshot--${variant}${experience === 'unified' ? ' market-snapshot--unified' : ''}`}
      aria-labelledby={`${idPrefix}-title`}
    >
      <div className="market-snapshot__inner">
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

          <div className="market-snapshot__market-form">
            <div className="market-snapshot__field">
              <label htmlFor={`${idPrefix}-zip`}>ZIP code</label>
              <input
                id={`${idPrefix}-zip`}
                value={zipCode}
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={5}
                pattern="[0-9]*"
                aria-invalid={zipError ? 'true' : undefined}
                aria-describedby={zipError ? zipErrorId : undefined}
                onChange={(event) => {
                  const nextZipCode = event.target.value.replace(/\D/g, '').slice(0, 5);
                  const requestId = ++zipLookupRequestRef.current;
                  setIsResolvingZip(false);
                  setZipInput({
                    sourceZipCode: currentLocationZipCode,
                    value: nextZipCode,
                    error: '',
                  });

                  if (nextZipCode.length !== 5 || nextZipCode === currentLocationZipCode) return;

                  setIsResolvingZip(true);
                  geocodeMarketLocationFromZip(nextZipCode, GOOGLE_MAPS_API_KEY)
                    .then((nextLocation) => {
                      if (requestId !== zipLookupRequestRef.current) return;
                      setIsResolvingZip(false);
                      if (nextLocation) {
                        onLocationChange(nextLocation);
                        return;
                      }
                      setZipInput({
                        sourceZipCode: currentLocationZipCode,
                        value: nextZipCode,
                        error: 'Enter a valid U.S. 5-digit ZIP code.',
                      });
                    })
                    .catch(() => {
                      if (requestId !== zipLookupRequestRef.current) return;
                      setIsResolvingZip(false);
                      setZipInput({
                        sourceZipCode: currentLocationZipCode,
                        value: nextZipCode,
                        error: 'ZIP lookup is unavailable right now. Please try again.',
                      });
                    });
                }}
              />
            </div>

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

            {zipError && (
              <p id={zipErrorId} className="market-snapshot__error" role="alert">
                {zipError}
              </p>
            )}
            {isResolvingZip && (
              <p className="market-snapshot__zip-status" role="status" aria-live="polite">
                Finding ZIP code…
              </p>
            )}
          </div>
        </header>

        {variant === 'modal' && experience !== 'unified' && (
          <nav className="market-snapshot__modal-views" aria-label="Local market views">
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

        {variant !== 'modal' && <section
          className={`market-snapshot__buy-panel market-snapshot__buy-panel--${buySignal.level}${limitedLocalInventory ? ' market-snapshot__buy-panel--limited' : ''}`}
          aria-label={limitedLocalInventory ? 'Limited local inventory' : `Buy signal: ${buySignal.label}`}
        >
          <img className="market-snapshot__buy-panel-icon" src={buySignalIcon} alt="" />
          <div className={`market-snapshot__buy-panel-copy${limitedLocalInventory ? ' market-snapshot__buy-panel-copy--limited' : ''}`}>
            <h3>{limitedLocalInventory ? 'Limited Local Inventory' : buySignal.level === 3 ? "It's a good time to buy" : buySignal.level === 2 ? 'Take your time and negotiate' : 'Better to wait'}</h3>
            <p>
              {limitedLocalInventory
                ? <>We found only a few matching vehicles nearby, so there isn't enough local data to rate the market confidently. <em><strong>Suggestion:</strong> Expand your search radius to see how buying conditions compare in nearby markets.</em></>
                : buySignal.level === 3
                  ? <>Buy at or under <strong>{formatPrice(targetLow)}</strong> and you're getting a good price.</>
                  : buySignal.level === 2
                    ? <>Look for a price near <strong>{formatPriceRange(targetLow, targetHigh)}</strong> and compare your options.</>
                    : <>Prices are less favorable right now. Try to negotiate below <strong>{formatPrice(targetLow)}</strong>.</>}
            </p>
          </div>
          <div
            className={`market-snapshot__buy-signal market-snapshot__buy-signal--${buySignal.level}`}
            aria-label={`Buy signal: ${buySignal.label}`}
          >
            <span className="market-snapshot__buy-signal-bars" aria-hidden="true">
              {[1, 2, 3].map((bar) => (
                <span key={bar} className={!limitedLocalInventory && bar === buySignal.level ? 'is-active' : undefined} />
              ))}
            </span>
            <span className="market-snapshot__buy-signal-labels" aria-hidden="true">
              <span>Weak</span><span>Fair</span><span>Strong</span>
            </span>
          </div>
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
                <span className="market-snapshot__price-zone-label market-snapshot__price-zone-label--above">Worth negotiating</span>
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
                        : 'Worth negotiating';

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
                          <span className={`market-snapshot__price-tooltip-badge ${tooltipBadgeLabel === 'Best value' || tooltipBadgeLabel === 'Best local deal' ? 'market-snapshot__price-tooltip-badge--solid' : ''}`}>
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
                  <label className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-sort-select">
                    <span>Sort by</span>
                    <select value={localDealSort} onChange={(event) => setLocalDealSort(event.target.value as LocalDealSort)}>
                      <option value="deal">Best deal</option>
                      <option value="price">Lowest price</option>
                      <option value="distance">Closest dealer</option>
                      {isUsed && <option value="mileage">Lowest vehicle mileage</option>}
                      <option value="days">Most days on lot</option>
                    </select>
                  </label>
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
                        onClick={() => setLocalDealSort(sort)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <label className="market-snapshot__local-deal-trim-filter">
                  <span>Trim</span>
                  <select value={localDealTrim} onChange={(event) => setLocalDealTrim(event.target.value)}>
                    <option value="all">All trims</option>
                    {localDealTrims.map((trim) => <option key={trim} value={trim}>{trim}</option>)}
                  </select>
                </label>
                <label className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter">
                  <span>Price</span>
                  <select value={localDealPriceFilter} onChange={(event) => setLocalDealPriceFilter(event.target.value as LocalDealPriceFilter)}>
                    <option value="any">Any price</option>
                    <option value="great-price">Best deals</option>
                    <option value="at-or-under-market">At or under market</option>
                    <option value="below-target">Below target range</option>
                  </select>
                </label>
                <label className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter">
                  <span>Days on lot</span>
                  <select value={localDealDaysFilter} onChange={(event) => setLocalDealDaysFilter(event.target.value as LocalDealDaysFilter)}>
                    <option value="any">Any listing age</option>
                    <option value="under-30">Under 30 days</option>
                    <option value="30-60">30–60 days</option>
                    <option value="over-60">Over 60 days</option>
                    <option value="not-reported">Not reported</option>
                  </select>
                </label>
                {isUsed && (
                  <label className="market-snapshot__local-deal-trim-filter market-snapshot__local-deal-filter">
                    <span>Quality</span>
                    <select value={localDealQualityFilter} onChange={(event) => setLocalDealQualityFilter(event.target.value as LocalDealQualityFilter)}>
                      <option value="all">Any history</option>
                      <option value="one-owner">One owner</option>
                      <option value="no-accidents">No reported accidents</option>
                      <option value="under-30000-miles">Under 30,000 miles</option>
                    </select>
                  </label>
                )}
              </div>

              {activeModalView === 'map' ? (
                <>
                <div className="market-snapshot__map-view">
                  <div className="market-snapshot__map-summary">
                    <strong>{sortedLocalMatches.length} matching of {market.inventoryCount} vehicles in this search</strong>
                    <span>{filteredMapDealers.length} dealers · approx. {radiusMiles}-mile radius from {location.zipCode ? `ZIP ${location.zipCode}` : location.label} · Hover a card or pin to highlight both</span>
                  </div>
                  <GoogleMapView
                    dealers={filteredMapDealers}
                    center={{ lat: location.lat, lng: location.lng }}
                    selectedDealerId={selectedMapDealerId}
                    hoveredDealerId={hoveredMapDealerId}
                    onDealerSelect={(dealer) => setSelectedMapDealerId(dealer.id)}
                    onDealerHover={(dealer) => setHoveredMapDealerId(dealer?.id ?? null)}
                    apiKey={GOOGLE_MAPS_API_KEY}
                    mapId={GOOGLE_MAPS_MAP_ID}
                    vehicleImage={vehicle.image}
                    vehicleImages={vehicle.galleryImages}
                    vehicleName={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                    searchRadiusMiles={radiusMiles}
                    listingPhotosOnly
                    showInlineSidebar
                    sidebarTitle={`${filteredMapDealers.length} dealers near you`}
                    fullscreenControls={localDealToolbar}
                    sidebarDetailTitle="Selected dealer"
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
                          <DealerDetailContent dealer={selectedMapDealer} vehicleModel={vehicle.model} />
                        </div>
                      </div>
                    ) : undefined}
                    sidebarContent={filteredMapDealers.length === 0 ? (
                      <div className="dealer-locator__empty"><p>No dealers match the current filters.</p></div>
                    ) : (
                      <>
                        <p className="market-snapshot__map-dealer-hint">Select a dealer to browse its available vehicles.</p>
                        <ul className="dealer-locator__dealers market-snapshot__map-dealers" role="list">
                          {filteredMapDealers.map((dealer, index) => (
                            <li key={dealer.id}>
                              <DealerCard
                                dealer={dealer}
                                vehicleModel={vehicle.model}
                                index={index + 1}
                                variant="compact"
                                isSelected={selectedMapDealerId === dealer.id}
                                isHovered={hoveredMapDealerId === dealer.id}
                                onSelect={(selected) => setSelectedMapDealerId(selected.id)}
                                onHover={(hovered) => setHoveredMapDealerId(hovered?.id ?? null)}
                              />
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  />
                </div>
                {experience === 'unified' && inventoryChart}
                </>
              ) : activeModalView === 'chart' ? (
                inventoryChart
              ) : (
              <div className="market-snapshot__local-deal-table" role="table" aria-label="Local vehicle matches">
                <div className="market-snapshot__local-deal-header" role="row">
                  <span role="columnheader">Dealer</span>
                  <span role="columnheader">Trim</span>
                  <span role="columnheader">Price</span>
                  <span role="columnheader">{isUsed ? 'Mileage' : 'MSRP'}</span>
                  <span role="columnheader">{isUsed ? 'Vs. market' : 'Vs. MSRP'}</span>
                  <span role="columnheader">Compare</span>
                </div>
                {visibleLocalMatches.map((match) => {
                  const priceTone = getPriceBandTone({ price: match.unit.price, targetLow, targetHigh });
                  const savings = isUsed ? market.averagePrice - match.unit.price : getDisplayMsrp(match) - match.unit.price;
                  const trim = getMatchTrimLabel(match) || match.unit.trim;
                  const listingUrl = getListingUrl(match);

                  return (
                    <div
                      key={`${getLocalDealKey(match)}-row`}
                      className={`market-snapshot__local-deal-row market-snapshot__local-deal-row--${priceTone}`}
                      role="row"
                    >
                      <span className="market-snapshot__local-deal-dealer" role="cell">
                        <a href={listingUrl} target="_blank" rel="noopener noreferrer" className="market-snapshot__local-deal-link">
                          <OptimizedImage
                            src={match.unit.imageUrl ?? match.unit.imageUrls?.[0] ?? ''}
                            alt={`${getVehicleMatchTitle(match)} listing photo`}
                            aspectRatio="4/3"
                            wrapperClassName="market-snapshot__local-deal-photo"
                          />
                          <span className="market-snapshot__local-deal-dealer-copy">
                            <strong>{match.dealer.name}</strong>
                            <em>{match.dealer.distance !== undefined ? `${match.dealer.distance.toFixed(1)} mi` : 'Distance unavailable'}</em>
                          </span>
                        </a>
                      </span>
                      <span className="market-snapshot__local-deal-trim" role="cell">{trim}</span>
                      <strong className="market-snapshot__local-deal-price" role="cell">{formatPrice(match.unit.price)}</strong>
                      <span className="market-snapshot__local-deal-msrp" role="cell">
                        {isUsed ? formatMileageValue(match.unit.mileage) : formatPrice(getDisplayMsrp(match))}
                      </span>
                      <strong className={`market-snapshot__local-deal-discount${savings < 0 ? ' market-snapshot__local-deal-discount--over' : ''}`} role="cell">
                        {savings >= 0 ? `${formatPrice(savings)} off` : `${formatPrice(Math.abs(savings))} over`}
                      </strong>
                      <span className="market-snapshot__local-deal-compare-cell" role="cell">
                        <button
                          type="button"
                          className="market-snapshot__compare-toggle"
                          aria-pressed={compareLocalDealKeys.includes(getLocalDealKey(match))}
                          disabled={!compareLocalDealKeys.includes(getLocalDealKey(match)) && compareLocalDealKeys.length >= 3}
                          onClick={() => toggleCompareLocalMatch(match)}
                        >
                          {compareLocalDealKeys.includes(getLocalDealKey(match)) ? 'Added' : 'Compare'}
                        </button>
                      </span>
                    </div>
                  );
                })}
                {hiddenLocalMatchCount > 0 && (
                  <button
                    type="button"
                    className="market-snapshot__local-deals-more"
                    aria-expanded={showAllLocalMatches}
                    onClick={() => setShowAllLocalMatches((current) => !current)}
                  >
                    {showAllLocalMatches ? 'Show fewer local matches' : `Show ${hiddenLocalMatchCount} more local matches`}
                    {showAllLocalMatches ? <ChevronLeft size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                  </button>
                )}
                {visibleLocalMatches.length === 0 && (
                  <p className="market-snapshot__local-deals-empty">No listings match these filters. Adjust the trim, price, days-on-lot, or history filters to see more vehicles.</p>
                )}
              </div>
              )}
              {comparedLocalMatches.length > 0 && (
                <section className="market-snapshot__compare-tray" aria-label="Compare selected local vehicles">
                  <div className="market-snapshot__compare-tray-heading">
                    <div>
                      <h3>Compare listings</h3>
                      <p>Select up to three vehicles to compare price, mileage, and reported history.</p>
                    </div>
                    <button type="button" onClick={() => setCompareLocalDealKeys([])}>Clear all</button>
                  </div>
                  <div className="market-snapshot__compare-grid">
                    {comparedLocalMatches.map((match) => {
                      const key = getLocalDealKey(match);
                      const reportedHistory = [
                        match.unit.owners === 1 ? '1 owner reported' : null,
                        match.unit.accidents === 0 ? 'No accidents reported' : null,
                        match.unit.titleStatus ? `${match.unit.titleStatus} title reported` : null,
                      ].filter(Boolean);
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
                            <div><dt>{isUsed ? 'Mileage' : 'MSRP'}</dt><dd>{isUsed ? formatMileageValue(match.unit.mileage) : formatPrice(getDisplayMsrp(match))}</dd></div>
                            <div><dt>Distance</dt><dd>{match.dealer.distance !== undefined ? `${match.dealer.distance.toFixed(1)} mi` : 'Unavailable'}</dd></div>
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
          )}

          {variant === 'full' && (
            <div className="market-snapshot__actions">
              <Button
                variant="primary"
                size="small"
                className="market-snapshot__action market-snapshot__action--primary"
                onClick={() => scrollDeals(1)}
              >
                Shop All Best Deals ({strongDeals.length})
              </Button>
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
            <button
              type="button"
              className="market-snapshot__opportunities-link"
              aria-haspopup="dialog"
              onClick={onSeeLocalInventory}
            >
              See more local market opportunities
            </button>
          )}
        </section>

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
                    <h4>Set your target</h4>
                    <p><strong>{buyerGuidance.targetCopy}</strong>. {buyerGuidance.closeCopy}</p>
                  </div>
                </li>
                <li className="market-snapshot__expert-tips-item">
                  <span className="market-snapshot__expert-tips-index" aria-hidden="true">2</span>
                  <div>
                    <h4>Use your buyer position</h4>
                    <p><strong>{buyerGuidance.position}</strong>. {buyerGuidance.positionCopy}</p>
                  </div>
                </li>
                <li className="market-snapshot__expert-tips-item">
                  <span className="market-snapshot__expert-tips-index" aria-hidden="true">3</span>
                  <div>
                    <h4>Control the final number</h4>
                    <p>
                      Keep taxes, fees, and add-ons controlled before you commit.
                      {buyerGuidance.openingOffer ? ` Consider opening at ${buyerGuidance.openingOffer}.` : ''}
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
                    <p className="market-snapshot__section-kicker">Confidence</p>
                    <p><strong>{confidenceLabel}</strong>. {confidenceCopy}</p>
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
                    const matchScore = getMatchScore({
                      match,
                      averagePrice: market.averagePrice,
                      averageMileage: statistics.averageMileage,
                      condition: market.condition,
                    });
                    const displayMatchScore = getRankedDisplayScore(matchScore, index);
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
                              <em>{displayMatchScore}% comparable</em>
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

    {variant !== 'modal' && strongDeals.length > 0 && (
      <section id="market-snapshot-deals" className="market-snapshot-deals" aria-labelledby="market-snapshot-deals-title">
        <div className="market-snapshot-deals__head">
          <h2 id="market-snapshot-deals-title">Strongest Deals Nearby</h2>
          <p>At or under the typical local price, backed by at least two quality signals.</p>
        </div>

        <div className="market-snapshot-deals__scroller" ref={dealsScrollerRef}>
          {strongDeals.map(({ match, chips }) => {
            const listingUrl = getListingUrl(match);
            const dealTitle = `${match.unit.year} ${match.unit.make} ${match.unit.model}`;
            const dealTrim = getMatchTrimLabel(match) || match.unit.trim;
            const dealMeta = [
              !match.unit.isNew ? formatMileageValue(match.unit.mileage) : null,
              match.unit.daysOnLot !== undefined ? `${match.unit.daysOnLot} days listed` : null,
            ].filter(Boolean).join(' · ');

            return (
              <article key={`${getLocalDealKey(match)}-strong`} className="market-snapshot-deals__card">
                <a
                  className="market-snapshot-deals__media-link"
                  href={listingUrl}
                  aria-label={`View ${getVehicleMatchTitle(match)} at ${match.dealer.name}`}
                >
                  <span className="market-snapshot-deals__badge">Good Deal</span>
                  <OptimizedImage
                    src={match.unit.imageUrl ?? vehicle.image}
                    alt={getVehicleMatchTitle(match)}
                    aspectRatio="16/10"
                    wrapperClassName="market-snapshot-deals__media"
                  />
                </a>

                <div className="market-snapshot-deals__body">
                  {dealTrim && <p className="market-snapshot-deals__trim">{dealTrim}</p>}
                  <h3 className="market-snapshot-deals__title">{dealTitle}</h3>
                  <strong className="market-snapshot-deals__price">{formatPrice(match.unit.price)}</strong>
                  {dealMeta && <p className="market-snapshot-deals__meta">{dealMeta}</p>}

                  {chips.length > 0 && (
                    <div className="market-snapshot-deals__chips" aria-label="Quality signals">
                      {chips.map((chip) => (
                        <span
                          key={chip}
                          className={`market-snapshot-deals__chip ${chip === 'Price dropped' ? 'market-snapshot-deals__chip--drop' : ''}`}
                        >
                          {chip}
                        </span>
                      ))}
                    </div>
                  )}

                  <p className="market-snapshot-deals__dealer">
                    {match.dealer.name}
                    {match.dealer.distance !== undefined ? ` · ${match.dealer.distance.toFixed(1)} mi away` : ''}
                  </p>
                  {match.unit.vin && <p className="market-snapshot-deals__vin">VIN {match.unit.vin}</p>}

                  <div className="market-snapshot-deals__actions">
                    <Button
                      as="a"
                      href={listingUrl}
                      variant="primary"
                      size="medium"
                      fullWidth
                      className="market-snapshot-deals__cta market-snapshot-deals__cta--primary"
                    >
                      View listing
                    </Button>
                    <Button
                      as="a"
                      href={listingUrl}
                      variant="outline"
                      size="medium"
                      className="market-snapshot-deals__cta market-snapshot-deals__cta--secondary"
                    >
                      Compare
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <div className="market-snapshot-deals__foot">
          <span>
            Showing {strongDeals.length} of {strongDeals.length} good deals — scroll for more.
          </span>
          <div className="market-snapshot-deals__nav" aria-label="Scroll deals">
            <button type="button" aria-label="Previous deals" onClick={() => scrollDeals(-1)}>
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button type="button" aria-label="Next deals" onClick={() => scrollDeals(1)}>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    )}
    </>
  );
};

export default MarketIntelligenceSnapshot;
