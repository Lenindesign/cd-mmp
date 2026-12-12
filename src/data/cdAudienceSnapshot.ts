/**
 * Dated snapshot from the Car and Driver Prod Amplitude project.
 * Refresh these values from the matching unique-user queries before changing
 * the displayed reporting window; this is intentionally not presented as live.
 */
export const cdAudienceSnapshot = {
  source: 'Amplitude',
  period: 'Nov 12–Dec 12, 2026',
  metrics: [
    { value: '10.8M', label: 'Unique active users' },
    { value: '2.2M', label: 'Model-page readers' },
    { value: '1.0M', label: 'Car-review readers' },
  ],
} as const;
