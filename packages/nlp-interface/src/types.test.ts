import { describe, it, expect } from 'vitest';
import { QueryRequestSchema, FeedbackSchema } from './index.js';

const UUID = '3f2b8c1e-5d4a-4b7e-9c10-2a6d8e0f1b34';

describe('QueryRequestSchema', () => {
  it('accepts a minimal query', () => {
    expect(QueryRequestSchema.parse({ query: 'best USDC yield on Solana' }).query).toBe('best USDC yield on Solana');
  });

  it('accepts session, user and context', () => {
    const parsed = QueryRequestSchema.parse({ query: 'hi', sessionId: UUID, userId: 'u1', context: { chain: 'solana' } });
    expect(parsed.sessionId).toBe(UUID);
  });

  it('rejects empty, oversized and badly identified requests', () => {
    expect(QueryRequestSchema.safeParse({ query: '' }).success).toBe(false);
    expect(QueryRequestSchema.safeParse({ query: 'x'.repeat(1001) }).success).toBe(false);
    expect(QueryRequestSchema.safeParse({ query: 'hi', sessionId: 'not-a-uuid' }).success).toBe(false);
  });
});

describe('FeedbackSchema', () => {
  it('accepts positive and negative ratings', () => {
    expect(FeedbackSchema.safeParse({ sessionId: UUID, turnId: UUID, rating: 'positive' }).success).toBe(true);
    expect(FeedbackSchema.safeParse({ sessionId: UUID, turnId: UUID, rating: 'negative', comment: 'wrong pool' }).success).toBe(true);
  });

  it('rejects unknown ratings and overlong comments', () => {
    expect(FeedbackSchema.safeParse({ sessionId: UUID, turnId: UUID, rating: 'meh' }).success).toBe(false);
    expect(FeedbackSchema.safeParse({ sessionId: UUID, turnId: UUID, rating: 'positive', comment: 'x'.repeat(501) }).success).toBe(false);
  });
});
