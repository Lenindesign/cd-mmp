import { Fragment, useMemo, useState } from 'react';
import { Check, ChevronDown, Info } from 'lucide-react';
import { formatPrice } from '../../services/dealerService';
import { getVehicleTrims, hasSpecificTrims } from '../../services/trimService';
import type { Vehicle } from '../../services/vehicleService';
import './TrimPriceByTrim.css';

export interface TrimPriceRange {
  trim: string;
  minimum: number;
  median: number;
  maximum: number;
  listingCount: number;
  dealerCount: number;
  dealerName: string;
  lowerQuarterCount: number;
  middleHalfCount: number;
  upperQuarterCount: number;
  configurationCount: number;
  missingFeatureCount: number;
}

export interface TrimConfigurationRange {
  key: string;
  trim: string;
  features: string[];
  minimum: number;
  median: number;
  maximum: number;
  listingCount: number;
  dealerCount: number;
}

interface TrimPriceByTrimProps {
  vehicle: Vehicle;
  locationLabel: string;
  radiusMiles: number;
  condition: 'new' | 'used';
  isLive: boolean;
  ranges: TrimPriceRange[];
  configurations: TrimConfigurationRange[];
}

const INITIAL_TRIM_COUNT = 8;

const normalizeTrimName = (trim: string) => trim
  .replace(/\b(fwd|rwd|awd|4wd|4x4)\b/gi, '')
  .toLowerCase()
  .replace(/[^a-z0-9]/g, '');

