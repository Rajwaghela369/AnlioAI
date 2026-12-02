import { NodeSDK } from '@opentelemetry/sdk-node';
import { getSpanProcessor } from '@/lib/observability/langfuse';
import { logger } from '@/lib/logging/logger';

// Sends LangChain/agent traces to Langfuse (the worker registers its own).
try {
  new NodeSDK({ spanProcessors: [getSpanProcessor()] }).start();
} catch (error) {
  logger.error('tracing.start_failed', { error: (error as Error).name });
}
