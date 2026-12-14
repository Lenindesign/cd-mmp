# Vehicle Rating API Server

Simple Express API server for the Vehicle Rating Editor to persist changes to JSON data files.

## Car Finder Gemini chat

The Car Finder chat sends the shopper's question, recent conversation, matching Car and Driver catalog facts, and current Autotrader results to `/.netlify/functions/gemini-chat`. The Gemini credential is read only by the server and is never sent to the browser. Local Vite development uses the same server-side handler logic.

Set `GEMINI_API_KEY` in local `.env.local` and in the Netlify site environment to enable AI answers. `GEMINI_MODEL` is optional; it defaults to `gemini-4-hydrogen`. When a model is overloaded, unavailable, or times out, the handler retries with `gemini-3.5-flash-lite` and then `gemini-3.8-flash`. Requests opt out of Gemini server-side conversation storage and pass the recent conversation with each request.

Without `GEMINI_API_KEY`, the chat remains usable with its existing catalog-based response and shows a note that the AI service is unavailable.

## Setup

The dependencies are already installed via the main `package.json`.

## Running the Server

### Option 1: Run API server only
```bash
npm run dev:api
```

### Option 2: Run both frontend and API server together
```bash
npm run dev:full
```

This will start:
- Frontend (Vite): http://localhost:5173
- API Server: http://localhost:3001

## API Endpoints

### Health Check
```
GET http://localhost:3001/api/health
```

Returns server status.

### Save Ratings
```
POST http://localhost:3001/api/ratings
Content-Type: application/json

{
  "changes": [
    {
      "id": "2",
      "category": "sedans",
      "newRating": 9.5,
      "originalRating": 10.0
    }
  ]
}
```

Saves rating changes to the appropriate JSON files in `src/data/vehicles/`.

## How It Works

1. The Vehicle Rating Editor sends rating changes to `/api/ratings`
2. The API groups changes by category (sedans, suvs, trucks, etc.)
3. For each category, it reads the corresponding JSON file
4. Updates the `staffRating` field for each vehicle
5. Writes the updated data back to the JSON file
6. Returns success/error results

## File Structure

```
server/
  ├── api.js           # Express server
  └── README.md        # This file

scripts/
  └── updateRatings.js # Core logic for updating JSON files
```

## Development Notes

- The API server runs on port 3001 by default
- CORS is enabled for local development
- Changes are written directly to JSON files (no database)
- The frontend automatically reloads after successful save

