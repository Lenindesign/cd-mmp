import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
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
import { getCompetitorVehicles, type Vehicle as VehicleRecord } from '../../services/vehicleService';
import './VehicleMarketIntelligenceModal.css';

type TrendDirection = 'up' | 'down' | 'flat';
type MarketWindow = '30d' | '90d' | '12m';
type DealerSort = 'deal' | 'price' | 'distance' | 'inventory' | 'days' | 'negotiation';
type DealerFilter = 'all' | 'best' | 'price' | 'negotiation';

interface VehicleMarketIntelligenceModalProps {
  isOpen: boolean;
  onClose: () => void;
  vehicle: VehicleRecord;
  rating: number;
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

const getMarketStatus = (score: number, inventoryTrend: number, demandTrend: number) => {
  if (score >= 82 && inventoryTrend >= 6) return 'Buy Now';
  if (demandTrend >= 7 && inventoryTrend < 0) return 'High Demand';
  if (inventoryTrend >= 10) return 'Inventory Rising';
  return 'Wait';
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
  rating,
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
    const comparisonUsesSameSource = localMarket.dataSource === 'sample'
      || comparisonMarket.dataSource === 'live';

    const dealerInsights: DealerInsight[] = dealers
      .map((dealer) => {
        const unit = getBestInventoryUnit(dealer, year, vehicle.make, vehicle.model);
        if (!unit) return null;

        const marketAverage = localMarket.averagePrice;
        const savingsVsMarket = Math.round(marketAverage - unit.price);
        const daysOnLot = unit.daysOnLot ?? 0;
        const negotiationPotential = clamp(
          Math.round(42 + daysOnLot * 0.32 + Math.max(0, savingsVsMarket) / 180 + dealer.inventoryCount * 1.8),
          24,
          96
        );
        const sharedValueScore = localMarket.matches
          .filter((match) => match.dealer.id === dealer.id)
          .reduce((score, match) => Math.max(score, match.valueScore), 0);
        const dealScore = clamp(Math.round(58 + sharedValueScore), 38, 100);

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
    const bestDeal = sortedByDeal[0];
    const bestPrice = sortedByPrice[0];
    const bestNegotiation = sortedByNegotiation[0];
    const averageAskingPrice = localMarket.averagePrice;
    const avgDaysOnLot = localMarket.averageDaysOnLot;
    const localInventory = localMarket.inventoryCount;
    const qualityMatches = localMarket.matches.filter(({ unit }) =>
      unit.owners === 1 && unit.accidents === 0 && (unit.mileage ?? Infinity) < 30000
    );
    const nationalInventory = Math.round(localInventory * 26.5);
    const inventoryTrend = clamp(Math.round((localInventory / Math.max(dealerInsights.length, 1)) * 1.8), -2, 18);
    const demandTrend = clamp(Math.round((rating - 7.6) * 7.5), -4, 12);
    const priceTrend = Number((-(Math.max(0, averageAskingPrice - vehicle.priceMin) / vehicle.priceMin) * 5.8).toFixed(1));
    const daysTrend = Number((avgDaysOnLot / 60 - 1.2).toFixed(1));
    const fairPurchasePrice = Math.round((averageAskingPrice + bestPrice.vehicle.price) / 2);
    const targetNegotiationPrice = Math.max(bestPrice.vehicle.price - 650, fairPurchasePrice - 900);
    const invoicePrice = Math.round(vehicle.priceMin * 0.94);
    const dealScore = clamp(
      Math.round(
        58 +
          Math.max(0, averageAskingPrice - bestPrice.vehicle.price) / 150 +
          inventoryTrend * 1.6 -
          demandTrend * 0.7 +
          avgDaysOnLot * 0.18
      ),
      44,
      99
    );
    const opportunityScore = clamp(Math.round((dealScore + bestNegotiation.negotiationPotential + rating * 9) / 3), 46, 98);
    const confidenceScore = clamp(Math.round((dealScore * 0.45 + rating * 8 + inventoryTrend * 1.5) / 1.35), 52, 96);
    const expectedNegotiationLow = Math.max(400, Math.round((averageAskingPrice - targetNegotiationPrice) * 0.7));
    const expectedNegotiationHigh = Math.max(expectedNegotiationLow + 600, Math.round((averageAskingPrice - targetNegotiationPrice) * 1.3));
    const buyerPower = getBuyerPowerLabel(bestNegotiation.negotiationPotential);
    const marketStatus = getMarketStatus(opportunityScore, inventoryTrend, demandTrend);
    const selectedWindowLabel = windowOptions.find((option) => option.value === marketWindow)?.label ?? '90 days';

    const kpiCards: KpiCardData[] = [
      {
        label: localMarket.condition === 'used' ? 'Vehicle asking price' : 'Base MSRP',
        value: formatPrice(vehicle.priceMin),
        comparison: localMarket.condition === 'used' ? 'Price shown for this used vehicle' : 'Manufacturer starting price',
      },
      {
        label: 'Current market price',
        value: formatPrice(averageAskingPrice),
        comparison: `${formatPercent(priceTrend)} in the modeled ${selectedWindowLabel.toLowerCase()} scenario`,
      },
      {
        label: 'Fair purchase price',
        value: formatPrice(fairPurchasePrice),
        comparison: `${formatPrice(Math.max(0, averageAskingPrice - fairPurchasePrice))} under the local average`,
      },
      {
        label: 'Average transaction',
        value: formatPrice(Math.round((fairPurchasePrice + targetNegotiationPrice) / 2)),
        comparison: 'Below current ask',
      },
      {
        label: 'Best available deal',
        value: formatPrice(bestPrice.vehicle.price),
        comparison: `${formatSignedCurrency(bestPrice.savingsVsMarket)} vs market`,
      },
      {
        label: 'Local inventory',
        value: `${localInventory} units`,
        comparison: `${formatPercent(inventoryTrend)} in view`,
      },
      {
        label: 'Average days on lot',
        value: avgDaysOnLot > 0 ? `${avgDaysOnLot} days` : 'Not provided',
        comparison: avgDaysOnLot > 0 ? `${formatPercent(daysTrend)} vs segment` : 'Not included in the live feed',
      },
      {
        label: 'Demand score',
        value: `${clamp(Math.round(60 + demandTrend * 2.4 + rating * 2), 44, 94)}`,
        comparison: demandTrend > 0 ? 'Demand remains active' : 'Demand softening',
      },
    ];

    const timelineMetrics: TimelineMetric[] = [
      {
        label: 'Inventory trend',
        trend: 'up',
        insight: 'Inventory is building faster than typical for this nameplate.',
      },
      {
        label: 'Demand trend',
        trend: getTrendDirection(demandTrend),
        insight: demandTrend > 0 ? 'Demand is still healthy, but not outrunning supply.' : 'Demand has cooled enough to create better pricing pressure.',
      },
      {
        label: 'Price trend',
        trend: 'down',
        insight: 'Transaction pricing is drifting down as listings age.',
      },
      {
        label: 'Days on lot trend',
        trend: 'up',
        insight: 'More inventory is lingering, which helps buyers push on price.',
      },
    ];

    const competitorVehicles = getCompetitorVehicles(vehicle, 5);
    const competitorOwnershipCosts = competitorVehicles.map((candidate, index) => Math.round(candidate.priceMin * 0.17 + 4200 + index * 350));
    const lowestOwnershipCost = Math.min(...competitorOwnershipCosts);

    const alternatives = competitorVehicles.map((candidate, index) => {
      const valueScore = clamp(Math.round(candidate.staffRating * 8.4 + Math.max(0, vehicle.priceMin - candidate.priceMin) / 900), 52, 96);
      const ownershipCost = competitorOwnershipCosts[index];
      return {
        vehicle: candidate,
        dealScore: clamp(Math.round(candidate.staffRating * 9.2 - index * 3), 60, 94),
        valueScore,
        ownershipCost,
        highlight:
          index === 0
            ? 'Best Alternative'
            : index === 1
              ? 'Best Value'
              : ownershipCost === lowestOwnershipCost
                ? 'Lowest Ownership Cost'
                : undefined,
      };
    });

    return {
      dealerInsights,
      bestDeal,
      bestPrice,
      bestNegotiation,
      averageAskingPrice,
      avgDaysOnLot,
      localInventory,
      condition: localMarket.condition,
      statistics: localMarket.statistics,
      qualityMatchCount: qualityMatches.length,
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
        count: comparisonUsesSameSource ? comparisonMarket.inventoryCount : 0,
        averagePrice: comparisonMarket.averagePrice,
        sourceUnavailable: !comparisonUsesSameSource,
      },
      nationalInventory,
      inventoryTrend,
      demandTrend,
      priceTrend,
      fairPurchasePrice,
      targetNegotiationPrice,
      invoicePrice,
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
      recommendation: `Buy ${marketStatus === 'Wait' ? 'selectively' : 'now'}. Inventory is ${inventoryTrend > 0 ? 'up' : 'flat'}, average asking prices are ${priceTrend < 0 ? 'sliding lower' : 'holding firm'}, and buyers currently have ${buyerPower.toLowerCase()} negotiating leverage.`,
      rationale:
        inventoryTrend > demandTrend
          ? 'Inventory is growing faster than demand, creating downward pressure on prices.'
          : 'Demand is still supporting pricing, so focus on the few dealers with aged inventory.',
      sourceNote: `${localMarket.dataSource === 'live' ? `Live inventory from ${Array.from(new Set(dealers.map((dealer) => dealer.inventorySourceName).filter(Boolean))).join(', ')}; market estimates are modeled from ` : 'Sample preview modeled from '}${localInventory} matching listings across ${localMarket.dealerCount} ${localMarket.dealerCount === 1 ? 'dealer' : 'dealers'} within ${radiusMiles} miles of ${location.label}.${localMarket.fetchedAt ? ` Feed updated ${new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(localMarket.fetchedAt))}.` : ''} Taxes, fees, and availability may vary.`,
    };
  }, [liveInventory, location, marketWindow, radiusMiles, rating, vehicle]);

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
      { label: 'Invoice price', value: marketData.invoicePrice, comparison: 'Estimated dealer cost reference' },
      {
        label: 'Fair purchase price',
        value: marketData.fairPurchasePrice,
        comparison: `${formatPrice(marketData.averageAskingPrice - marketData.fairPurchasePrice)} below the local average`,
      },
      { label: 'Market average', value: marketData.averageAskingPrice, comparison: `Average asking price within ${radiusMiles} miles` },
      {
        label: 'Current asking price',
        value: Math.max(...marketData.dealerInsights.map((row) => row.vehicle.price)),
        comparison: 'Highest asking price in the local comparison set',
      },
      {
        label: 'Best local deal',
        value: marketData.bestPrice.vehicle.price,
        comparison: `${formatPrice(marketData.bestPrice.savingsVsMarket)} below the local average`,
        emphasis: true,
      },
      { label: 'Target negotiation price', value: marketData.targetNegotiationPrice, comparison: 'Suggested opening offer' },
    ],
    [marketData, radiusMiles]
  );
  const recommendationBadgeVariant =
    marketData.marketStatus === 'Buy Now'
      ? 'success'
      : marketData.marketStatus === 'High Demand'
        ? 'info'
        : 'neutral';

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
        <div
          className="market-intelligence-modal__header"
        >
          <div className="market-intelligence-modal__hero">
            <OptimizedImage
              src={vehicle.image}
              alt={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
              aspectRatio="4 / 3"
              className="market-intelligence-modal__hero-image"
              wrapperClassName="market-intelligence-modal__hero-media"
            />
            <div className="market-intelligence-modal__hero-copy">
              <p className="market-intelligence-modal__eyebrow">The local buyer’s guide · {location.label}</p>
              <h2 id="market-intelligence-modal-title" className="market-intelligence-modal__title">
                Your next {vehicle.make} {vehicle.model}. The whole local picture.
              </h2>
              <p className="market-intelligence-modal__subhead">
                Know what to pay, which nearby vehicles stand out, and what else is worth a look. {vehicle.year} {vehicle.trim || vehicle.bodyStyle} · {radiusMiles} mi radius.
              </p>
              <p className="market-intelligence-modal__source-note">{marketData.sourceNote}</p>
            </div>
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
                    intro="This grade averages three equally weighted signals:"
                    factors={[
                      `Overall deal score: ${marketData.dealScore}/100`,
                      `Best local negotiation potential: ${marketData.bestNegotiation.negotiationPotential}/100`,
                      `C/D rating: ${rating.toFixed(1)}/10`,
                    ]}
                    summary={`${marketData.opportunityScore}/100 maps to ${scoreToGrade(marketData.opportunityScore)}. Higher grades mean stronger conditions for buyers.`}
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
                    intro="This modeled score starts from a neutral baseline and adjusts for:"
                    factors={[
                      `${formatPrice(Math.max(0, marketData.averageAskingPrice - marketData.bestPrice.vehicle.price))} savings versus the local average`,
                      `${marketData.localInventory} matching listings and a ${formatPercent(marketData.inventoryTrend)} supply signal`,
                      `${marketData.avgDaysOnLot} average days on lot`,
                      'Current demand based on the vehicle rating',
                    ]}
                    summary="Lower prices, more supply, and older inventory raise the score. Strong demand lowers it."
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
                      <td>{row.vehicle.daysOnLot ?? 0} days</td>
                      <td>{row.dealer.id === marketData.bestDeal.dealer.id ? 'Best overall starting point' : row.dealer.id === marketData.bestPrice.dealer.id ? 'Lowest local ask' : row.dealer.id === marketData.bestNegotiation.dealer.id ? 'More time on lot to ask about' : 'Compare price and equipment'}</td>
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
                  Illustrative scenarios from the local sample, not historical transaction data or a forecast.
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
                      {metric.trend === 'up' ? 'Rising' : metric.trend === 'down' ? 'Falling' : 'Flat'}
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
                <strong>Best time to buy</strong>
                <p>Buy within the next 2-4 weeks while average lot age remains above {marketData.avgDaysOnLot} days.</p>
              </article>
              <article className="market-intelligence-modal__strategy-card">
                <strong>Best dealer to contact</strong>
                <p>{marketData.bestDeal.dealer.name} balances the strongest deal score with close-in inventory.</p>
              </article>
              <article className="market-intelligence-modal__strategy-card">
                <strong>Suggested opening offer</strong>
                <p>Open at {formatPrice(marketData.targetNegotiationPrice)} and anchor against the cheapest aged comp.</p>
              </article>
              <article className="market-intelligence-modal__strategy-card">
                <strong>Expected discount range</strong>
                <p>{formatPrice(marketData.expectedNegotiationLow)} to {formatPrice(marketData.expectedNegotiationHigh)} based on current aging and supply.</p>
              </article>
              <article className="market-intelligence-modal__strategy-card">
                <strong>Lease vs finance</strong>
                <p>{marketData.marketStatus === 'Buy Now' ? 'Finance is the stronger move while transaction pricing is softening.' : 'Lease if monthly payment matters more than locking in full value.'}</p>
              </article>
              <article className="market-intelligence-modal__strategy-card">
                <strong>Trade-in timing</strong>
                <p>Negotiate the purchase first, then bring trade-in numbers in once the selling price is locked.</p>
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
                  <dt>Walk-away price</dt>
                  <dd>{formatPrice(marketData.fairPurchasePrice + 350)}</dd>
                </div>
                <div>
                  <dt>Estimated dealer margin</dt>
                  <dd>{formatPrice(Math.max(500, marketData.bestDeal.vehicle.price - marketData.invoicePrice))}</dd>
                </div>
                <div>
                  <dt>Leverage score</dt>
                  <dd>{marketData.bestNegotiation.negotiationPotential}/100</dd>
                </div>
              </dl>
              <div className="market-intelligence-modal__toolkit-notes">
                <article>
                  <h4>Why you have leverage</h4>
                  <p>This vehicle has averaged {marketData.avgDaysOnLot} days on dealer lots, which increases buyer negotiating power.</p>
                </article>
                <article>
                  <h4>Opening line</h4>
                  <p>I am seeing comparable inventory near {formatPrice(marketData.bestPrice.vehicle.price)} and want to work from that market level.</p>
                </article>
                <article>
                  <h4>Fallback move</h4>
                  <p>If price does not move, ask for dealer-installed add-ons, rate support, or fee reductions tied to current inventory pressure.</p>
                </article>
              </div>
            </div>
          </section>

          <section className="market-intelligence-modal__section" id="market-intelligence-alternatives">
            <div className="market-intelligence-modal__section-head">
              <div>
                <p className="market-intelligence-modal__section-kicker">Could a similar vehicle be smarter?</p>
                <h3 className="market-intelligence-modal__section-title">Keep this one on your list. Put these beside it.</h3>
              </div>
            </div>
            <div className="market-intelligence-modal__alternatives-row">
              {marketData.alternatives.map((item) => (
                <article key={item.vehicle.id} className="market-intelligence-modal__alternative-card">
                  <OptimizedImage
                    src={item.vehicle.image}
                    alt={`${item.vehicle.year} ${item.vehicle.make} ${item.vehicle.model}`}
                    aspectRatio="16 / 10"
                    className="market-intelligence-modal__alternative-image"
                    wrapperClassName="market-intelligence-modal__alternative-media"
                  />
                  <div className="market-intelligence-modal__alternative-body">
                    <div className="market-intelligence-modal__alternative-head">
                      <strong>{item.vehicle.year} {item.vehicle.make} {item.vehicle.model}</strong>
                      {item.highlight && <Badge variant="primary">{item.highlight}</Badge>}
                    </div>
                    <div className="market-intelligence-modal__alternative-metrics">
                      <span>Deal score {item.dealScore}</span>
                      <span>Value score {item.valueScore}</span>
                      <span>C/D {item.vehicle.staffRating.toFixed(1)}</span>
                    </div>
                    <dl>
                      <div>
                        <dt>Market price</dt>
                        <dd>{item.vehicle.priceRange}</dd>
                      </div>
                      <div>
                        <dt>Ownership cost</dt>
                        <dd>{formatPrice(item.ownershipCost)}</dd>
                      </div>
                    </dl>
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
