import { z } from "zod";
import { defineTool } from "./define";

export type ChoiceQuestion = { question: string; options: string[]; multiple: boolean };

export const askUser = defineTool({
  name: "ask_user",
  description: "Asks the user one question with 2 to 6 short answers they click instead of typing, for example which of two people to assign or which tasks to keep. Set multiple when they may pick several. They can still type another answer. Your turn ends here.",
  status: "Preparing a question…",
  input: z.object({
    question: z.string().trim().min(1).max(200),
    options: z.array(z.string().trim().min(1).max(80)).min(2).max(6),
    multiple: z.boolean().default(false),
  }),
  async run({ question, options, multiple }) {
    const unique = [...new Set(options)];
    if (unique.length < 2) return { ok: false, error: "Give at least two different answers." };
    return { ok: true, value: { question, options: unique, multiple } };
  },
  show(choice: ChoiceQuestion, emit) {
    emit({ type: "choices", choice });
    return { question: choice.question };
  },
});
