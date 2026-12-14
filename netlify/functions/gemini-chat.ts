import type { Handler } from '@netlify/functions';
import { generateGroundedGeminiReply, type GeminiChatPayload } from '../../server/geminiChat';

const jsonHeaders = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: { ...jsonHeaders, Allow: 'POST' },
      body: JSON.stringify({ error: 'Use POST.' }),
    };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      statusCode: 503,
      headers: jsonHeaders,
      body: JSON.stringify({ error: 'Gemini is not configured on this server.' }),
    };
  }

  if (!event.body || event.body.length > 80_000) {
    return {
      statusCode: 413,
      headers: jsonHeaders,
      body: JSON.stringify({ error: 'The chat request is empty or too large.' }),
    };
  }

  try {
    const payload = JSON.parse(event.body) as GeminiChatPayload;
    const reply = await generateGroundedGeminiReply(payload, apiKey, process.env.GEMINI_MODEL);
    return {
      statusCode: 200,
      headers: jsonHeaders,
      body: JSON.stringify({ reply }),
    };
  } catch (error) {
    const isBadPayload = error instanceof SyntaxError || (error instanceof Error && error.message === 'Enter a question to continue.');
    return {
      statusCode: isBadPayload ? 400 : 502,
      headers: jsonHeaders,
      body: JSON.stringify({ error: isBadPayload ? 'Enter a valid question.' : 'Gemini could not answer right now.' }),
    };
  }
};
