import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useConversationStore } from "@/features/conversation/conversationStore";
import { useTranslatorStore } from "@/features/translate/translatorStore";
import { resetSpeechCache } from "@/hooks/useSpeak";
import type { Gateway } from "@/services/gateway/gateway";
import { stopSpeaking } from "@/services/speech/textToSpeech";

/**
 * Forgets everything the signed-in user typed, said or got back: the translator text, the conversation, cached
 * translations and voice clips, the account token, and any open toast. Screens holding their own state (live speech)
 * unmount when the guard leaves them, which stops their microphone and sockets.
 */
export function clearContent(queryClient: QueryClient, gateway: Gateway | null): void {
  useTranslatorStore.getState().clearInput();
  useConversationStore.getState().clear();
  stopSpeaking();
  resetSpeechCache();
  void queryClient.cancelQueries();
  queryClient.clear();
  gateway?.invalidate();
  toast.dismiss();
}
