// Render's private PostgreSQL endpoint uses a self-signed certificate.
 // Only an explicitly configured private host may use encrypted, unverified TLS.
 // Every other production connection must verify its certificate and hostname.
export function secureDatabaseConnection(databaseUrl: string, production: boolean, sslRequested: boolean, privateRenderHost?: string, requireVerifiedCertificate = false) {
  const url = new URL(databaseUrl);
  const privateHost = Boolean(production && privateRenderHost &&
    /^dpg-[a-z0-9]+-a$/.test(privateRenderHost) && url.hostname === privateRenderHost);
  if(privateHost&&requireVerifiedCertificate)throw new Error('Verified database TLS requires the Render external database hostname; private Render certificates do not support verification.');
  // pg connection string SSL options override explicit ssl configuration.
  // Remove them so a URL cannot silently downgrade the selected policy.
  for (const key of ['sslmode','ssl','sslcert','sslkey','sslrootcert','sslpassword','sslnegotiation','uselibpqcompat']) {
    url.searchParams.delete(key);
  }
  return {
    connectionString: url.toString(),
    ssl: production || sslRequested ? { rejectUnauthorized: !privateHost, minVersion: 'TLSv1.2' as const } : false,
  };
}
