// Dashboard sign-in. Runs in the middleware (Edge) and in the login route, so it only uses
// Web Crypto.
//
// Who can sign in:
//  - the admin account from env (DASHBOARD_USER / DASHBOARD_PASS), as before;
//  - the staff accounts below. Their passwords are NEVER stored here, only a salted
//    PBKDF2-SHA256 hash. To add someone, hash their password with:
//      python3 -c "import hashlib,os;s=os.urandom(16).hex();print(s, hashlib.pbkdf2_hmac('sha256',b'PASSWORD',bytes.fromhex(s),210000).hex())"
//
// A signed-in browser holds an httpOnly cookie "<payload>.<HMAC-SHA256>", where the payload
// carries the username, display name and expiry. It can't be forged without the server secret.

export type StaffUser = { username: string; name: string; salt: string; hash: string; iterations: number };

export const STAFF_USERS: StaffUser[] = [
  {
    username: "shivaA",
    name: "Shiva",
    salt: "245422555edeba6c330b0dc2683b5b40",
    hash: "bfc446e1d634e214bdc3a5e9d3a22547f93a3650aa3cd0c0a185e623ecbff31d",
    iterations: 210000,
  },
  {
    username: "shirint",
    name: "Shirin",
    salt: "925f9c49653326d535403aa8afdc7ade",
    hash: "5db2a7739aa15cc89f5092854e7cfb7f95d55672d20df53eee1d761d5979fcb7",
    iterations: 210000,
  },
  {
    username: "ar.movasagh",
    name: "Alireza",
    salt: "31efbd8b9a84bbfce15d9f157bf9dff6",
    hash: "e994e1fb3e63a7d9c0893e73c9268120bf67114b011b0ec62474c87b1fe36255",
    iterations: 210000,
  },
];

export const SESSION_COOKIE = "cd_auth";
export const NAME_COOKIE = "cd_user"; // display name only, readable by the sidebar
export const LEGACY_COOKIE = "cd_session"; // pre-login-page admin cookie, still honoured

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => new Uint8Array(h.match(/.{2}/g)!.map((x) => parseInt(x, 16)));
const b64url = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));

/** Compares two strings without leaking where they differ. */
function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function secret(): string | null {
  const s = process.env.SESSION_SECRET || process.env.DASHBOARD_PASS;
  if (s) return s;
  return process.env.NODE_ENV === "production" ? null : "local-dev-secret";
}
export const authConfigured = () => secret() != null;

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(`cd-auth:${secret()}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

async function pbkdf2(password: string, saltHex: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex), iterations }, key, 256);
  return hex(bits);
}

/** The signed-in identity for a username/password, or null. */
export async function checkCredentials(username: string, password: string): Promise<{ username: string; name: string } | null> {
  const u = username.trim();
  const adminUser = process.env.DASHBOARD_USER;
  const adminPass = process.env.DASHBOARD_PASS;
  if (adminUser && adminPass && safeEqual(u.toLowerCase(), adminUser.toLowerCase()) && safeEqual(password, adminPass)) {
    return { username: adminUser, name: "Admin" };
  }
  const staff = STAFF_USERS.find((s) => s.username.toLowerCase() === u.toLowerCase()); // usernames ignore capitals
  if (staff) {
    const h = await pbkdf2(password, staff.salt, staff.iterations);
    if (safeEqual(h, staff.hash)) return { username: staff.username, name: staff.name };
  } else {
    await pbkdf2(password, "00000000000000000000000000000000", 210000); // same time for unknown users
  }
  return null;
}

export async function createSession(user: { username: string; name: string }, maxAgeSec: number): Promise<string> {
  const payload = b64url(JSON.stringify({ u: user.username, n: user.name, exp: Math.floor(Date.now() / 1000) + maxAgeSec }));
  return `${payload}.${await hmac(payload)}`;
}

export async function readSession(token: string | undefined): Promise<{ username: string; name: string } | null> {
  if (!token || !secret()) return null;
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;
  const payload = token.slice(0, dot);
  if (!safeEqual(token.slice(dot + 1), await hmac(payload))) return null;
  try {
    const p = JSON.parse(unb64url(payload));
    if (typeof p.exp !== "number" || p.exp < Date.now() / 1000) return null;
    return { username: String(p.u), name: String(p.n) };
  } catch {
    return null;
  }
}

/** The cookie the dashboard set before the sign-in page existed (admin only). */
export async function legacyAdminToken(): Promise<string | null> {
  const u = process.env.DASHBOARD_USER, p = process.env.DASHBOARD_PASS;
  if (!u || !p) return null;
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(`confidentist-dashboard:${u}:${p}`)));
}
