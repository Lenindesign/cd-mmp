import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  BadgeCheck,
  ChevronDown,
  Info,
  LineChart,
  X,
} from 'lucide-react';
import { Badge } from '../Badge';
import { Button } from '../Button';
import { OptimizedImage } from '../OptimizedImage';
import { Select } from '../TextField';
import { Tabs, type TabItem } from '../Tabs';
import MarketIntelligenceSnapshot from '../MarketIntelligenceSnapshot';
import {
  formatDistance,
  formatPrice,
  type DealerWithScore,
  type VehicleInventoryItem,
} from '../../services/dealerService';
import {
  getVehicleMarketInventory,
  type DealerRadius,
  type MarketLocation,
} from '../../services/marketIntelligenceService';
import type { LiveInventoryResponse } from '../../services/liveInventoryService';
import type { Vehicle as VehicleRecord } from '../../services/vehicleService';
import './VehicleMarketIntelligenceModal.css';

type TrendDirection = 'up' | 'down' | 'flat' | 'unavailable';
type MarketWindow = '30d' | '90d' | '12m';
type DealerSort = 'deal' | 'price' | 'distance' | 'inventory' | 'days' | 'negotiation';
type DealerFilter = 'all' | 'best' | 'price' | 'negotiation';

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

const windowOptions: { value: MarketWindow; label: string }[] = [
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: '12m', label: '12 months' },
];

const dealerSortOptions: { value: DealerSort; label: string }[] = [
  { value: 'deal', label: 'Deal score' },
  { value: 'price', label: 'Lowest price' },
  { value: 'distance', label: 'Closest dealer' },
  { value: 'inventory', label: 'Most inventory' },
  { value: 'days', label: 'Most days on lot' },
  { value: 'negotiation', label: 'Negotiation potential' },
];

const dealerFilterTabs: TabItem<DealerFilter>[] = [
  { value: 'all', label: 'All dealers' },
  { value: 'best', label: 'Best overall' },
  { value: 'price', label: 'Best price' },
  { value: 'negotiation', label: 'Best negotiation' },
];

const marketWindowTabs: TabItem<MarketWindow>[] = windowOptions.map((option) => ({
  value: option.value,
  label: option.label,
}));

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const formatSignedCurrency = (value: number) => `${value >= 0 ? '+' : '-'}${formatPrice(Math.abs(value))}`;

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

