import { useCallback, useEffect, useMemo, useRef, useState, type UIEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  BadgeCheck,
  Info,
  LineChart,
  X,
} from 'lucide-react';
import { Badge } from '../Badge';
import { Button } from '../Button';
import { Select } from '../TextField';
import { Tabs, type TabItem } from '../Tabs';
import MarketIntelligenceSnapshot from '../MarketIntelligenceSnapshot';
import ForSaleNearYou from '../ForSaleNearYou';
import type { Listing } from '../../services/listingsService';
import {
  formatDistance,
  formatPrice,
  type DealerWithScore,
  type VehicleInventoryItem,
} from '../../services/dealerService';
import {
  getVehicleMarketInventory,
  type MarketInventoryMatch,
  type DealerRadius,
  type MarketLocation,
} from '../../services/marketIntelligenceService';
import type { LiveInventoryResponse } from '../../services/liveInventoryService';
import type { Vehicle as VehicleRecord } from '../../services/vehicleService';
import type {
  MarketSnapshotExperience,
  MarketSnapshotFilteredInventorySummary,
} from '../MarketIntelligenceSnapshot/MarketIntelligenceSnapshot';
import './VehicleMarketIntelligenceModal.css';

type TrendDirection = 'up' | 'down' | 'flat' | 'unavailable';
type MarketWindow = '30d' | '90d' | '12m';
type ListingSort = 'price' | 'distance' | 'days' | 'price-gap';

interface VehicleMarketIntelligenceModalProps {
  isOpen: boolean;
  onClose: () => void;
  vehicle: VehicleRecord;
  location: MarketLocation;
  radiusMiles: DealerRadius;
  onLocationChange: (location: MarketLocation) => void;
  onRadiusChange: (radiusMiles: DealerRadius) => void;
  liveInventory?: LiveInventoryResponse | null;
  liveInventoryStatus?: 'loading' | 'ready' | 'error';
  onLoadMoreInventory?: () => void;
  isLoadingMoreInventory?: boolean;
  requireLiveInventory?: boolean;
  experience?: MarketSnapshotExperience;
  showConditionToggle?: boolean;
  onConditionChange?: (condition: 'new' | 'used') => void;
}

interface DealerInsight {
  dealer: DealerWithScore;
  vehicle: VehicleInventoryItem;
  dealScore: number;
  negotiationPotential: number;
  offerStrength: 'Strong' | 'Competitive' | 'Monitor';
  savingsVsMarket: number;
}

interface KpiCardData {
  label: string;
  value: string;
  comparison: string;
}

interface TimelineMetric {
  label: string;
  trend: TrendDirection;
  trendLabel?: string;
  insight: string;
}

interface ScoreTooltipProps {
  id: string;
  label: string;
  title: string;
  intro: string;
  factors: string[];
  summary: string;
}

const ScoreTooltip = ({
  id,
  label,
  title,
  intro,
  factors,
  summary,
}: ScoreTooltipProps) => (
  <span className="market-intelligence-modal__score-tooltip">
    <button
      type="button"
      className="market-intelligence-modal__score-tooltip-trigger"
      aria-label={label}
      aria-describedby={id}
    >
      <Info size={14} strokeWidth={2.25} aria-hidden="true" />
    </button>
    <span id={id} className="market-intelligence-modal__score-tooltip-content" role="tooltip">
      <strong className="market-intelligence-modal__score-tooltip-title">{title}</strong>
      <span className="market-intelligence-modal__score-tooltip-intro">{intro}</span>
      <span className="market-intelligence-modal__score-tooltip-factors">
        {factors.map((factor) => (
          <span key={factor}>{factor}</span>
        ))}
      </span>
      <span className="market-intelligence-modal__score-tooltip-summary">{summary}</span>
    </span>
  </span>
);

const ShortlistComparisonPhoto = ({ src, alt }: { src?: string; alt: string }) => {
  const [failed, setFailed] = useState(!src);

  if (failed) {
    return (
      <div className="market-intelligence-modal__shortlist-comparison-photo-missing" role="img" aria-label={`${alt}: photo unavailable`}>
        Photo unavailable
      </div>
    );
  }

  return (
    <div className="market-intelligence-modal__shortlist-comparison-photo">
      <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />
    </div>
  );
};

const windowOptions: { value: MarketWindow; label: string }[] = [
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: '12m', label: '12 months' },
];

const listingSortOptions: { value: ListingSort; label: string }[] = [
  { value: 'price', label: 'Lowest price' },
  { value: 'distance', label: 'Closest dealer' },
  { value: 'days', label: 'Most days on lot' },
  { value: 'price-gap', label: 'Largest price difference' },
];

const marketWindowTabs: TabItem<MarketWindow>[] = windowOptions.map((option) => ({
  value: option.value,
  label: option.label,
}));

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const formatSignedCurrency = (value: number) => `${value >= 0 ? '+' : '-'}${formatPrice(Math.abs(value))}`;

const getLocalListingKey = ({ dealer, unit }: MarketInventoryMatch) => {
  if (unit.vin) return unit.vin;
  const listingIdentity = unit.stockNumber
    ?? `${unit.year}-${unit.make}-${unit.model}-${unit.trim}-${unit.price}-${unit.exteriorColor ?? ''}-${unit.daysOnLot ?? ''}`;
  return `${dealer.id}-${listingIdentity}`;
};

const getLocalListingUrl = ({ unit }: MarketInventoryMatch) => {
  if (unit.dealerUrl) return unit.dealerUrl;

  const params = new URLSearchParams({
    year: String(unit.year),
    make: unit.make,
    model: unit.model,
  });
  if (unit.isCertified) params.set('certified', 'true');

  return `https://www.caranddriver.com/cars-for-sale/${unit.isNew ? 'new' : 'used'}?${params.toString()}`;
};

const getListingPriceContext = (match: MarketInventoryMatch, localAveragePrice: number) => {
  const { unit } = match;
  const referenceDifference = unit.isNew
    ? unit.msrp && unit.msrp > 0 ? unit.msrp - unit.price : undefined
    : localAveragePrice - unit.price;
  if (referenceDifference === undefined) return 'Reported MSRP unavailable';
  if (referenceDifference > 0) return `${formatPrice(referenceDifference)} below ${unit.isNew ? 'reported MSRP' : 'local average ask'}`;
  if (referenceDifference < 0) return `${formatPrice(Math.abs(referenceDifference))} above ${unit.isNew ? 'reported MSRP' : 'local average ask'}`;
  return unit.isNew ? 'At reported MSRP' : 'At local average ask';
};

const getDealerDistanceLabel = (distance: number | undefined) =>
  distance === undefined ? 'Distance not reported' : `${formatDistance(distance)} away`;

const formatPercent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;

const scoreToGrade = (score: number) => {
  if (score >= 92) return 'A+';
  if (score >= 86) return 'A';
  if (score >= 80) return 'B+';
  if (score >= 72) return 'B';
  if (score >= 64) return 'C';
  if (score >= 56) return 'D';
  return 'F';
};

const getTrendDirection = (value: number): TrendDirection => {
  if (value > 0.75) return 'up';
  if (value < -0.75) return 'down';
  return 'flat';
};

