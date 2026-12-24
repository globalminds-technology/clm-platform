import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

export interface WelcomeCredentialsPayload {
  email: string;
  name: string;
  role: string;
  tempPassword: string;
  portalUrl?: string;
  tenantName?: string;
}

export interface PasswordResetPayload {
  email: string;
  name: string;
  resetCode: string;
  expiresInMinutes?: number;
}

export interface CertificateExpiryAlertPayload {
  email: string;
  domain: string;
  daysRemaining: number;
  expiryDate: string;
  issuer: string;
  tenantName: string;
  portalUrl?: string;
  /** Marks the message as a test of the alert settings. */
  test?: boolean;
}

const escapeHtml = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);


/** Fail within seconds instead of hanging for minutes when the mail server cannot be reached. */
const MAIL_TIMEOUTS = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 };

/** Turns a mail-server error into a sentence an administrator can act on. */
export function explainMailError(err: any): string {
  const code = String(err?.code || '');
  const resp = Number(err?.responseCode) || 0;
  if (code === 'EAUTH' || resp === 535 || resp === 534) return 'The mail server rejected the SMTP user or password. Check SMTP_USER and SMTP_PASS (Gmail needs an app password).';
  if (['ETIMEDOUT', 'ESOCKET', 'ECONNECTION', 'ECONNREFUSED', 'ENOTFOUND', 'EDNS'].includes(code)) return 'Could not reach the mail server. Check SMTP_HOST and SMTP_PORT (587, or 465 for SSL).';
  if (code === 'EENVELOPE' || resp === 550 || resp === 553 || resp === 554) return 'The mail server refused the sender or recipient. SMTP_FROM must be an address your mail provider allows.';
  return 'The mail server returned an error. See the server log for details.';
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter | null = null;
  private readonly isConfigured: boolean;
  /** Plain-language reason the last send failed (null after a successful send). */
  lastError: string | null = null;

  constructor() {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT) || 587;
    const user = process.env.SMTP_USER;
    const rawPass = process.env.SMTP_PASS;
    const pass = rawPass?.replace(/\s+/g, '');

    if (host && user && pass && host !== 'smtp.example.com') {
      const transportConfig: any = host.includes('gmail')
        ? {
            service: 'gmail',
            auth: { user, pass },
            ...MAIL_TIMEOUTS,
          }
        : {
            host,
            port,
            secure: port === 465,
            auth: { user, pass },
            ...MAIL_TIMEOUTS,
          };
      this.transporter = nodemailer.createTransport(transportConfig);
      this.isConfigured = true;
      this.logger.log(`SMTP Mailer initialized with host: ${host}:${port} for ${user}`);
    } else {
      this.isConfigured = false;
      this.logger.warn('SMTP not configured or dummy settings detected. Falling back to secure console credential logging.');
    }
  }

  async sendWelcomeCredentials(payload: WelcomeCredentialsPayload): Promise<boolean> {
    const { email, name, role, tempPassword, portalUrl = 'http://localhost:3000', tenantName = 'Your Organization' } = payload;
    const fromAddress = process.env.SMTP_FROM || '"CLM Security Team" <no-reply@clm-platform.com>';

    const subject = `Welcome to ${tenantName} on CLM Platform - Your Access Credentials`;
    const textContent = `
Hello ${name},

You have been invited to join ${tenantName} on the Certificate Lifecycle Management (CLM) Platform as a ${role}.

Your Temporary Credentials:
------------------------------------------
Portal URL: ${portalUrl}
Username:   ${email}
Password:   ${tempPassword}
------------------------------------------

Please log in and update your password upon first access.

Security Notice: This is a system-generated credential. Never share this with anyone.
`;

    const htmlContent = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; rounded: 16px;">
  <div style="background: linear-gradient(135deg, #0F172A 0%, #1E1B4B 100%); padding: 20px; border-radius: 12px; color: white; text-align: center;">
    <h2 style="margin: 0; font-size: 20px;">Welcome to ${tenantName}</h2>
    <p style="margin: 4px 0 0 0; opacity: 0.9; font-size: 13px;">Certificate Lifecycle Management Platform</p>
  </div>
  <div style="padding: 24px 0;">
    <p>Hello <strong>${name}</strong>,</p>
    <p>You have been invited as <strong>${role}</strong>. Here are your temporary credentials to access the portal:</p>
    <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 16px; margin: 16px 0; font-family: monospace; font-size: 14px;">
      <p style="margin: 4px 0;"><strong>Portal:</strong> <a href="${portalUrl}">${portalUrl}</a></p>
      <p style="margin: 4px 0;"><strong>Username:</strong> ${email}</p>
      <p style="margin: 4px 0;"><strong>Temporary Password:</strong> <span style="color: #1E1B4B; font-weight: bold;">${tempPassword}</span></p>
    </div>
    <p style="font-size: 12px; color: #64748b;">Please log in and change your password immediately.</p>
  </div>
  <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 16px 0;" />
  <p style="font-size: 11px; color: #94a3b8; text-align: center;">CLM Platform &bull; Zero-Trust Enterprise Certificate Infrastructure</p>
</div>
`;

    if (this.isConfigured && this.transporter) {
      try {
        await this.transporter.sendMail({
          from: fromAddress,
          to: email,
          subject,
          text: textContent,
          html: htmlContent,
        });
        this.lastError = null;
        this.logger.log(`Credentials email dispatched successfully to ${email}`);
        return true;
      } catch (err: any) {
        this.lastError = explainMailError(err);
        this.logger.error(`Failed to dispatch SMTP email to ${email}: ${err.message}`);
      }
    }

    // Secrets are printed to the console only outside production, for local development.
    if (process.env.NODE_ENV === 'production') {
      this.logger.error(`Invitation email to ${email} was NOT sent: SMTP is not configured or failed.`);
      return false;
    }
    // Console formatted fallback box
    console.log('\n' + '='.repeat(64));
    console.log('📨 [DEV CONSOLE MAIL FALLBACK] INVITATION DISPATCHED');
    console.log('='.repeat(64));
    console.log(`Recipient:   ${name} <${email}>`);
    console.log(`Role:        ${role}`);
    console.log(`Tenant:      ${tenantName}`);
    console.log(`Portal URL:  ${portalUrl}`);
    console.log(`Temp Pass:   ${tempPassword}`);
    console.log('='.repeat(64) + '\n');

    return false;
  }

  async sendPasswordResetEmail(payload: PasswordResetPayload): Promise<boolean> {
    const { email, name, resetCode, expiresInMinutes = 15 } = payload;
    const fromAddress = process.env.SMTP_FROM || '"CLM Security Team" <no-reply@clm-platform.com>';
    const subject = 'Reset Your CLM Platform Password - Verification Code';

    const textContent = `
Hello ${name || email},

We received a request to reset your password on the CLM Platform.

Your Password Reset Verification Code:
------------------------------------------
${resetCode}
------------------------------------------

This code will expire in ${expiresInMinutes} minutes.

If you did not request a password reset, please ignore this email or notify your security administrator.
`;

    const htmlContent = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px;">
  <div style="background: linear-gradient(135deg, #0F172A 0%, #1E1B4B 100%); padding: 20px; border-radius: 12px; color: white; text-align: center;">
    <h2 style="margin: 0; font-size: 20px;">Password Reset Request</h2>
    <p style="margin: 4px 0 0 0; opacity: 0.9; font-size: 13px;">Certificate Lifecycle Management Platform</p>
  </div>
  <div style="padding: 24px 0;">
    <p>Hello <strong>${name || email}</strong>,</p>
    <p>A password reset was requested for your CLM account. Use the verification code below to set a new password:</p>
    <div style="background: #f8fafc; border: 2px dashed #1E1B4B; border-radius: 12px; padding: 20px; margin: 20px 0; text-align: center;">
      <span style="font-family: monospace; font-size: 32px; letter-spacing: 8px; font-weight: bold; color: #1E1B4B;">${resetCode}</span>
    </div>
    <p style="font-size: 12px; color: #64748b;">This code expires in <strong>${expiresInMinutes} minutes</strong>. If you did not make this request, you can safely ignore this email.</p>
  </div>
  <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 16px 0;" />
  <p style="font-size: 11px; color: #94a3b8; text-align: center;">CLM Platform &bull; Zero-Trust Enterprise Certificate Infrastructure</p>
</div>
`;

    if (this.isConfigured && this.transporter) {
      try {
        await this.transporter.sendMail({
          from: fromAddress,
          to: email,
          subject,
          text: textContent,
          html: htmlContent,
        });
        this.lastError = null;
        this.logger.log(`Password reset email dispatched successfully to ${email}`);
        return true;
      } catch (err: any) {
        this.lastError = explainMailError(err);
        this.logger.error(`Failed to dispatch reset email to ${email}: ${err.message}`);
      }
    }

    // Secrets are printed to the console only outside production, for local development.
    if (process.env.NODE_ENV === 'production') {
      this.logger.error(`Password reset email to ${email} was NOT sent: SMTP is not configured or failed.`);
      return false;
    }
    // Console formatted fallback box
    console.log('\n' + '='.repeat(64));
    console.log('🔑 [DEV CONSOLE MAIL FALLBACK] PASSWORD RESET CODE');
    console.log('='.repeat(64));
    console.log(`Recipient:   ${name || email} <${email}>`);
    console.log(`Reset Code:  ${resetCode}`);
    console.log(`Expires In:  ${expiresInMinutes} minutes`);
    console.log('='.repeat(64) + '\n');

    return false;
  }

  async sendCertificateExpiryWarning(payload: CertificateExpiryAlertPayload): Promise<boolean> {
    const { email, daysRemaining, test } = payload;
    const fromAddress = process.env.SMTP_FROM || `"CertFlow CLM Security" <${process.env.SMTP_USER || 'no-reply@clm-platform.com'}>`;
    const isCritical = daysRemaining <= 7;
    const dayWord = daysRemaining === 1 ? 'day' : 'days';
    const subject = `${test ? '[TEST] ' : ''}[${isCritical ? 'URGENT' : 'WARNING'}] Certificate for ${payload.domain} expires in ${daysRemaining} ${dayWord}`;
    // Plain-text values as given; the HTML copy below uses escaped values.
    const { domain, expiryDate, issuer, tenantName, portalUrl = 'http://localhost:3000' } = payload;

    const textContent = `${test ? 'TEST MESSAGE: your CLM alert settings work. No certificate needs action.\n\n' : ''}
CERTIFICATE EXPIRY ALERT
Organization: ${tenantName}
Domain:       ${domain}
Days Left:    ${daysRemaining} days (Expires ${expiryDate})
CA Issuer:    ${issuer}

Action Required:
A certificate deployed in your infrastructure is reaching expiration.
Log into your CLM portal to verify auto-renewal status or trigger immediate re-issuance:
${portalUrl}

--
CertFlow CLM Platform Automated Security Watchdog
`;

    const htmlContent = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px; background-color: #ffffff;">
  <div style="background: ${isCritical ? 'linear-gradient(135deg, #e11d48 0%, #be123c 100%)' : 'linear-gradient(135deg, #d97706 0%, #b45309 100%)'}; padding: 20px; border-radius: 12px; color: white; text-align: center;">
    <h2 style="margin: 0; font-size: 20px;">${isCritical ? '⚠️ Critical Expiry Alert' : '⚡ Certificate Expiry Warning'}</h2>
    <p style="margin: 4px 0 0 0; opacity: 0.95; font-size: 13px;">${escapeHtml(tenantName)} &bull; Automated Lifecycle Watchdog</p>
  </div>
  <div style="padding: 24px 0;">
    <p style="font-size: 14px; color: #334155;">Hello,</p>
    <p style="font-size: 14px; color: #334155;">The following SSL/TLS certificate is approaching expiration in your environment:</p>
    
    <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin: 18px 0;">
      <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
        <tr>
          <td style="padding: 6px 0; color: #64748b; width: 140px;">Primary Domain:</td>
          <td style="padding: 6px 0; font-weight: bold; color: #0f172a; font-family: monospace;">${escapeHtml(domain)}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #64748b;">Remaining Days:</td>
          <td style="padding: 6px 0; font-weight: 800; color: ${isCritical ? '#e11d48' : '#d97706'}; font-size: 16px;">${daysRemaining} ${dayWord} left</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #64748b;">Expiration Date:</td>
          <td style="padding: 6px 0; color: #334155;">${escapeHtml(expiryDate)}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #64748b;">CA Issuer:</td>
          <td style="padding: 6px 0; color: #334155;">${escapeHtml(issuer)}</td>
        </tr>
      </table>
    </div>

    <div style="text-align: center; margin-top: 24px;">
      <a href="${escapeHtml(portalUrl)}" style="display: inline-block; background: #1E1B4B; color: white; padding: 12px 24px; border-radius: 10px; font-weight: bold; text-decoration: none; font-size: 13px;">Open CLM Portal & Renew</a>
    </div>
  </div>
  <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 16px 0;" />
  <p style="font-size: 11px; color: #94a3b8; text-align: center;">CLM Platform &bull; Zero-Trust Enterprise Certificate Infrastructure</p>
</div>
`;

    if (this.isConfigured && this.transporter) {
      try {
        await this.transporter.sendMail({
          from: fromAddress,
          to: email,
          subject,
          text: textContent,
          html: htmlContent,
        });
        this.lastError = null;
        this.logger.log(`Certificate expiry alert dispatched via SMTP to ${email} for domain: ${domain}`);
        return true;
      } catch (err: any) {
        this.lastError = explainMailError(err);
        this.logger.error(`Failed to dispatch expiry alert to ${email} via SMTP: ${err.message}`);
      }
    }

    console.log('\n' + '='.repeat(64));
    console.log('⚠️ [DEV CONSOLE MAIL FALLBACK] CERTIFICATE EXPIRY WARNING');
    console.log('='.repeat(64));
    console.log(`To:          ${email}`);
    console.log(`Domain:      ${domain} (${daysRemaining} days remaining)`);
    console.log(`Expiry:      ${expiryDate}`);
    console.log('='.repeat(64) + '\n');
    return false;
  }

  /** True when SMTP is set up; otherwise messages only go to the server log. */
  get canSend(): boolean {
    return this.isConfigured;
  }

  /** Plain-text security alert (anomaly detection). */
  async sendSecurityAlert(email: string, subject: string, text: string): Promise<boolean> {
    if (this.isConfigured && this.transporter) {
      try {
        await this.transporter.sendMail({ from: process.env.SMTP_FROM || '"CLM Security Team" <no-reply@clm-platform.com>', to: email, subject, text });
        return true;
      } catch (err: any) {
        this.lastError = explainMailError(err);
        this.logger.error(`Failed to send security alert to ${email}: ${err.message}`);
      }
    }
    this.logger.warn(`[DEV MAIL FALLBACK] security alert to ${email}: ${subject}`);
    return false;
  }

  /** Plain-text notice (approval needed, reminders, low balance). Returns false when it could not be sent. */
  async sendNotice(email: string, subject: string, text: string): Promise<boolean> {
    if (this.isConfigured && this.transporter) {
      try {
        await this.transporter.sendMail({ from: process.env.SMTP_FROM || '"CertFlow" <no-reply@clm-platform.com>', to: email, subject, text });
        return true;
      } catch (err: any) {
        this.lastError = explainMailError(err);
        this.logger.error(`Failed to send notice to ${email}: ${err.message}`);
      }
    }
    this.logger.warn(`[DEV MAIL FALLBACK] notice to ${email}: ${subject}`);
    return false;
  }
}
