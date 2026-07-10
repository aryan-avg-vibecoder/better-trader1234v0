import type { Metadata } from "next";
import { LegalShell, SUPPORT_EMAIL } from "@/components/site/legal-shell";

export const metadata: Metadata = {
  title: "Terms of Service — Better Trader",
  description: "The terms that govern your use of the Better Trader journal and its WhatsApp bot.",
};

export default function TermsPage() {
  return (
    <LegalShell title={<>Terms of <em className="text-gold">Service.</em></>} updated="July 11, 2026">
      <p>
        These terms govern your use of Better Trader — the website and the WhatsApp journaling bot
        (together, the &ldquo;Service&rdquo;). By creating an account or messaging the bot, you agree
        to them. If you do not agree, please don&rsquo;t use the Service.
      </p>

      <h2>What Better Trader is (and isn&rsquo;t)</h2>
      <p>
        Better Trader is a <strong>trading journal</strong>: you tell it the trades you already made,
        and it logs them, computes your statistics, and nudges you to reflect. It is currently in
        beta and free to use; paid plans may be introduced later with notice.
      </p>
      <p>
        <strong>It is not financial advice.</strong>{" "}Better Trader is not a SEBI-registered
        investment adviser, research analyst, or broker. The Service never gives buy/sell calls,
        price targets, or recommendations, and nothing it sends you — including P&amp;L
        calculations, market sanity checks, statistics, or coaching lines — is investment advice or
        a solicitation to trade. Trading in derivatives involves substantial risk of loss; decisions
        and their outcomes are entirely yours.
      </p>

      <h2>Accuracy of journal data</h2>
      <p>
        Parsed trades, lot sizes, live index levels, and P&amp;L figures are computed on a
        best-effort basis and may be wrong, stale, or unavailable (exchanges revise lot sizes;
        market-data feeds hiccup; AI parsing can misread a message). Review what the bot logs —
        your broker&rsquo;s contract note is the authoritative record of your trades.
      </p>

      <h2>Eligibility &amp; your account</h2>
      <ul>
        <li>You must be 18 or older.</li>
        <li>
          You must sign up with accurate details and a WhatsApp number you own — signup verifies
          this with a one-time code.
        </li>
        <li>Keep your password confidential; you are responsible for activity on your account.</li>
      </ul>

      <h2>WhatsApp messaging</h2>
      <p>
        With your signup consent, the Service sends you messages on WhatsApp: verification codes,
        replies to your messages, and optional journal nudges (pre-market check-in, post-market
        debrief, weekly scorecard). Text <strong>STOP</strong> to the bot to pause the nudges and{" "}
        <strong>START</strong>{" "}to resume. Delivery depends on Meta&rsquo;s WhatsApp platform and
        your connectivity; we can&rsquo;t guarantee any message arrives at a particular time.
      </p>

      <h2>Acceptable use</h2>
      <ul>
        <li>Don&rsquo;t use the Service for anything unlawful.</li>
        <li>Don&rsquo;t probe, overload, scrape, or attempt to break the Service or its security.</li>
        <li>Don&rsquo;t send abusive content or other people&rsquo;s personal data to the bot.</li>
      </ul>

      <h2>Your content</h2>
      <p>
        Your journal is yours. You grant us the limited licence needed to operate the Service —
        storing your messages, sending their text to an AI model to extract trade fields, and
        computing statistics from your entries. See the{" "}
        <a href="/privacy">Privacy Policy</a> for how data is handled and deleted.
      </p>

      <h2>Beta service, as-is</h2>
      <p>
        The Service is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without
        warranties of any kind. We may change, suspend, or discontinue features (or the Service)
        while in beta. We may suspend or terminate accounts that break these terms; you may stop
        using the Service and request deletion at any time.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the maximum extent permitted by law, Better Trader is not liable for trading losses, lost
        profits, or any indirect, incidental, or consequential damages arising from your use of the
        Service, including losses caused by inaccurate journal data, missed or delayed messages, or
        downtime. Our total liability for any claim is limited to the amount you paid us for the
        Service in the 12 months before the claim (currently zero while the Service is free).
      </p>

      <h2>Governing law</h2>
      <p>
        These terms are governed by the laws of India, and disputes are subject to the exclusive
        jurisdiction of the competent courts in New Delhi, India.
      </p>

      <h2>Changes</h2>
      <p>
        If these terms change materially, we will update this page and note the new date above.
        Continued use after a change means you accept the updated terms.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about these terms: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
      </p>
    </LegalShell>
  );
}
