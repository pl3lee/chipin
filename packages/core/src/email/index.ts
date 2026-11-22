import { getDb } from "../db";
import { emailOutbox } from "@chipin/db";

export interface Mail {
  to: string;
  subject: string;
  body: string;
  html?: string;
}

/**
 * Delivers mail. In development (or with no provider configured) the message is written to
 * email_outbox so the UI can show a mailbox; a provider hook can be added later.
 */
export async function sendMail(mail: Mail): Promise<void> {
  const db = getDb();
  await db.insert(emailOutbox).values({ to: mail.to, subject: mail.subject, body: mail.body });
  if (process.env.NODE_ENV !== "test") {
    console.info(`[mail] to=${mail.to} subject=${JSON.stringify(mail.subject)}`);
  }
  const smtpUrl = process.env.SMTP_URL;
  if (!smtpUrl) return;
  // SMTP delivery is intentionally out of scope for the container image; wire a provider here.
}