const getOfferStrength = (dealScore: number, savingsVsMarket: number): DealerInsight['offerStrength'] => {
  if (dealScore >= 84 || savingsVsMarket >= 1500) return 'Strong';
  if (dealScore >= 68 || savingsVsMarket >= 500) return 'Competitive';
  return 'Monitor';
};

const getBestInventoryUnit = (dealer: DealerWithScore, year: number, make: string, model: string) => {
  const match = dealer.inventory
    .filter((item) => item.year === year && item.make === make && item.model === model)
    .sort((a, b) => {
      const priceDelta = a.price - b.price;
      if (priceDelta !== 0) return priceDelta;
      return (b.daysOnLot ?? 0) - (a.daysOnLot ?? 0);
    })[0];

  return match ?? dealer.inventory[0];
};

const ConditionToggle = ({
  condition,
  onChange,
}: {
  condition: 'new' | 'used';
  onChange?: (condition: 'new' | 'used') => void;
}) => (
  <div className="market-intelligence-modal__condition-toggle" role="group" aria-label="Inventory condition">
    <button type="button" aria-pressed={condition === 'new'} onClick={() => onChange?.('new')}>New</button>
    <button type="button" aria-pressed={condition === 'used'} onClick={() => onChange?.('used')}>Used</button>
  </div>
);

