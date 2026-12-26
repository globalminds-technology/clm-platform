import type { CoverageLevel, INSTALL_PROFILES } from '@clm/shared-types';

export interface Scenario {
  name: string;
  /** Where in the portal this is set up. */
  how: string;
  level: CoverageLevel;
  renews: string;
  installs: string;
  needs: string;
}

/** Follows modules/certificates/coverage.ts in the backend: change both together. */
export const SCENARIOS: Scenario[] = [
  {
    name: 'A website you only want to watch',
    how: 'Certificates, Check Domain',
    level: 'WATCH', renews: 'You', installs: 'You',
    needs: 'Nothing',
  },
  {
    name: 'A certificate you already have',
    how: 'Requests, Import, No target',
    level: 'WATCH', renews: 'You', installs: 'You',
    needs: 'The certificate file. Keep the private key.',
  },
  {
    name: 'A certificate you already have, put on your server',
    how: 'Requests, Import, Substation',
    level: 'WATCH', renews: 'You', installs: 'CertFlow, once',
    needs: 'A substation, the certificate and its private key',
  },
  {
    name: 'A certificate a substation found on your server',
    how: 'Appears by itself after a scan',
    level: 'WATCH', renews: 'You, until you request a new one for the same name', installs: 'You',
    needs: 'A substation',
  },
  {
    name: 'A new certificate in a cloud account',
    how: 'Requests, New request, Cloud account',
    level: 'WATCH', renews: 'CertFlow, each time a person starts it', installs: 'You connect it to the cloud service',
    needs: 'A cloud account and its certificate service, such as AWS ACM',
  },
  {
    name: 'A new certificate you install yourself',
    how: 'Requests, New request, No target',
    level: 'HAND_OVER', renews: 'CertFlow', installs: 'You',
    needs: 'A CSR from your server',
  },
  {
    name: 'A new certificate on your server, installed when you say so',
    how: 'Requests, New request, Substation, Apply: Manually',
    level: 'HAND_OVER', renews: 'CertFlow', installs: 'CertFlow, after a person presses Apply',
    needs: 'A substation',
  },
  {
    name: 'A new certificate for a service CertFlow cannot reload',
    how: 'Requests, New request, Substation, profile FILE or Windows cert store',
    level: 'HAND_OVER', renews: 'CertFlow', installs: 'CertFlow delivers it. You reload the service.',
    needs: 'A substation',
  },
  {
    name: 'A new certificate on a supported server',
    how: 'Requests, New request, Substation',
    level: 'AUTOMATIC', renews: 'CertFlow', installs: 'CertFlow',
    needs: 'A substation on that server',
  },
  {
    name: 'A tool that asks for its own certificates',
    how: 'Issuance & ACME, ACME server',
    level: 'AUTOMATIC', renews: 'The tool, through CertFlow', installs: 'The tool',
    needs: 'An ACME client, such as cert-manager or certbot',
  },
];

export interface SupportedServer {
  name: string;
  /** What the substation does with a new certificate. */
  does: string;
  /** What a person sets up once. */
  setup: string;
  /** Only true after a full install on a real server of this kind. */
  tested: boolean;
}

const POINT_ONCE = 'Point the server at the certificate file once.';

/** One row for each install profile; the type makes a new profile without a row fail to compile. */
export const SERVERS: Record<(typeof INSTALL_PROFILES)[number], SupportedServer> = {
  NGINX: { name: 'NGINX', does: 'Writes the files, tests the config, reloads, then checks HTTPS', setup: 'Usually nothing. CertFlow can add the HTTPS site.', tested: true },
  APACHE: { name: 'Apache', does: 'Writes the files, tests the config, reloads, then checks HTTPS', setup: 'Usually nothing. CertFlow can add the HTTPS site.', tested: true },
  HAPROXY: { name: 'HAProxy', does: 'Writes one PEM file, tests the config, reloads, then checks HTTPS on port 443', setup: POINT_ONCE, tested: true },
  TOMCAT: { name: 'Tomcat', does: 'Writes a PKCS#12 keystore, restarts Tomcat, then checks HTTPS on port 8443', setup: 'Set the keystore password on the substation and point Tomcat at the keystore.', tested: true },
  IIS: { name: 'IIS', does: 'Imports the certificate, updates the site binding, then checks HTTPS', setup: 'The site must exist. A Windows substation is needed.', tested: false },
  KUBERNETES: { name: 'Kubernetes', does: 'Updates a TLS secret', setup: 'kubectl access for the substation. Your ingress must use the secret.', tested: false },
  POSTGRESQL: { name: 'PostgreSQL', does: 'Writes the files, reloads', setup: POINT_ONCE, tested: false },
  MONGODB: { name: 'MongoDB', does: 'Writes one PEM file, restarts MongoDB', setup: POINT_ONCE, tested: false },
  MSSQL: { name: 'SQL Server', does: 'Imports the certificate, restarts SQL Server, then checks it is running', setup: 'A Windows substation is needed.', tested: false },
  WINDOWS_STORE: { name: 'Windows cert store', does: 'Imports the certificate only', setup: 'Choose the new certificate in your application after each renewal.', tested: false },
  FILE: { name: 'Any other service (FILE)', does: 'Writes the files only', setup: 'Point the service at the files once, and reload it after each renewal.', tested: true },
};
