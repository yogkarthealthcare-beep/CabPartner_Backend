function buildDatabaseUrl(sourceEnv = process.env) {
  if (sourceEnv.DATABASE_URL && sourceEnv.DATABASE_URL.trim() !== '') {
    return sourceEnv.DATABASE_URL.trim();
  }

  const host = (sourceEnv.DB_HOST || 'localhost').trim();
  const port = (sourceEnv.DB_PORT || '5432').trim();
  const dbName = (sourceEnv.DB_NAME || 'cab_partner').trim();
  const user = (sourceEnv.DB_USER || 'postgres').trim();
  const password = sourceEnv.DB_PASSWORD ?? '';
  const sslMode = (sourceEnv.DB_SSL || 'disable').trim();

  const encodedUser = encodeURIComponent(user);
  const encodedPassword = encodeURIComponent(password);
  const auth = password !== '' ? `${encodedUser}:${encodedPassword}` : encodedUser;

  const params = new URLSearchParams({ schema: 'public' });
  if (sslMode) {
    params.set('sslmode', sslMode);
  }

  return `postgresql://${auth}@${host}:${port}/${encodeURIComponent(dbName)}?${params.toString()}`;
}

function ensureDatabaseUrl(targetEnv = process.env) {
  const url = buildDatabaseUrl(targetEnv);
  targetEnv.DATABASE_URL = url;
  return url;
}

module.exports = {
  buildDatabaseUrl,
  ensureDatabaseUrl
};
