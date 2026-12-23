import type { GetReceivingEmailResponseSuccess, ListReceivingEmail } from "resend";
import { resend } from "./email";
import { escapeHtml } from "./email-layout";
import { timed } from "./telemetry";

/**
 * The admin inbox: email Resend received for this app's domains, read straight from Resend's receiving
 * API (nothing is copied into our database; replies sent from it are logged in `inbox_reply`).
 *
 * The Resend account can hold several products' domains, and its receiving API returns mail for all of
 * them. `inbox` below shows only mail addressed to this app's domains (`inboxDomains`); everything in the
 * app goes through it, never through `inboxClient` directly.
 */

export type InboxSummary = ListReceivingEmail;
export type InboxEmail = GetReceivingEmailResponseSuccess;
type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export const INBOX_PAGE_SIZE = 50;
/** Emails asked of Resend per request while filling a page (its maximum). */
export const INBOX_SCAN_SIZE = 100;
/** Resend requests one page load may make while filling a page; the page ends early past this. */
export const INBOX_MAX_REQUESTS = 5;
const NOT_CONFIGURED = "Email isn't set up here: RESEND_API_KEY is missing.";
const NO_DOMAINS =
  "The inbox doesn't know this app's email domain. Set INBOX_DOMAINS to its domains (such as roam.pub), or set EMAIL_FROM.";
const NOT_FOUND = "Not found";

/** Resend's receiving API, unfiltered. Swappable so the tests can stand in for it. */
export const inboxClient = {
  /** Newest first. `after` pages to older mail, `before` to newer; the cursor itself isn't included. */
  async list(cursor: { after?: string; before?: string; limit?: number }): Promise<Result<{ emails: InboxSummary[]; hasMore: boolean }>> {
    const c = resend;
    if (!c) return { ok: false, error: NOT_CONFIGURED };
    const limit = cursor.limit ?? INBOX_PAGE_SIZE;
    const page = cursor.before
      ? { limit, before: cursor.before }
      : { limit, ...(cursor.after ? { after: cursor.after } : {}) };
    const r = await timed("resend", () => c.emails.receiving.list(page), (r) => r.error?.message);
    return r.data ? { ok: true, data: { emails: r.data.data, hasMore: r.data.has_more } } : { ok: false, error: r.error.message };
  },
  async get(id: string): Promise<Result<InboxEmail>> {
    const c = resend;
    if (!c) return { ok: false, error: NOT_CONFIGURED };
    const r = await timed("resend", () => c.emails.receiving.get(id), (r) => r.error?.message);
    return r.data ? { ok: true, data: r.data } : { ok: false, error: r.error?.message ?? NOT_FOUND };
  },
  /** A short-lived signed download link. */
  async attachmentUrl(emailId: string, id: string): Promise<Result<string>> {
    const c = resend;
    if (!c) return { ok: false, error: NOT_CONFIGURED };
    const r = await timed(
      "resend",
      () => c.emails.receiving.attachments.get({ emailId, id }),
      (r) => r.error?.message,
    );
    return r.data ? { ok: true, data: r.data.download_url } : { ok: false, error: r.error?.message ?? NOT_FOUND };
  },
};

const DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/** The part after the last @, lowercased, or "" when there's none. Takes `Name <a@b.com>` too. */
export function addressDomain(raw: string): string {
  const { email } = parseAddress(raw);
  const at = email.lastIndexOf("@");
  return at < 0 ? "" : email.slice(at + 1).replace(/\.$/, "");
}

/**
 * This app's email domains: `INBOX_DOMAINS` (comma-separated) when set, else the domain of `EMAIL_FROM`.
 * Empty when neither gives one, and then the inbox shows nothing. An `INBOX_DOMAINS` with entries but no valid
 * domain (a typo) is empty too, rather than falling back to `EMAIL_FROM`.
 */
export function inboxDomains(env: Record<string, string | undefined> = process.env): string[] {
  const entries = (env.INBOX_DOMAINS ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, "").replace(/\.$/, ""))
    .filter(Boolean);
  if (entries.length) return [...new Set(entries.filter((d) => DOMAIN.test(d)))];
  const from = env.EMAIL_FROM ? addressDomain(env.EMAIL_FROM) : "";
  return DOMAIN.test(from) ? [from] : [];
}

type Addressed = Pick<InboxSummary, "to" | "cc" | "bcc" | "received_for">;

/** Whether any recipient (To, Cc, Bcc or the envelope's received-for) is at one of `domains`, exactly. */
export function isForDomains(e: Addressed, domains: readonly string[]): boolean {
  if (!domains.length) return false;
  const all = [...(e.to ?? []), ...(e.cc ?? []), ...(e.bcc ?? []), ...(e.received_for ?? [])];
  return all.some((a) => typeof a === "string" && domains.includes(addressDomain(a)));
}

/** Where the inbox list starts: older than `after`, or newer than `before`; neither is the newest mail. */
export type InboxCursor = { after?: string; before?: string };
export type InboxPage = {
  /** This app's emails, newest first. Can be fewer than a page (or none) when more mail remains. */
  emails: InboxSummary[];
  /** The next pages, from the last email scanned (shown or not); null when there's nothing that way. */
  newer: InboxCursor | null;
  older: InboxCursor | null;
};

