/**
 * Where mail may be sent to (ADR 0104): Mailpit, the test inbox, and nothing
 * else. An exact list of names, never a pattern, so a look-alike such as
 * `mailpit.evil.com` or `127.0.0.1.evil.com` cannot pass. A name that is
 * missing here is added by a reviewed decision, not by a setting.
 *
 * The list names Mailpit's addresses. It does not prove that something on
 * 127.0.0.1 is Mailpit (a tunnel could forward elsewhere): the reserved-address
 * rule, which refuses every real domain at both ends, is what keeps real mail
 * from leaving.
 */
const MAILPIT_HOSTS: readonly string[] = [
  "mailpit",
  "localhost",
  "127.0.0.1",
  "::1",
];

export function isMailpitHost(host: string): boolean {
  return MAILPIT_HOSTS.includes(host.trim().toLowerCase());
}
