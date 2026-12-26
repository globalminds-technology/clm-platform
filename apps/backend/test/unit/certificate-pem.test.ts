import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCertificatePem } from '../../src/modules/certificates/certificate-pem';

// Some public CAs leave the subject empty and name the site only in the SANs.
const NO_SUBJECT = `-----BEGIN CERTIFICATE-----
MIIBdzCCAR2gAwIBAgIUSu0lfn4rx39NryoGtwBLt722VLUwCgYIKoZIzj0EAwIw
ADAeFw0yNjEyMjYxMDQ5MDlaFw0zNjEyMjMxMDQ5MDlaMAAwWTATBgcqhkjOPQIB
BggqhkjOPQMBBwNCAASms2lo+cVSSlf8BmqSTIMYTHYhN3L+qffV1TMKMQnhJ+Bh
rh9uU9qrWkLzf8S4Oe4MMyL9SjMfY+PIAFFtSDeCo3UwczAdBgNVHQ4EFgQUHk0i
RRZf1mebrvS1BSHj4SeTQGwwHwYDVR0jBBgwFoAUHk0iRRZf1mebrvS1BSHj4SeT
QGwwDwYDVR0TAQH/BAUwAwEB/zAgBgNVHREEGTAXghVub3N1YmplY3QuZXhhbXBs
ZS5jb20wCgYIKoZIzj0EAwIDSAAwRQIgFJUgtV/rjzu5FZ8jm5LGfZWmN5LVSVLa
ixLK7sJ3OnQCIQDaqhkZ1cu9UY0ewJHiOYmTJWhDsNqK4TpWDKY2hlC2xQ==
-----END CERTIFICATE-----`;

test('parseCertificatePem: reads a certificate with an empty subject', () => {
  const c = parseCertificatePem(NO_SUBJECT);
  assert.equal(c.subjectCommonName, null);
  assert.deepEqual(c.sans, ['nosubject.example.com']);
  assert.ok(new Date(c.notAfter) > new Date(c.notBefore));
});