const getBuyerPowerLabel = (score: number) => {
  if (score >= 76) return 'Strong';
  if (score >= 60) return 'Moderate';
  return 'Weak';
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
}: VehicleMarketIntelligenceModalProps) => {
  const [marketWindow, setMarketWindow] = useState<MarketWindow>('90d');
  const [dealerSort, setDealerSort] = useState<DealerSort>('deal');
  const [dealerFilter, setDealerFilter] = useState<DealerFilter>('all');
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

  const marketData = useMemo(() => {
    const year = parseInt(vehicle.year, 10);
    const localMarket = getVehicleMarketInventory({ vehicle, location, radiusMiles, liveInventory });
    const dealers = localMarket.dealers;
    const comparisonYear = localMarket.condition === 'new' ? year - 1 : Math.max(year, 2026);
    const comparisonCondition = localMarket.condition === 'new' ? 'used' : 'new';
    const comparisonMarket = getVehicleMarketInventory({
      vehicle: { ...vehicle, year: String(comparisonYear), condition: comparisonCondition },
      location,
      radiusMiles,
      liveInventory,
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
    const historyCoverage = localMarket.matches.length
      ? localMarket.matches.filter(({ unit }) => unit.owners !== undefined || unit.accidents !== undefined).length / localMarket.matches.length
      : 0;
    const confidenceScore = clamp(Math.round(
      35 + Math.min(35, localInventory * 1.75) + Math.min(18, localMarket.dealerCount * 3) + historyCoverage * 12
    ), 35, 96);
    const fairPurchasePrice = bestPrice
      ? Math.round((averageAskingPrice + bestPrice.vehicle.price) / 2)
      : averageAskingPrice;
    const targetNegotiationPrice = bestPrice
      ? Math.max(bestPrice.vehicle.price, Math.round(fairPurchasePrice - Math.max(0, avgDiscount * 0.25)))
      : averageAskingPrice;
    const negotiationSpread = Math.max(0, averageAskingPrice - targetNegotiationPrice);
    const expectedNegotiationLow = Math.round(negotiationSpread * 0.5);
    const expectedNegotiationHigh = Math.round(negotiationSpread);
    const buyerPower = bestNegotiation ? getBuyerPowerLabel(bestNegotiation.negotiationPotential) : 'Unknown';
    const marketStatus = dealScore >= 75 ? 'Buy Now' : dealScore >= 55 ? 'Compare Offers' : 'Wait';
    const selectedWindowLabel = windowOptions.find((option) => option.value === marketWindow)?.label ?? '90 days';
    const priceRangeLabel = prices.length ? `${formatPrice(prices[0])}–${formatPrice(prices[prices.length - 1])}` : 'Not available';
    const currentAskingMedian = prices.length % 2 === 0 && prices.length > 1
      ? Math.round((prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2)
      : med;

    const kpiCards: KpiCardData[] = [
      { label: 'Average asking price', value: formatPrice(averageAskingPrice), comparison: `${localInventory} Autotrader listings in range` },
      { label: 'Median asking price', value: formatPrice(currentAskingMedian), comparison: `Across ${localMarket.dealerCount} nearby dealers` },
      { label: 'Local asking range', value: priceRangeLabel, comparison: 'Lowest to highest listed price' },
      { label: 'Best available deal', value: bestPrice ? formatPrice(bestPrice.vehicle.price) : 'Not available', comparison: bestPrice ? `${formatSignedCurrency(bestPrice.savingsVsMarket)} vs. local average` : 'No matching listings' },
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
    const conditionCompareHasLiveData = comparisonMarket.dataSource === 'live';
    const recommendation = !bestPrice
      ? 'No matching Autotrader listings were returned for this location and model year.'
      : `${marketStatus === 'Buy Now' ? 'Several listings offer room to compare' : 'Compare the available local asks'} across ${localInventory} listings. ${localMarket.statistics.priceDropCount} report a price reduction and average lot age is ${avgDaysOnLot > 0 ? `${avgDaysOnLot} days` : 'not reported'}.`;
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
      fairPurchasePrice,
      targetNegotiationPrice,
      dealScore,
      opportunityScore,
      confidenceScore,
      expectedNegotiationLow,
      expectedNegotiationHigh,
      buyerPower,
      marketStatus,
      kpiCards,
      timelineMetrics,
      alternatives,
      recommendation,
      rationale,
      sourceNote: localMarket.dataSource === 'live'
        ? `Autotrader returned ${localInventory} matching ${localMarket.condition} listings across ${localMarket.dealerCount} dealers within ${radiusMiles} miles of ${location.label}.${localMarket.fetchedAt ? ` Feed updated ${new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(localMarket.fetchedAt))}.` : ''} Asking prices and availability can change; taxes and fees are not included.`
        : `Sample preview modeled from ${localInventory} listings across ${localMarket.dealerCount} dealers within ${radiusMiles} miles of ${location.label}. Live Autotrader data is not available in this session.`,
    };
  }, [liveInventory, location, marketWindow, radiusMiles, vehicle]);

  const sortedDealers = useMemo(() => {
    const filtered = marketData.dealerInsights.filter((row) => {
      if (dealerFilter === 'best') return row.dealer.id === marketData.bestDeal.dealer.id;
      if (dealerFilter === 'price') return row.dealer.id === marketData.bestPrice.dealer.id || row.savingsVsMarket > 0;
      if (dealerFilter === 'negotiation') return row.negotiationPotential >= 72;
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (dealerSort) {
        case 'price':
          return a.vehicle.price - b.vehicle.price;
        case 'distance':
          return (a.dealer.distance ?? 0) - (b.dealer.distance ?? 0);
        case 'inventory':
          return b.dealer.inventoryCount - a.dealer.inventoryCount;
        case 'days':
          return (b.vehicle.daysOnLot ?? 0) - (a.vehicle.daysOnLot ?? 0);
        case 'negotiation':
          return b.negotiationPotential - a.negotiationPotential;
        case 'deal':
        default:
          return b.dealScore - a.dealScore;
      }
    });
  }, [dealerFilter, dealerSort, marketData]);

  const benchmarkRows = useMemo(
    () => [
      ...(marketData.averageMsrp ? [{ label: 'Average listing MSRP', value: marketData.averageMsrp, comparison: 'Reported in Autotrader listing records' }] : []),
      {
        label: 'Fair purchase price',
        value: marketData.fairPurchasePrice,
        comparison: 'Midpoint between local average and lowest current ask',
      },
      { label: 'Market average', value: marketData.averageAskingPrice, comparison: `Average asking price within ${radiusMiles} miles` },
      {
        label: 'Highest local ask',
        value: Math.max(...marketData.dealerInsights.map((row) => row.vehicle.price)),
        comparison: 'Highest price among the returned listings',
      },
      {
        label: 'Best local deal',
        value: marketData.bestPrice.vehicle.price,
        comparison: `${formatPrice(marketData.bestPrice.savingsVsMarket)} below the local average`,
        emphasis: true,
      },
      { label: 'Target negotiation price', value: marketData.targetNegotiationPrice, comparison: 'Suggested target from current local asking prices' },
    ],
    [marketData, radiusMiles]
  );
  const recommendationBadgeVariant =
    marketData.marketStatus === 'Buy Now'
      ? 'success'
      : marketData.marketStatus === 'Compare Offers'
        ? 'info'
        : 'neutral';
  const heroGalleryImages = (vehicle.galleryImages ?? []).filter(Boolean).slice(0, 3);

  if (!isOpen) return null;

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
        <div className="market-intelligence-modal__header">
          <div className="market-intelligence-modal__header-main">
            <div className="market-intelligence-modal__hero-copy">
              <p className="market-intelligence-modal__eyebrow">The local buyer’s guide · {location.label}</p>
              <h2 id="market-intelligence-modal-title" className="market-intelligence-modal__title">
                {vehicle.year} {vehicle.make} {vehicle.model}
              </h2>
              <p className="market-intelligence-modal__subhead">
                Your next {vehicle.make} {vehicle.model}. The whole local picture. {vehicle.bodyStyle} · {radiusMiles} mi radius.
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
                  Market opportunity
                  <ScoreTooltip
                    id="market-opportunity-score-tooltip"
                    label={`Explain market opportunity grade ${scoreToGrade(marketData.opportunityScore)}`}
                    title={`Why ${scoreToGrade(marketData.opportunityScore)}`}
                    intro="This score is calculated from the current local listing set:"
                    factors={[
                      `Overall deal score: ${marketData.dealScore}/100`,
                      `Best local negotiation potential: ${marketData.bestNegotiation.negotiationPotential}/100`,
                      `${marketData.localInventory} matching listings across ${marketData.dealerInsights.length} dealers`,
                    ]}
                    summary={`${marketData.opportunityScore}/100 maps to ${scoreToGrade(marketData.opportunityScore)}. It uses current Autotrader asking prices, listing age, and reported price reductions.`}
                  />
                </span>
                <strong>{scoreToGrade(marketData.opportunityScore)}</strong>
              </div>
              <div className="market-intelligence-modal__header-metric market-intelligence-modal__header-metric--deal">
                <span className="market-intelligence-modal__header-metric-label">
                  Deal score
                  <ScoreTooltip
                    id="deal-score-tooltip"
                    label={`Explain deal score ${marketData.dealScore} out of 100`}
                    title={`Why ${marketData.dealScore}/100`}
                    intro="This listing score is derived from:"
                    factors={[
                      `${formatPrice(Math.max(0, marketData.averageAskingPrice - marketData.bestPrice.vehicle.price))} savings versus the local average`,
                      `${marketData.localInventory} matching listings across ${marketData.dealerInsights.length} dealers`,
                      `${marketData.avgDaysOnLot} average days on lot`,
                      `${marketData.statistics.priceDropCount} listings with reported price reductions`,
                    ]}
                    summary="The score reflects the returned local listings. Autotrader does not provide transaction prices or a market demand index in this feed."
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
          <div className={`market-intelligence-modal__vehicle-gallery${heroGalleryImages.length ? ' market-intelligence-modal__vehicle-gallery--with-thumbnails' : ''}`}>
            <div className="market-intelligence-modal__vehicle-gallery-main">
              <OptimizedImage
                src={vehicle.image}
                alt={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                aspectRatio="16 / 10"
                className="market-intelligence-modal__vehicle-gallery-image"
                wrapperClassName="market-intelligence-modal__vehicle-gallery-image-wrapper"
                loading="eager"
              />
            </div>
            {heroGalleryImages.length > 0 && (
              <div className={`market-intelligence-modal__vehicle-gallery-thumbnails market-intelligence-modal__vehicle-gallery-thumbnails--${heroGalleryImages.length}`}>
                {heroGalleryImages.map((image, index) => (
                  <div className="market-intelligence-modal__vehicle-gallery-thumbnail" key={`${image}-${index}`}>
                    <OptimizedImage
                      src={image}
                      alt={`${vehicle.year} ${vehicle.make} ${vehicle.model}, view ${index + 1}`}
                      aspectRatio="16 / 10"
                      className="market-intelligence-modal__vehicle-gallery-image"
                      wrapperClassName="market-intelligence-modal__vehicle-gallery-image-wrapper"
                    />
                    {index === heroGalleryImages.length - 1 && (
                      <div className="market-intelligence-modal__vehicle-gallery-overlay" aria-hidden="true">
                        <span>View Photos</span>
                        <ArrowUpRight size={16} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <p className="market-intelligence-modal__vehicle-credit">CAR AND DRIVER <span aria-hidden="true">|</span> CAR AND DRIVER</p>
        </div>

        <div className="market-intelligence-modal__body">
          <MarketIntelligenceSnapshot
            vehicle={vehicle}
            location={location}
            radiusMiles={radiusMiles}
            liveInventory={liveInventory}
            liveInventoryStatus={liveInventoryStatus}
            onLocationChange={onLocationChange}
            onRadiusChange={onRadiusChange}
            onSeeLocalInventory={() => document.getElementById('market-intelligence-modal-local-signals-local-matches')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
            showLocalComparison
            variant="modal"
            idPrefix="market-intelligence-modal-local-signals"
          />

          <details className="market-intelligence-modal__more-details">
            <summary>
              <span>
                <strong>More market details</strong>
                <em>Buying guidance, price details, and comparable listings</em>
              </span>
              <ChevronDown size={18} aria-hidden="true" />
            </summary>
            <div className="market-intelligence-modal__more-details-body">
          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Market verdict</p>
                <h3 className="market-intelligence-modal__section-title">A good price starts below {formatPrice(marketData.targetNegotiationPrice)}.</h3>
              </div>
            </div>
            <article className="market-intelligence-modal__intelligence-card">
              <div>
                <Badge variant={recommendationBadgeVariant}>{marketData.marketStatus}</Badge>
                <p className="market-intelligence-modal__intelligence-copy">{marketData.recommendation}</p>
                <p className="market-intelligence-modal__intelligence-note">{marketData.rationale}</p>
              </div>
              <dl className="market-intelligence-modal__intelligence-metrics">
                <div>
                  <dt>Confidence score</dt>
                  <dd>{marketData.confidenceScore}/100</dd>
                </div>
                <div>
                  <dt>Potential savings</dt>
                  <dd>{formatPrice(Math.max(0, marketData.averageAskingPrice - marketData.bestPrice.vehicle.price))}</dd>
                </div>
                <div>
                  <dt>Negotiation range</dt>
                  <dd>{formatPrice(marketData.expectedNegotiationLow)} - {formatPrice(marketData.expectedNegotiationHigh)}</dd>
                </div>
              </dl>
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
                  <span>Potential savings</span>
                  <strong>{formatPrice(Math.max(0, marketData.averageAskingPrice - marketData.bestPrice.vehicle.price))}</strong>
                  <p>{formatSignedCurrency(marketData.averageAskingPrice - marketData.bestPrice.vehicle.price)} versus the market average.</p>
                </div>
                <div className="market-intelligence-modal__callout">
                  <span>Price position vs market</span>
                  <strong>{marketData.bestPrice.savingsVsMarket >= 0 ? 'Below market' : 'Above market'}</strong>
                  <p>Best modeled listing is {formatPrice(Math.abs(marketData.bestPrice.savingsVsMarket))} {marketData.bestPrice.savingsVsMarket >= 0 ? 'below' : 'above'} the local average.</p>
                </div>
              </div>
            </div>
          </section>

          <section className="market-intelligence-modal__section" id="market-intelligence-dealers">
            <div className="market-intelligence-modal__section-head market-intelligence-modal__section-head--controls">
              <div>
                <p className="market-intelligence-modal__section-kicker">Your local shortlist</p>
                <h3 className="market-intelligence-modal__section-title">Nearby vehicles worth a closer look.</h3>
                <p className="market-intelligence-modal__source-note">
                  Modeled listing examples, not dealer offers. Compare history, equipment, and written out-the-door prices.
                </p>
              </div>
              <div className="market-intelligence-modal__filters">
                <Select
                  label="Sort dealers"
                  value={dealerSort}
                  options={dealerSortOptions}
                  onChange={(event) => setDealerSort(event.target.value as DealerSort)}
                  wrapperClassName="market-intelligence-modal__sort"
                />
                <Tabs
                  items={dealerFilterTabs}
                  value={dealerFilter}
                  onChange={setDealerFilter}
                  variant="pills"
                  fullWidth={false}
                  ariaLabel="Filter dealers"
                />
              </div>
            </div>
            <div className="market-intelligence-modal__table-wrap">
              <table className="market-intelligence-modal__table">
                <thead>
                  <tr>
                    <th>Seller</th>
                    <th>Asking price</th>
                    <th>Mileage</th>
                    <th>On lot</th>
                    <th>Why consider it</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedDealers.map((row) => (
                    <tr key={row.dealer.id}>
                      <td>
                        <div className="market-intelligence-modal__dealer-cell">
                          <strong>{row.dealer.name}</strong>
                          <span>{formatDistance(row.dealer.distance ?? 0)} · {row.dealer.city}</span>
                          <div className="market-intelligence-modal__dealer-flags">
                            {row.dealer.id === marketData.bestDeal.dealer.id && <Badge variant="success">Best Overall Deal</Badge>}
                            {row.dealer.id === marketData.bestPrice.dealer.id && <Badge variant="primary">Best Price</Badge>}
                            {row.dealer.id === marketData.bestNegotiation.dealer.id && <Badge variant="info">Best Negotiation</Badge>}
                          </div>
                        </div>
                      </td>
                      <td>{formatPrice(row.vehicle.price)}</td>
                      <td>{marketData.condition === 'new' ? 'New vehicle' : row.vehicle.mileage != null ? `${row.vehicle.mileage.toLocaleString()} mi` : 'Not reported'}</td>
                      <td>{row.vehicle.daysOnLot != null ? `${row.vehicle.daysOnLot} days` : 'Not reported'}</td>
                      <td>{row.vehicle.dealIndicator || (row.vehicle.recentPriceDropAmount ? `Reduced ${formatPrice(row.vehicle.recentPriceDropAmount)}` : row.dealer.id === marketData.bestPrice.dealer.id ? 'Lowest local ask' : 'Compare price and listing details')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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

          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Your next move</p>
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
                <strong>Suggested opening offer</strong>
                <p>Open at {formatPrice(marketData.targetNegotiationPrice)} and anchor against the cheapest aged comp.</p>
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
                  <dt>Target purchase price</dt>
                  <dd>{formatPrice(marketData.targetNegotiationPrice)}</dd>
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
                  <dt>Leverage score</dt>
                  <dd>{marketData.bestNegotiation.negotiationPotential}/100</dd>
                </div>
              </dl>
              <div className="market-intelligence-modal__toolkit-notes">
                <article>
                  <h4>Why you have leverage</h4>
                  <p>Returned listings average {marketData.avgDaysOnLot > 0 ? `${marketData.avgDaysOnLot} days on lot` : 'an unreported number of days on lot'}; longer lot age can support a pricing conversation.</p>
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

          <section className="market-intelligence-modal__section" id="market-intelligence-alternatives">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Autotrader local matches</p>
                <h3 className="market-intelligence-modal__section-title">Compare the listings behind this market read.</h3>
              </div>
            </div>
            <div className="market-intelligence-modal__alternatives-row">
              {marketData.alternatives.map((item) => (
                <article key={`${item.dealer.id}-${item.vehicle.vin ?? item.vehicle.price}`} className="market-intelligence-modal__alternative-card">
                  <OptimizedImage
                    src={item.vehicle.imageUrl ?? ''}
                    alt={`${item.vehicle.year} ${item.vehicle.make} ${item.vehicle.model} listing`}
                    aspectRatio="16 / 10"
                    className="market-intelligence-modal__alternative-image"
                    wrapperClassName="market-intelligence-modal__alternative-media"
                  />
                  <div className="market-intelligence-modal__alternative-body">
                    <div className="market-intelligence-modal__alternative-head">
                      <strong>{item.dealer.name}</strong>
                      {item.dealer.id === marketData.bestPrice.dealer.id && <Badge variant="success">Lowest ask</Badge>}
                    </div>
                    <div className="market-intelligence-modal__alternative-metrics">
                      <span>{item.vehicle.trim || 'Trim not reported'}</span>
                      <span>{item.vehicle.mileage != null ? `${item.vehicle.mileage.toLocaleString()} mi` : 'Mileage not reported'}</span>
                      <span>{item.vehicle.daysOnLot != null ? `${item.vehicle.daysOnLot} days on lot` : 'Lot age not reported'}</span>
                    </div>
                    <dl>
                      <div>
                        <dt>Asking price</dt>
                        <dd>{formatPrice(item.vehicle.price)}</dd>
                      </div>
                      <div>
                        <dt>Distance</dt>
                        <dd>{formatDistance(item.dealer.distance ?? 0)}</dd>
                      </div>
                    </dl>
                    {item.vehicle.dealerUrl && <a href={item.vehicle.dealerUrl} target="_blank" rel="noreferrer">View Autotrader listing</a>}
                  </div>
                </article>
              ))}
            </div>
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
                <p>{marketData.condition === 'used' ? 'Listings with one owner, no reported accidents, and under 30,000 miles in this sample. Verify the VIN history, service records, and warranty.' : 'Mileage and ownership history apply to used vehicles. For new inventory, compare trim, equipment, window sticker, and dealer fees.'}</p>
              </article>
            </div>
          </section>

          <section className="market-intelligence-modal__section">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Widen the search, not the guesswork</p>
                <h3 className="market-intelligence-modal__section-title">The buying equation changes by year and condition.</h3>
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
          </details>
        </div>

        <div className="market-intelligence-modal__footer">
          <div className="market-intelligence-modal__footer-summary">
            <div>
              <span>Best available deal</span>
              <strong>{formatPrice(marketData.bestPrice.vehicle.price)}</strong>
            </div>
            <div>
              <span>Potential savings</span>
              <strong>{formatPrice(Math.max(0, marketData.averageAskingPrice - marketData.bestPrice.vehicle.price))}</strong>
            </div>
          </div>
          <div className="market-intelligence-modal__footer-actions">
            <Button as="a" href="#find-dealers" size="small">
              View Local Inventory
            </Button>
            <Button as="a" href="#market-intelligence-alternatives" variant="ghost" size="small">
              Compare Alternatives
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
