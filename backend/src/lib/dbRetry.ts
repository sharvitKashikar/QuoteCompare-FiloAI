/**
 * Database Retry Utility for Neon Serverless PostgreSQL
 *
 * Neon databases auto-pause after 5 minutes of inactivity.
 * This utility handles automatic retries with exponential backoff
 * when the database is waking up from sleep.
 */

interface RetryOptions {
  maxRetries?: number;
  initialDelay?: number;
  maxDelay?: number;
  backoffMultiplier?: number;
}

/**
 * Retry a database operation with exponential backoff
 * @param operation - The async function to retry
 * @param options - Retry configuration options
 */
export async function retryDbOperation<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const {
    maxRetries = 3,
    initialDelay = 1000, // 1 second
    maxDelay = 10000, // 10 seconds
    backoffMultiplier = 2,
  } = options;

  let lastError: Error | undefined;
  let delay = initialDelay;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error: any) {
      lastError = error;

      // Check if it's a connection error (P1001 is Prisma's "can't reach database" error)
      const isConnectionError =
        error?.code === 'P1001' ||
        error?.message?.includes("Can't reach database") ||
        error?.message?.includes("Connection timeout");

      // If it's not a connection error or we're out of retries, throw immediately
      if (!isConnectionError || attempt === maxRetries) {
        throw error;
      }

      // Log retry attempt
      console.log(`[DB Retry] Attempt ${attempt + 1}/${maxRetries} failed. Retrying in ${delay}ms...`);
      console.log(`[DB Retry] Error: ${error.message}`);

      // Wait before retrying
      await new Promise(resolve => setTimeout(resolve, delay));

      // Increase delay for next attempt (exponential backoff)
      delay = Math.min(delay * backoffMultiplier, maxDelay);
    }
  }

  // This should never be reached due to the throw in the loop, but TypeScript needs it
  throw lastError || new Error('Database operation failed after retries');
}

/**
 * Wrapper for Prisma queries with automatic retry on connection errors
 *
 * Usage:
 * ```typescript
 * const user = await withRetry(() => prisma.user.findUnique({ where: { id: userId } }));
 * ```
 */
export const withRetry = retryDbOperation;
