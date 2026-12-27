export interface ModelPricing {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  label: string;
}

// Estimated public API rates (USD per 1M tokens) used strictly for cost estimation display.
const MODEL_PRICING: Record<string, ModelPricing> = {
  'llama-3.3-70b-versatile': {
    inputPerMillionUsd: 0.59,
    outputPerMillionUsd: 0.79,
    label: 'Groq Llama 3.3 70B (estimated list rate)',
  },
  'llama-3.1-8b-instant': {
    inputPerMillionUsd: 0.05,
    outputPerMillionUsd: 0.08,
    label: 'Groq Llama 3.1 8B (estimated list rate)',
  },
  'llama-3.1-70b-versatile': {
    inputPerMillionUsd: 0.59,
    outputPerMillionUsd: 0.79,
    label: 'Groq Llama 3.1 70B (estimated list rate)',
  },
  'openai/gpt-oss-120b': {
    inputPerMillionUsd: 0.15,
    outputPerMillionUsd: 0.60,
    label: 'Groq GPT-OSS 120B (estimated list rate)',
  },
  'gemini-2.5-flash': {
    inputPerMillionUsd: 0.30,
    outputPerMillionUsd: 2.50,
    label: 'Gemini 2.5 Flash (estimated list rate)',
  },
  'gemini-2.0-flash': {
    inputPerMillionUsd: 0.10,
    outputPerMillionUsd: 0.40,
    label: 'Gemini 2.0 Flash (estimated list rate)',
  },
  'gemini-2.5-pro': {
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 10.00,
    label: 'Gemini 2.5 Pro (estimated list rate)',
  },
};

export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const normalized = model.toLowerCase().trim();
  const pricing =
    MODEL_PRICING[normalized] ??
    (normalized.includes('llama')
      ? { inputPerMillionUsd: 0.59, outputPerMillionUsd: 0.79, label: 'Estimated Llama rate' }
      : { inputPerMillionUsd: 0.30, outputPerMillionUsd: 2.50, label: 'Estimated standard rate' });

  const cost =
    (Math.max(0, inputTokens) / 1_000_000) * pricing.inputPerMillionUsd +
    (Math.max(0, outputTokens) / 1_000_000) * pricing.outputPerMillionUsd;

  return Number(cost.toFixed(6));
}

export function getPricingTable(): Array<{ model: string } & ModelPricing> {
  return Object.entries(MODEL_PRICING).map(([model, info]) => ({ model, ...info }));
}
