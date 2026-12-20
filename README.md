# Harn

Harn is a small, multi-turn AI chat CLI. It streams responses from Anthropic or
DeepSeek, shows a character counter while a reply is arriving, then renders the
completed response as terminal-friendly Markdown.

The assistant can also request the `write_code` tool. Harn asks for approval
before writing a file, and the tool only accepts paths inside the project.

## Requirements

- Node.js 22.12 or newer
- npm

## Configure

Create `.env.local` in the project root.

For DeepSeek:

```env
AI_PROVIDER=deepseek
DEEPSEEK_API_KEY=your-api-key
# AI_MODEL=deepseek-flash
# DEEPSEEK_BASE_URL=https://api.deepseek.com/anthropic
# DEFAULT_SYSTEM_PROMPT=Optional instructions for the assistant
```

For Anthropic:

```env
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=your-api-key
# AI_MODEL=claude-haiku-4-5
# DEFAULT_SYSTEM_PROMPT=Optional instructions for the assistant
```

DeepSeek is the default provider. The default models are `deepseek-flash` for
DeepSeek and `claude-haiku-4-5` for Anthropic. `AI_MODEL` overrides the
provider's default.

## Run

```sh
npm install
npm start
```

## Terminal use

Run Harn in an interactive terminal. Its live character counter and prompts use
terminal cursor-control sequences. Piped or redirected output is not supported;
ANSI color and cursor-control sequences may appear literally, and prompts may
not behave as expected. Press Up at a user prompt to recall a previous
message.

If a request fails while its response stream is active, progress updates may
still appear after the error message. Stream cancellation and listener cleanup
are deferred until final polishing to avoid adding complexity to the current
flow.
