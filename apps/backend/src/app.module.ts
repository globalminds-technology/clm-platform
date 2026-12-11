import { validateSecrets } from './shared/config/secrets';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthModule } from './shared/health/health.module';
import { DatabaseModule } from './shared/database/database.module';
import { JobsModule } from './shared/jobs/jobs.module';
import { TenancyModule } from './shared/tenancy/tenancy.module';
import { CryptoModule } from './shared/crypto/crypto.module';
import { MailModule } from './shared/mail/mail.module';
import { StorageModule } from './shared/storage/storage.module';
import { AuthModule } from './shared/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { CertificatesModule } from './modules/certificates/certificates.module';
import { GatewaysModule } from './modules/gateways/gateways.module';
import { TenantsModule } from './modules/tenants/tenants.module';
import { PlansModule } from './modules/plans/plans.module';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module';
import { SecurityModule } from './modules/security/security.module';
import { CloudAccountsModule } from './modules/cloud-accounts/cloud-accounts.module';
import { CaIntegrationsModule } from './modules/ca-integrations/ca-integrations.module';
import { LifecycleSchedulerModule } from './modules/lifecycle-scheduler/lifecycle-scheduler.module';
import { WorkflowModule } from './modules/workflow/workflow.module';
import { IssuanceModule } from './modules/issuance/issuance.module';
import { AcmeModule } from './modules/acme/acme.module';
import { DiscoveryModule } from './modules/discovery/discovery.module';
import { AdminModule } from './modules/admin/admin.module';
import { HubMonitorModule } from './modules/hub-monitor/hub-monitor.module';
import { DomainsModule } from './modules/domains/domains.module';
import { AccountModule } from './modules/account/account.module';
import { MarketplaceModule } from './modules/marketplace/marketplace.module';

@Module({
  imports: [
    AccountModule,
    MarketplaceModule,
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', 'apps/backend/.env.local', 'apps/backend/.env', '.env'],
      validate: validateSecrets,
    }),
    DatabaseModule,
    JobsModule,
    TenancyModule,
    CryptoModule,
    MailModule,
    StorageModule,
    AuthModule,
    HealthModule,
    UsersModule,
    TenantsModule,
    PlansModule,
    CertificatesModule,
    GatewaysModule,
    SecurityModule,
    AuditLogsModule,
    CloudAccountsModule,
    CaIntegrationsModule,
    LifecycleSchedulerModule,
    WorkflowModule,
    IssuanceModule,
    AcmeModule,
    DiscoveryModule,
    AdminModule,
    HubMonitorModule,
    DomainsModule,
  ],
})
export class AppModule { }

