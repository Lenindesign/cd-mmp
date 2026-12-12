export type PaginationStopReason =
  | 'provider-page-ended'
  | 'no-new-records'
  | 'page-budget-reached'
  | 'page-request-failed';

export interface PagedFetchResult<T> {
  records: T[];
  pagesFetched: number;
  stopReason: PaginationStopReason;
}

interface FetchPagedRecordsOptions<T> {
  pageSize: number;
  pageLimit: number;
  firstRecord?: number;
  fetchPage: (firstRecord: number) => Promise<T[]>;
  getIdentity: (record: T) => string;
}

/** Fetch a bounded set of offset pages, stopping on short, duplicate, or failed pages. */
export const fetchPagedRecords = async <T>({
  pageSize,
  pageLimit,
  firstRecord = 0,
  fetchPage,
  getIdentity,
}: FetchPagedRecordsOptions<T>): Promise<PagedFetchResult<T>> => {
  const records: T[] = [];
  const seen = new Set<string>();
  let pagesFetched = 0;
  let stopReason: PaginationStopReason = 'provider-page-ended';

  for (let page = 0; page < pageLimit; page += 1) {
    let pageRecords: T[];
    try {
      pageRecords = await fetchPage(firstRecord + page * pageSize);
    } catch (error) {
      if (page === 0) throw error;
      stopReason = 'page-request-failed';
      break;
    }
    pagesFetched += 1;
    let newRecords = 0;
    for (const record of pageRecords) {
      const identity = getIdentity(record);
      if (seen.has(identity)) continue;
      seen.add(identity);
      records.push(record);
      newRecords += 1;
    }

    if (pageRecords.length < pageSize) {
      stopReason = 'provider-page-ended';
      break;
    }
    if (newRecords === 0) {
      stopReason = 'no-new-records';
      break;
    }
    if (page === pageLimit - 1) stopReason = 'page-budget-reached';
  }

  return { records, pagesFetched, stopReason };
};
