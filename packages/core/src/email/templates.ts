import { publicBaseUrl } from "../db";

const shell = (title: string, body: string) => `<!doctype html>
<html><body style="font-family:ui-sans-serif,system-ui,sans-serif;background:#fbf8f3;padding:32px">
  <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e7e1d6;border-radius:16px;padding:28px">
    <h1 style="font-size:20px;margin:0 0 12px">${title}</h1>
    ${body}
    <p style="color:#8b8577;font-size:12px;margin-top:28px">ChipIn — split it, don't sweat it.</p>
  </div>
</body></html>`;

export function verifyEmailTemplate(token: string): { subject: string; body: string; html: string } {
  const url = `${publicBaseUrl()}/verify-email?token=${encodeURIComponent(token)}`;
  return {
    subject: "Confirm your ChipIn email",
    body: `Confirm your email: ${url}`,
    html: shell("Confirm your email", `<p>Tap the button to finish setting up your account.</p><p><a href="${url}" style="display:inline-block;background:#1f7a5a;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none">Confirm email</a></p>`),
  };
}

export function resetPasswordTemplate(token: string): { subject: string; body: string; html: string } {
  const url = `${publicBaseUrl()}/reset-password?token=${encodeURIComponent(token)}`;
  return {
    subject: "Reset your ChipIn password",
    body: `Reset your password: ${url}`,
    html: shell("Reset your password", `<p>This link expires in one hour. If you didn't ask for it, ignore this email.</p><p><a href="${url}" style="display:inline-block;background:#1f7a5a;color:#fff;padding:10px 18px;border-radius:12px;text-decoration:none">Choose a new password</a></p>`),
  };
}

export function groupInviteTemplate(input: {
  inviterName: string;
  groupName: string;
  url: string;
}): { subject: string; body: string; html: string } {
  return {
    subject: `${input.inviterName} invited you to ${input.groupName} on ChipIn`,
    body: `${input.inviterName} invited you to "${input.groupName}". Join: ${input.url}`,
    html: shell(
      `Join ${input.groupName}`,
      `<p><strong>${input.inviterName}</strong> added you to <strong>${input.groupName}</strong> so you can split expenses together.</p><p><a href="${input.url}" style="display:inline-block;background:#1f7a5a;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none">Open ChipIn</a></p>`,
    ),
  };
}

export function notificationTemplate(input: { title: string; body: string; url?: string }): {
  subject: string;
  body: string;
  html: string;
} {
  return {
    subject: input.title,
    body: input.body,
    html: shell(input.title, `<p>${input.body}</p>${input.url ? `<p><a href="${input.url}">Open ChipIn</a></p>` : ""}`),
  };
}
