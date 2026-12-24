import { describe, it, expect } from 'vitest'
import {
  buildModelCandidates,
  pickZenModels,
  pickGroqChatModels,
  pickMistralChatModels,
  pickFreeChatModels,
  pickGroqVisionModel,
  pickMistralVisionModel,
  isProviderConfigured,
  MODEL_PROVIDER_ORDER,
  MODEL_PROVIDER_ENV,
} from '../ai'

describe('buildModelCandidates', () => {
  it('puts the preferred pick first, dedupes, and caps attempts', () => {
    expect(buildModelCandidates(['a', 'b', 'c', 'd'], 'c')).toEqual(['c', 'a', 'b'])
  })

  it('uses only live models when nothing is preferred', () => {
    expect(buildModelCandidates(['live-1', 'live-2'], undefined)).toEqual(['live-1', 'live-2'])
  })

  it('keeps a retired preferred pick first, then live models as fallback', () => {
    expect(buildModelCandidates(['live-1', 'live-2'], 'retired-model'))
      .toEqual(['retired-model', 'live-1', 'live-2'])
  })

  it('honours a custom limit and ignores empty values', () => {
    expect(buildModelCandidates(['a', 'b', 'c'], '', 2)).toEqual(['a', 'b'])
  })
})

describe('pickZenModels', () => {
  it('keeps free models / big-pickle and sorts MiMo first', () => {
    const data = {
      data: [
        { id: 'paid-model' },
        { id: 'mimo-v2.6-flash-free' },
        { id: 'big-pickle' },
        { id: 'deepseek-v4.1-flash-free' },
        { id: 'x'.repeat(60) + '-free' },
        null,
        { id: 42 },
      ],
    }
    expect(pickZenModels(data)).toEqual(['mimo-v2.6-flash-free', 'big-pickle', 'deepseek-v4.1-flash-free'])
  })

  it('survives malformed payloads', () => {
    expect(pickZenModels(null)).toEqual([])
    expect(pickZenModels({ data: 'nope' })).toEqual([])
  })
})

describe('pickGroqChatModels', () => {
  it('drops audio/guard models and puts known chat models first', () => {
    const data = {
      data: [
        { id: 'whisper-large-v3' },
        { id: 'openai/gpt-oss-120b' },
        { id: 'llama-3.3-70b-versatile' },
        { id: 'meta-llama/llama-4-scout-17b-16e-instruct' },
        { id: 'playai-tts' },
        { id: 'llama-guard-4-12b' },
        { id: 'llama-3.3-70b-versatile' },
      ],
    }
    const ids = pickGroqChatModels(data)
    expect(ids[0]).toBe('llama-3.3-70b-versatile')
    expect(ids).toContain('openai/gpt-oss-120b')
    expect(ids).toContain('meta-llama/llama-4-scout-17b-16e-instruct')
    expect(ids).not.toContain('whisper-large-v3')
    expect(ids).not.toContain('playai-tts')
    expect(ids.some(id => /guard/.test(id))).toBe(false)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('pickMistralChatModels', () => {
  it('prefers -latest aliases, skips non-chat models, and orders known families first', () => {
    const ids = pickMistralChatModels({
      data: [
        { id: 'mistral-embed' },
        { id: 'mistral-moderation-latest' },
        { id: 'mistral-small-2506' },
        { id: 'pixtral-large-latest' },
        { id: 'mistral-small-latest' },
        { id: 'codestral-latest' },
        { id: 'voxtral-mini-latest' },
        { id: 'devstral-2507', capabilities: { completion_chat: true } },
        { id: 'ocr-latest', capabilities: { completion_chat: true } },
        { id: 'legacy-chat', capabilities: { completion_chat: false } },
        { id: 'weird-chat-latest', capabilities: { completion_chat: true } },
      ],
    })
    expect(ids[0]).toBe('mistral-small-latest')
    expect(ids).not.toContain('mistral-small-2506')
    expect(ids).not.toContain('mistral-embed')
    expect(ids).not.toContain('mistral-moderation-latest')
    expect(ids).not.toContain('ocr-latest')
    expect(ids).not.toContain('legacy-chat')
    expect(ids).toContain('pixtral-large-latest')
    expect(ids).toContain('codestral-latest')
    expect(ids).toContain('voxtral-mini-latest')
    expect(ids[ids.length - 1]).toBe('weird-chat-latest')
  })

  it('falls back to dated ids when no -latest aliases exist', () => {
    const ids = pickMistralChatModels({
      data: [{ id: 'mistral-small-2506' }, { id: 'mistral-embed' }],
    })
    expect(ids).toEqual(['mistral-small-2506'])
  })
})

describe('pickFreeChatModels', () => {
  it('keeps only free text-output chat models', () => {
    const ids = pickFreeChatModels({
      data: [
        {
          id: 'deepseek/deepseek-r1:free',
          pricing: { prompt: '0', completion: '0' },
          architecture: { output_modalities: ['text'], modality: 'text->text' },
        },
        {
          id: 'google/lyria-4',
          pricing: { prompt: '0', completion: '0' },
          architecture: { output_modalities: ['audio'], modality: 'text->audio' },
        },
        { id: 'paid/model', pricing: { prompt: '0.000001', completion: '0.000002' } },
        {
          id: 'nvidia/nemotron-3.5-super-vl:free',
          pricing: { prompt: '0', completion: '0' },
          architecture: { modality: 'text+image->text' },
        },
        { id: 'no-arch:free', pricing: { prompt: '0', completion: '0' } },
        {
          id: 'toolcall/free-broken',
          pricing: { prompt: '0', completion: '0' },
          architecture: { modality: 'text->embeddings' },
        },
      ],
    })
    expect(ids).toEqual([
      'deepseek/deepseek-r1:free',
      'nvidia/nemotron-3.5-super-vl:free',
      'no-arch:free',
    ])
  })
})

describe('vision model selection', () => {
  it('picks a live vision-capable Groq model', () => {
    const live = ['llama-3.3-70b-versatile', 'meta-llama/llama-4-scout-17b-16e-instruct', 'openai/gpt-oss-120b']
    expect(pickGroqVisionModel(live)).toBe('meta-llama/llama-4-scout-17b-16e-instruct')
  })

  it('picks a live vision-capable Mistral model and falls back gracefully', () => {
    expect(pickMistralVisionModel(['mistral-small-latest', 'pixtral-large-latest'])).toBe('pixtral-large-latest')
    expect(pickMistralVisionModel(['mistral-small-latest'])).toBe('mistral-small-latest')
  })
})

describe('provider metadata', () => {
  it('covers every provider with an env var name', () => {
    expect(MODEL_PROVIDER_ORDER).toEqual(['zen', 'groq', 'mistral', 'openrouter'])
    for (const p of MODEL_PROVIDER_ORDER) {
      expect(MODEL_PROVIDER_ENV[p]).toMatch(/_API_KEY$/)
    }
  })

  it('reports unknown providers as not configured', () => {
    expect(isProviderConfigured('nope')).toBe(false)
  })
})
