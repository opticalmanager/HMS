"use client";

import * as React from "react";
import {
  evaStoreActions,
  useEvaConversation,
  useEvaConversationReady,
} from "@/lib/eva/eva-store";
import type { UnsavedBill } from "@/lib/validations/eva-conversation";

/**
 * Joins the bill form of the Billing page with Eva's conversation about the same visit, so that
 * items entered here are also there on Eva's page, and the other way round.
 */
export function useBillConversation(
  appointmentId: string | undefined,
  draftId: string | undefined
): { unsaved?: UnsavedBill | null; onEdited?: (bill: UnsavedBill | null) => void } {
  const conversation = useEvaConversation();
  const isReady = useEvaConversationReady();
  const [link, setLink] = React.useState<{ form: string; conversationId: string } | null>(null);

  const form = `${appointmentId ?? ""}|${draftId ?? ""}`;
  // The link stays when the person starts a new conversation while this bill is on the screen.
  if (
    appointmentId &&
    isReady &&
    link?.form !== form &&
    conversation.visit?.appointmentId === appointmentId &&
    (!conversation.bill || conversation.bill.draft?.id === draftId)
  ) {
    setLink({ form, conversationId: conversation.id });
  }
  const conversationId = link?.form === form ? link.conversationId : null;
  const onEdited = React.useCallback(
    (bill: UnsavedBill | null) => {
      if (conversationId) evaStoreActions.updateConversation(conversationId, { bill });
    },
    [conversationId]
  );
  if (!conversationId) return {};
  return {
    onEdited,
    unsaved: conversation.id === conversationId ? conversation.bill : null,
  };
}
