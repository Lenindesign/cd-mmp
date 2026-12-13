import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type UIEvent } from 'react';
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
import { Tabs, type TabItem } from '../Tabs';
import MarketIntelligenceSnapshot from '../MarketIntelligenceSnapshot';
import ForSaleNearYou from '../ForSaleNearYou';
import type { Listing } from '../../services/listingsService';
import { formatPrice } from '../../services/dealerService';
import {
  getVehicleMarketInventory,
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

const windowOptions: { value: MarketWindow; label: string }[] = [
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: '12m', label: '12 months' },
];

const marketWindowTabs: TabItem<MarketWindow>[] = windowOptions.map((option) => ({
  value: option.value,
  label: option.label,
}));

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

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

const ConditionToggle = ({
  condition,
  counts,
  onChange,
}: {
  condition: 'new' | 'used';
  counts?: { new: number; used: number };
  onChange?: (condition: 'new' | 'used') => void;
}) => (
  <div className="market-intelligence-modal__condition-toggle" role="group" aria-label="Inventory condition">
    <button type="button" aria-pressed={condition === 'new'} onClick={() => onChange?.('new')}>
      New {counts && <span className="market-intelligence-modal__condition-count">({counts.new})</span>}
    </button>
    <button type="button" aria-pressed={condition === 'used'} onClick={() => onChange?.('used')}>
      Used {counts && <span className="market-intelligence-modal__condition-count">({counts.used})</span>}
    </button>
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
  const handleHubSectionNavigation = (event: MouseEvent<HTMLAnchorElement>) => {
    const body = modalBodyRef.current;
    const targetId = event.currentTarget.hash.slice(1);
    const target = document.getElementById(targetId);
    if (!body || !target) return;

    event.preventDefault();
    const targetTop = target.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    body.scrollTo({ top: targetTop, behavior: 'smooth' });
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}#${targetId}`);
  };

  useEffect(() => {
    if (!isOpen) setIsHeaderCompact(false);
  }, [isOpen]);

  const [marketWindow, setMarketWindow] = useState<MarketWindow>('90d');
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
    const sameYearUsedMarket = getVehicleMarketInventory({
      vehicle: { ...vehicle, year: String(year), condition: 'used' },
      location,
      radiusMiles,
      liveInventory: inventoryForMarket,
    });
    const sameYearNewMarket = getVehicleMarketInventory({
      vehicle: { ...vehicle, year: String(year), condition: 'new' },
      location,
      radiusMiles,
      liveInventory: inventoryForMarket,
    });
    const comparisonYear = localMarket.condition === 'new' ? year - 1 : Math.max(year, 2026);
    const comparisonCondition = localMarket.condition === 'new' ? 'used' : 'new';
    const comparisonMarket = getVehicleMarketInventory({
      vehicle: { ...vehicle, year: String(comparisonYear), condition: comparisonCondition },
      location,
      radiusMiles,
      liveInventory: inventoryForMarket,
    });
    const comparisonUsesSameSource = localMarket.dataSource === 'sample' || comparisonMarket.dataSource === 'live';

    const bestPriceMatch = localMarket.bestPriceMatch;
    const bestPrice = bestPriceMatch ? { dealer: bestPriceMatch.dealer, vehicle: bestPriceMatch.unit } : undefined;
    const bestValueMatch = localMarket.bestValueMatch;
    const bestValue = bestValueMatch ? { dealer: bestValueMatch.dealer, vehicle: bestValueMatch.unit } : undefined;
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
    const currentAskingMedian = prices.length % 2 === 0 && prices.length > 1
      ? Math.round((prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2)
      : med;
    const valueReadyCount = localMarket.matches.filter((match) => match.valueRankable).length;

    const timelineMetrics: TimelineMetric[] = [
      { label: 'Local inventory', trend: 'unavailable', trendLabel: 'Current', insight: `${localInventory} matching listings across ${localMarket.dealerCount} dealers within ${radiusMiles} miles.` },
      { label: 'Typical days on lot', trend: 'unavailable', trendLabel: avgDaysOnLot > 0 ? 'Current' : 'Not reported', insight: avgDaysOnLot > 0 ? `Listings average ${avgDaysOnLot} days on lot.` : 'The current feed does not include listing age.' },
      { label: `Asking price movement · ${selectedWindowLabel}`, trend: priceTrendDirection, trendLabel: priceTrend === undefined ? 'Not reported' : `${formatPercent(priceTrend)}`, insight: priceTrend === undefined ? `Autotrader returned no dated price changes in the selected ${selectedWindowLabel.toLowerCase()} window.` : `Average change in listed prices across listings with dated price history; this is not transaction-price history.` },
      { label: 'Price reductions', trend: 'unavailable', trendLabel: 'Current', insight: `${localMarket.statistics.priceDropCount} listings report a price reduction${averageReduction ? `, averaging ${formatPrice(averageReduction)} off the prior ask` : ''}.` },
    ];

    const listings = [...localMarket.matches].sort((a, b) => a.unit.price - b.unit.price);
    const conditionCompareHasLiveData = comparisonMarket.dataSource === 'live';
    const recommendation = !bestPrice
      ? 'No matching Autotrader listings were returned for this location and model year.'
      : `${localInventory} current asking prices are available across ${localMarket.dealerCount} nearby dealers. ${localMarket.statistics.priceDropCount} listings report a price reduction and average lot age is ${avgDaysOnLot > 0 ? `${avgDaysOnLot} days` : 'not reported'}. These are listing signals, not a prediction of your final price.`;
    const rationale = priceTrend === undefined
      ? `This read uses current Autotrader asking prices, dealer distance, and listing age. Historical market demand is not included in the feed.`
      : `Dated Autotrader listing histories show an average asking-price change of ${formatPercent(priceTrend)} over ${selectedWindowLabel.toLowerCase()}. This is listing history, not sale-price history.`;

    return {
      bestPrice,
      bestValue,
      averageAskingPrice,
      avgDaysOnLot,
      localInventory,
      conditionCounts: {
        new: sameYearNewMarket.inventoryCount,
        used: sameYearUsedMarket.inventoryCount,
      },
      dealerCount: localMarket.dealerCount,
      feedUpdatedAt: localMarket.fetchedAt,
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
      valueReadyCount,
      opportunityScore,
      timelineMetrics,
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

  const averageReportedMileage = useMemo(() => {
    const values = marketData.listings.map(({ unit }) => unit.mileage).filter((value): value is number => value !== undefined && value >= 0);
    return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : undefined;
  }, [marketData.listings]);
  const benchmarkRows = useMemo(() => marketData.condition === 'used'
    ? [
        { label: 'Median asking price', value: formatPrice(marketData.currentAskingMedian), comparison: 'Half of returned listings ask less; half ask more.' },
        {
          label: 'Average reported mileage',
          value: averageReportedMileage !== undefined ? `${averageReportedMileage.toLocaleString()} mi` : 'Not reported',
          comparison: 'Mileage from the returned used listings; confirm each vehicle’s odometer.'
        },
      ]
    : [
        ...(marketData.averageMsrp
          ? [{ label: 'Average reported MSRP', value: formatPrice(marketData.averageMsrp), comparison: 'MSRP reported in local listing records.' }]
          : [{ label: 'Average asking price', value: formatPrice(marketData.averageAskingPrice), comparison: 'Current local listing prices; incentives and fees are separate.' }]),
        ...(marketData.averageMsrp ? [{
          label: 'Average ask vs. average MSRP',
          value: `${marketData.averageAskingPrice >= marketData.averageMsrp ? '+' : '−'}${formatPrice(Math.abs(marketData.averageAskingPrice - marketData.averageMsrp))}`,
          comparison: 'Local averages can reflect a different mix of trims and equipment; incentives and fees are separate.'
        }] : []),
      ], [averageReportedMileage, marketData]);
  const observedPriceGap = marketData.bestPrice
    ? Math.max(0, marketData.averageAskingPrice - marketData.bestPrice.vehicle.price)
    : 0;
  const conditionToggleCounts = liveInventoryStatus === 'loading' || liveInventoryStatus === 'error'
    ? undefined
    : marketData.conditionCounts;
  if (!isOpen) return null;

  if (!marketData.bestPrice) {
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
              <div className="market-intelligence-modal__header-topline">
                <p className="market-intelligence-modal__eyebrow">The local buyer’s guide · {location.label}</p>
                {showConditionToggle && (
                  <ConditionToggle condition={vehicle.condition === 'used' ? 'used' : 'new'} counts={conditionToggleCounts} onChange={onConditionChange} />
                )}
              </div>
              <div className="market-intelligence-modal__hero-copy">
                <h2 id="market-intelligence-modal-title" className="market-intelligence-modal__title">
                  {vehicle.year} {vehicle.make} {vehicle.model}
                </h2>
                <p className="market-intelligence-modal__header-status">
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
            <div className="market-intelligence-modal__header-topline">
              <p className="market-intelligence-modal__eyebrow">The local buyer’s guide · {location.label}</p>
              {showConditionToggle && (
                <ConditionToggle condition={vehicle.condition === 'used' ? 'used' : 'new'} counts={conditionToggleCounts} onChange={onConditionChange} />
              )}
            </div>
            <div className="market-intelligence-modal__hero-copy">
              <h2 id="market-intelligence-modal-title" className="market-intelligence-modal__title">
                {vehicle.year} {vehicle.make} {vehicle.model}
              </h2>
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
                      `${marketData.localInventory} matching listings across ${marketData.dealerCount} dealers`,
                    ]}
                    summary={`${marketData.opportunityScore}/100 maps to ${scoreToGrade(marketData.opportunityScore)}. It summarizes asking prices, listing age, and reported price reductions, but does not predict the final price you can negotiate.`}
                  />
                </span>
                <strong>{scoreToGrade(marketData.opportunityScore)}</strong>
              </div>
              <div className="market-intelligence-modal__header-metric market-intelligence-modal__header-metric--deal">
                <span className="market-intelligence-modal__header-metric-label">
                  Value-ready listings
                  <ScoreTooltip
                    id="listing-comparison-score-tooltip"
                    label="Explain value-ready listing count"
                    title="Which listings can be ranked for value?"
                    intro="A listing is ranked only when its comparable price and condition-specific details are available:"
                    factors={[
                      `${marketData.valueReadyCount} of ${marketData.localInventory} listings meet the value-ranking requirements`,
                      marketData.condition === 'new'
                        ? 'New: enough same-trim and equipment comparables, plus reported MSRP'
                        : 'Used: enough like-for-like comparables, mileage, clean title, and no reported accidents',
                      'All other listings remain available and are labeled limited data',
                    ]}
                    summary="This count shows data coverage, not a quality rating. Asking prices are not transaction prices; verify fees, incentives, equipment, and availability with the seller."
                  />
                </span>
                <strong>{marketData.valueReadyCount}/{marketData.localInventory}</strong>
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
          <div className="market-intelligence-modal__header-context">
            <div className="market-intelligence-modal__market-summary" aria-label={`Local market summary for ${marketData.condition} vehicles`}>
              <div className="market-intelligence-modal__market-summary-meta">
                <p className="market-intelligence-modal__header-status">
                  {marketData.isLive
                    ? `${marketData.localInventory} matching ${marketData.condition} listings · ${marketData.dealerCount} dealers${marketData.feedUpdatedAt ? ` · Updated ${new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(marketData.feedUpdatedAt))}` : ''}`
                    : `${marketData.localInventory} sample ${marketData.condition} listings · ${marketData.dealerCount} dealers`}
                </p>
                <details className="market-intelligence-modal__source-disclosure">
                  <summary aria-label="About local listing data"><Info size={14} aria-hidden="true" /></summary>
                  <p>{marketData.sourceNote}</p>
                </details>
              </div>
              <div className="market-intelligence-modal__market-summary-metrics">
                <div>
                  <span>Lowest asking price</span>
                  <strong>{marketData.statistics.lowPrice !== undefined ? formatPrice(marketData.statistics.lowPrice) : '—'}</strong>
                </div>
                <div>
                  <span>Median asking price</span>
                  <strong>{marketData.localInventory > 0 ? formatPrice(marketData.currentAskingMedian) : '—'}</strong>
                </div>
                <div>
                  <span>Highest asking price</span>
                  <strong>{marketData.statistics.highPrice !== undefined ? formatPrice(marketData.statistics.highPrice) : '—'}</strong>
                </div>
                <div>
                  <span>Average days on lot</span>
                  <strong>{marketData.avgDaysOnLot > 0 ? `${marketData.avgDaysOnLot} days` : 'Not reported'}</strong>
                </div>
              </div>
            </div>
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

          <nav className="market-intelligence-modal__section-nav" aria-label="Hub sections">
            <a href="#market-intelligence-modal-local-signals-local-matches" onClick={handleHubSectionNavigation}>Inventory</a>
            <a href="#market-intelligence-price-context" onClick={handleHubSectionNavigation}>Price context</a>
            <a href="#market-intelligence-modal-local-signals-local-matches" onClick={handleHubSectionNavigation}>Inventory &amp; compare</a>
            <a href="#market-intelligence-market-movement" onClick={handleHubSectionNavigation}>Market movement</a>
            <a href="#market-intelligence-guidance" onClick={handleHubSectionNavigation}>Buyer guidance</a>
          </nav>

          <div className="market-intelligence-modal__more-details">
            <div className="market-intelligence-modal__more-details-body">
          <section className="market-intelligence-modal__section" id="market-intelligence-price-context">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Price context · {marketData.condition}</p>
                <h3 className="market-intelligence-modal__section-title">{marketData.condition === 'used' ? 'Compare asking prices with mileage and history.' : 'Compare asking prices with reported MSRP.'}</h3>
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
                <p className="market-intelligence-modal__section-kicker">{marketData.condition === 'used' ? 'Used vehicle benchmark' : 'New vehicle benchmark'}</p>
                <h3 className="market-intelligence-modal__section-title">A quick read on the current local prices.</h3>
                <p className="market-intelligence-modal__source-note">
                  {marketData.condition === 'used'
                    ? 'Compare matching trim, mileage, equipment, and reported history. Asking prices are not transaction prices.'
                    : 'Compare the same trim and equipment; incentives and dealer fees can change the final cost.'}
                </p>
              </div>
            </div>
            <div className="market-intelligence-modal__split">
              <div className="market-intelligence-modal__ladder">
                {benchmarkRows.map((row) => (
                  <div
                    key={row.label}
                    className="market-intelligence-modal__ladder-row"
                  >
                    <div className="market-intelligence-modal__ladder-copy">
                      <strong>{row.label}</strong>
                      <span>{row.comparison}</span>
                    </div>
                    <strong className="market-intelligence-modal__ladder-value">{row.value}</strong>
                  </div>
                ))}
              </div>
              <p className="market-intelligence-modal__source-note">Use the price context as a starting point, then match trim, mileage, equipment, and history. Asking prices are not final out-the-door prices.</p>
            </div>
          </section>

          <section className="market-intelligence-modal__section" id="market-intelligence-market-movement">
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
              {marketData.timelineMetrics.filter((metric) => metric.label.startsWith('Asking price movement')).map((metric) => (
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

          <section className="market-intelligence-modal__section market-intelligence-modal__section--expert-tip" id="market-intelligence-guidance">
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
                <strong>{marketData.bestValue ? 'Start with a value-ranked listing' : 'Start with a price reference'}</strong>
                <p>{marketData.bestValue
                  ? `${marketData.bestValue.dealer.name} has a listing that ranks well against comparable local vehicles and reported condition details at ${formatPrice(marketData.bestValue.vehicle.price)}. Confirm its trim, equipment, condition, and availability.`
                  : `${marketData.bestPrice.dealer.name} has the lowest current asking price at ${formatPrice(marketData.bestPrice.vehicle.price)}. There is not enough detail to rank a best value, so use this as a price reference and confirm trim, equipment, condition, and availability.`}</p>
              </article>
              <article className="market-intelligence-modal__strategy-card">
                <strong>Ask for the out-the-door total</strong>
                <p>Request an itemized quote, then compare taxes, dealer fees, incentives, financing, and equipment with similar vehicles.</p>
              </article>
            </div>
            <div className="market-intelligence-modal__toolkit">
              <div className="market-intelligence-modal__toolkit-heading">
                <strong>Questions to take to the dealer</strong>
                <span>Use the live listing details to keep the conversation specific.</span>
              </div>
              <div className="market-intelligence-modal__toolkit-notes">
                <article>
                  <h4>Ask about this listing</h4>
                  <p>{marketData.avgDaysOnLot > 0 ? `This inventory averages ${marketData.avgDaysOnLot} days on lot. Ask how long this specific vehicle has been available and whether its price has changed.` : 'Ask how long this specific vehicle has been available and whether its price has changed.'} Time listed can start a conversation, but does not guarantee a discount.</p>
                </article>
                <article>
                  <h4>Set a price reference</h4>
                  <p>“I’m comparing similar local listings, including one currently asking {formatPrice(marketData.bestPrice.vehicle.price)}. Can you provide your best itemized out-the-door price?”</p>
                </article>
                <article>
                  <h4>Verify before you visit</h4>
                  <p>Confirm the vehicle is still available, then compare trim, equipment, taxes, dealer fees, incentives, and financing in writing.</p>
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
                <p>{marketData.avgDaysOnLot} average days on lot across {marketData.dealerCount} nearby sellers.</p>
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
            <Button as="a" href="#market-intelligence-snapshot" size="small">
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
