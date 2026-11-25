"use client";

import { Button, Input } from "@thl/ui";
import { useState, useTransition } from "react";
import type { ActionResult } from "@/app/actions/auth";
import type { StoreAddress } from "@/lib/medusa";
import { usePincodeLookup } from "@/components/use-pincode-lookup";
import { useFormValues } from "@/lib/use-form-values";

export interface AddressFormProps {
  action: (formData: FormData) => Promise<ActionResult>;
  defaultValues?: Partial<StoreAddress>;
  addressId?: string;
  onSaved?: () => void;
  submitLabel?: string;
}

export function AddressForm({ action, defaultValues, addressId, onSaved, submitLabel = "Save address" }: AddressFormProps) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  // Controlled values — React 19 resets uncontrolled inputs after a form action, which used to
  // wipe the address on any validation error.
  const form = useFormValues({
    first_name: defaultValues?.first_name ?? "",
    last_name: defaultValues?.last_name ?? "",
    phone: defaultValues?.phone ?? "",
    address_1: defaultValues?.address_1 ?? "",
    address_2: defaultValues?.address_2 ?? "",
    landmark:
      typeof defaultValues?.metadata?.landmark === "string" ? defaultValues.metadata.landmark : "",
  });
  const pincode = usePincodeLookup({
    postal_code: defaultValues?.postal_code,
    city: defaultValues?.city,
    province: defaultValues?.province,
  });

  const addressType = defaultValues?.metadata?.address_type === "work" ? "work" : "home";

  function submit(formData: FormData) {
    setMessage(null);
    setFields({});
    if (addressId) formData.set("address_id", addressId);

    // ADR-01/ADR-02: a PIN that is not in the postal directory never reaches the server.
    if (pincode.pin.length !== 6) {
      setFields({ postal_code: "Enter a 6-digit PIN code." });
      return;
    }
    if (pincode.error === "Invalid PIN code") {
      setFields({ postal_code: "Invalid PIN code" });
      setMessage("We don't deliver to this pincode yet. Please try another address.");
      return;
    }

    startTransition(async () => {
      const result = await action(formData);
      setMessage(result.message ?? null);
      setFields(result.fields ?? {});
      if (result.ok) onSaved?.();
    });
  }

  return (
    <form action={submit} className="flex flex-col gap-sp-3" noValidate>
      <div className="grid grid-cols-2 gap-sp-3">
        <Input label="First name" name="first_name" required error={fields.first_name} value={form.values.first_name} onChange={(e) => form.set("first_name")(e.target.value)} />
        <Input label="Last name" name="last_name" required error={fields.last_name} value={form.values.last_name} onChange={(e) => form.set("last_name")(e.target.value)} />
      </div>
      <Input
        label="Phone"
        name="phone"
        type="tel"
        placeholder="9876543210 or +919876543210"
        required
        error={fields.phone}
        value={form.values.phone}
        onChange={(e) => form.set("phone")(e.target.value)}
      />

      {/* ADR-03: Indian addresses are split into building-level and street-level lines so a
          courier never receives only an area name. */}
      <Input
        label="Flat / House / Office No."
        name="address_1"
        placeholder="Flat 402, Block B"
        required
        error={fields.address_1}
        value={form.values.address_1}
        onChange={(e) => form.set("address_1")(e.target.value)}
      />
      <Input
        label="Building / Street / Locality"
        name="address_2"
        placeholder="The Orchid Residency, Sindhu Bhavan Road"
        required
        error={fields.address_2}
        value={form.values.address_2}
        onChange={(e) => form.set("address_2")(e.target.value)}
      />
      <Input
        label="Landmark (optional)"
        name="landmark"
        placeholder="Opposite Taj Skyline"
        error={fields.landmark}
        value={form.values.landmark}
        onChange={(e) => form.set("landmark")(e.target.value)}
      />

      <fieldset className="flex flex-col gap-2 border-0 p-0">
        <legend className="font-mono text-label-caps uppercase text-on-surface-variant">
          Address type
        </legend>
        <div className="flex gap-sp-3">
          {[
            { value: "home", label: "Home" },
            { value: "work", label: "Work" },
          ].map((option) => (
            <label key={option.value} className="flex items-center gap-2 font-sans text-body-sm text-ink">
              <input
                type="radio"
                name="address_type"
                value={option.value}
                defaultChecked={addressType === option.value}
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-sp-3">
        <Input
          label="City"
          name="city"
          value={pincode.city}
          onChange={(event) => pincode.setCity(event.target.value)}
          hint="Auto-filled from your PIN code."
          required
          error={fields.city}
        />
        <Input
          label="State"
          name="province"
          value={pincode.province}
          onChange={(event) => pincode.setProvince(event.target.value)}
          required
          error={fields.province}
        />
      </div>
      <Input
        label="PIN code"
        name="postal_code"
        inputMode="numeric"
        maxLength={6}
        value={pincode.pin}
        onChange={(event) => {
          // A new PIN supersedes the previous rejection: the hook raises its own error if the
          // new one is unknown, so the old form-level message must not linger.
          pincode.changePin(event.target.value);
          setMessage(null);
          setFields((current) => (current.postal_code ? { ...current, postal_code: "" } : current));
        }}
        hint={pincode.looking ? "Looking up…" : undefined}
        required
        error={pincode.error ?? fields.postal_code}
      />

      {message ? (
        <p role="alert" className="font-sans text-body-sm text-error">
          {message}
        </p>
      ) : null}

      <Button type="submit" loading={pending} className="w-full">
        {submitLabel}
      </Button>
    </form>
  );
}
