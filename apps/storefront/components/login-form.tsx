"use client";

import { Button, Input } from "@thl/ui";
import { useState, useTransition } from "react";
import { loginAction } from "@/app/actions/auth";
import { useFormValues } from "@/lib/use-form-values";

export function LoginForm() {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  // Controlled values: keeps what the customer typed across the action's post-reset.
  const form = useFormValues({ email: "", password: "" });

  function submit(formData: FormData) {
    setMessage(null);
    setFields({});
    startTransition(async () => {
      const result = await loginAction(formData);
      if (!result.ok) {
        setMessage(result.message ?? "Could not sign in.");
        setFields(result.fields ?? {});
      }
    });
  }

  return (
    <form action={submit} className="flex flex-col gap-sp-3" noValidate>
      <Input label="Email" name="email" type="email" autoComplete="email" required error={fields.email} value={form.values.email} onChange={(e) => form.set("email")(e.target.value)} />
      <Input
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        error={fields.password}
        value={form.values.password}
        onChange={(e) => form.set("password")(e.target.value)}
      />

      {message ? (
        <p role="alert" className="font-sans text-body-sm text-error">
          {message}
        </p>
      ) : null}

      <Button type="submit" loading={pending} className="w-full">
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
