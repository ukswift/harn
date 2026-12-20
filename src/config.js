process.loadEnvFile(".env.local");

const {
  AI_PROVIDER = "deepseek",
  AI_MODEL,
  DEEPSEEK_BASE_URL,
  DEFAULT_SYSTEM_PROMPT,
  MAX_CONTEXT_TOKENS: maxContextTokensValue,
  TERMINAL_BELL: terminalBellValue = "true",
} = process.env;

const maxContextTokens = Number(maxContextTokensValue);
if (
  !/^[1-9]\d*$/.test(maxContextTokensValue ?? "") ||
  !Number.isSafeInteger(maxContextTokens)
) {
  throw new Error(
    "MAX_CONTEXT_TOKENS must be a positive integer in .env.local",
  );
}

const terminalBell = terminalBellValue.trim().toLowerCase();
if (terminalBell !== "true" && terminalBell !== "false") {
  throw new Error('TERMINAL_BELL must be "true" or "false" in .env.local');
}

export const MODEL = {
  FABLE: "claude-fable-5-1",
  OPUS: "claude-opus-5-5",
  SONNET: "claude-sonnet-5",
  HAIKU: "claude-haiku-4-5",
  DEEPSEEK_FLASH: "deepseek-flash",
};

const PROVIDERS = {
  anthropic: { keyVar: "ANTHROPIC_API_KEY", model: MODEL.HAIKU },
  deepseek: {
    keyVar: "DEEPSEEK_API_KEY",
    model: MODEL.DEEPSEEK_FLASH,
    baseURL: DEEPSEEK_BASE_URL || "https://api.deepseek.com/anthropic",
  },
};

const provider = AI_PROVIDER.trim().toLowerCase();
const spec = PROVIDERS[provider];
if (!spec) {
  throw new Error(`AI_PROVIDER must be one of: ${Object.keys(PROVIDERS)}`);
}

const apiKey = process.env[spec.keyVar]?.trim();
if (!apiKey) {
  throw new Error(`${spec.keyVar} is missing in .env.local`);
}

export const config = {
  PROVIDER: AI_PROVIDER,
  PROVIDER_CONFIG: { apiKey, baseURL: spec.baseURL },
  DEFAULT_MODEL: AI_MODEL || spec.model,
  DEFAULT_SYSTEM_PROMPT: DEFAULT_SYSTEM_PROMPT || null,
  MAX_CONTEXT_TOKENS: maxContextTokens,
  TERMINAL_BELL: terminalBell === "true",
};
