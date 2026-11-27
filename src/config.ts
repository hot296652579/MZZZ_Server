import "dotenv/config";

function read(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

export const config = {
  port: Number(read("PORT", "3000")) || 3000,
  databaseUrl: read("DATABASE_URL"),
  jwtAccessSecret: read("JWT_ACCESS_SECRET", "dev-access-secret"),
  jwtRefreshSecret: read("JWT_REFRESH_SECRET", "dev-refresh-secret"),
  corsOrigin: read("CORS_ORIGIN", "*"),
};