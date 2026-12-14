import { emailDraftInput, EmailError, prepareEmailDraft, type EmailDraft } from "../email";
import { defineTool } from "./define";

export const draftEmail = defineTool({
  name: "draft_email",
  description: "Shows an email draft to people the user works with, as a card with a Send button. Sends nothing: only the user's click on Send does. Find recipient ids with find_people or get_project. The body is plain text; the app adds who sent it.",
  status: "Drafting the email…",
  input: emailDraftInput,
  async run(input, { actor }) {
    if (!actor) return { ok: false, error: "Sign in first." };
    try {
      return { ok: true, value: await prepareEmailDraft(actor, input) };
    } catch (error) {
      if (error instanceof EmailError) return { ok: false, error: error.message };
      throw error;
    }
  },
  show(draft: EmailDraft, emit) {
    emit({ type: "email-draft", draft });
    return { content: "The draft is shown to the user with a Send button. Nothing has been sent yet. Do not repeat the email text; the user sends it with the button or asks you for changes." };
  },
});
