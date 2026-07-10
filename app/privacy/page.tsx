import type { Metadata } from "next";
import { LegalShell, SUPPORT_EMAIL } from "@/components/site/legal-shell";

export const metadata: Metadata = {
  title: "Privacy Policy — Better Trader",
  description:
    "How Better Trader collects, uses, and protects your data, and how WhatsApp messaging consent works.",
};

export default function PrivacyPage() {
  return (
    <LegalShell title={<>Privacy <em className="text-gold">Policy.</em></>} updated="July 11, 2026">
      <p>
        Better Trader (&ldquo;we&rdquo;, &ldquo;us&rdquo;) is a trading journal for Indian options and
        futures traders that works over WhatsApp. This policy explains what data we collect, why we
        collect it, who processes it on our behalf, and the choices you have. The short version: we
        collect only what the journal needs to work, we never sell your data, and every WhatsApp
        message we send you is something you explicitly opted in to.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Account details</strong> — your name, email address, WhatsApp number, and the name
          of the broker you trade with (chosen from a list; we never connect to your broker or see
          your broker credentials). Your password is stored only as a salted scrypt hash — we cannot
          read it.
        </li>
        <li>
          <strong>Journal content</strong>{" "}— the trade messages, notes, and screenshots you send the
          bot, and the structured journal entries we create from them (instrument, strike, lots,
          entry/exit, P&amp;L, setup, conviction).
        </li>
        <li>
          <strong>Service data</strong> — message timestamps and delivery status, and your IP address
          during signup and login, kept briefly for rate limiting and abuse prevention.
        </li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To run your journal: parse the trades you send, sanity-check them, and store them.</li>
        <li>
          To message you on WhatsApp — only with your consent (see below): verification codes,
          replies to your messages, an optional pre-market check-in, post-market debrief, and a
          weekly scorecard.
        </li>
        <li>To keep the service safe: rate limiting, abuse prevention, and failure alerts.</li>
      </ul>
      <p>
        We do <strong>not</strong> sell or rent your data, use it for third-party advertising, or
        give investment advice based on it.
      </p>

      <h2>WhatsApp messaging &amp; consent</h2>
      <p>
        Better Trader messages you on WhatsApp only after you explicitly opt in by ticking the
        consent checkbox on the signup form and proving you own the number by entering the one-time
        code we send to it. We keep a per-account record of when that consent was given.
      </p>
      <p>
        You can pause all proactive messages (check-ins and scorecards) at any time by texting{" "}
        <strong>STOP</strong> to the bot, and resume them by texting <strong>START</strong>. Replies
        to messages you send us are unaffected. Messages are delivered through the WhatsApp Business
        Platform operated by Meta; your use of WhatsApp itself is governed by{" "}
        <a href="https://www.whatsapp.com/legal/privacy-policy" rel="noopener noreferrer" target="_blank">
          WhatsApp&rsquo;s privacy policy
        </a>
        .
      </p>

      <h2>Who processes your data</h2>
      <p>We use a small set of infrastructure providers to run the service:</p>
      <ul>
        <li>
          <strong>Meta (WhatsApp Business Platform)</strong> — delivers messages between you and the
          bot.
        </li>
        <li>
          <strong>Supabase</strong> — hosts our database (accounts and journal entries).
        </li>
        <li>
          <strong>Vercel</strong> — hosts the website and bot backend.
        </li>
        <li>
          <strong>AI parsing providers (Anthropic, OpenRouter)</strong> — the text of a trade message
          is sent to an AI model solely to extract the trade fields (instrument, strike, prices,
          lots). We send only what is needed for parsing.
        </li>
      </ul>

      <h2>Retention &amp; deletion</h2>
      <ul>
        <li>Your account and journal are kept for as long as your account is active.</li>
        <li>Pending signup verifications expire and are deleted within minutes.</li>
        <li>Rate-limiting records are deleted within a day.</li>
        <li>
          You can request a copy of your journal or full deletion of your account and data at any
          time by writing to us at the contact below. We honour deletion requests within 30 days.
        </li>
      </ul>

      <h2>Security</h2>
      <p>
        All traffic is encrypted in transit (HTTPS). Passwords are stored as salted scrypt hashes and
        verification codes as keyed hashes — neither is ever stored in plain text. Database access
        from the bot uses locked-down service credentials, and the database accepts no anonymous
        reads or writes.
      </p>

      <h2>Your rights</h2>
      <p>
        You may request access to, correction of, export of, or deletion of your personal data, and
        you may withdraw WhatsApp messaging consent at any time (text STOP, or delete your account).
        We serve users in India and aim to follow the Digital Personal Data Protection Act, 2023.
      </p>

      <h2>Eligibility</h2>
      <p>Better Trader is for adults. You must be 18 or older to use it.</p>

      <h2>Changes</h2>
      <p>
        If this policy changes materially, we will update this page and note the new date above.
        Continued use after a change means you accept the updated policy.
      </p>

      <h2>Contact</h2>
      <p>
        Questions, data requests, or grievances: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
      </p>
    </LegalShell>
  );
}
