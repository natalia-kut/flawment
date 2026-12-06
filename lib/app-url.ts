/**
 * Where the app lives, for links sent outside it (Slack, Discord, emails), where there
 * is no request to take the address from. APP_URL wins; on Vercel the
 * production address comes from its own environment; locally, the dev server.
 */
export function appUrl() {
  const configured = process.env.APP_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return vercel ? `https://${vercel}` : "http://localhost:3000";
}
