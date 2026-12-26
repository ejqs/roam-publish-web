import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  INBOX_MAX_REQUESTS,
  INBOX_PAGE_SIZE,
  type InboxCursor,
  type InboxEmail,
  type InboxSummary,
  inbox,
  inboxClient,
  inboxDomains,
  isForDomains,
} from "@/lib/inbox";

const real = { ...inboxClient };
const env = { INBOX_DOMAINS: process.env.INBOX_DOMAINS, EMAIL_FROM: process.env.EMAIL_FROM };

function summary(id: string, minute: number, to: string[], extra: Partial<InboxSummary> = {}): InboxSummary {
  return {
    id,
    to,
    from: "Ann <ann@example.com>",
    created_at: new Date(Date.UTC(2026, 11, 1, 0, minute)).toISOString(),
    subject: id,
    bcc: null,
    cc: null,
    reply_to: null,
    received_for: [],
    message_id: `<${id}@example.com>`,
    attachments: [],
    ...extra,
  } as InboxSummary;
}
const full = (s: InboxSummary): InboxEmail => ({ ...s, object: "email", html: null, text: "hi", headers: null }) as InboxEmail;

/** A fake Resend mailbox, newest first, paged by `after`/`before` like Resend's API. Counts requests. */
function mailbox(all: InboxSummary[]) {
  const sorted = [...all].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const calls: InboxCursor[] = [];
  inboxClient.list = async (c) => {
    calls.push({ after: c.after, before: c.before });
    const limit = c.limit ?? 50;
    if (c.before) {
      const i = sorted.findIndex((e) => e.id === c.before);
      const from = Math.max(0, i - limit);
      return { ok: true, data: { emails: sorted.slice(from, i), hasMore: from > 0 } };
    }
    const i = c.after ? sorted.findIndex((e) => e.id === c.after) + 1 : 0;
    return { ok: true, data: { emails: sorted.slice(i, i + limit), hasMore: i + limit < sorted.length } };
  };
  inboxClient.get = async (id) => {
    const e = sorted.find((x) => x.id === id);
    return e ? { ok: true, data: full(e) } : { ok: false, error: "Not found" };
  };
  inboxClient.attachmentUrl = async (emailId, id) => ({ ok: true, data: `https://resend.example/${emailId}/${id}` });
  return calls;
}