const VehicleMarketIntelligenceModal = ({
  isOpen,
  onClose,
  vehicle,
  location,
  radiusMiles,
  onLocationChange,
  onRadiusChange,
  liveInventory = null,
  liveInventoryStatus = 'loading',
  onLoadMoreInventory,
  isLoadingMoreInventory,
  requireLiveInventory = false,
  experience = 'unified',
  showConditionToggle = false,
  onConditionChange,
}: VehicleMarketIntelligenceModalProps) => {
  const modalBodyRef = useRef<HTMLDivElement>(null);
  const [isHeaderCompact, setIsHeaderCompact] = useState(false);
  const handleModalBodyScroll = (event: UIEvent<HTMLDivElement>) => {
    const nextCompactState = event.currentTarget.scrollTop > 64;
    setIsHeaderCompact((current) => current === nextCompactState ? current : nextCompactState);
  };

  useEffect(() => {
    if (!isOpen) setIsHeaderCompact(false);
  }, [isOpen]);

  const [marketWindow, setMarketWindow] = useState<MarketWindow>('90d');
  const [listingSort, setListingSort] = useState<ListingSort>('price');
  const [shortlistCompareKeys, setShortlistCompareKeys] = useState<string[]>([]);
  const [showAllShortlistListings, setShowAllShortlistListings] = useState(false);
  const [filteredInventorySummary, setFilteredInventorySummary] = useState<MarketSnapshotFilteredInventorySummary | null>(null);
  const handleFilteredInventorySummaryChange = useCallback((nextSummary: MarketSnapshotFilteredInventorySummary) => {
    setFilteredInventorySummary((currentSummary) => {
      if (currentSummary
        && currentSummary.count === nextSummary.count
        && currentSummary.bestPrice === nextSummary.bestPrice
        && currentSummary.potentialSavings === nextSummary.potentialSavings
        && currentSummary.isFiltered === nextSummary.isFiltered) {
        return currentSummary;
      }
      return nextSummary;
    });
  }, []);
  useEffect(() => {
    if (!isOpen) return undefined;

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen, onClose]);

  const inventoryForMarket = useMemo<LiveInventoryResponse | null>(() => (
    liveInventoryStatus === 'error' || (requireLiveInventory && liveInventoryStatus === 'loading')
      ? {
          dealers: [],
          fetchedAt: '',
          source: 'autotrader',
          totalResultCount: 0,
          zip: location.zipCode,
          searchRadius: radiusMiles,
        }
      : liveInventory
  ), [liveInventory, liveInventoryStatus, location.zipCode, radiusMiles, requireLiveInventory]);

  const marketData = useMemo(() => {
    const year = parseInt(vehicle.year, 10);
    const localMarket = getVehicleMarketInventory({ vehicle, location, radiusMiles, liveInventory: inventoryForMarket });
    const dealers = localMarket.dealers;
    const comparisonYear = localMarket.condition === 'new' ? year - 1 : Math.max(year, 2026);
    const comparisonCondition = localMarket.condition === 'new' ? 'used' : 'new';
    const comparisonMarket = getVehicleMarketInventory({
      vehicle: { ...vehicle, year: String(comparisonYear), condition: comparisonCondition },
      location,
      radiusMiles,
      liveInventory: inventoryForMarket,
    });
    const comparisonUsesSameSource = localMarket.dataSource === 'sample' || comparisonMarket.dataSource === 'live';

    const dealerInsights: DealerInsight[] = dealers
      .map((dealer) => {
        const unit = getBestInventoryUnit(dealer, year, vehicle.make, vehicle.model);
        if (!unit) return null;
        const savingsVsMarket = Math.round(localMarket.averagePrice - unit.price);
        const daysOnLot = unit.daysOnLot ?? 0;
        const negotiationPotential = clamp(
          Math.round(40 + daysOnLot * 0.28 + Math.max(0, savingsVsMarket) / 180 + dealer.inventoryCount * 1.5),
          24,
          96
        );
        const sharedValueScore = localMarket.matches
          .filter((match) => match.dealer.id === dealer.id)
          .reduce((score, match) => Math.max(score, match.valueScore), 0);
        const dealScore = clamp(Math.round(50 + sharedValueScore * 0.5), 35, 100);
        return {
          dealer,
          vehicle: unit,
          dealScore,
          negotiationPotential,
          offerStrength: getOfferStrength(dealScore, savingsVsMarket),
          savingsVsMarket,
        };
      })
      .filter((row): row is DealerInsight => row !== null);

    const sortedByPrice = [...dealerInsights].sort((a, b) => a.vehicle.price - b.vehicle.price);
    const sortedByDeal = [...dealerInsights].sort((a, b) => b.dealScore - a.dealScore);
    const sortedByNegotiation = [...dealerInsights].sort((a, b) => b.negotiationPotential - a.negotiationPotential);
    const bestDeal = sortedByDeal[0]!;
    const bestPrice = sortedByPrice[0]!;
    const bestNegotiation = sortedByNegotiation[0]!;
    const averageAskingPrice = localMarket.averagePrice;
    const avgDaysOnLot = localMarket.averageDaysOnLot;
    const localInventory = localMarket.inventoryCount;
    const prices = localMarket.matches.map(({ unit }) => unit.price).sort((a, b) => a - b);
    const med = prices.length ? prices[Math.floor((prices.length - 1) / 2)] : averageAskingPrice;
    const qualityMatches = localMarket.matches.filter(({ unit }) =>
      unit.owners === 1 && unit.accidents === 0 && (unit.mileage ?? Infinity) < 30000
    );
    const reductions = localMarket.matches
      .map(({ unit }) => unit.recentPriceDropAmount ?? 0)
      .filter((amount) => amount > 0);
    const averageReduction = reductions.length ? Math.round(reductions.reduce((sum, amount) => sum + amount, 0) / reductions.length) : 0;
    const averageMsrpValues = localMarket.matches
      .map(({ unit }) => unit.msrp)
      .filter((value): value is number => value !== undefined && value > 0);
    const averageMsrp = averageMsrpValues.length
      ? Math.round(averageMsrpValues.reduce((sum, value) => sum + value, 0) / averageMsrpValues.length)
      : undefined;

    const windowDays = marketWindow === '30d' ? 30 : marketWindow === '90d' ? 90 : 365;
    const windowStart = Date.now() - windowDays * 24 * 60 * 60 * 1000;
    const historicalPriceChanges = localMarket.matches.flatMap(({ unit }) => {
      const points = (unit.pricingHistory ?? [])
        .filter((point) => Date.parse(point.date) >= windowStart && Date.parse(point.date) <= Date.now() && point.price > 0)
        .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
      const firstObserved = points[0];
      if (!firstObserved || firstObserved.price === unit.price) return [];
      return [((unit.price - firstObserved.price) / firstObserved.price) * 100];
    });
    const priceTrend = historicalPriceChanges.length
      ? Number((historicalPriceChanges.reduce((sum, value) => sum + value, 0) / historicalPriceChanges.length).toFixed(1))
      : undefined;
    const priceTrendDirection = priceTrend === undefined ? 'unavailable' : getTrendDirection(priceTrend);
    const avgDiscount = Math.max(0, averageAskingPrice - (bestPrice?.vehicle.price ?? averageAskingPrice));
    const dealScore = clamp(Math.round(
      45 + Math.min(24, (avgDiscount / Math.max(averageAskingPrice, 1)) * 600) +
      Math.min(15, avgDaysOnLot / 6) + Math.min(16, localMarket.statistics.priceDropCount * 2)
    ), 35, 98);
    const inventoryPerDealer = localMarket.dealerCount ? localInventory / localMarket.dealerCount : 0;
    const opportunityScore = clamp(Math.round(
      dealScore * 0.62 + Math.min(100, inventoryPerDealer * 9) * 0.18 + Math.min(100, avgDaysOnLot * 1.25) * 0.2
    ), 35, 98);
    const selectedWindowLabel = windowOptions.find((option) => option.value === marketWindow)?.label ?? '90 days';
    const priceRangeLabel = prices.length ? `${formatPrice(prices[0])}–${formatPrice(prices[prices.length - 1])}` : 'Not available';
    const currentAskingMedian = prices.length % 2 === 0 && prices.length > 1
      ? Math.round((prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2)
      : med;

    const kpiCards: KpiCardData[] = [
      { label: 'Average asking price', value: formatPrice(averageAskingPrice), comparison: `${localInventory} Autotrader listings in range` },
      { label: 'Median asking price', value: formatPrice(currentAskingMedian), comparison: `Across ${localMarket.dealerCount} nearby dealers` },
      { label: 'Local asking range', value: priceRangeLabel, comparison: 'Lowest to highest listed price' },
      { label: 'Lowest current ask', value: bestPrice ? formatPrice(bestPrice.vehicle.price) : 'Not available', comparison: bestPrice ? `${formatSignedCurrency(bestPrice.savingsVsMarket)} vs. average asking price` : 'No matching listings' },
      { label: 'Average listing MSRP', value: averageMsrp ? formatPrice(averageMsrp) : 'Not provided', comparison: averageMsrp ? 'From Autotrader listing records' : 'MSRP is not in the returned feed' },
      { label: 'Local inventory', value: `${localInventory} listings`, comparison: `${localMarket.dealerCount} dealers within ${radiusMiles} miles` },
      { label: 'Average days on lot', value: avgDaysOnLot > 0 ? `${avgDaysOnLot} days` : 'Not provided', comparison: avgDaysOnLot > 0 ? 'From current listing age' : 'Not included in the returned feed' },
      { label: 'Price reductions', value: `${localMarket.statistics.priceDropCount} listings`, comparison: averageReduction ? `Average reported reduction ${formatPrice(averageReduction)}` : 'From listing price history' },
    ];

    const timelineMetrics: TimelineMetric[] = [
      { label: 'Local inventory', trend: 'unavailable', trendLabel: 'Current', insight: `${localInventory} matching listings across ${localMarket.dealerCount} dealers within ${radiusMiles} miles.` },
      { label: 'Typical days on lot', trend: 'unavailable', trendLabel: avgDaysOnLot > 0 ? 'Current' : 'Not reported', insight: avgDaysOnLot > 0 ? `Listings average ${avgDaysOnLot} days on lot.` : 'The current feed does not include listing age.' },
      { label: `Asking price movement · ${selectedWindowLabel}`, trend: priceTrendDirection, trendLabel: priceTrend === undefined ? 'Not reported' : `${formatPercent(priceTrend)}`, insight: priceTrend === undefined ? `Autotrader returned no dated price changes in the selected ${selectedWindowLabel.toLowerCase()} window.` : `Average change in listed prices across listings with dated price history; this is not transaction-price history.` },
      { label: 'Price reductions', trend: 'unavailable', trendLabel: 'Current', insight: `${localMarket.statistics.priceDropCount} listings report a price reduction${averageReduction ? `, averaging ${formatPrice(averageReduction)} off the prior ask` : ''}.` },
    ];

    const alternatives = [...dealerInsights]
      .sort((a, b) => b.dealScore - a.dealScore || a.vehicle.price - b.vehicle.price)
      .slice(0, 5);
    const listings = [...localMarket.matches].sort((a, b) => a.unit.price - b.unit.price);
    const conditionCompareHasLiveData = comparisonMarket.dataSource === 'live';
    const recommendation = !bestPrice
      ? 'No matching Autotrader listings were returned for this location and model year.'
      : `${localInventory} current asking prices are available across ${localMarket.dealerCount} nearby dealers. ${localMarket.statistics.priceDropCount} listings report a price reduction and average lot age is ${avgDaysOnLot > 0 ? `${avgDaysOnLot} days` : 'not reported'}. These are listing signals, not a prediction of your final price.`;
    const rationale = priceTrend === undefined
      ? `This read uses current Autotrader asking prices, dealer distance, and listing age. Historical market demand is not included in the feed.`
      : `Dated Autotrader listing histories show an average asking-price change of ${formatPercent(priceTrend)} over ${selectedWindowLabel.toLowerCase()}. This is listing history, not sale-price history.`;

    return {
      dealerInsights,
      bestDeal: bestDeal ?? dealerInsights[0],
      bestPrice: bestPrice ?? dealerInsights[0],
      bestNegotiation: bestNegotiation ?? dealerInsights[0],
      averageAskingPrice,
      avgDaysOnLot,
      localInventory,
      condition: localMarket.condition,
      statistics: localMarket.statistics,
      qualityMatchCount: qualityMatches.length,
      averageReduction,
      averageMsrp,
      priceTrend,
      heroImageUrl: localMarket.matches.find(({ unit }) => unit.imageUrl)?.unit.imageUrl,
      modelYearCounts: [
        { year: year - 2, count: localMarket.statistics.twoYearsAgoCount },
        { year: year - 1, count: localMarket.statistics.previousYearCount },
        { year, count: localMarket.statistics.currentYearCount },
        { year: year + 1, count: localMarket.statistics.followingYearCount },
        { year: year + 2, count: localMarket.statistics.twoYearsAheadCount },
      ],
      conditionComparison: {
        year: comparisonYear,
        condition: comparisonMarket.condition,
        count: conditionCompareHasLiveData ? comparisonMarket.inventoryCount : 0,
        averagePrice: comparisonMarket.averagePrice,
        sourceUnavailable: !comparisonUsesSameSource,
      },
      currentAskingMedian,
      dealScore,
      opportunityScore,
      kpiCards,
      timelineMetrics,
      alternatives,
      listings,
      recommendation,
      rationale,
      isLive: localMarket.dataSource === 'live',
      sourceNote: localMarket.dataSource === 'live'
        ? `Autotrader returned ${localInventory} matching ${localMarket.condition} listings across ${localMarket.dealerCount} dealers within ${radiusMiles} miles of ${location.label}.${localMarket.fetchedAt ? ` Feed updated ${new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(localMarket.fetchedAt))}.` : ''} Asking prices and availability can change; taxes and fees are not included.`
        : `Sample preview modeled from ${localInventory} listings across ${localMarket.dealerCount} dealers within ${radiusMiles} miles of ${location.label}. Live Autotrader data is not available in this session.`,
    };
  }, [inventoryForMarket, location, marketWindow, radiusMiles, vehicle]);

  const forSaleListings = useMemo<Listing[]>(() => marketData.listings.map(({ dealer, unit }) => ({
    id: unit.vin ?? unit.stockNumber ?? `${dealer.id}-${unit.year}-${unit.trim}-${unit.price}`,
    year: unit.year,
    make: unit.make,
    model: unit.model,
    trim: unit.trim,
    price: unit.price,
    msrp: unit.msrp,
    mileage: unit.mileage ?? 0,
    image: unit.imageUrl ?? unit.imageUrls?.[0] ?? '',
    slug: `${unit.year}/${unit.make}/${unit.model}`,
    dealerUrl: unit.dealerUrl,
    bodyStyle: unit.bodyStyle ?? vehicle.bodyStyle,
    features: [
      ...(unit.owners === 1 ? ['One owner'] : []),
      ...(unit.accidents === 0 ? ['No accidents reported'] : []),
      ...(unit.exteriorColor ? [unit.exteriorColor] : []),
      ...(unit.fuelType ? [unit.fuelType] : []),
      ...(unit.vehicleFeatures ?? []).flatMap((group) => group.items.slice(0, 2)),
    ],
    dealerName: dealer.name,
    dealerPhone: dealer.phone,
    dealerAddress: `${dealer.address}, ${dealer.city}, ${dealer.state} ${dealer.zipCode}`,
    dealerRating: dealer.rating,
    distance: dealer.distance ?? 0,
    isNew: unit.isNewlyListed,
    isCertified: unit.isCertified,
    priceReduced: unit.isReducedPrice,
  })), [marketData.listings, vehicle.bodyStyle]);

  const sortedShortlistListings = useMemo(() => {
    const listings = [...marketData.listings];
    return listings.sort((a, b) => {
      if (listingSort === 'distance') {
        const aDistance = a.dealer.distance;
        const bDistance = b.dealer.distance;
        if (aDistance === undefined && bDistance !== undefined) return 1;
        if (aDistance !== undefined && bDistance === undefined) return -1;
        return (aDistance ?? 0) - (bDistance ?? 0) || a.unit.price - b.unit.price;
      }
      if (listingSort === 'days') {
        const aDays = a.unit.daysOnLot;
        const bDays = b.unit.daysOnLot;
        if (aDays === undefined && bDays !== undefined) return 1;
        if (aDays !== undefined && bDays === undefined) return -1;
        return (bDays ?? 0) - (aDays ?? 0) || a.unit.price - b.unit.price;
      }
      if (listingSort === 'price-gap') {
        const getGap = ({ unit }: MarketInventoryMatch) => unit.isNew
          ? (unit.msrp && unit.msrp > 0 ? unit.msrp - unit.price : undefined)
          : marketData.averageAskingPrice - unit.price;
        const aGap = getGap(a);
        const bGap = getGap(b);
        if (aGap === undefined && bGap !== undefined) return 1;
        if (aGap !== undefined && bGap === undefined) return -1;
        return (bGap ?? 0) - (aGap ?? 0) || a.unit.price - b.unit.price;
      }
      return a.unit.price - b.unit.price;
    });
  }, [listingSort, marketData.averageAskingPrice, marketData.listings]);
  const visibleShortlistListings = showAllShortlistListings
    ? sortedShortlistListings
    : sortedShortlistListings.slice(0, 8);
  const selectedShortlistListings = sortedShortlistListings.filter((match) => shortlistCompareKeys.includes(getLocalListingKey(match)));
  useEffect(() => {
    const availableKeys = new Set(marketData.listings.map(getLocalListingKey));
    setShortlistCompareKeys((current) => current.filter((key) => availableKeys.has(key)));
  }, [marketData.listings]);
  const toggleShortlistCompare = (match: MarketInventoryMatch) => {
    const listingKey = getLocalListingKey(match);
    setShortlistCompareKeys((current) => current.includes(listingKey)
      ? current.filter((key) => key !== listingKey)
      : current.length < 3 ? [...current, listingKey] : current);
  };

  const benchmarkRows = useMemo(
    () => [
      ...(marketData.averageMsrp ? [{ label: 'Average listing MSRP', value: marketData.averageMsrp, comparison: 'Reported in Autotrader listing records' }] : []),
      { label: 'Median asking price', value: marketData.currentAskingMedian, comparison: 'Middle listed price in the returned local results' },
      { label: 'Average asking price', value: marketData.averageAskingPrice, comparison: `Across returned listings within ${radiusMiles} miles` },
      ...(marketData.bestPrice ? [{
        label: 'Lowest current ask',
        value: marketData.bestPrice.vehicle.price,
        comparison: `${formatPrice(Math.abs(marketData.bestPrice.savingsVsMarket))} ${marketData.bestPrice.savingsVsMarket >= 0 ? 'below' : 'above'} the local average ask`,
        emphasis: true,
      }] : []),
      {
        label: 'Highest local ask',
        value: marketData.statistics.highPrice ?? marketData.averageAskingPrice,
        comparison: 'Highest price among the returned listings',
      },
    ],
    [marketData, radiusMiles]
  );
  const observedPriceGap = marketData.bestPrice
    ? Math.max(0, marketData.averageAskingPrice - marketData.bestPrice.vehicle.price)
    : 0;
  if (!isOpen) return null;

  if (!marketData.bestPrice || !marketData.bestDeal || !marketData.bestNegotiation) {
    return createPortal(
      <div className="market-intelligence-modal__overlay" onClick={onClose}>
        <div
          className="market-intelligence-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="market-intelligence-modal-title"
          onClick={(event) => event.stopPropagation()}
        >
          <div className={`market-intelligence-modal__header${isHeaderCompact ? ' market-intelligence-modal__header--compact' : ''}`}>
            <div className="market-intelligence-modal__header-main">
              <div className="market-intelligence-modal__hero-copy">
                <div className="market-intelligence-modal__eyebrow-row">
                  <p className="market-intelligence-modal__eyebrow">The local buyer’s guide · {location.label}</p>
                  {showConditionToggle && (
                    <ConditionToggle condition={vehicle.condition === 'used' ? 'used' : 'new'} onChange={onConditionChange} />
                  )}
                </div>
                <h2 id="market-intelligence-modal-title" className="market-intelligence-modal__title">
                  {vehicle.year} {vehicle.make} {vehicle.model}
                </h2>
                <p className="market-intelligence-modal__subhead">
              {liveInventoryStatus === 'loading'
                ? 'Searching local inventory'
                : liveInventoryStatus === 'error'
                  ? 'Local inventory unavailable'
                  : 'Local market results'}
                </p>
              </div>
              <button className="market-intelligence-modal__close" onClick={onClose} aria-label="Close market intelligence">
                <X size={20} />
              </button>
            </div>
          </div>
          <div className="market-intelligence-modal__body" ref={modalBodyRef} onScroll={handleModalBodyScroll}>
            <MarketIntelligenceSnapshot
              vehicle={vehicle}
              location={location}
              radiusMiles={radiusMiles}
              liveInventory={inventoryForMarket}
              liveInventoryStatus={liveInventoryStatus}
              onLoadMoreInventory={onLoadMoreInventory}
              isLoadingMoreInventory={isLoadingMoreInventory}
              onLocationChange={onLocationChange}
              onRadiusChange={onRadiusChange}
              onSeeLocalInventory={() => undefined}
              showLocalComparison
              variant="modal"
              idPrefix="market-intelligence-modal-local-signals"
              experience={experience}
            />
            <p className="market-intelligence-modal__source-note" role="status">
              {liveInventoryStatus === 'loading'
                ? 'Searching Autotrader for listings near this ZIP code…'
                : liveInventoryStatus === 'error'
                  ? `Live listings could not be loaded near ZIP ${location.zipCode ?? ''}. Try again or change the search area.`
                  : 'No matching local listings were returned for this ZIP code and distance. Try another ZIP code or expand the search radius.'}
            </p>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  return createPortal(
    <div
      className="market-intelligence-modal__overlay"
      onClick={onClose}
    >
      <div
        className="market-intelligence-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="market-intelligence-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={`market-intelligence-modal__header${isHeaderCompact ? ' market-intelligence-modal__header--compact' : ''}`}>
          <div className="market-intelligence-modal__header-main">
            <div className="market-intelligence-modal__hero-copy">
              <div className="market-intelligence-modal__eyebrow-row">
                <p className="market-intelligence-modal__eyebrow">The local buyer’s guide · {location.label}</p>
                {showConditionToggle && (
                  <ConditionToggle condition={vehicle.condition === 'used' ? 'used' : 'new'} onChange={onConditionChange} />
                )}
              </div>
              <h2 id="market-intelligence-modal-title" className="market-intelligence-modal__title">
                {vehicle.year} {vehicle.make} {vehicle.model}
              </h2>
              <p className="market-intelligence-modal__subhead">
                Your next {vehicle.make} {vehicle.model}. The whole local picture. {vehicle.bodyStyle} · <span className="market-intelligence-modal__subhead-radius">{radiusMiles} mi radius</span>.
              </p>
              <p className="market-intelligence-modal__source-note">{marketData.sourceNote}</p>
            </div>
            <div className="market-intelligence-modal__vehicle-rating" aria-label={`Car and Driver rating ${vehicle.staffRating} out of 10`}>
              <strong><span>{vehicle.staffRating}</span><small>/10</small></strong>
              <span><BadgeCheck size={14} aria-hidden="true" /> C/D rating</span>
            </div>
          <div className="market-intelligence-modal__header-actions">
            <div className="market-intelligence-modal__header-metrics">
              <div className="market-intelligence-modal__header-metric market-intelligence-modal__header-metric--opportunity">
                <span className="market-intelligence-modal__header-metric-label">
                  Local inventory signal
                  <ScoreTooltip
                    id="market-opportunity-score-tooltip"
                    label={`Explain market opportunity grade ${scoreToGrade(marketData.opportunityScore)}`}
                    title={`Why ${scoreToGrade(marketData.opportunityScore)}`}
                    intro="This rule-based indicator summarizes current local listings; it is not a forecast or a recommendation to buy:"
                    factors={[
                      `Average asking price: ${formatPrice(marketData.averageAskingPrice)}`,
                      `Lowest current ask: ${formatPrice(marketData.bestPrice.vehicle.price)}`,
                      `${marketData.localInventory} matching listings across ${marketData.dealerInsights.length} dealers`,
                    ]}
                    summary={`${marketData.opportunityScore}/100 maps to ${scoreToGrade(marketData.opportunityScore)}. It summarizes asking prices, listing age, and reported price reductions, but does not predict the final price you can negotiate.`}
                  />
                </span>
                <strong>{scoreToGrade(marketData.opportunityScore)}</strong>
              </div>
              <div className="market-intelligence-modal__header-metric market-intelligence-modal__header-metric--deal">
                <span className="market-intelligence-modal__header-metric-label">
                  Listing comparison
                  <ScoreTooltip
                    id="listing-comparison-score-tooltip"
                    label={`Explain listing comparison score ${marketData.dealScore} out of 100`}
                    title={`Listing comparison · ${marketData.dealScore}/100`}
                    intro="This rule-based indicator summarizes current listing data; it is not a predicted transaction price:"
                    factors={[
                      `${formatPrice(observedPriceGap)} difference between the average and lowest asking price`,
                      `${marketData.localInventory} matching listings across ${marketData.dealerInsights.length} dealers`,
                      `${marketData.avgDaysOnLot} average days on lot`,
                      `${marketData.statistics.priceDropCount} listings with reported price reductions`,
                    ]}
                    summary="The score reflects returned listing data. Asking prices are not transaction prices, and the score is not advice about when to buy. Fees, incentives, equipment, financing, and trade-in are not included."
                  />
                </span>
                <strong>{marketData.dealScore}/100</strong>
              </div>
            </div>
          </div>
          <button
            className="market-intelligence-modal__close"
            onClick={onClose}
            aria-label="Close market intelligence"
          >
            <X size={20} />
          </button>
          </div>
        </div>

        <div className="market-intelligence-modal__body" ref={modalBodyRef} onScroll={handleModalBodyScroll}>
          <MarketIntelligenceSnapshot
            vehicle={vehicle}
            location={location}
            radiusMiles={radiusMiles}
            liveInventory={inventoryForMarket}
            liveInventoryStatus={liveInventoryStatus}
            onLoadMoreInventory={onLoadMoreInventory}
            isLoadingMoreInventory={isLoadingMoreInventory}
            onLocationChange={onLocationChange}
            onRadiusChange={onRadiusChange}
            onSeeLocalInventory={() => document.getElementById('market-intelligence-modal-local-signals-local-matches')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
            showLocalComparison
            variant="modal"
            idPrefix="market-intelligence-modal-local-signals"
            experience={experience}
            onFilteredInventorySummaryChange={handleFilteredInventorySummaryChange}
          />

          <div className="market-intelligence-modal__more-details">
            <div className="market-intelligence-modal__more-details-body">
          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Market-wide verdict</p>
                <h3 className="market-intelligence-modal__section-title">Local asking prices range from {formatPrice(marketData.statistics.lowPrice ?? marketData.bestPrice.vehicle.price)} to {formatPrice(marketData.statistics.highPrice ?? marketData.bestPrice.vehicle.price)}.</h3>
                <p className="market-intelligence-modal__source-note">
                  This read uses all {marketData.localInventory} matching local listings. The filters above narrow the map, list, and chart.
                </p>
              </div>
            </div>
            <article className="market-intelligence-modal__intelligence-card">
              <div>
                <Badge variant="info">Asking-price snapshot</Badge>
                <p className="market-intelligence-modal__intelligence-copy">{marketData.recommendation}</p>
                <p className="market-intelligence-modal__intelligence-note">{marketData.rationale}</p>
              </div>
              <dl className="market-intelligence-modal__intelligence-metrics">
                <div>
                  <dt>Listings in area</dt>
                  <dd>{marketData.localInventory}</dd>
                </div>
                <div>
                  <dt>Average asking price</dt>
                  <dd>{formatPrice(marketData.averageAskingPrice)}</dd>
                </div>
                <div>
                  <dt>Lowest current ask</dt>
                  <dd>{formatPrice(marketData.bestPrice.vehicle.price)}</dd>
                </div>
              </dl>
              <p className="market-intelligence-modal__source-note">The gap between the average ask and lowest ask is {formatPrice(observedPriceGap)}. It is a difference in listed prices, not guaranteed savings; taxes, fees, incentives, equipment, and financing can change the final price.</p>
            </article>
          </section>

          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Local snapshot</p>
                <h3 className="market-intelligence-modal__section-title">The market at a glance</h3>
              </div>
            </div>
            <div className="market-intelligence-modal__kpi-grid">
              {marketData.kpiCards.map((card) => (
                <article key={card.label} className="market-intelligence-modal__kpi-card">
                  <div className="market-intelligence-modal__kpi-head">
                    <span>{card.label}</span>
                  </div>
                  <strong>{card.value}</strong>
                  <p>{card.comparison}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">What should I pay?</p>
                <h3 className="market-intelligence-modal__section-title">Use the local asking range as your reference.</h3>
                <p className="market-intelligence-modal__source-note">
                  Adjust for mileage, trim, equipment, and verified condition. Asking prices are not transaction prices.
                </p>
              </div>
            </div>
            <div className="market-intelligence-modal__split">
              <div className="market-intelligence-modal__ladder">
                {benchmarkRows.map((row) => (
                  <div
                    key={row.label}
                    className={`market-intelligence-modal__ladder-row${row.emphasis ? ' market-intelligence-modal__ladder-row--emphasis' : ''}`}
                  >
                    <div className="market-intelligence-modal__ladder-copy">
                      <strong>{row.label}</strong>
                      <span>{row.comparison}</span>
                    </div>
                    <strong className="market-intelligence-modal__ladder-value">{formatPrice(row.value)}</strong>
                  </div>
                ))}
              </div>
              <div className="market-intelligence-modal__stack-card">
                <div className="market-intelligence-modal__callout">
                  <span>Observed asking-price gap</span>
                  <strong>{formatPrice(observedPriceGap)}</strong>
                  <p>Difference between the local average ask and the lowest current ask. This is not a promised saving.</p>
                </div>
                <div className="market-intelligence-modal__callout">
                  <span>Price position vs market</span>
                  <strong>{marketData.bestPrice.savingsVsMarket >= 0 ? 'Below average ask' : 'Above average ask'}</strong>
                  <p>The lowest current ask is {formatPrice(Math.abs(marketData.bestPrice.savingsVsMarket))} {marketData.bestPrice.savingsVsMarket >= 0 ? 'below' : 'above'} the local average asking price.</p>
                </div>
              </div>
            </div>
          </section>

          <section className="market-intelligence-modal__section" id="market-intelligence-dealers">
            <div className="market-intelligence-modal__section-head market-intelligence-modal__section-head--controls">
              <div>
                <p className="market-intelligence-modal__section-kicker">Your local shortlist</p>
                <h3 className="market-intelligence-modal__section-title">Compare individual vehicles.</h3>
                <p className="market-intelligence-modal__source-note">
                  {marketData.isLive ? 'Each row is one local listing. Compare trim, reported MSRP, mileage, dealer distance, and listing age. Listing prices can change; confirm details and request an itemized out-the-door quote.' : 'Sample vehicle listings. Compare trim, equipment, history, and written out-the-door prices.'}
                </p>
              </div>
              <div className="market-intelligence-modal__filters">
                <Select
                  label="Sort vehicles"
                  value={listingSort}
                  options={listingSortOptions}
                  onChange={(event) => setListingSort(event.target.value as ListingSort)}
                  wrapperClassName="market-intelligence-modal__sort"
                />
              </div>
            </div>
            <p className="market-intelligence-modal__shortlist-status" role="status">
              {marketData.listings.length} vehicles · {selectedShortlistListings.length} of 3 selected to compare
              {selectedShortlistListings.length > 0 && (
                <button
                  type="button"
                  onClick={() => document.getElementById('market-intelligence-shortlist-comparison')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                >
                  View comparison
                </button>
              )}
            </p>
            <div className="market-intelligence-modal__table-wrap">
              <table className="market-intelligence-modal__table">
                <thead>
                  <tr>
                    <th>Vehicle</th>
                    <th>Asking price</th>
                    <th>Price context</th>
                    <th>Odometer</th>
                    <th>Dealer · distance</th>
                    <th>Days on lot</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleShortlistListings.map((match) => {
                    const listingKey = getLocalListingKey(match);
                    const isCompared = shortlistCompareKeys.includes(listingKey);
                    const listingUrl = getLocalListingUrl(match);
                    const vehicleLabel = `${match.unit.year} ${match.unit.make} ${match.unit.model} ${match.unit.trim}`.replace(/\s+/g, ' ').trim();
                    return (
                    <tr key={listingKey}>
                      <td>
                        <div className="market-intelligence-modal__dealer-cell">
                          <strong>{vehicleLabel}</strong>
                          <span>{match.unit.exteriorColor ?? 'Color not reported'}{match.unit.stockNumber ? ` · Stock ${match.unit.stockNumber}` : ''}</span>
                        </div>
                      </td>
                      <td className="market-intelligence-modal__listing-price">{formatPrice(match.unit.price)}</td>
                      <td>{getListingPriceContext(match, marketData.averageAskingPrice)}</td>
                      <td>{match.unit.isNew ? 'N/A · new' : match.unit.mileage != null ? `${match.unit.mileage.toLocaleString()} mi` : 'Not reported'}</td>
                      <td>
                        <div className="market-intelligence-modal__dealer-cell">
                          <strong>{match.dealer.name}</strong>
                          <span>{getDealerDistanceLabel(match.dealer.distance)} · {match.dealer.city}</span>
                        </div>
                      </td>
                      <td>{match.unit.daysOnLot != null ? `${match.unit.daysOnLot} days` : 'Not reported'}</td>
                      <td>
                        <div className="market-intelligence-modal__shortlist-actions">
                          <a href={listingUrl} target="_blank" rel="noopener noreferrer">
                            {match.unit.dealerUrl ? 'View listing' : 'Search listings'}
                          </a>
                          <button
                            type="button"
                            aria-pressed={isCompared}
                            aria-label={`${isCompared ? 'Remove' : 'Add'} ${vehicleLabel} at ${match.dealer.name} ${isCompared ? 'from' : 'to'} comparison`}
                            disabled={!isCompared && shortlistCompareKeys.length >= 3}
                            onClick={() => toggleShortlistCompare(match)}
                          >
                            {isCompared ? 'Remove' : 'Compare'}
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {sortedShortlistListings.length > 8 && (
              <button
                type="button"
                className="market-intelligence-modal__shortlist-more"
                aria-expanded={showAllShortlistListings}
                onClick={() => setShowAllShortlistListings((showingAll) => !showingAll)}
              >
                {showAllShortlistListings ? 'Show fewer vehicles' : `Show all ${sortedShortlistListings.length} vehicles`}
              </button>
            )}
            {selectedShortlistListings.length > 0 && (
              <div id="market-intelligence-shortlist-comparison" className="market-intelligence-modal__shortlist-comparison" aria-labelledby="market-intelligence-shortlist-comparison-title">
                <div className="market-intelligence-modal__shortlist-comparison-heading">
                  <h4 id="market-intelligence-shortlist-comparison-title">Side-by-side comparison</h4>
                  <span>{selectedShortlistListings.length} of 3 vehicles</span>
                </div>
                <div className="market-intelligence-modal__shortlist-comparison-grid">
                  {selectedShortlistListings.map((match) => {
                    const listingKey = getLocalListingKey(match);
                    const title = `${match.unit.year} ${match.unit.make} ${match.unit.model}${match.unit.trim ? ` ${match.unit.trim}` : ''}`;
                    return (
                      <article key={listingKey}>
                        <ShortlistComparisonPhoto
                          src={match.unit.imageUrl ?? match.unit.imageUrls?.[0]}
                          alt={title}
                        />
                        <div className="market-intelligence-modal__shortlist-comparison-title">
                          <strong>{title}</strong>
                          <button type="button" aria-label={`Remove ${match.unit.year} ${match.unit.make} ${match.unit.model} ${match.unit.trim} from comparison`} onClick={() => toggleShortlistCompare(match)}>Remove</button>
                        </div>
                        <dl>
                          <div><dt>Asking price</dt><dd>{formatPrice(match.unit.price)}</dd></div>
                          <div><dt>Price context</dt><dd>{getListingPriceContext(match, marketData.averageAskingPrice)}</dd></div>
                          <div><dt>Dealer</dt><dd>{match.dealer.name}</dd></div>
                          <div><dt>Distance</dt><dd>{getDealerDistanceLabel(match.dealer.distance)}</dd></div>
                          <div><dt>Odometer</dt><dd>{match.unit.isNew ? 'N/A · new' : match.unit.mileage != null ? `${match.unit.mileage.toLocaleString()} mi` : 'Not reported'}</dd></div>
                          <div><dt>Days on lot</dt><dd>{match.unit.daysOnLot != null ? `${match.unit.daysOnLot} days` : 'Not reported'}</dd></div>
                        </dl>
                      </article>
                    );
                  })}
                </div>
                <p>Compare matching trim and equipment, then ask each seller for an itemized out-the-door quote.</p>
              </div>
            )}
          </section>

          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head market-intelligence-modal__section-head--controls">
              <div>
                <p className="market-intelligence-modal__section-kicker">Market movement</p>
                <h3 className="market-intelligence-modal__section-title">Signals to keep in view.</h3>
                <p className="market-intelligence-modal__source-note">
                  Current Autotrader listings and dated listing price changes. The feed does not include historical inventory or transaction prices.
                </p>
              </div>
              <Tabs
                items={marketWindowTabs}
                value={marketWindow}
                onChange={setMarketWindow}
                variant="pills"
                fullWidth={false}
                ariaLabel="Market scenario window"
              />
            </div>
            <div className="market-intelligence-modal__timeline-grid">
              {marketData.timelineMetrics.map((metric) => (
                <article key={metric.label} className="market-intelligence-modal__timeline-card">
                  <div className="market-intelligence-modal__timeline-head">
                    <strong>{metric.label}</strong>
                    <Badge variant={metric.trend === 'up' ? 'success' : metric.trend === 'down' ? 'info' : 'neutral'}>
                      {metric.trendLabel ?? (metric.trend === 'up' ? 'Rising' : metric.trend === 'down' ? 'Falling' : metric.trend === 'flat' ? 'Flat' : 'Not reported')}
                    </Badge>
                  </div>
                  <p>{metric.insight}</p>
                </article>
              ))}
            </div>
            <div className="market-intelligence-modal__insight-banner">
              <LineChart size={18} />
              <p>{marketData.rationale}</p>
            </div>
          </section>

          <section className="market-intelligence-modal__section market-intelligence-modal__section--expert-tip">
            <div className="market-intelligence-modal__section-head">
              <div>
                <div className="market-intelligence-modal__expert-tip-header">
                  <BadgeCheck size={24} aria-hidden="true" />
                  <p>C/D Expert Tip:</p>
                </div>
                <h3 className="market-intelligence-modal__section-title">Walk in with a plan, not just a price.</h3>
              </div>
            </div>
            <div className="market-intelligence-modal__strategy-grid">
              <article className="market-intelligence-modal__strategy-card">
                <strong>Current listing signal</strong>
                <p>{marketData.statistics.priceDropCount} local listings report a price reduction; average time on lot is {marketData.avgDaysOnLot > 0 ? `${marketData.avgDaysOnLot} days` : 'not reported'}.</p>
              </article>
              <article className="market-intelligence-modal__strategy-card">
                <strong>Best listing to compare</strong>
                <p>{marketData.bestPrice.dealer.name} has the lowest current asking price at {formatPrice(marketData.bestPrice.vehicle.price)}.</p>
              </article>
              <article className="market-intelligence-modal__strategy-card">
                <strong>Ask for an out-the-door quote</strong>
                <p>Request an itemized quote, then compare total cost with similar vehicles and equipment. The current listings do not support a precise offer amount.</p>
              </article>
              <article className="market-intelligence-modal__strategy-card">
                <strong>Observed price gap</strong>
                <p>The local average ask is {formatPrice(marketData.averageAskingPrice - marketData.bestPrice.vehicle.price) } above the lowest returned listing.</p>
              </article>
              <article className="market-intelligence-modal__strategy-card">
                <strong>Compare before choosing</strong>
                <p>Use matching year, trim, mileage, and reported vehicle history when comparing listings.</p>
              </article>
              <article className="market-intelligence-modal__strategy-card">
                <strong>Listing history</strong>
                <p>{marketData.priceTrend === undefined ? 'No dated price changes were returned for this search.' : `Listed prices changed ${formatPercent(marketData.priceTrend)} over the selected window.`}</p>
              </article>
            </div>
          </section>

          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Negotiation toolkit</p>
                <h3 className="market-intelligence-modal__section-title">Ask for the same details from every seller.</h3>
              </div>
            </div>
            <div className="market-intelligence-modal__toolkit">
              <dl className="market-intelligence-modal__toolkit-metrics">
                <div>
                  <dt>Lowest current ask</dt>
                  <dd>{formatPrice(marketData.bestPrice.vehicle.price)}</dd>
                </div>
                <div>
                  <dt>Highest local ask</dt>
                  <dd>{formatPrice(Math.max(...marketData.dealerInsights.map((row) => row.vehicle.price)))}</dd>
                </div>
                <div>
                  <dt>Average reported price reduction</dt>
                  <dd>{marketData.averageReduction ? formatPrice(marketData.averageReduction) : 'Not provided'}</dd>
                </div>
                <div>
                  <dt>Average days on lot</dt>
                  <dd>{marketData.avgDaysOnLot > 0 ? `${marketData.avgDaysOnLot} days` : 'Not reported'}</dd>
                </div>
              </dl>
              <div className="market-intelligence-modal__toolkit-notes">
                <article>
                  <h4>Listing age context</h4>
                  <p>Returned listings average {marketData.avgDaysOnLot > 0 ? `${marketData.avgDaysOnLot} days on lot` : 'an unreported number of days on lot'}. Longer lot age can be a conversation starter, but does not guarantee a discount.</p>
                </article>
                <article>
                  <h4>Opening line</h4>
                  <p>I am seeing comparable inventory near {formatPrice(marketData.bestPrice.vehicle.price)} and want to work from that market level.</p>
                </article>
                <article>
                  <h4>Fallback move</h4>
                  <p>Ask each dealer for a current out-the-door quote and verify that the Autotrader listing is still available.</p>
                </article>
              </div>
            </div>
          </section>

          <section className="market-intelligence-modal__section" id="market-intelligence-more-listings">
            <ForSaleNearYou
              vehicleName={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
              make={vehicle.make}
              model={vehicle.model}
              bodyStyle={vehicle.bodyStyle}
              maxPrice={Number.MAX_SAFE_INTEGER}
              location={location.label}
              title={`More ${vehicle.year} ${vehicle.make} ${vehicle.model} listings`}
              listings={forSaleListings}
              modalVariant
            />
          </section>

          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">What’s nearby?</p>
                <h3 className="market-intelligence-modal__section-title">Enough choice to compare. Verify the details.</h3>
                <p className="market-intelligence-modal__source-note">
                  Longer lot age can be a conversation starter, but it does not guarantee a discount.
                </p>
              </div>
            </div>
            <div className="market-intelligence-modal__quality-grid">
              <article>
                <span>Local {marketData.condition} inventory</span>
                <strong>{marketData.localInventory} vehicles</strong>
                <p>{marketData.avgDaysOnLot} average days on lot across {marketData.dealerInsights.length} nearby sellers.</p>
              </article>
              <article>
                <span>{marketData.condition === 'used' ? 'Reported history + low mileage' : 'New vehicle details'}</span>
                <strong>{marketData.condition === 'used' ? `${marketData.qualityMatchCount} of ${marketData.localInventory}` : 'Compare trims'}</strong>
                <p>{marketData.condition === 'used' ? `${marketData.isLive ? 'Current Autotrader listings' : 'Sample listings'} with one owner, no reported accidents, and under 30,000 miles. Verify the VIN history, service records, and warranty.` : 'Mileage and ownership history apply to used vehicles. For new inventory, compare trim, equipment, window sticker, and dealer fees.'}</p>
              </article>
            </div>
          </section>

          {marketData.modelYearCounts.some(({ year, count }) => year !== Number(vehicle.year) && count > 0) && (
          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Widen the search, not the guesswork</p>
                <h3 className="market-intelligence-modal__section-title">The buying equation changes by year and condition.</h3>
                <p className="market-intelligence-modal__source-note">
                  Nearby year counts include new and used listings. {vehicle.year} reflects the selected {marketData.condition} search.
                </p>
              </div>
            </div>
            <div className="market-intelligence-modal__year-grid" aria-label="Nearby model year inventory">
              {marketData.modelYearCounts.map(({ year, count }) => (
                <article key={year} aria-current={year === parseInt(vehicle.year, 10) ? 'true' : undefined}>
                  <strong>{year}</strong>
                  <span>{count} nearby</span>
                </article>
              ))}
            </div>
            <div className="market-intelligence-modal__condition-grid">
              <article>
                <span>{vehicle.year} · {marketData.condition} · selected market</span>
                <strong>{marketData.localInventory ? formatPrice(marketData.averageAskingPrice) : 'No local listings'}</strong>
                <p>{marketData.localInventory} vehicles in the selected {radiusMiles}-mile area.</p>
              </article>
              <article>
                <span>{marketData.conditionComparison.year} · {marketData.conditionComparison.condition} · comparison</span>
                <strong>{marketData.conditionComparison.sourceUnavailable ? 'Live data unavailable' : marketData.conditionComparison.count ? formatPrice(marketData.conditionComparison.averagePrice) : 'No local listings'}</strong>
                <p>{marketData.conditionComparison.sourceUnavailable ? `The live feed did not return ${marketData.conditionComparison.condition} listings for this area.` : `${marketData.conditionComparison.count} vehicles in the same area. Compare warranty, financing, taxes, fees, and total cost before choosing.`}</p>
              </article>
            </div>
          </section>
          )}

          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Behind the numbers</p>
                <h3 className="market-intelligence-modal__section-title">Useful guidance. Clear limits.</h3>
              </div>
            </div>
            <div className="market-intelligence-modal__method-grid">
              <article>
                <strong>What this market covers</strong>
                <p>{marketData.sourceNote} Totals reflect the selected year and {marketData.condition} inventory.</p>
              </article>
              <article>
                <strong>How to read the signals</strong>
                <p>Typical asking prices and deal scores are comparison points. Asking prices exclude taxes, title, and dealer fees.</p>
              </article>
              <article>
                <strong>Verify before you buy</strong>
                <p>Listings and availability can change. Confirm the vehicle history, condition, fees, and final price directly with the seller.</p>
              </article>
            </div>
          </section>
            </div>
          </div>
        </div>

        <div className="market-intelligence-modal__footer">
          <div className="market-intelligence-modal__footer-summary">
            <div>
              <span>
                {filteredInventorySummary?.isFiltered
                  ? filteredInventorySummary.count === 0
                    ? 'Filtered inventory'
                    : `Best price in ${filteredInventorySummary.count} filtered listings`
                  : 'Lowest current ask'}
              </span>
              <strong>
                {filteredInventorySummary?.isFiltered
                  ? filteredInventorySummary.bestPrice === null ? 'No cars match' : formatPrice(filteredInventorySummary.bestPrice)
                  : formatPrice(marketData.bestPrice.vehicle.price)}
              </strong>
            </div>
            <div>
              <span>{filteredInventorySummary?.isFiltered ? 'Price gap vs. filtered average ask' : 'Price gap vs. average ask'}</span>
              <strong>
                {filteredInventorySummary?.isFiltered
                  ? filteredInventorySummary.potentialSavings === null ? '—' : formatPrice(filteredInventorySummary.potentialSavings)
                  : formatPrice(Math.max(0, marketData.averageAskingPrice - marketData.bestPrice.vehicle.price))}
              </strong>
            </div>
          </div>
          <div className="market-intelligence-modal__footer-actions">
            <Link className="market-intelligence-modal__methodology-link" to={`/${vehicle.slug}/local-market-hub/how-it-works`}>
              How the Local Market Hub works
            </Link>
            <Button as="a" href="#find-dealers" size="small">
              View Local Inventory
            </Button>
            <Button as="a" href="#market-intelligence-more-listings" variant="ghost" size="small">
              Browse more {vehicle.model} listings
              <ArrowUpRight size={14} />
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default VehicleMarketIntelligenceModal;
