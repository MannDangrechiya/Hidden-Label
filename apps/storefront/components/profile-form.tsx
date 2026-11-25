"use client";

import { Button, Input } from "@thl/ui";
import { useState, useTransition } from "react";
import type { ActionResult } from "@/app/actions/auth";
import { useFormValues } from "@/lib/use-form-values";

export interface ProfileFormProps {
  action: (formData: FormData) => Promise<ActionResult>;
  defaultValues: { first_name: string; last_name: string; phone: string };
}

export function ProfileForm({ action, defaultValues }: ProfileFormProps) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [ok, setOk] = useState(false);
  const { values, set } = useFormValues({
    first_name: defaultValues.first_name,
    last_name: defaultValues.last_name,
    phone: defaultValues.phone,
  });

  function submit(formData: FormData) {
    setMessage(null);
    setFields({});
    startTransition(async () => {
      const result = await action(formData);
      setMessage(result.message ?? null);
      setFields(result.fields ?? {});
      setOk(result.ok);
    });
  }

  return (
    <form action={submit} className="flex flex-col gap-3">
      <Input
        label="First name"
        name="first_name"
        error={fields.first_name}
        value={values.first_name}
        onChange={(e) => set("first_name")(e.target.value)}
      />
      <Input
        label="Last name"
        name="last_name"
        error={fields.last_name}
        value={values.last_name}
        onChange={(e) => set("last_name")(e.target.value)}
      />
      <Input
        label="Phone"
        name="phone"
        type="tel"
        placeholder="9876543210 or +919876543210"
        error={fields.phone}
        value={values.phone}
        onChange={(e) => set("phone")(e.target.value)}
      />
      {message ? (
        <p role={ok ? "status" : "alert"} className={`font-sans text-body-sm ${ok ? "text-on-surface-variant" : "text-error"}`}>
          {message}
        </p>
      ) : null}
      <Button type="submit" variant="secondary" loading={pending} className="w-full">
        Save profile
      </Button>
    </form>
  );
}