const TrimPriceByTrim = ({
  vehicle,
  locationLabel,
  radiusMiles,
  condition,
  isLive,
  ranges,
  configurations,
}: TrimPriceByTrimProps) => {
  const [showAllTrims, setShowAllTrims] = useState(false);
  const [expandedTrims, setExpandedTrims] = useState<Set<string>>(new Set());
  const [showAllConfigurations, setShowAllConfigurations] = useState<Set<string>>(new Set());
  const [selectedConfigurations, setSelectedConfigurations] = useState<string[]>([]);
  const [openTrimTooltip, setOpenTrimTooltip] = useState<string | null>(null);
  const trimHighlights = useMemo(() => {
    if (!hasSpecificTrims(vehicle.make, vehicle.model)) return new Map<string, { names: string[]; features: string[] }>();
    const catalog = getVehicleTrims(vehicle.make, vehicle.model, vehicle.priceMin, vehicle.priceMax);
    return new Map(ranges.map(({ trim }) => {
      const normalizedName = normalizeTrimName(trim);
      let matchingTrims = catalog.filter(({ name }) => normalizeTrimName(name) === normalizedName);
      if (matchingTrims.length === 0 && normalizedName === 'rs') {
        matchingTrims = catalog.filter(({ name }) => normalizeTrimName(name.replace(/^[12]/, '')) === normalizedName);
      }
      return [trim, {
        names: matchingTrims.map(({ name }) => name),
        features: [...new Set(matchingTrims.flatMap(({ features }) => features.filter((feature) => !/^all .* features/i.test(feature))))].slice(0, 5),
      }];
    }));
  }, [ranges, vehicle.make, vehicle.model, vehicle.priceMax, vehicle.priceMin]);
  const visibleRanges = showAllTrims ? ranges : ranges.slice(0, INITIAL_TRIM_COUNT);
  const configurationsByTrim = useMemo(() => configurations.reduce((grouped, configuration) => {
    const key = configuration.trim.toLowerCase();
    grouped.set(key, [...(grouped.get(key) ?? []), configuration]);
    return grouped;
  }, new Map<string, TrimConfigurationRange[]>()), [configurations]);
  const selectedConfigurationDetails = selectedConfigurations
    .map((key) => configurations.find((configuration) => configuration.key === key))
    .filter((configuration): configuration is TrimConfigurationRange => Boolean(configuration));
  const selectedTrimKey = selectedConfigurationDetails[0]?.trim.toLowerCase();
  const toggleCompareConfiguration = (key: string) => {
    setSelectedConfigurations((current) => {
      const active = current.filter((selected) => configurations.some((configuration) => configuration.key === selected));
      return active.includes(key)
        ? active.filter((selected) => selected !== key)
        : active.length < 2 ? [...active, key] : [active[1], key];
    });
  };
  const sharedFeatures = selectedConfigurationDetails.length === 2
    ? selectedConfigurationDetails[0].features.filter((feature) => selectedConfigurationDetails[1].features.some((other) => other.toLowerCase() === feature.toLowerCase()))
    : [];
  const hasConfigurationComparison = selectedConfigurationDetails.length === 2
    && selectedConfigurationDetails.every((configuration) => configuration.trim.toLowerCase() === selectedTrimKey);
  const comparedFeatureDifferences = selectedConfigurationDetails.map((configuration) => ({
    configuration,
    features: configuration.features.filter((feature) => !sharedFeatures.some((shared) => shared.toLowerCase() === feature.toLowerCase())),
  }));
  const vehicleName = `${vehicle.year} ${vehicle.make} ${vehicle.model}`;

  return (
    <section
      className="market-intelligence-modal__section trim-price-by-trim"
      id="market-intelligence-trim-prices"
      aria-labelledby="market-intelligence-trim-prices-title"
    >
      <div className="market-intelligence-modal__section-head">
        <div>
          <p className="market-intelligence-modal__section-kicker">Local price by trim · {condition}</p>
          <h3 className="market-intelligence-modal__section-title" id="market-intelligence-trim-prices-title">
            Compare local prices by trim and reported equipment.
          </h3>
          <p className="market-intelligence-modal__source-note">
            {isLive ? 'Current Autotrader listings' : 'Sample inventory preview'} for {vehicleName} within {radiusMiles} miles of {locationLabel}. Expand a trim to compare listings with the same reported feature list.
          </p>
        </div>
      </div>

      {ranges.length > 0 ? (
        <div className="trim-price-by-trim__table-wrap">
          <table className="trim-price-by-trim__table">
            <thead>
              <tr>
                <th scope="col">Trim</th>
                <th scope="col">Local listings</th>
                <th scope="col">Lowest ask</th>
                <th scope="col" className="trim-price-by-trim__median-heading">Median ask</th>
                <th scope="col">Highest ask</th>
              </tr>
            </thead>
            <tbody>
              {visibleRanges.map((range) => {
                const trimKey = range.trim.toLowerCase();
                const trimConfigurations = configurationsByTrim.get(trimKey) ?? [];
                const isExpanded = expandedTrims.has(trimKey);
                const visibleConfigurations = showAllConfigurations.has(trimKey) ? trimConfigurations : trimConfigurations.slice(0, 5);
                const mostCommonConfiguration = trimConfigurations[0];
                return (
                <Fragment key={range.trim}>
                <tr>
                  <th scope="row">
                    <span className="trim-price-by-trim__trim-name">
                      <button
                        className="trim-price-by-trim__trim-toggle"
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => setExpandedTrims((current) => {
                          const next = new Set(current);
                          if (next.has(trimKey)) next.delete(trimKey);
                          else next.add(trimKey);
                          return next;
                        })}
                      >
                        <ChevronDown size={16} aria-hidden="true" className={isExpanded ? 'trim-price-by-trim__chevron--open' : undefined} />
                        <span>{range.trim}</span>
                        <span className="trim-price-by-trim__configuration-count">
                          {range.configurationCount === 0
                            ? 'No reported feature data'
                            : `${range.configurationCount} reported ${range.configurationCount === 1 ? 'configuration' : 'configurations'}`}
                        </span>
                      </button>
                      <span
                        className="trim-price-by-trim__tooltip-wrap"
                        onMouseEnter={() => setOpenTrimTooltip(range.trim)}
                        onMouseLeave={() => setOpenTrimTooltip((current) => current === range.trim ? null : current)}
                        onFocus={() => setOpenTrimTooltip(range.trim)}
                        onBlur={(event) => {
                          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                            setOpenTrimTooltip((current) => current === range.trim ? null : current);
                          }
                        }}
                      >
                        <button
                          className="trim-price-by-trim__tooltip-trigger"
                          type="button"
                          aria-label={`What is different about the ${range.trim} trim?`}
                          aria-describedby={`trim-details-${normalizeTrimName(range.trim)}`}
                          aria-controls={`trim-details-${normalizeTrimName(range.trim)}`}
                          aria-expanded={openTrimTooltip === range.trim}
                          onClick={() => setOpenTrimTooltip((current) => current === range.trim ? null : range.trim)}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') setOpenTrimTooltip(null);
                          }}
                        >
                          <Info size={15} aria-hidden="true" />
                        </button>
                        <span
                          className={`trim-price-by-trim__tooltip${openTrimTooltip === range.trim ? ' trim-price-by-trim__tooltip--open' : ''}`}
                          id={`trim-details-${normalizeTrimName(range.trim)}`}
                          role="tooltip"
                          aria-hidden={openTrimTooltip !== range.trim}
                        >
                          <strong>{range.trim} trim highlights</strong>
                          {trimHighlights.get(range.trim)?.features.length ? (
                            <>
                              {(trimHighlights.get(range.trim)?.names.length ?? 0) > 1 && (
                                <span className="trim-price-by-trim__tooltip-variants">
                                  The guide has {trimHighlights.get(range.trim)?.names.join(' and ')} entries; local listings use the broader {range.trim} label.
                                </span>
                              )}
                              <ul>
                                {trimHighlights.get(range.trim)?.features.map((feature) => <li key={feature}>{feature}</li>)}
                              </ul>
                            </>
                          ) : (
                            <span className="trim-price-by-trim__tooltip-variants">
                              Equipment details for this trim are not available in our guide yet. Check the listing or window sticker for its features.
                            </span>
                          )}
                          <span className="trim-price-by-trim__tooltip-note">
                            Trim guide highlights may vary by model year and package. Confirm equipment for the exact vehicle.
                          </span>
                        </span>
                      </span>
                    </span>
                  </th>
                  <td className="trim-price-by-trim__coverage" data-label="Local listings">
                    {range.listingCount} {range.listingCount === 1 ? 'listing' : 'listings'}
                    <span>{range.dealerCount} {range.dealerCount === 1 ? 'dealer' : 'dealers'}</span>
                  </td>
                  <td data-label="Lowest ask">{formatPrice(range.minimum)}</td>
                  <td data-label="Median ask" className="trim-price-by-trim__median">{formatPrice(range.median)}</td>
                  <td data-label="Highest ask">{formatPrice(range.maximum)}</td>
                </tr>
                {isExpanded && (
                  <tr className="trim-price-by-trim__configuration-row">
                    <td colSpan={5}>
                      <div className="trim-price-by-trim__configuration-panel" id={`trim-configurations-${normalizeTrimName(range.trim)}`}>
                        <div className="trim-price-by-trim__configuration-heading">
                          <div>
                            <h4>Matching reported equipment</h4>
                            <p>Each row groups listings with the same trim and reported feature names.</p>
                            <p className="trim-price-by-trim__difference-key">
                              {hasConfigurationComparison
                                ? 'Blue marks features reported in one selected configuration but not the other.'
                                : 'Blue marks features reported beyond the most common configuration.'}
                            </p>
                          </div>
                          {selectedConfigurationDetails.length > 0 && selectedTrimKey === trimKey && <span>{selectedConfigurationDetails.length} of 2 selected</span>}
                        </div>
                        {trimConfigurations.length > 0 ? (
                          <div className="trim-price-by-trim__configuration-table-wrap">
                            <table className="trim-price-by-trim__configuration-table">
                              <thead><tr><th scope="col">Reported feature list</th><th scope="col">Listings · dealers</th><th scope="col">Low</th><th scope="col">Median</th><th scope="col">High</th><th scope="col"><span className="trim-price-by-trim__sr-only">Compare</span></th></tr></thead>
                              <tbody>
                                {visibleConfigurations.map((configuration) => {
                                  const selected = selectedConfigurationDetails.some(({ key }) => key === configuration.key);
                                  const compareDisabled = !selected && selectedConfigurationDetails.length > 0 && selectedTrimKey !== trimKey;
                                  const isPairwiseCompared = hasConfigurationComparison && selected;
                                  const featureReference = isPairwiseCompared
                                    ? selectedConfigurationDetails.find(({ key }) => key !== configuration.key)
                                    : mostCommonConfiguration;
                                  const isAutoCompared = !hasConfigurationComparison && configuration.key !== mostCommonConfiguration?.key;
                                  const highlightedFeatures = featureReference
                                    ? configuration.features.filter((feature) => !featureReference.features.some((referenceFeature) => referenceFeature.toLowerCase() === feature.toLowerCase()))
                                    : [];
                                  const hasReportedDifferences = highlightedFeatures.length > 0;
                                  return (
                                    <tr key={configuration.key} className={selected ? 'trim-price-by-trim__configuration-selected' : undefined}>
                                      <th scope="row">
                                        {(isPairwiseCompared || isAutoCompared) && hasReportedDifferences && (
                                          <span className="trim-price-by-trim__difference-label">
                                            {isPairwiseCompared ? 'Reported only on this configuration' : 'Also reported vs. most common setup'}
                                          </span>
                                        )}
                                        <ul className="trim-price-by-trim__feature-list">
                                          {configuration.features.map((feature) => {
                                            const isReportedDifference = (isPairwiseCompared || isAutoCompared)
                                              && highlightedFeatures.some((highlighted) => highlighted.toLowerCase() === feature.toLowerCase());
                                            return <li className={isReportedDifference ? 'trim-price-by-trim__feature--different' : undefined} key={feature}>{feature}</li>;
                                          })}
                                        </ul>
                                        {configuration.listingCount < 5 && <span className="trim-price-by-trim__sample-note">Limited sample</span>}
                                      </th>
                                      <td>{configuration.listingCount} · {configuration.dealerCount}</td>
                                      <td>{formatPrice(configuration.minimum)}</td>
                                      <td className="trim-price-by-trim__median">{formatPrice(configuration.median)}</td>
                                      <td>{formatPrice(configuration.maximum)}</td>
                                      <td>
                                        <button
                                          className="trim-price-by-trim__compare-toggle"
                                          type="button"
                                          aria-pressed={selected}
                                          aria-label={`${selected ? 'Remove from comparison' : 'Compare'} this ${configuration.trim} configuration with ${configuration.listingCount} matching listings`}
                                          disabled={compareDisabled}
                                          title={compareDisabled ? 'Compare configurations within the same trim.' : undefined}
                                          onClick={() => toggleCompareConfiguration(configuration.key)}
                                        >
                                          {selected ? <Check size={14} aria-hidden="true" /> : null}
                                          {selected ? 'Selected' : 'Compare'}
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                            {trimConfigurations.length > 5 && (
                              <button
                                className="trim-price-by-trim__expand"
                                type="button"
                                aria-expanded={showAllConfigurations.has(trimKey)}
                                onClick={() => setShowAllConfigurations((current) => {
                                  const next = new Set(current);
                                  if (next.has(trimKey)) next.delete(trimKey);
                                  else next.add(trimKey);
                                  return next;
                                })}
                              >
                                {showAllConfigurations.has(trimKey) ? 'Show fewer configurations' : `Show all ${trimConfigurations.length} configurations`}
                                <ChevronDown size={16} aria-hidden="true" className={showAllConfigurations.has(trimKey) ? 'trim-price-by-trim__expand-icon--open' : undefined} />
                              </button>
                            )}
                          </div>
                        ) : (
                          <p className="trim-price-by-trim__configuration-empty">No matching feature lists were reported for this trim.</p>
                        )}
                        {range.missingFeatureCount > 0 && (
                          <p className="trim-price-by-trim__missing-note" role="note">
                            {range.missingFeatureCount} {range.missingFeatureCount === 1 ? 'listing has' : 'listings have'} no usable feature list and {range.missingFeatureCount === 1 ? 'is' : 'are'} excluded from exact configuration groups.
                          </p>
                        )}
                        {hasConfigurationComparison && selectedTrimKey === trimKey && (
                          <div className="trim-price-by-trim__comparison" aria-live="polite">
                            <h5>Configuration comparison</h5>
                            <p className="trim-price-by-trim__difference-key">Blue marks features reported in one configuration but not the other; a missing feature may be missing from the listing data.</p>
                            <p><strong>Shared reported features:</strong> {sharedFeatures.length ? sharedFeatures.join(', ') : 'None reported in both groups.'}</p>
                            {comparedFeatureDifferences.map(({ configuration, features }, index) => (
                              <p key={configuration.key}><strong>{index === 0 ? 'First set also reports' : 'Second set also reports'}:</strong> {features.length ? features.join(', ') : 'No additional reported features.'}</p>
                            ))}
                            <button type="button" className="trim-price-by-trim__clear-compare" onClick={() => setSelectedConfigurations([])}>Clear comparison</button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
                </Fragment>
                );
              })}
            </tbody>
          </table>
          {ranges.length > INITIAL_TRIM_COUNT && (
            <button
              className="trim-price-by-trim__expand"
              type="button"
              aria-expanded={showAllTrims}
              onClick={() => setShowAllTrims((shown) => !shown)}
            >
              {showAllTrims ? 'Show fewer trims' : `Show all ${ranges.length} trims`}
              <ChevronDown size={16} aria-hidden="true" className={showAllTrims ? 'trim-price-by-trim__expand-icon--open' : undefined} />
            </button>
          )}
          <p className="trim-price-by-trim__note">
            Asking prices are not sale prices. Feature lists come from listing data and may be incomplete; they are not a verified factory build sheet. For used vehicles, mileage and condition can also vary. Taxes, fees, and incentives are not included.
          </p>
        </div>
      ) : (
        <p className="trim-price-by-trim__empty" role="status">
          Trim-level prices aren’t available for the returned local listings yet. Try a wider search area or check back later.
        </p>
      )}
    </section>
  );
};

export default TrimPriceByTrim;
