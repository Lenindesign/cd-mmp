import { describe, expect, it } from 'vitest';
import { fetchPagedRecords } from '../../server/autotraderPagination';

describe('Autotrader offset pagination', () => {
  it('uses sequential 100-record offsets and stops at the bounded page budget', async () => {
    const offsets: number[] = [];
    const result = await fetchPagedRecords({
      pageSize: 100,
      pageLimit: 3,
      firstRecord: 50,
      fetchPage: async (offset) => {
        offsets.push(offset);
        return Array.from({ length: 100 }, (_, index) => ({ id: offset + index + 1 }));
      },
      getIdentity: (record) => String(record.id),
    });

    expect(offsets).toEqual([50, 150, 250]);
    expect(result.records).toHaveLength(300);
    expect(result.stopReason).toBe('page-budget-reached');
  });

  it('deduplicates overlapping pages and stops when a page makes no progress', async () => {
    let callCount = 0;
    const result = await fetchPagedRecords({
      pageSize: 2,
      pageLimit: 4,
      fetchPage: async () => {
        callCount += 1;
        return [{ vin: 'VIN1' }, { vin: 'VIN2' }];
      },
      getIdentity: (record) => record.vin,
    });

    expect(callCount).toBe(2);
    expect(result.records).toHaveLength(2);
    expect(result.stopReason).toBe('no-new-records');
  });

  it('stops normally on a short final page', async () => {
    const result = await fetchPagedRecords({
      pageSize: 2,
      pageLimit: 3,
      fetchPage: async (offset) => offset === 0 ? [{ id: 'a' }, { id: 'b' }] : [{ id: 'c' }],
      getIdentity: (record) => record.id,
    });

    expect(result.records.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
    expect(result.pagesFetched).toBe(2);
    expect(result.stopReason).toBe('provider-page-ended');
  });

  it('keeps first-page results and labels later page failures as partial', async () => {
    const result = await fetchPagedRecords({
      pageSize: 1,
      pageLimit: 3,
      fetchPage: async (offset) => {
        if (offset > 0) throw new Error('provider timeout');
        return [{ id: 'a' }];
      },
      getIdentity: (record) => record.id,
    });

    expect(result.records).toEqual([{ id: 'a' }]);
    expect(result.pagesFetched).toBe(1);
    expect(result.stopReason).toBe('page-request-failed');
  });
});
