import type { Handler } from '@netlify/functions';
import { fetchLiveInventory } from '../../server/liveInventory';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

export const handler: Handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 200,
      headers: corsHeaders,
      body: '',
    };
  }

  if (event.httpMethod !== 'GET') {
    return {
      statusCode: 405,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ error: 'Method not allowed' }),
    };
  }

  try {
    const query = new URLSearchParams(event.rawQuery || '');
    const make = query.get('make') || event.queryStringParameters?.make || '';
    const model = query.get('model') || event.queryStringParameters?.model || '';
    const year = Number(query.get('year') || event.queryStringParameters?.year || '');
    const radiusParameter = query.get('radius') ?? event.queryStringParameters?.radius;
    const radius = radiusParameter !== null && radiusParameter !== undefined && radiusParameter !== ''
      ? Number(radiusParameter)
      : undefined;
    const allowedListingTypes = new Set(['NEW', 'USED', 'CERTIFIED']);
    const listingTypes = query.getAll('listingType')
      .map(value => value.toUpperCase())
      .filter((value): value is 'NEW' | 'USED' | 'CERTIFIED' => allowedListingTypes.has(value));

    if (!make || !model) {
      return {
        statusCode: 400,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ error: 'Missing make or model' }),
      };
    }

    const inventory = await fetchLiveInventory({
      make,
      model,
      year: Number.isFinite(year) ? year : undefined,
      zip: query.get('zip') || event.queryStringParameters?.zip,
      radius: radius !== undefined && Number.isFinite(radius) ? radius : undefined,
      startYear: Number(query.get('startYear')) || undefined,
      endYear: Number(query.get('endYear')) || undefined,
      listingTypes: listingTypes.length ? listingTypes : undefined,
      numRecords: Number(query.get('numRecords')) || undefined,
      firstRecord: query.has('firstRecord') ? Number(query.get('firstRecord')) : undefined,
      pageOnly: query.get('pageOnly') === 'true',
    });

    return {
      statusCode: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=900',
      },
      body: JSON.stringify(inventory),
    };
  } catch (error) {
    return {
      statusCode: 502,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        error: 'Failed to fetch live inventory',
        details: error instanceof Error ? error.message : 'Unknown error',
      }),
    };
  }
};
