import { toast } from "sonner";
import { copyText } from "@/platform/clipboard";

/** Copies a translation and tells the user what happened. */
export async function copyTranslation(text: string): Promise<void> {
  try {
    await copyText(text);
    toast.success("Translation copied");
  } catch {
    toast.error("Couldn't copy. Select the text and copy it manually.");
  }
}
