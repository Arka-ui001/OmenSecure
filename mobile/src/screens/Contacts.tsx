import React, { useEffect, useState } from "react";
import type { Contact } from "../types";
import {
  Screen,
  Heading,
  Copy,
  Button,
  Card,
  Field,
  Consent,
  Notice,
  useAction,
} from "../components/UI";
import { api, post } from "../services/api";
import { useAuth } from "../state/Auth";
export function ContactsScreen() {
  const { user } = useAuth(),
    a = useAction();
  const [contacts, setContacts] = useState<Contact[]>([]),
    [editing, setEditing] = useState<string | null>(null),
    [name, setName] = useState(""),
    [phone, setPhone] = useState(""),
    [relation, setRelation] = useState(""),
    [codes, setCodes] = useState<Record<string, string>>({});
  async function load() {
    setContacts(await api<Contact[]>("/api/contacts"));
  }
  useEffect(() => {
    if (user) load().catch((e: Error) => a.setMessage(e.message));
  }, [user?.id]);
  if (!user)
    return (
      <Screen>
        <Heading>Trusted Contacts</Heading>
        <Copy>Sign in through Profile to manage private contacts.</Copy>
      </Screen>
    );
  return (
    <Screen>
      <Heading>Trusted Emergency Contacts</Heading>
      <Notice text={a.message} />
      <Copy muted>
        Only verified numbers receive automatic notifications. Enable
        notifications for the verified contacts you trust. Disable or delete a
        contact to exclude it from future alerts; already-sent alerts cannot be
        recalled.
      </Copy>
      <Card>
        <Field label="Contact name" value={name} onChangeText={setName} />
        <Field
          label="Phone in international format (+91…)"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />
        <Field
          label="Relationship (optional)"
          value={relation}
          onChangeText={setRelation}
        />
        <Button
          title={
            editing
              ? "Save contact changes"
              : "Add trusted contact & send verification code"
          }
          disabled={!name.trim() || !phone.trim()}
          onPress={() =>
            a.run(async () => {
              const body = { name, phone, relationship_label: relation };
              const result = editing
                ? await api(`/api/contacts/${editing}`, {
                    method: "PATCH",
                    body: JSON.stringify(body),
                  })
                : await post<{
                    verification_dispatch: {
                      status: string;
                      error_detail?: string;
                    };
                  }>("/api/contacts", body);
              setName("");
              setPhone("");
              setRelation("");
              setEditing(null);
              await load();
              if (
                result &&
                typeof result === "object" &&
                "verification_dispatch" in result
              ) {
                const dispatch = (
                  result as {
                    verification_dispatch: {
                      status: string;
                      error_detail?: string;
                    };
                  }
                ).verification_dispatch;
                a.setMessage(
                  `Verification dispatch: ${dispatch.status}${dispatch.error_detail ? ` — ${dispatch.error_detail}` : ""}`,
                );
              } else
                a.setMessage(
                  "Contact updated. Changed phone numbers must be verified again.",
                );
            })
          }
        />
        {editing && (
          <Button
            secondary
            title="Cancel editing"
            onPress={() => {
              setEditing(null);
              setName("");
              setPhone("");
              setRelation("");
            }}
          />
        )}
      </Card>
      {contacts.map((c) => (
        <Card key={c.id}>
          <Heading>{c.name}</Heading>
          <Copy>
            {c.phone} ·{" "}
            {c.verified
              ? c.notification_enabled
                ? "Verified trusted recipient"
                : "Verified — notifications disabled"
              : "Unverified — will NOT receive emergency alerts"}
          </Copy>
          <Consent
            label={`Emergency notifications for ${c.name}`}
            value={c.notification_enabled}
            onChange={(value) => {
              a.run(async () => {
                await api(`/api/contacts/${c.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ notification_enabled: value }),
                });
                await load();
              });
            }}
          />
          {!c.verified && (
            <>
              <Field
                label={`Verification code for ${c.name}`}
                value={codes[c.id] || ""}
                onChangeText={(value) => setCodes({ ...codes, [c.id]: value })}
              />
              <Button
                title="Verify phone number"
                onPress={() =>
                  a.run(async () => {
                    await post(`/api/contacts/${c.id}/verify`, {
                      code: codes[c.id],
                    });
                    await load();
                  })
                }
              />
              <Button
                secondary
                title="Resend verification SMS"
                onPress={() =>
                  a.run(async () => {
                    const result = await post<{
                      verification_dispatch: {
                        status: string;
                        error_detail?: string;
                      };
                    }>(`/api/contacts/${c.id}/request-verification`);
                    a.setMessage(
                      `${result.verification_dispatch.status}: ${result.verification_dispatch.error_detail || "Verification requested"}`,
                    );
                  })
                }
              />
            </>
          )}
          <Button
            secondary
            title={`Edit ${c.name}`}
            onPress={() => {
              setEditing(c.id);
              setName(c.name);
              setPhone(c.phone);
              setRelation(c.relationship_label || "");
            }}
          />
          <Button
            danger
            title={`Remove ${c.name}`}
            onPress={() =>
              a.run(async () => {
                await api(`/api/contacts/${c.id}`, { method: "DELETE" });
                await load();
              })
            }
          />
        </Card>
      ))}
    </Screen>
  );
}
