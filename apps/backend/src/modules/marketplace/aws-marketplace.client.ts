import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import {
  MarketplaceMeteringClient,
  ResolveCustomerCommand,
  BatchMeterUsageCommand,
  type UsageRecord,
} from '@aws-sdk/client-marketplace-metering';
import {
  MarketplaceEntitlementServiceClient,
  GetEntitlementsCommand,
  type Entitlement,
} from '@aws-sdk/client-marketplace-entitlement-service';

export interface ResolvedCustomer {
  customerAwsAccountId: string | null;
  customerIdentifier: string | null;
  productCode: string;
  licenseArn: string | null;
}

export interface MeterLine {
  key: string;
  customerAwsAccountId: string | null;
  customerIdentifier: string | null;
  licenseArn: string | null;
  productCode: string;
  dimension: string;
  quantity: number;
  hour: Date;
}

export interface MeterResult {
  key: string;
  status: 'ACCEPTED' | 'DUPLICATE' | 'FAILED' | 'UNPROCESSED';
  meteringRecordId?: string;
  error?: string;
}

const SNS_CERT_HOST = /^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/;

/**
 * AWS Marketplace SaaS APIs. The Metering and Entitlement services live in us-east-1.
 * Credentials come from the default AWS chain of the seller account (role on Render/EC2, or keys).
 *   AWS_MARKETPLACE_PRODUCT_CODE   the SaaS product code (marks marketplace as configured)
 *   AWS_MARKETPLACE_REGION         default us-east-1
 */
@Injectable()
export class AwsMarketplaceClient {
  private readonly logger = new Logger(AwsMarketplaceClient.name);
  private metering?: MarketplaceMeteringClient;
  private entitlement?: MarketplaceEntitlementServiceClient;
  private readonly certCache = new Map<string, { pem: string; at: number }>();

  get productCode() {
    return process.env.AWS_MARKETPLACE_PRODUCT_CODE || null;
  }
  get configured() {
    return !!this.productCode;
  }
  private get region() {
    return process.env.AWS_MARKETPLACE_REGION || 'us-east-1';
  }
  private meter() {
    return (this.metering ??= new MarketplaceMeteringClient({ region: this.region, maxAttempts: 3 }));
  }
  private ent() {
    return (this.entitlement ??= new MarketplaceEntitlementServiceClient({ region: this.region, maxAttempts: 3 }));
  }

  /** Fulfillment URL: exchanges the x-amzn-marketplace-token for the buyer and agreement. */
  async resolveCustomer(token: string): Promise<ResolvedCustomer> {
    const r = await this.meter().send(new ResolveCustomerCommand({ RegistrationToken: token }), { abortSignal: AbortSignal.timeout(15_000) });
    if (!r.ProductCode) throw new Error('AWS did not return a product code');
    if (this.productCode && r.ProductCode !== this.productCode) throw new Error(`Token is for product ${r.ProductCode}, not ${this.productCode}`);
    return {
      customerAwsAccountId: r.CustomerAWSAccountId || null,
      customerIdentifier: r.CustomerIdentifier || null,
      productCode: r.ProductCode,
      licenseArn: r.LicenseArn || null,
    };
  }

  /** Current entitlements of one agreement (contract dimensions and their quantities). */
  async getEntitlements(p: { productCode: string; licenseArn?: string | null; customerAwsAccountId?: string | null; customerIdentifier?: string | null }) {
    const filter: Record<string, string[]> = {};
    if (p.licenseArn) filter.LICENSE_ARN = [p.licenseArn];
    else if (p.customerAwsAccountId) filter.CUSTOMER_AWS_ACCOUNT_ID = [p.customerAwsAccountId];
    else if (p.customerIdentifier) filter.CUSTOMER_IDENTIFIER = [p.customerIdentifier];
    const out: Entitlement[] = [];
    let next: string | undefined;
    do {
      const r = await this.ent().send(new GetEntitlementsCommand({ ProductCode: p.productCode, Filter: filter as any, NextToken: next }), {
        abortSignal: AbortSignal.timeout(15_000),
      });
      out.push(...(r.Entitlements || []));
      next = r.NextToken;
    } while (next);
    return out.map(e => ({
      dimension: e.Dimension || '',
      value: e.Value?.IntegerValue ?? e.Value?.DoubleValue ?? e.Value?.BooleanValue ?? e.Value?.StringValue ?? null,
      expiresAt: e.ExpirationDate ? new Date(e.ExpirationDate).toISOString() : null,
    }));
  }

