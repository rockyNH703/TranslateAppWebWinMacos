import { Link, useLocation } from "wouter";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { AUTH_LINK, AuthLayout, FormAlert } from "@/features/auth/AuthLayout";
import { authErrorMessage, validateEmail, validateName, validateNewPassword } from "@/features/auth/authMessages";
import { Field, PasswordField } from "@/features/auth/fields";
import { SocialSignIn } from "@/features/auth/SocialSignIn";
import { useAuthForm } from "@/features/auth/useAuthForm";
import { useSessionStore } from "@/features/auth/sessionStore";
import { PASSWORD_MIN } from "@/services/auth/types";

export default function SignUpPage() {
  const { auth } = useServices();
  const [, navigate] = useLocation();
  const { formRef, errors, formError, pending, submit } = useAuthForm<"name" | "email" | "password">();

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    void submit(event, {
      errors: { name: validateName(name), email: validateEmail(email), password: validateNewPassword(password) },
      send: async () => {
        await auth.signUp({ name, email, password });
        useSessionStore.getState().awaitConfirmation(email);
        navigate("/check-email");
      },
      describe: (error) => authErrorMessage(error),
    });
  };

  return (
    <AuthLayout
      title="Create your account"
      description="An account keeps Verba fair for everyone. Your translations are never stored."
      footer={
        <p>
          Already have an account?{" "}
          <Link href="/sign-in" className={AUTH_LINK}>
            Sign in
          </Link>
        </p>
      }
    >
      <SocialSignIn />
      <form ref={formRef} noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <Field label="Name" name="name" autoComplete="name" maxLength={200} error={errors.name} />
        <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" spellCheck={false} error={errors.email} />
        <PasswordField label="Password" name="password" autoComplete="new-password" hint={`At least ${PASSWORD_MIN} characters.`} error={errors.password} />
        {formError && <FormAlert>{formError}</FormAlert>}
        <Button type="submit" variant="brand" size="lg" disabled={pending}>
          {pending ? "Creating account…" : "Create account"}
        </Button>
      </form>
    </AuthLayout>
  );
}
