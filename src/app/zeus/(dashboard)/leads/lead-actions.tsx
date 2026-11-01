"use client";

import { useState, useTransition } from "react";
import { deleteLead, markWhatsappSent, sendLeadEmail, setLeadStatus } from "@/app/zeus/actions/leads";
import { CheckIcon, MailIcon, SendIcon } from "@/components/admin/icons";
import { btnPrimary, btnSecondary, btnSmall, cx } from "@/components/admin/ui";
import { whatsappLink } from "@/lib/admin/leads";
import { asEditorHtml, htmlToWhatsapp } from "@/lib/rich-text";

type Props = {
  messageId: string;
  email: string | null;
  phone: string | null;
  body: string;
  emailSent: boolean;
  whatsappSent: boolean;
  compact?: boolean;
};

/** The buttons for the message that's due: send the email from here, open WhatsApp, then tick it off. */
export function SendStepButtons({ messageId, email, phone, body, emailSent, whatsappSent, compact }: Props) {
  const [pending, start] = useTransition();
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string>();
  const size = compact ? btnSmall : undefined;

  function run(task: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setError(undefined);
    start(async () => {
      const result = await task();
      if (!result.ok) {
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {email && (emailSent ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-success"><CheckIcon size={15} />Email sent</span>
        ) : (
          <button type="button" disabled={pending} onClick={() => run(() => sendLeadEmail(messageId))} className={cx(size ?? btnPrimary)}>
            <MailIcon size={15} />{pending ? "Sending…" : "Send email"}
          </button>
        ))}
        {phone && (whatsappSent ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-success"><CheckIcon size={15} />WhatsApp sent</span>
        ) : (
          <>
            <a href={whatsappLink(phone, htmlToWhatsapp(asEditorHtml(body)))} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)} className={cx(size ?? btnSecondary)}>
              <SendIcon size={15} />Open WhatsApp
            </a>
            <button type="button" disabled={pending} onClick={() => run(() => markWhatsappSent(messageId))} className={cx(size ?? btnSecondary, opened && !compact && "border-midnight")}>
              <CheckIcon size={15} />Mark WhatsApp sent
            </button>
          </>
        ))}
      </div>
      {error && <span role="alert" className="text-[13px] text-danger">{error}</span>}
    </div>
  );
}

const statusButtons = [
  { status: "REPLIED", label: "They replied" },
  { status: "WON", label: "Won the job" },
  { status: "NOT_INTERESTED", label: "Not interested" },
] as const;

export function LeadStatusButtons({ leadId, status }: { leadId: string; status: string }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      {status === "ACTIVE" || status === "FINISHED" ? (
        statusButtons.map((item) => (
          <button key={item.status} type="button" disabled={pending} onClick={() => start(() => setLeadStatus(leadId, item.status))} className={btnSmall}>{item.label}</button>
        ))
      ) : (
        <button type="button" disabled={pending} onClick={() => start(() => setLeadStatus(leadId, "ACTIVE"))} className={btnSmall}>Resume the sequence</button>
      )}
    </div>
  );
}

export function DeleteLeadButton({ leadId, company }: { leadId: string; company: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (window.confirm(`Delete ${company} and its messages? This can’t be undone.`)) {
          start(() => deleteLead(leadId));
        }
      }}
      className={cx(btnSmall, "text-danger")}
    >
      {pending ? "Deleting…" : "Delete lead"}
    </button>
  );
}
