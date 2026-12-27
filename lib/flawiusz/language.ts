import type { ConversationMessage } from "./agent";

// Works out whether the user writes in Polish or English. Left to itself, the model
// drifts into Polish as soon as a person or a project has a Polish name.

const polish = new Set((
  "i w z na do od za po dla nie tak jest są się co jak kto kiedy gdzie ile czy który która które których mi mnie moje moich mój moja mam masz ma " +
  "to ten ta te tego tej tym oraz lub ale że żeby o u ze we przez przy proszę dzięki cześć zadanie zadania zadań zadaniu projekt projektu projekty projektów projekcie " +
  "termin etap etapu urlop dodaj usuń zmień pokaż napisz przenieś przesuń przypisz zaplanuj przygotuj utwórz stwórz wyślij jaki jaka jakie teraz dzisiaj jutro tydzień tygodniu"
).split(" "));
const english = new Set((
  "the a an of to in on for from with and or is are was be do does did can could should would will what which who when where how why " +
  "my me i you your it its this that these those there please thanks hello hi add delete remove change show write move assign plan prepare create " +
  "task tasks project projects deadline stage vacation about any all next last week today tomorrow not"
).split(" "));

export function messageLanguage(text: string): "Polish" | "English" | null {
  // Titles in quotes keep their own language, whatever the user writes in.
  const words = text.replace(/"[^"]*"|“[^”]*”|„[^”"]*[”"]/g, " ").match(/\p{L}+/gu) ?? [];
  let score = 0;
  for (const word of words) {
    const lower = word.toLowerCase();
    // Only words in lower case: a capital letter may start a name, such as Wiśniewska.
    if (polish.has(lower) || (word === lower && /[ąćęłńóśźż]/.test(word))) score++;
    if (english.has(lower)) score--;
  }
  return score > 0 ? "Polish" : score < 0 ? "English" : null;
}

/** The language of the latest message that shows one; a clicked project name does not. */
export function conversationLanguage(conversation: readonly ConversationMessage[]) {
  for (const { role, content } of conversation.toReversed()) {
    if (role !== "user" || content.startsWith("[Chose project_id")) continue;
    const language = messageLanguage(content);
    if (language) return language;
  }
  return null;
}
