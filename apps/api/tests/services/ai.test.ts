/**
 * AI Service Tests
 * Tests for the AIService including searchByPrompt functionality
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Store mock functions for later access
const mockOpenAICreate = vi.fn();
const mockAnthropicCreate = vi.fn();

// Mock the prisma client
vi.mock('../../src/lib/db.js', () => ({
  default: {
    aISettings: {
      findFirst: vi.fn(),
    },
  },
}));

// Keep the SDK's base URL resolution but intercept all completion calls.
vi.mock('openai', async (importOriginal) => {
  const { default: OpenAI } = await importOriginal<typeof import('openai')>();
  return {
    default: class MockOpenAI extends OpenAI {
      constructor(options: ConstructorParameters<typeof OpenAI>[0]) {
        super(options);
        this.chat.completions.create = mockOpenAICreate;
      }
    },
  };
});

// Mock Anthropic - use a proper class mock
vi.mock('@anthropic-ai/sdk', () => {
  return {
    default: class MockAnthropic {
      messages = {
        create: mockAnthropicCreate,
      };
    },
  };
});

import { AIService } from '../../src/services/ai.js';
import prisma from '../../src/lib/db.js';

describe('AIService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('OPENAI_BASE_URL', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('OpenAI request parameters', () => {
    it.each([
      { name: 'implicit OpenAI', baseURL: null, model: null, useLuna: true },
      { name: 'explicit OpenAI URL', baseURL: 'https://api.openai.com/v1/', model: null, useLuna: true },
      { name: 'explicit Luna on OpenAI', baseURL: null, model: 'gpt-6-luna', useLuna: true },
      { name: 'explicit legacy OpenAI pin', baseURL: null, model: 'gpt-4o-mini', useLuna: false },
      { name: 'gateway default', baseURL: 'https://gateway.example/v1', model: null, useLuna: false },
      { name: 'gateway pin', baseURL: 'https://gateway.example/v1', model: 'gpt-6-luna', useLuna: false },
      { name: 'SDK environment gateway', baseURL: null, envURL: 'https://gateway.example/v1', model: null, useLuna: false },
    ])('preserves provider compatibility for $name', async ({ baseURL, envURL, model, useLuna }) => {
      vi.stubEnv('OPENAI_BASE_URL', envURL);
      vi.mocked(prisma.aISettings.findFirst).mockResolvedValue({
        id: 1,
        openaiApiKey: 'test-key',
        openaiEnabled: true,
        openaiStrategy: 'similar',
        openaiBaseUrl: baseURL,
        openaiModel: model,
        anthropicApiKey: null,
        anthropicEnabled: false,
        anthropicStrategy: 'similar',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mockOpenAICreate.mockResolvedValue({
        choices: [{ message: { content: '["Test Artist"]' } }],
      });

      const service = new AIService();
      expect((await service.getRecommendations(['Miles Davis']))[0]?.name).toBe('Test Artist');
      expect((await service.searchByPrompt('jazz fusion')).artists).toEqual(['Test Artist']);

      expect(mockOpenAICreate).toHaveBeenCalledTimes(2);
      for (const [args] of mockOpenAICreate.mock.calls) {
        if (useLuna) {
          expect(args).toMatchObject({
            model: 'gpt-6-luna',
            max_completion_tokens: 1024,
            reasoning_effort: 'low',
          });
          expect(args).not.toHaveProperty('max_tokens');
        } else {
          expect(args).toMatchObject({ model: model ?? 'gpt-4o-mini', max_tokens: 500 });
          expect(args).not.toHaveProperty('max_completion_tokens');
          expect(args).not.toHaveProperty('reasoning_effort');
        }
      }
    });
  });

  describe('searchByPrompt', () => {
    it('should return empty array when no AI providers configured', async () => {
      vi.mocked(prisma.aISettings.findFirst).mockResolvedValue(null);
      
      const service = new AIService();
      const result = await service.searchByPrompt('chill lo-fi beats');
      
      expect(result).toEqual({ artists: [], providers: [] });
    });

    it('should return empty result for empty prompt', async () => {
      const service = new AIService();
      
      const result = await service.searchByPrompt('');
      expect(result).toEqual({ artists: [], providers: [] });
    });

    it('should return empty result for whitespace-only prompt', async () => {
      const service = new AIService();
      
      const result = await service.searchByPrompt('   \n\t  ');
      expect(result).toEqual({ artists: [], providers: [] });
    });

    it('should truncate prompts longer than 500 characters', async () => {
      vi.mocked(prisma.aISettings.findFirst).mockResolvedValue({
        id: 1,
        openaiApiKey: 'test-key',
        openaiEnabled: true,
        openaiStrategy: 'similar',
        openaiBaseUrl: null,
        openaiModel: null,
        anthropicApiKey: null,
        anthropicEnabled: false,
        anthropicStrategy: 'similar',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockOpenAICreate.mockResolvedValue({
        choices: [{ message: { content: '["Test Artist"]' } }],
      });

      const service = new AIService();
      const longPrompt = 'a'.repeat(600);
      
      await service.searchByPrompt(longPrompt);
      
      // Verify the API was called with a truncated prompt (500 chars max)
      expect(mockOpenAICreate).toHaveBeenCalled();
      const callArgs = mockOpenAICreate.mock.calls[0][0];
      const userMessage = callArgs.messages.find((m: { role: string }) => m.role === 'user');
      // The prompt should contain the truncated input (500 chars of 'a')
      expect(userMessage.content).toContain('a'.repeat(500));
      expect(userMessage.content).not.toContain('a'.repeat(501));
    });

    it('should return artists from OpenAI when enabled and responding', async () => {
      vi.mocked(prisma.aISettings.findFirst).mockResolvedValue({
        id: 1,
        openaiApiKey: 'test-openai-key',
        openaiEnabled: true,
        openaiStrategy: 'similar',
        openaiBaseUrl: null,
        openaiModel: null,
        anthropicApiKey: null,
        anthropicEnabled: false,
        anthropicStrategy: 'similar',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockOpenAICreate.mockResolvedValue({
        choices: [{
          message: {
            content: '["Nujabes", "J Dilla", "Madlib", "Flying Lotus", "Bonobo"]',
          },
        }],
      });

      const service = new AIService();
      const result = await service.searchByPrompt('chill lo-fi hip hop beats');

      expect(result.artists).toEqual(['Nujabes', 'J Dilla', 'Madlib', 'Flying Lotus', 'Bonobo']);
      expect(result.providers).toEqual(['openai']);
      expect(mockOpenAICreate).toHaveBeenCalledTimes(1);
    });

    it('should handle malformed JSON response from OpenAI', async () => {
      vi.mocked(prisma.aISettings.findFirst).mockResolvedValue({
        id: 1,
        openaiApiKey: 'test-openai-key',
        openaiEnabled: true,
        openaiStrategy: 'similar',
        openaiBaseUrl: null,
        openaiModel: null,
        anthropicApiKey: null,
        anthropicEnabled: false,
        anthropicStrategy: 'similar',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockOpenAICreate.mockResolvedValue({
        choices: [{
          message: {
            content: 'Here are some artists: ["Bonobo", "Four Tet", "Caribou"]',
          },
        }],
      });

      const service = new AIService();
      const result = await service.searchByPrompt('electronic ambient music');

      expect(result.artists).toEqual(['Bonobo', 'Four Tet', 'Caribou']);
      expect(result.providers).toEqual(['openai']);
    });

    it('should use custom model when configured', async () => {
      vi.mocked(prisma.aISettings.findFirst).mockResolvedValue({
        id: 1,
        openaiApiKey: 'test-key',
        openaiEnabled: true,
        openaiStrategy: 'similar',
        openaiBaseUrl: null,
        openaiModel: 'gpt-4o',
        anthropicApiKey: null,
        anthropicEnabled: false,
        anthropicStrategy: 'similar',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockOpenAICreate.mockResolvedValue({
        choices: [{ message: { content: '["Test Artist"]' } }],
      });

      const service = new AIService();
      await service.searchByPrompt('jazz fusion');

      expect(mockOpenAICreate).toHaveBeenCalled();
      const callArgs = mockOpenAICreate.mock.calls[0][0];
      expect(callArgs.model).toBe('gpt-4o');
    });

    it('should work with custom base URL and no API key (Ollama mode)', async () => {
      vi.mocked(prisma.aISettings.findFirst).mockResolvedValue({
        id: 1,
        openaiApiKey: null,
        openaiEnabled: true,
        openaiStrategy: 'similar',
        openaiBaseUrl: 'http://localhost:11434/v1',
        openaiModel: 'llama3.2',
        anthropicApiKey: null,
        anthropicEnabled: false,
        anthropicStrategy: 'similar',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      mockOpenAICreate.mockResolvedValue({
        choices: [{ message: { content: '["Local Artist"]' } }],
      });

      const service = new AIService();
      const result = await service.searchByPrompt('electronic music');

      expect(result.artists).toEqual(['Local Artist']);
      expect(result.providers).toEqual(['openai']);
      expect(mockOpenAICreate).toHaveBeenCalled();
      const callArgs = mockOpenAICreate.mock.calls[0][0];
      expect(callArgs.model).toBe('llama3.2');
    });
  });

  describe('isAvailable', () => {
    it('should return true when OpenAI has custom base URL but no API key', async () => {
      vi.mocked(prisma.aISettings.findFirst).mockResolvedValue({
        id: 1,
        openaiApiKey: null,
        openaiEnabled: true,
        openaiStrategy: 'similar',
        openaiBaseUrl: 'http://localhost:11434/v1',
        openaiModel: null,
        anthropicApiKey: null,
        anthropicEnabled: false,
        anthropicStrategy: 'similar',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new AIService();
      const available = await service.isAvailable();

      expect(available).toBe(true);
    });

    it('should return false when OpenAI is enabled but has neither API key nor base URL', async () => {
      vi.mocked(prisma.aISettings.findFirst).mockResolvedValue({
        id: 1,
        openaiApiKey: null,
        openaiEnabled: true,
        openaiStrategy: 'similar',
        openaiBaseUrl: null,
        openaiModel: null,
        anthropicApiKey: null,
        anthropicEnabled: false,
        anthropicStrategy: 'similar',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const service = new AIService();
      const available = await service.isAvailable();

      expect(available).toBe(false);
    });
  });

  describe('request parameters', () => {
    const bothProviders = {
      id: 1,
      openaiApiKey: 'test-key',
      openaiEnabled: true,
      openaiStrategy: 'similar' as const,
      openaiBaseUrl: 'https://api.anthropic.com/v1/',
      openaiModel: 'claude-sonnet-5-5',
      anthropicApiKey: 'test-anthropic-key',
      anthropicEnabled: true,
      anthropicStrategy: 'similar' as const,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    beforeEach(() => {
      vi.mocked(prisma.aISettings.findFirst).mockResolvedValue(bothProviders);
      mockOpenAICreate.mockResolvedValue({ choices: [{ message: { content: '["A"]' } }] });
      mockAnthropicCreate.mockResolvedValue({ content: [{ type: 'text', text: '["B"]' }] });
    });

    it('sends no temperature on chat completions (Claude 4.7+ rejects non-default values)', async () => {
      const service = new AIService();
      await service.searchByPrompt('desert rock');
      await service.getRecommendations(['Kyuss']);

      expect(mockOpenAICreate).toHaveBeenCalledTimes(2);
      for (const [args] of mockOpenAICreate.mock.calls) {
        expect(args).not.toHaveProperty('temperature');
        expect(args.model).toBe('claude-sonnet-5-5');
      }
    });

    it('uses a current Claude model for the Anthropic provider, not the retired claude-3-haiku', async () => {
      const service = new AIService();
      await service.searchByPrompt('desert rock');
      await service.getRecommendations(['Kyuss']);

      expect(mockAnthropicCreate).toHaveBeenCalledTimes(2);
      for (const [args] of mockAnthropicCreate.mock.calls) {
        expect(args.model).toBe('claude-haiku-5-5');
      }
    });
  });
});
