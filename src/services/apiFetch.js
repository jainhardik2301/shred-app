import API_BASE_URL from "../config/api";
import { supabase } from "../lib/supabase";

// Only send the session token to SHRED's configured API origin.
export default async function apiFetch(input, options = {}) {
  const base = new URL(API_BASE_URL);
  const url = new URL(input, `${base.origin}/`);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.origin !== base.origin || !url.pathname.startsWith("/api/") ||
      (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username || url.password) {
    throw new Error("Invalid SHRED API URL.");
  }
  if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const { data, error } = await supabase.auth.getSession();
  if (error || !data?.session?.access_token) {
    throw new Error("Please sign in again to use SHRED AI.");
  }
  if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${data.session.access_token}`);
  return fetch(url.toString(), {
    ...options,
    headers,
    credentials: "omit",
    redirect: "error",
  });
}
