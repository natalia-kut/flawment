// Slips of the model that instructions alone do not prevent.

/** "Launch announcement (task_id 404)": ids are for the model, never for the reader. */
export function withoutIds(text: string) {
  return text.replace(/\s*[([](?:task|project|stage|user|absence|comment|template)_id\s*[:=]?\s*\d+[)\]]/gi, "");
}

const eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** Whether the model slipped Chinese, Japanese or Korean characters into text nobody wrote that way. */
export function hasStrayCharacters(written: string, sources: readonly string[]) {
  return eastAsian.test(written) && !sources.some((source) => eastAsian.test(source));
}
