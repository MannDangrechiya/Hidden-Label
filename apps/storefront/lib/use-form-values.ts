"use client";

import { useState } from "react";

/**
 * Controlled form values for client components that submit through server actions.
 *
 * React 19 resets uncontrolled inputs after a form action completes, so any server-side
 * validation error (or a success that re-renders) used to wipe every field the user had
 * typed. Keeping the values in component state makes them survive the action round-trip.
 *
 * Usage:
 *   const values = useFormValues({ email: "", ... });
 *   <Input value={values.email} onChange={(e) => values.set("email")(e.target.value)} />
 */
export function useFormValues(initial: Record<string, string>) {
  const [values, setValues] = useState<Record<string, string>>(initial);
  return {
    values,
    set: (name: string) => (value: string) =>
      setValues((current) => ({ ...current, [name]: value })),
  };
}