const newestFirst = (a: InboxSummary, b: InboxSummary) =>
  a.created_at === b.created_at ? 0 : a.created_at < b.created_at ? 1 : -1;

/** The admin inbox, limited to this app's domains. */
export const inbox = {
  /**
   * One page of this app's email. Filtering leaves Resend's pages short, so this keeps reading in the same
   * direction until the page is full, the mail runs out, or it has made `INBOX_MAX_REQUESTS` requests. The
   * cursors it returns start from the last email it scanned, so paging neither skips nor repeats an email,
   * even across a page with no matches.
   */
  async list(cursor: InboxCursor = {}): Promise<Result<InboxPage>> {
    const domains = inboxDomains();
    if (!domains.length) return { ok: false, error: NO_DOMAINS };
    const toNewer = !!cursor.before;
    const start = cursor.before || cursor.after || undefined;

    const shown: InboxSummary[] = [];
    let first: string | undefined; // the first email scanned (nearest `start`)
    let last: string | undefined; // the last one scanned
    let more = false; // whether mail remains beyond `last`
    let at = start;
    for (let n = 0; n < INBOX_MAX_REQUESTS; n++) {
      const res = await inboxClient.list(toNewer ? { before: at, limit: INBOX_SCAN_SIZE } : { after: at, limit: INBOX_SCAN_SIZE });
      if (!res.ok) {
        if (n === 0) return res;
        more = true; // a later request failed (such as Resend's rate limit): end here, and Older/Newer picks up
        break;
      }
      // Walk away from the cursor: newest first toward older mail, oldest first toward newer.
      const batch = [...res.data.emails].sort(newestFirst);
      if (toNewer) batch.reverse();
      let full = false;
      for (let i = 0; i < batch.length; i++) {
        const e = batch[i];
        first ??= e.id;
        last = e.id;
        if (isForDomains(e, domains)) shown.push(e);
        if (shown.length >= INBOX_PAGE_SIZE) {
          full = true;
          more = i < batch.length - 1 || res.data.hasMore;
          break;
        }
      }
      if (full) break;
      more = res.data.hasMore && batch.length > 0;
      if (!more) break;
      at = last;
    }

    if (toNewer) shown.reverse();
    const back = first ? (toNewer ? { after: first } : { before: first }) : null;
    const ahead = more && last ? (toNewer ? { before: last } : { after: last }) : null;
    // Back toward the cursor: the mail on the other side of it. A first page (no cursor) has nothing newer.
    // When nothing was scanned (the cursor was the last email that way), the newest mail is the way back.
    const behind = start ? (back ?? {}) : null;
    return {
      ok: true,
      data: toNewer ? { emails: shown, newer: ahead, older: behind } : { emails: shown, newer: behind, older: ahead },
    };
  },

  /** One email, or "Not found" when it isn't addressed to this app's domains. */
  async get(id: string): Promise<Result<InboxEmail>> {
    const domains = inboxDomains();
    if (!domains.length) return { ok: false, error: NO_DOMAINS };
    const res = await inboxClient.get(id);
    if (!res.ok) return res;
    return isForDomains(res.data, domains) ? res : { ok: false, error: NOT_FOUND };
  },

  /** An attachment's download link, only for an attachment of one of this app's emails. */
  async attachmentUrl(emailId: string, id: string): Promise<Result<string>> {
    const email = await inbox.get(emailId);
    if (!email.ok) return email;
    if (!email.data.attachments.some((a) => a.id === id)) return { ok: false, error: NOT_FOUND };
    return inboxClient.attachmentUrl(emailId, id);
  },
};

/** `Ann <ann@example.com>` → name and address; a bare address has no name. */
export function parseAddress(raw: string): { name: string; email: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(raw);
  if (m) return { name: m[1].trim(), email: m[2].trim().toLowerCase() };
  return { name: "", email: raw.trim().toLowerCase() };
}

export const replySubject = (subject: string) => (/^\s*re:/i.test(subject) ? subject.trim() : `Re: ${subject.trim()}`);

/** Where a reply goes: the sender's Reply-To if they set one, else the sender. */
export const replyAddress = (e: Pick<InboxEmail, "from" | "reply_to">) => e.reply_to?.[0] || e.from;

/** The original, quoted under a reply the way mail apps do. */
export function quoteText(text: string, from: string, at: Date) {
  const when = at.toUTCString().replace(" GMT", " UTC");
  return `On ${when}, ${from} wrote:\n${text
    .trimEnd()
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n")}`;
}

/**
 * The document for the iframe that shows an email's HTML. The iframe is sandboxed with no permissions
 * (no scripts, its own empty origin); this policy also keeps it from loading anything remote, such as
 * tracking pixels. Inline images arrive from Resend as data: URIs, so they still show.
 */
export function emailFrameDoc(html: string) {
  return (
    `<!doctype html><html><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">` +
    `<base target="_blank"><style>body{margin:16px;font-family:system-ui,sans-serif;font-size:14px;color:#1c2127;background:#fff}</style>` +
    `</head><body>${html}</body></html>`
  );
}

/** The HTML part of a reply: the plain text, escaped, line breaks kept. */
export const textToHtml = (text: string) =>
  `<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:20px;white-space:pre-wrap;">${escapeHtml(text)}</div>`;
