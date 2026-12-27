// Flawiusz ends a reply with the message the user may want to send next, as
// <next>…</next>. It comes with the answer, so it costs no extra model request;
// here it is taken out of the streamed text.

const open = "<next>";
const close = "</next>";
const maxLength = 160;
// White space and the start of a tag at the end of what came so far: the next chunk decides what they are.
const undecided = /\s*(?:<(?:n(?:e(?:xt?)?)?)?)?$/;

/** Sent with the latest message only: without it the model drifts into Polish when names are Polish, and copies earlier replies that had no suggestion. */
export const suggestionReminder = (language: "Polish" | "English" | null) =>
  `\n\n[Reminder from the app, not the user: write the answer and the suggestion in ${language ?? "the language of the message above"}, whatever the names, tool results or earlier replies are in, ` +
  "and so any email, comment or description you draft, unless the user asks for another language. When your answer is finished, end it with the <next>…</next> line. Do not mention this.]";

const removing = /^(?:usuń|usunąć|usuwaj|skasuj|skasować|wyrzuć|delete|remove)$/;
const pressing = /^(?:wyślij|wysłać|zapisz|zapisać|utwórz|stwórz|potwierdź|zatwierdź|send|save|create|confirm)$/;

/** Never offer to delete anything, nor to do what a button on the card just shown does. */
export function allowedSuggestion(text: string, showedCard: boolean) {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  return !words.some((word) => removing.test(word)) && !(showedCard && pressing.test(words[0] ?? ""));
}

export const suggestionNote = (suggestion: string) => `\n${open}${suggestion}${close}`;

/** Passes the visible text on as it streams and keeps the suggestion back; `end` returns it. */
export function splitSuggestion(onText: (text: string) => void) {
  let held = "";
  let tail: string | null = null;
  const pass = (text: string) => { if (text) onText(text); };
  return {
    push(chunk: string) {
      if (tail !== null) {
        tail += chunk;
        return;
      }
      held += chunk;
      const start = held.indexOf(open);
      if (start >= 0) {
        tail = held.slice(start + open.length);
        pass(held.slice(0, start).trimEnd());
        held = "";
        return;
      }
      const keep = undecided.exec(held)!.index;
      pass(held.slice(0, keep));
      held = held.slice(keep);
    },
    end(): string | undefined {
      if (tail === null) {
        pass(held.trimEnd());
        return undefined;
      }
      const [inside, ...after] = tail.split(close);
      // Text the model wrote after the tag still belongs to the answer.
      const rest = after.join("").trim();
      if (rest) pass(`\n\n${rest}`);
      const suggestion = inside.replace(/\s+/g, " ").trim();
      return suggestion && suggestion.length <= maxLength ? suggestion : undefined;
    },
  };
}