  /**
   * Sends hourly usage. New integrations identify the agreement with CustomerAWSAccountId +
   * LicenseArn per record (no ProductCode on the request); legacy ones use CustomerIdentifier.
   */
  async batchMeter(lines: MeterLine[]): Promise<MeterResult[]> {
    const results: MeterResult[] = [];
    const modern = lines.filter(l => l.licenseArn && l.customerAwsAccountId);
    const legacy = lines.filter(l => !(l.licenseArn && l.customerAwsAccountId));
    const groups: { productCode?: string; lines: MeterLine[] }[] = [];
    for (let i = 0; i < modern.length; i += 25) groups.push({ lines: modern.slice(i, i + 25) });
    const byProduct = new Map<string, MeterLine[]>();
    for (const l of legacy) byProduct.set(l.productCode, [...(byProduct.get(l.productCode) || []), l]);
    for (const [productCode, ls] of byProduct) for (let i = 0; i < ls.length; i += 25) groups.push({ productCode, lines: ls.slice(i, i + 25) });

    for (const g of groups) {
      const records: UsageRecord[] = g.lines.map(l => ({
        Timestamp: l.hour,
        Dimension: l.dimension,
        Quantity: l.quantity,
        ...(g.productCode ? { CustomerIdentifier: l.customerIdentifier! } : { CustomerAWSAccountId: l.customerAwsAccountId!, LicenseArn: l.licenseArn! }),
      }) as UsageRecord);
      const keyOf = (r?: UsageRecord) =>
        g.lines.find(
          l =>
            r &&
            l.dimension === r.Dimension &&
            new Date(r.Timestamp!).getTime() === l.hour.getTime() &&
            ((r as any).LicenseArn ? (r as any).LicenseArn === l.licenseArn : r.CustomerIdentifier === l.customerIdentifier),
        )?.key;
      try {
        const r = await this.meter().send(new BatchMeterUsageCommand({ UsageRecords: records, ...(g.productCode ? { ProductCode: g.productCode } : {}) }), {
          abortSignal: AbortSignal.timeout(30_000),
        });
        for (const x of r.Results || []) {
          const key = keyOf(x.UsageRecord);
          if (!key) continue;
          if (x.Status === 'Success') results.push({ key, status: 'ACCEPTED', meteringRecordId: x.MeteringRecordId });
          else if (x.Status === 'DuplicateRecord') results.push({ key, status: 'DUPLICATE', meteringRecordId: x.MeteringRecordId });
          else results.push({ key, status: 'FAILED', error: x.Status || 'Rejected' });
        }
        for (const u of r.UnprocessedRecords || []) {
          const key = keyOf(u);
          if (key) results.push({ key, status: 'UNPROCESSED', error: 'AWS did not process the record; retrying' });
        }
      } catch (e: any) {
        // Whole call failed (throttling, credentials, invalid product): every line is retried later.
        for (const l of g.lines) results.push({ key: l.key, status: 'UNPROCESSED', error: `${e.name || 'Error'}: ${e.message}` });
      }
    }
    return results;
  }

  // ------------------------------------------------------------------ SNS
  /** Verifies an SNS message signature (SignatureVersion 1 = SHA1, 2 = SHA256) against the AWS certificate. */
  async verifySns(m: Record<string, any>): Promise<boolean> {
    const certUrl = String(m.SigningCertURL || m.SigningCertUrl || '');
    let u: URL;
    try {
      u = new URL(certUrl);
    } catch {
      return false;
    }
    if (u.protocol !== 'https:' || !SNS_CERT_HOST.test(u.hostname) || !u.pathname.endsWith('.pem')) return false;
    const fields =
      m.Type === 'Notification'
        ? ['Message', 'MessageId', ...(m.Subject !== undefined ? ['Subject'] : []), 'Timestamp', 'TopicArn', 'Type']
        : ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'];
    const toSign = fields.map(f => `${f}\n${m[f]}\n`).join('');
    const pem = await this.snsCert(certUrl);
    const alg = String(m.SignatureVersion) === '2' ? 'RSA-SHA256' : 'RSA-SHA1';
    try {
      return crypto.createVerify(alg).update(toSign, 'utf8').verify(pem, String(m.Signature || ''), 'base64');
    } catch {
      return false;
    }
  }

  private async snsCert(url: string): Promise<string> {
    const hit = this.certCache.get(url);
    if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.pem;
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`SNS signing certificate unavailable: HTTP ${res.status}`);
    const pem = await res.text();
    if (!pem.includes('BEGIN CERTIFICATE')) throw new Error('SNS signing certificate is not a PEM certificate');
    this.certCache.set(url, { pem, at: Date.now() });
    return pem;
  }

  /** Confirms an SNS subscription (only for AWS SNS hosts). */
  async confirmSnsSubscription(subscribeUrl: string) {
    const u = new URL(subscribeUrl);
    if (u.protocol !== 'https:' || !SNS_CERT_HOST.test(u.hostname)) throw new Error('SubscribeURL is not an AWS SNS address');
    const res = await fetch(u, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`SNS subscription confirmation failed: HTTP ${res.status}`);
    this.logger.log(`Confirmed SNS subscription for ${u.searchParams.get('TopicArn') || 'topic'}`);
  }
}
