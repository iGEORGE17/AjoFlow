import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

// Sends email through Resend (https://resend.com). Switched off unless
// RESEND_API_KEY, EMAIL_FROM and APP_URL are all set; APP_URL is the web
// app's address, used to build links in emails.

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

@Injectable()
export class MailerService {
  private readonly logger = new Logger("Mailer");

  constructor(private readonly config: ConfigService) {}

  private setting(key: string): string | null {
    return this.config.get<string>(key)?.trim() || null;
  }

  get enabled(): boolean {
    return Boolean(this.setting("RESEND_API_KEY") && this.setting("EMAIL_FROM") && this.appUrl);
  }

  /** The web app's address, without a trailing slash. */
  get appUrl(): string | null {
    const value = this.setting("APP_URL");
    if (!value) return null;
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
    } catch {
      return null;
    }
  }

  async sendPasswordReset(to: string, name: string, link: string): Promise<boolean> {
    const firstName = name.split(" ")[0] || name;
    return this.send({
      to,
      subject: "Reset your AjoFlow password",
      text: [
        `Hi ${firstName},`,
        "",
        "Someone asked to reset the password for your AjoFlow account. If it was you, open this link to choose a new password:",
        link,
        "",
        "The link works once and expires in 1 hour. If you didn’t ask for this, you can ignore this email; your password won’t change.",
        "",
        "AjoFlow",
      ].join("\n"),
      html: `<p>Hi ${escapeHtml(firstName)},</p>
<p>Someone asked to reset the password for your AjoFlow account. If it was you, choose a new password here:</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#102b25;color:#ffffff;text-decoration:none;font-weight:600">Reset my password</a></p>
<p style="color:#5c6b63">The link works once and expires in 1 hour. If you didn’t ask for this, you can ignore this email; your password won’t change.</p>
<p>AjoFlow</p>`,
    });
  }

  private async send(message: { to: string; subject: string; text: string; html: string }): Promise<boolean> {
    const key = this.setting("RESEND_API_KEY");
    const from = this.setting("EMAIL_FROM");
    if (!key || !from) return false;
    const base = (this.setting("RESEND_API_URL") ?? "https://api.resend.com").replace(/\/$/, "");
    try {
      const response = await fetch(`${base}/emails`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ from, to: [message.to], subject: message.subject, text: message.text, html: message.html }),
      });
      if (!response.ok) {
        this.logger.error(`Resend refused an email (HTTP ${response.status}).`);
        return false;
      }
      return true;
    } catch (error) {
      this.logger.error(`Couldn’t reach Resend: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }
}
