import type { EvaChatMessage } from "@/lib/validations/eva-conversation";

const TURNS = 8;
const TURN_LENGTH = 600;

const ASKS_AGAIN =
  /^(?:(?:hey |ok )?eva )?(?:please )?(?:(?:try|do) (?:(?:it|that|this) )?(?:once )?(?:again|once more)|again|retry|(?:phir|fir|dobara|dubara)(?: se)?(?: (?:try )?kar(?:o|iye|na)?)?|(?:फिर से|दोबारा)(?: (?:करो|कोशिश करो))?)(?: please)?$/iu;

const asksAgain = (text: string) =>
  ASKS_AGAIN.test(text.replace(/[.,!?।]+/g, " ").replace(/\s+/g, " ").trim());

/**
 * The request that "try again" is about. Names and values are checked against the words that
 * were spoken, and "try again" holds none of them.
 */
export function requestToRepeat(
  text: string,
  turns: Array<{ role: "user" | "assistant"; text: string }>
): string | null {
  if (!asksAgain(text)) return null;
  const last = turns.filter((turn) => turn.role === "user" && !asksAgain(turn.text)).at(-1)?.text;
  // A longer turn was cut off, so it is not the whole request.
  return last && last.length < TURN_LENGTH ? last : null;
}

/** What Eva remembers of the conversation: the last turns, with the forms that were filled. */
export function recentTurns(
  messages: EvaChatMessage[]
): Array<{ role: "user" | "assistant"; text: string }> {
  return messages
    .slice(-TURNS)
    .map((message) => {
      const done = [
        ...(message.appliedActions ?? []),
        ...(message.forms ?? []).map((form) =>
          form.filled ? `${form.label} (${form.filled})` : form.label
        ),
      ];
      return {
        role: message.role,
        text: [message.content, done.length > 0 ? `Done in the forms: ${done.join("; ")}` : ""]
          .filter(Boolean)
          .join("\n")
          .slice(0, TURN_LENGTH),
      };
    })
    .filter((turn) => turn.text);
}
