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
offers those tools to the AI provider. Set `"disabled": true` on a server entry
in `mcp.json` to skip connecting to it. Use `/mcp` to list configured servers
with their enabled/disabled state and tool counts. Tool calls require approval
unless that
individual tool has been remembered. Choose `a` at an approval prompt to always
allow that tool; Harn saves the permission in the ignored
`.tool-permissions.json` file. Choose `y` to approve only once, or `N` to deny.
Remembered tool calls are still shown in the terminal before execution.
Use `/permissions` to list remembered tools, `/permissions revoke <tool-name>`
to revoke one, or `/permissions revoke-all` to clear them. The included
filesystem server is restricted to this project directory.

The built-in `ask_user` tool displays its question in the terminal and returns
the user's answer to the conversation. It does not require separate approval.

## Stop reasons

Every Messages API response includes a `stop_reason` field explaining why Claude
stopped generating. Harn inspects `stop_reason` after every response and acts
on the stop reasons below. `max_tokens` is hard-coded to `1024`.

| `stop_reason` | When it occurs | What to do | Harn behavior |
|---|---|---|---|
| [`end_turn`](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons#end-turn) | Claude completed its response naturally. | Use the response. With async tools, a tool call can still be running: send the call's result when it's ready. | Finishes the turn normally |
| [`max_tokens`](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons#max-tokens) | The response reached the `max_tokens` limit. | Raise `max_tokens` or continue the response. An incomplete `tool_use` block must be retried with a higher limit. | Shows a truncation error and stops the turn; tool calls are not run |
| [`stop_sequence`](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons#stop-sequence) | Claude emitted one of your `stop_sequences`. | Read `stop_sequence` on the response to see which one fired. | Displays the matched sequence, then treated as complete |
| [`tool_use`](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons#tool-use) | Claude is calling a tool. | Run the tool and return the result. A server tool call still missing its result block completes in a later response. | Runs the tools and continues the loop |
| [`pause_turn`](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons#pause-turn) | A server-side tool loop reached its iteration limit. | Send the assistant content back, unchanged, with the same tools and no new user message, to continue. | Resends the assistant content and continues |
| [`refusal`](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons#refusal) | Claude declined to respond (returned as HTTP 200, not an error). | Read `stop_details` (refusal category and explanation), inform the user, and retry on a fallback model if appropriate. | Shows the refusal details and stops the turn |
| [`model_context_window_exceeded`](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons#model-context-window-exceeded) | The response filled the model's context window. | Treat the response as truncated; compact history. | Shows a truncation error and stops the turn |
| [`schema_enforcement_failed`](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons#schema-enforcement-failed) | On models later than Claude 5.5, the output never matched your strict output schema. | Discard the response, and don't run its tool calls. | Discards the response and does not run its tool calls |
| [`server_timeout`](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons#server-timeout) (beta) | The API ended a request with Resumable Messages enabled at or before its server timeout. | Treat the response as truncated. Resume the turn if `stop_details.resumption` has the type `available`. | Treats the response as truncated and stops the turn |

Other response details tied to `stop_reason`:

- `stop_sequence` on the response holds the matched stop sequence when
  `stop_reason` is `stop_sequence`.
- `stop_details` is `null` when the `stop_reason` has no additional detail, and
  otherwise carries details such as the refusal category/explanation or
  `resumption` status.
- An empty response (2–3 tokens with no content) can still come back with
  `end_turn`, usually after tool results. Don't add text blocks directly after a
  `tool_result` block, and don't resend Claude's completed response unchanged.

Sources: [Stop reasons and fallback](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons)
and the [Messages API reference](https://platform.claude.com/docs/en/api/messages)
(`StopReason`, `stop_details`).

The DeepSeek Anthropic-compatible endpoint (`https://api.deepseek.com/anthropic`)
only returns `end_turn`, `max_tokens`, `stop_sequence`, `tool_use`, `refusal`
(and `null` in `message_start`), so `pause_turn`,
`model_context_window_exceeded`, `schema_enforcement_failed`, and
`server_timeout` can only come from Anthropic directly. See the
[DeepSeek Messages API reference](https://api-docs.deepseek.com/api/create-message).

## Planned work

- [x] Add configurable terminal-bell and desktop notifications for important
      assistant events.
- [x] Display the current context token count as `used / maximum`.
- [x] Persist tool approvals per tool in an ignored local file, with a way to
      revoke them.
- [ ] Add stream cancellation and listener cleanup during final polishing.
- [ ] Add a `/compact` command to summarize conversation history on demand.
- [ ] Auto-compact when context usage crosses a threshold.
- [x] Handle non-`end_turn` stop reasons: `max_tokens` (truncated response),
      `stop_sequence`, `pause_turn` (resend assistant content to continue),
      `refusal`, `model_context_window_exceeded`, and
      `schema_enforcement_failed`.
- [ ] Make `max_tokens` configurable instead of hard-coded to `1024`.
- [ ] Make stop-reason handling provider-aware: DeepSeek's
      Anthropic-compatible API only emits `end_turn`, `max_tokens`,
      `stop_sequence`, `tool_use`, `refusal`, and `null`; treat the
      Anthropic-only values as optional.
- [ ] Handle PDF attachments on DeepSeek: its Anthropic-compatible API only
      accepts `file` and `text` sources for `document` blocks, so a base64 PDF
      block returns `400`. Gate the `document` block by provider or fall back to
      text extraction.
- [ ] Implement prompt caching.
- [ ] Allow configuration and secrets to come from a vault in addition to `.env.local`.
