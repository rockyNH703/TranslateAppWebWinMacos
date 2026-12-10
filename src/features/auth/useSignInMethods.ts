import { useQuery } from "@tanstack/react-query";
import { useServices } from "@/app/services";

const ACCOUNTS_KEY = ["auth", "accounts"] as const;

/** The account's sign-in methods (GET /list-accounts): provider ids, and `hasPassword`, both undefined until known. */
export function useSignInMethods(): { ids: string[] | undefined; hasPassword: boolean | undefined } {
  const { auth } = useServices();
  const accounts = useQuery({ queryKey: ACCOUNTS_KEY, queryFn: () => auth.listAccounts(), retry: false });
  const ids = accounts.data?.map((account) => account.providerId);
  return { ids, hasPassword: ids?.includes("credential") };
}