beforeEach(() => {
  process.env.INBOX_DOMAINS = "roam.pub";
  delete process.env.EMAIL_FROM;
});
afterEach(() => {
  Object.assign(inboxClient, real);
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("which domains are this app's", () => {
  test("INBOX_DOMAINS first, comma-separated, any case", () => {
    expect(inboxDomains({ INBOX_DOMAINS: " Roam.pub, @mail.roam.pub ,, ", EMAIL_FROM: "x@other.com" })).toEqual([
      "roam.pub",
      "mail.roam.pub",
    ]);
  });
  test("else the domain of EMAIL_FROM, with or without a name", () => {
    expect(inboxDomains({ EMAIL_FROM: "Roam Publish <noreply@Roam.pub>" })).toEqual(["roam.pub"]);
    expect(inboxDomains({ EMAIL_FROM: "noreply@roam.pub" })).toEqual(["roam.pub"]);
  });
  test("none when neither gives a domain", () => {
    expect(inboxDomains({})).toEqual([]);
    expect(inboxDomains({ INBOX_DOMAINS: " , ", EMAIL_FROM: "Roam Publish" })).toEqual([]);
  });
  test("an INBOX_DOMAINS with no valid domain is none, not EMAIL_FROM's", () => {
    expect(inboxDomains({ INBOX_DOMAINS: "roam pub, https://roam.pub/", EMAIL_FROM: "noreply@fiej.app" })).toEqual([]);
    expect(inboxDomains({ INBOX_DOMAINS: " , ", EMAIL_FROM: "noreply@roam.pub" })).toEqual(["roam.pub"]);
  });
});

describe("whether an email is this app's", () => {
  const d = ["roam.pub"];
  test("matches the exact domain in To, ignoring case and display names", () => {
    expect(isForDomains(summary("a", 0, ["Mod <Moderation@ROAM.pub>"]), d)).toBe(true);
    expect(isForDomains(summary("a", 0, ["hello@fiej.app"]), d)).toBe(false);
  });
  test("lookalike domains don't match", () => {
    for (const to of ["x@notroam.pub", "x@roam.pub.evil.com", "x@sub.roam.pub", "roam.pub@evil.com", "x@roam-pub"])
      expect(isForDomains(summary("a", 0, [to]), d)).toBe(false);
  });
  test("matches on Cc, Bcc or received-for alone", () => {
    expect(isForDomains(summary("a", 0, ["x@fiej.app"], { cc: ["Mod <mod@roam.pub>"] }), d)).toBe(true);
    expect(isForDomains(summary("a", 0, ["x@fiej.app"], { bcc: ["mod@roam.pub"] }), d)).toBe(true);
    expect(isForDomains(summary("a", 0, ["x@fiej.app"], { received_for: ["mod@roam.pub"] }), d)).toBe(true);
  });
  test("nothing matches with no domains", () => {
    expect(isForDomains(summary("a", 0, ["x@roam.pub"]), [])).toBe(false);
  });
});

describe("the inbox list", () => {
  /** Pages through the whole inbox with Older, then back with Newer, collecting every email shown. */
  async function walk() {
    const pages: string[][] = [];
    let res = await inbox.list();
    if (!res.ok) throw new Error(res.error);
    pages.push(res.data.emails.map((e) => e.id));
    expect(res.data.newer).toBeNull();
    while (res.data.older) {
      res = await inbox.list(res.data.older);
      if (!res.ok) throw new Error(res.error);
      pages.push(res.data.emails.map((e) => e.id));
    }
    const back: string[][] = [];
    while (res.data.newer) {
      res = await inbox.list(res.data.newer);
      if (!res.ok) throw new Error(res.error);
      back.unshift(res.data.emails.map((e) => e.id));
    }
    return { pages, back };
  }

  test("shows only this app's mail, newest first", async () => {
    mailbox([
      summary("ours-1", 1, ["mod@roam.pub"]),
      summary("theirs", 2, ["hi@fiej.app"]),
      summary("ours-2", 3, ["hi@fiej.app"], { received_for: ["mod@roam.pub"] }),
      summary("lookalike", 4, ["mod@notroam.pub"]),
    ]);
    const res = await inbox.list();
    expect(res.ok && res.data).toEqual({
      emails: [expect.objectContaining({ id: "ours-2" }), expect.objectContaining({ id: "ours-1" })],
      newer: null,
      older: null,
    });
  });

  test("fills a page across Resend's pages, and pages both ways without skipping or repeating", async () => {
    // 400 emails, oldest first: every third is ours, the rest another product's.
    const all = Array.from({ length: 400 }, (_, i) =>
      summary(`e${i}`, i, [i % 3 === 0 ? "mod@roam.pub" : "hi@fiej.app"]),
    );
    const ours = all.filter((_, i) => i % 3 === 0).map((e) => e.id).reverse();
    mailbox(all);
    const { pages, back } = await walk();
    expect(pages[0]).toHaveLength(INBOX_PAGE_SIZE);
    expect(pages.flat()).toEqual(ours);
    expect(back.flat()).toEqual(ours.slice(0, ours.length - pages[pages.length - 1].length));
  });

  test("a stretch with none of our mail still offers Older, and nothing is lost past it", async () => {
    // Our mail is only at the two ends, with more of another product's between than one page load reads.
    const gap = 100 * INBOX_MAX_REQUESTS + 30;
    const all = [
      summary("old", 0, ["mod@roam.pub"]),
      ...Array.from({ length: gap }, (_, i) => summary(`x${i}`, i + 1, ["hi@fiej.app"])),
      summary("new", gap + 1, ["mod@roam.pub"]),
    ];
    const calls = mailbox(all);
    const first = await inbox.list();
    expect(first.ok && first.data.emails.map((e) => e.id)).toEqual(["new"]);
    expect(calls).toHaveLength(INBOX_MAX_REQUESTS);
    const older = first.ok ? first.data.older : null;
    expect(older).not.toBeNull();

    const second = await inbox.list(older!);
    expect(second.ok && second.data.emails.map((e) => e.id)).toEqual(["old"]);
    expect(second.ok && second.data.older).toBeNull();

    const { pages, back } = await walk();
    expect(pages.flat()).toEqual(["new", "old"]);
    expect(back.flat()).toEqual(["new"]);
  });

  test("a request that fails part-way ends the page where it got to", async () => {
    const all = Array.from({ length: 250 }, (_, i) => summary(`e${i}`, i, [i === 0 ? "mod@roam.pub" : "hi@fiej.app"]));
    mailbox(all);
    const list = inboxClient.list;
    let n = 0;
    inboxClient.list = async (c) => (++n === 2 ? { ok: false, error: "Too many requests" } : list(c));
    const res = await inbox.list();
    expect(res.ok && res.data).toEqual({ emails: [], newer: null, older: { after: "e150" } });
  });

  test("refuses to show anything without a domain", async () => {
    delete process.env.INBOX_DOMAINS;
    const calls = mailbox([summary("a", 0, ["mod@roam.pub"])]);
    const res = await inbox.list();
    expect(res.ok).toBe(false);
    expect(!res.ok && res.error).toContain("INBOX_DOMAINS");
    expect(calls).toHaveLength(0);
  });

  test("refuses to show anything when INBOX_DOMAINS has no valid domain, even with EMAIL_FROM set", async () => {
    process.env.INBOX_DOMAINS = "roam,pub";
    process.env.EMAIL_FROM = "Roam Publish <noreply@roam.pub>";
    const calls = mailbox([summary("a", 0, ["mod@roam.pub"])]);
    const res = await inbox.list();
    expect(!res.ok && res.error).toContain("INBOX_DOMAINS");
    expect(calls).toHaveLength(0);
    expect((await inbox.get("a")).ok).toBe(false);
  });

  test("EMAIL_FROM's domain is used when INBOX_DOMAINS isn't set", async () => {
    delete process.env.INBOX_DOMAINS;
    process.env.EMAIL_FROM = "Roam Publish <noreply@roam.pub>";
    mailbox([summary("ours", 1, ["mod@roam.pub"]), summary("theirs", 2, ["hi@fiej.app"])]);
    const res = await inbox.list();
    expect(res.ok && res.data.emails.map((e) => e.id)).toEqual(["ours"]);
  });
});

describe("opening an email and its attachments", () => {
  const attachment = { id: "att_1", filename: "a.pdf", size: 1, content_type: "application/pdf", content_id: null, content_disposition: "attachment" };
  beforeEach(() => {
    mailbox([
      summary("ours", 1, ["mod@roam.pub"], { attachments: [attachment] } as Partial<InboxSummary>),
      summary("theirs", 2, ["hi@fiej.app"], { attachments: [attachment] } as Partial<InboxSummary>),
    ]);
  });

  test("this app's email opens", async () => {
    expect((await inbox.get("ours")).ok).toBe(true);
    expect(await inbox.attachmentUrl("ours", "att_1")).toEqual({ ok: true, data: "https://resend.example/ours/att_1" });
  });

  test("another domain's email is Not found, and so are its attachments", async () => {
    expect(await inbox.get("theirs")).toEqual({ ok: false, error: "Not found" });
    expect(await inbox.attachmentUrl("theirs", "att_1")).toEqual({ ok: false, error: "Not found" });
  });

  test("an attachment must belong to the email named", async () => {
    expect(await inbox.attachmentUrl("ours", "att_other")).toEqual({ ok: false, error: "Not found" });
  });

  test("nothing opens without a domain", async () => {
    delete process.env.INBOX_DOMAINS;
    expect((await inbox.get("ours")).ok).toBe(false);
    expect((await inbox.attachmentUrl("ours", "att_1")).ok).toBe(false);
  });
});
