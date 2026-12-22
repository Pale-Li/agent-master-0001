import { USE_MOCK } from './config'
import { mockDashboardService } from './mock/dashboard'
import { apiDashboardService } from './api/dashboard'
import { withDemoFallback } from './fallback'

export const dashboardService = USE_MOCK
  ? mockDashboardService
  : withDemoFallback(apiDashboardService, mockDashboardService)
