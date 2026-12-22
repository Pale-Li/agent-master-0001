import { USE_MOCK } from './config'
import { mockConversationService } from './mock/conversation'
import { apiConversationService } from './api/conversation'
import { withDemoFallback } from './fallback'

export const conversationService = USE_MOCK
  ? mockConversationService
  : withDemoFallback(apiConversationService, mockConversationService)
