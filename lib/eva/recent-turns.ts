import type { EvaChatMessage } from "@/lib/validations/eva-conversation";

const TURNS = 8;
const TURN_LENGTH = 600;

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
