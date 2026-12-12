/**
 * Only classify a generic RAV4 catalog result as a RAV4 Hybrid when its
 * structured listing identity says hybrid. Plug-in listings and contradictory
 * gasoline-only fuel labels are intentionally excluded.
 */
export const isVerifiedRav4HybridIdentity = ({
  model,
  trim,
  fuelType,
}: {
  model?: string;
  trim?: string;
  fuelType?: string;
}): boolean => {
  const modelLabel = (model ?? '').toLowerCase();
  const trimLabel = (trim ?? '').toLowerCase();
  const fuelLabel = (fuelType ?? '').toLowerCase();
  const identity = `${modelLabel} ${trimLabel} ${fuelLabel}`;
  if (/plug[ -]?in|phev/.test(identity)) return false;

  const fuelExplicitlyGasOnly = fuelLabel.length > 0
    && !/hybrid/.test(fuelLabel)
    && /gasoline|gas only|petrol|internal combustion/.test(fuelLabel);
  if (fuelExplicitlyGasOnly) return false;

  return /hybrid/.test(identity);
};
