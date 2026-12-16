import type { FlawiuszChat } from "./use-flawiusz-chat";

const questions = [
  "What should I focus on this week?",
  "What is new since yesterday?",
  "Which of my projects are at risk?",
  "Who is away next week?",
];

/** First messages to click while the chat is empty. */
export function StarterQuestions({ chat }: { chat: FlawiuszChat }) {
  if (chat.messages.length > 0) return null;
  return <div className="flawiusz-choices flawiusz-starters" role="group" aria-label="Questions to start with">
    {questions.map((question) => <button type="button" key={question} onClick={(event) => {
      // The button goes away with the click; the keyboard goes on to the message box.
      const box = event.currentTarget.closest("section, aside, dialog")?.querySelector("textarea");
      void chat.send(question);
      box?.focus();
    }}>{question}</button>)}
  </div>;
}
