import { createTransport } from "nodemailer";

export type Mail = { id: string; to: string; subject: string; text: string };
export type Mailer = (mail: Mail) => Promise<void>;
export const emailPattern = "^[^\\s@<>(),;:\"\\\\]+@[^\\s@<>(),;:\"\\\\]+\\.[^\\s@<>(),;:\"\\\\]+$";

// SMTP works with every common provider, so changing provider only changes these two settings.
export function mailerFromEnvironment(): Mailer | null {
  const { SMTP_URL, MAIL_FROM } = process.env;
  if (!SMTP_URL && !MAIL_FROM) return null;
  if (!SMTP_URL || !MAIL_FROM) throw new Error("Set both SMTP_URL and MAIL_FROM, or neither.");
  const url = new URL(SMTP_URL);
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (!["smtp:", "smtps:"].includes(url.protocol)) throw new Error("SMTP_URL must start with smtp:// or smtps://.");
  const transport = createTransport({ host: url.hostname, port: Number(url.port) || (url.protocol === "smtps:" ? 465 : 587),
    secure: url.protocol === "smtps:", requireTLS: !local, ...(url.username ? { auth: { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } } : {}),
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 });
  // The same message id on a retry lets mail systems recognise a repeat.
  return async ({ id, ...mail }) => { await transport.sendMail({ ...mail, from: MAIL_FROM, messageId: `<${id}@${MAIL_FROM.split("@").at(-1)!.replace(/>.*$/, "")}>` }); };
}
