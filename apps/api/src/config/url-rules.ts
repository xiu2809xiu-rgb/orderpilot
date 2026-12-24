/** The address rules the settings share, so no caller keeps its own copy. */

/** An http or https URL with no user name or password in it. */
export function isPlainHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.username === "" &&
      url.password === ""
    );
  } catch {
    return false;
  }
}

/** An https URL with no user name or password in it. */
export function isPlainHttpsUrl(value: string): boolean {
  return isPlainHttpUrl(value) && new URL(value).protocol === "https:";
}

/** localhost and the loopback addresses: nothing leaves the machine, so http is fine there. */
export function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "[::1]" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)
  );
}
