type Direct =
  | { readonly ok: true; readonly env: NodeJS.ProcessEnv }
  | { readonly ok: false; readonly reason: string };

/**
 * The environment with DIRECT_URL in the place of the site's own address, which
 * goes through a pooler. The nightly copy is made over the direct one, so what
 * is emptied is what was saved, by the role that owns the tables. Both must
 * name one database: a wrong DIRECT_URL would empty another one.
 */
export function overDirectUrl(env: NodeJS.ProcessEnv): Direct {
  const direct = placeOf(env.DIRECT_URL);
  const site = placeOf(env.DATABASE_URL);
  if (direct === null) {
    return { ok: false, reason: "DIRECT_URL is not set to a database." };
  }
  if (site === null) {
    return { ok: false, reason: "DATABASE_URL is not set to a database." };
  }
  if (direct !== site) {
    return {
      ok: false,
      reason: "DIRECT_URL and DATABASE_URL name two different databases.",
    };
  }
  return { ok: true, env: { ...env, DATABASE_URL: env.DIRECT_URL } };
}

/** Host, port and database, less the ending that names Neon's pooler. */
function placeOf(url: string | undefined): string | null {
  if (url === undefined || !URL.canParse(url)) return null;
  const { protocol, hostname, port, pathname } = new URL(url);
  if (protocol !== "postgresql:" && protocol !== "postgres:") return null;
  const host = hostname.toLowerCase().replace(/^([^.]+)-pooler\./, "$1.");
  if (host === "" || pathname.length < 2) return null;
  return `${host}:${port === "" ? "5432" : port}${pathname}`;
}
