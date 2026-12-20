import * as terminal from "./terminal-ui.js";
import { notify } from "./notifications.js";

export function loadBuiltinTools() {
  return [
    {
      name: "ask_user",
      description:
        "Ask the user a question. Include optional choices when a decision would benefit from them; the user may also answer freely.",
      requiresApproval: false,
      input_schema: {
        type: "object",
        properties: {
          question: {
            type: "string",
            minLength: 1,
            description: "The question to show the user.",
          },
          options: {
            type: "array",
            items: { type: "string", minLength: 1 },
            minItems: 2,
            description:
              "Optional choices. The user can select a number or enter a free-form answer.",
          },
        },
        required: ["question"],
        additionalProperties: false,
      },
      call: async ({ question, options }) => {
        if (typeof question !== "string" || !question.trim()) {
          throw new Error("ask_user requires a non-empty question");
        }
        if (
          options !== undefined &&
          (!Array.isArray(options) ||
            options.length < 2 ||
            options.some(
              (option) => typeof option !== "string" || !option.trim(),
            ))
        ) {
          throw new Error(
            "ask_user options must be at least two non-empty strings",
          );
        }

        notify("Harn is waiting for your answer.");
        const answer = await terminal.askUser(question, options);
        return { content: [{ type: "text", text: answer }] };
      },
    },
  ];
}
