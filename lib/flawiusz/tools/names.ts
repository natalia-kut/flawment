// The model reads a list of people as third parties, even with a flag on the user's own entry,
// and then writes "Natalia is away" or "I am away" to Natalia. A plain label keeps it on "you".
// The hint sits next to the data, where this model actually heeds it.
export const youLabel = "the user you are talking to (address them as you: in Polish \"jesteś\", \"masz\", never \"jestem\", \"mam\")";

export const personName = (user: { id: number; first_name: string; last_name: string }, actorId: number) =>
  user.id === actorId ? youLabel : `${user.first_name} ${user.last_name}`;
