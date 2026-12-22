import { USE_MOCK } from './config'
import { mockAnalyticsService } from './mock/analytics'
import { apiAnalyticsService } from './api/analytics'
import { withDemoFallback } from './fallback'

export const analyticsService = USE_MOCK
  ? mockAnalyticsService
  : withDemoFallback(apiAnalyticsService, mockAnalyticsService)
