import { describe, expect, it } from 'vitest';
import { isVerifiedRav4HybridIdentity } from './hybridInventoryIdentity';

describe('isVerifiedRav4HybridIdentity', () => {
  it('accepts structured hybrid fuel labels', () => {
    expect(isVerifiedRav4HybridIdentity({ fuelType: 'Hybrid Gas/Electric' })).toBe(true);
  });

  it('accepts hybrid trim identity when fuel type is absent', () => {
    expect(isVerifiedRav4HybridIdentity({ model: 'RAV4', trim: 'XLE Hybrid' })).toBe(true);
  });

  it('excludes gasoline-only records even if other fields are ambiguous', () => {
    expect(isVerifiedRav4HybridIdentity({ model: 'RAV4', trim: 'XLE', fuelType: 'Gasoline' })).toBe(false);
    expect(isVerifiedRav4HybridIdentity({ model: 'RAV4 Hybrid', trim: 'XLE Hybrid', fuelType: 'Gasoline' })).toBe(false);
  });

  it('excludes plug-in hybrids from the regular hybrid cohort', () => {
    expect(isVerifiedRav4HybridIdentity({ model: 'RAV4 Prime', trim: 'Plug-In Hybrid', fuelType: 'Plug-in Hybrid' })).toBe(false);
  });

  it('excludes records without verifiable hybrid identity', () => {
    expect(isVerifiedRav4HybridIdentity({ model: 'RAV4', trim: 'XLE' })).toBe(false);
  });
});
