// What Flawiusz shows while the model is working. Shared by the server (agent.ts)
// and the chat, which shows the first one before the server answers.
export const busyPhrases = [
  "Gnawing on it…",
  "Chewing it over…",
  "Building a dam of ideas…",
  "Paddling through the details…",
  "Stacking the logs…",
  "Whittling an answer…",
];

export function randomBusyPhrase() {
  return busyPhrases[Math.floor(Math.random() * busyPhrases.length)];
}

export const unavailableMessage = "Flawiusz is unavailable right now. Please try again later.";

export const slowMessage = "Flawiusz is taking too long to answer. Please try again in a moment.";

export const notSetUpMessage = "Flawiusz is not set up on this server yet. Ask an administrator to add a model API key.";

export const stuckMessage = "Flawiusz got stuck and stopped. Please try rephrasing your request.";

export const emptyReplyMessage = "Flawiusz did not come up with an answer. Please try again or rephrase your request.";
