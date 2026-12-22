# Harn

Harn is a general-purpose AI assistant that can understand requests, hold
conversations, and take action using connected tools.

## Currently supported

- Multi-turn conversations with streaming responses and Markdown rendering.
- Mid-turn steering while the assistant responds or runs tools.
- Anthropic and DeepSeek model providers.
- MCP tools from configured stdio servers.
- The built-in `ask_user` tool for clarifying questions and choices.
- Per-tool approval, remembered permissions, and revocation.
- Current context token usage displayed against the configured model limit.
- Terminal-bell and desktop notifications when a turn completes or Harn waits
  for user input or tool approval.

## Requirements

- Node.js 22.12 or newer
- npm

## Configure

Create `.env.local` in the project root.
Set `MAX_CONTEXT_TOKENS` to the context window limit for the configured model.
For example, the DeepSeek Flash endpoint reported a limit of `1048576`.
Set `NOTIFICATION_MODE` to `bell`, `desktop`, or `off`. The default is
`desktop`. VS Code's integrated terminal also needs
`terminal.integrated.enableBell` enabled in settings for the bell to be visible.
Desktop notifications use the operating system's notification service. On Linux,
`notify-send` (provided by libnotify) must be installed.
On macOS, notifications use AppleScript and play the default alert sound.
After each completed assistant turn, Harn displays the latest context size as
`used / maximum`. It combines prompt and response tokens and is not cumulative
billing usage.

For DeepSeek:

```env
AI_PROVIDER=deepseek
DEEPSEEK_API_KEY=your-api-key
MAX_CONTEXT_TOKENS=1048576
# AI_MODEL=deepseek-flash
# DEEPSEEK_BASE_URL=https://api.deepseek.com/anthropic
# DEFAULT_SYSTEM_PROMPT=Optional instructions for the assistant
```

For Anthropic:

```env
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=your-api-key
MAX_CONTEXT_TOKENS=your-model-context-limit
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

Run Harn in an interactive terminal. During a response or tool sequence, submit
a line at the `steer>` prompt to queue direction for the next model request.
Steering does not interrupt the current response; press Ctrl+C to cancel the
active turn and return to the prompt. A tool that is already running may need
to finish before control returns. Press Ctrl+C at an idle prompt to close Harn.
Type `@` in a prompt to open a project-file picker. Use Up/Down to choose a
file and Enter to attach it; type to filter the list or press Esc to cancel.
Attached text files are limited to 128 KB each and 10 files per message.
PNG, JPEG, GIF, and WebP images are attached as images, and PDFs as document
blocks. Attachments are limited to 512 KB total. Hidden files, dependency directories,
and local configuration files are not listed or attachable. Answers to
`ask_user` and tool-approval prompts are handled as answers, not steering.
Piped or redirected output is not supported; ANSI color and cursor-control
sequences may appear literally, and prompts may not behave as expected. Harn
rings the terminal bell when a turn completes or it waits for an answer or
approval; audible behavior depends on terminal settings. Press Up at a user
prompt to recall a previous message.

## MCP servers

Copy `mcp.example.json` to `mcp.json` and add any server credentials there.
`mcp.json` is ignored by Git; do not commit credentials. The `${PROJECT_ROOT}`
argument placeholder is replaced with the project directory.

Harn loads stdio servers from `mcp.json`, discovers their tools at startup, and
offers those tools to the AI provider. Tool calls require approval unless that
individual tool has been remembered. Choose `a` at an approval prompt to always
allow that tool; Harn saves the permission in the ignored
`.tool-permissions.json` file. Choose `y` to approve only once, or `N` to deny.
Remembered tool calls are still shown in the terminal before execution.
Use `/permissions` to list remembered tools, `/permissions revoke <tool-name>`
to revoke one, or `/permissions revoke-all` to clear them. The included
filesystem server is restricted to this project directory.

The built-in `ask_user` tool displays its question in the terminal and returns
the user's answer to the conversation. It does not require separate approval.

## Planned work

- [x] Add configurable terminal-bell and desktop notifications for important
      assistant events.
- [x] Display the current context token count as `used / maximum`.
- [x] Persist tool approvals per tool in an ignored local file, with a way to
      revoke them.
- [ ] Add stream cancellation and listener cleanup during final polishing.
- [ ] Implement prompt caching.
- [ ] Allow configuration and secrets to come from a vault in addition to `.env.local`.
