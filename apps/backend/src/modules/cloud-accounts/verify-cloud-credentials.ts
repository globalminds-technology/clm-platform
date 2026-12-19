import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import { CloudProvider } from '@clm/shared-types';
import { awsCredentials, azureToken, gcpToken, http, normalizeGcp, ociRequest } from '../issuance/cloud/cloud-auth';

const KEY_VAULT_HOSTS = ['.vault.azure.net', '.vault.azure.cn', '.vault.usgovcloudapi.net'];

/** The Azure login token is sent to this address, so only real Key Vault hosts are accepted. */
export function keyVaultUri(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`Key Vault address is not a valid URL: ${value}`);
  }
  if (url.protocol !== 'https:' || !KEY_VAULT_HOSTS.some(h => url.hostname.endsWith(h))) {
    throw new Error('Key Vault address must look like https://your-vault.vault.azure.net');
  }
  return `https://${url.hostname}`;
}

/**
 * Logs in to the provider with the given credentials and throws with its message when that fails.
 * Proves the login (and Key Vault access for Azure), not every permission a later sync needs.
 * Returns the AWS account id when the provider is AWS.
 */
export async function verifyCloudCredentials(provider: CloudProvider, c: any): Promise<{ awsAccountId?: string }> {
  switch (provider) {
    case CloudProvider.AWS: {
      const credentials = await awsCredentials(c);
      const sts = new STSClient({ region: c.region || 'us-east-1', credentials });
      return { awsAccountId: (await sts.send(new GetCallerIdentityCommand({}))).Account || undefined };
    }
    case CloudProvider.AZURE: {
      const token = await azureToken(c, 'https://vault.azure.net/.default');
      for (const uri of c.vaultUris || []) {
        await http(`${keyVaultUri(uri)}/certificates?api-version=7.4&maxresults=1`, { headers: { Authorization: `Bearer ${token}` } });
      }
      return {};
    }
    case CloudProvider.GCP: {
      const gcp = normalizeGcp(c);
      if (!gcp.projectId) throw new Error('GCP needs a project ID');
      await gcpToken(gcp);
      return {};
    }
    case CloudProvider.OCI: {
      if (!/^[a-z0-9-]+$/.test(c.region || '')) throw new Error('Oracle region must look like ap-mumbai-1');
      try {
        await ociRequest(c, 'GET', `https://identity.${c.region}.oci.oraclecloud.com/20160918/users/${encodeURIComponent(c.userOcid)}`);
      } catch (e: any) {
        // 404 here means the signature was accepted but the user may not read its own profile.
        if (!String(e.message).startsWith('404 ')) throw e;
      }
      return {};
    }
    case CloudProvider.CLOUDFLARE: {
      const headers = { Authorization: `Bearer ${c.cloudflareApiToken}` };
      try {
        await http('https://api.cloudflare.com/client/v4/user/tokens/verify', { headers });
      } catch {
        // Account-owned tokens cannot use the user endpoint; listing zones proves those.
        await http('https://api.cloudflare.com/client/v4/zones?per_page=1', { headers });
      }
      return {};
    }
    default:
      throw new Error(`Unsupported cloud provider: ${provider}`);
  }
}
