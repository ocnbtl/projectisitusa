import { IllustratedIntro } from "@/components/editorial-art";
import { PrivacyControls } from "@/components/site-analytics";
import type { Metadata } from "next";
import styles from "@/components/participation/participation.module.css";
import { SUPPORT_DESTINATIONS } from "@/content/support-destinations";

export const metadata: Metadata = {
  title: "Privacy | ISITUSA",
  alternates: { canonical: "https://isitusa.com/privacy" },
};
export default function Page() {
  const { contactEmail, contactVerifiedAt } = SUPPORT_DESTINATIONS.cardSupport;
  return <main id="main-content" className={styles.page}>
    <IllustratedIntro subject="custody"><header className={styles.intro}><h1>Your information, handled with care.</h1><p>We use information to operate ISITUSA, improve the atlas and respond when you choose to get involved. Here is what that means for you.</p></header></IllustratedIntro>
    <div className={styles.prose}>
      <h2>Analytics</h2>
      <p>We use optional analytics to understand how people explore the atlas and where they run into trouble. You can use the atlas with all of these settings turned off.</p>
      <p>Which settings start automatically depends on your region. Where permitted, site analytics, heatmaps and masked session replay can start when you visit the atlas. In Canada, in certain U.S. states and when we can’t determine your U.S. state, replay stays off until you turn it on. If we can’t determine your country or your region requires prior permission, all three start off. We respect saved opt-outs, Do Not Track, Global Privacy Control and staff exclusions.</p>
      <PrivacyControls />
      <details>
        <summary className="text-link">What we collect</summary>
        <p>Google Analytics uses cookies to count visits, see where readers found us, and measure actions such as opening a source. PostHog site analytics is optional and uses random browser and visit IDs. It can count public link clicks, browser families and broad traffic sources, such as a search engine or social network. It omits full browser strings, referring pages and raw campaign values. When site analytics is enabled, Sentry receives a fixed error label if a public research, map or species file fails to load or verify, or if the ZIP lookup service fails. The report omits the page address, ZIP code, county, search terms and browser identifiers.</p>
        <p>A random ID saved in your browser helps us count return visits. It stays there until you turn off site analytics or clear your browser data. A visit ends after 30 minutes of inactivity or 24 hours.</p>
        <p>When site analytics is on, public page views may include your approximate city, state or region, and country, even if replay is off. Our host estimates this from your internet connection. The estimate can be wrong and doesn’t depend on the county or ZIP code you look up. We leave your IP address out of the page view.</p>
        <p>When site analytics and masked session replay are both on, we can link a new recording to the same visit. This helps us spot problems, such as a button that doesn’t respond when you tap it. Through the visit and your browser’s random ID, we can see which public pages you viewed, whether your browser has visited before and, when available, your approximate location. The location estimate comes from the page view. Turning either setting off stops new links and discards recordings waiting to be sent. Recordings made while site analytics was off stay separate.</p>
        <p>We also count rapid repeated clicks on public controls and types of unhandled script errors to find problems with the site. These reports omit button text, error messages, stack traces and the exact position of clicks.</p>
        <p>We keep search terms, form details, precise locations, and private workspace activity out of analytics. Masked session replay is optional and limited to About, Brand, Approach, Data sources and Credits. Heatmaps are optional and limited to About, Brand and Approach. Heatmaps record pointer positions, interaction types and the width and height of the browser window rounded to the nearest 16 pixels. They exclude text, element identifiers, screen resolution and device model. Replay masks unreviewed text and inputs, skips forms, and is kept for 30 days.</p>
        <p>You can change your choices anytime. Turning analytics off stops future collection. Read the privacy policies for <a className="text-link" href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google</a> and <a className="text-link" href="https://posthog.com/privacy" target="_blank" rel="noreferrer">PostHog</a>.</p>
      </details>
      <h2>Contributing and contacting us</h2>
      <p>Stripe handles card contributions and recurring payments. We do not receive or store your card number. Authorized project staff can access the payment and contact information needed to support contributions. Giving does not subscribe you to emails, and we do not sell the personal information collected through contributions.</p>
      <p>If you request a refund, we use the contact and contribution details you provide to review your request and reply. Correspondence is retained as needed for that process, disputes and applicable recordkeeping. Cryptocurrency transfers may be publicly visible on their networks.</p>
      <h2>Community and team services</h2><p>Profile corrections are stored in our private review queue with the species, selected topics, suggested change and any source link you provide. They are visible only to authorized reviewers and are not published automatically. Please leave personal information out of suggestions. Cloudflare Turnstile helps protect the form against spam.</p>
      <p>Sighting reports are stored privately for identification and review. A separately approved public record includes only the identified species, county, date, and a reviewed summary. Precise location, contact information, original notes, and photographs are not automatically published. If you opt into referrals, our team may share your report and follow-up email with the appropriate agency or reporting program. Reports do not subscribe you to emails. The private team workspace uses invitation-only access, an authenticator and permissions appropriate to each role.</p>
      <p>Volunteer applications include the name, email, interests, skills, and availability you choose to share. Only authorized team managers can review them. We use these details to discuss a role, keep review notes, and arrange access if you join. Applications do not subscribe you to updates or create a public profile. Cloudflare Turnstile protects the form against spam. Contact us to withdraw an application or request removal; essential access and security records may be retained separately.</p>
      <h2>The services behind ISITUSA</h2>
      <p>Vercel and Cloudflare help deliver and protect the website. Stripe processes contributions, PostHog and Google support optional analytics, Resend delivers support messages, and Supabase supports the private workspace. These services receive the information needed for their role. Sighting originals are held in private Supabase storage for review and follow-up; contact us to request withdrawal or removal. Audit and research records may need to be retained separately.</p>
      <p>Read the privacy information from <a className="text-link" href="https://stripe.com/privacy" target="_blank" rel="noreferrer">Stripe</a>, <a className="text-link" href="https://resend.com/legal/privacy-policy" target="_blank" rel="noreferrer">Resend</a>, <a className="text-link" href="https://supabase.com/privacy" target="_blank" rel="noreferrer">Supabase</a>, <a className="text-link" href="https://vercel.com/legal/privacy-notice" target="_blank" rel="noreferrer">Vercel</a> and <a className="text-link" href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noreferrer">Cloudflare</a>.</p>
      <h2>Your choices and questions</h2>
      {contactVerifiedAt ? <p>Contact <a className="text-link" href={`mailto:${contactEmail}`}>{contactEmail}</a> to ask about information we hold or request access, correction or removal. Some financial and security records may need to be retained separately.</p> : <p>A verified contact route will be provided before additional services open.</p>}
      <p className={styles.hint}>ISITUSA is an independent initiative based in the United States. Updated December 16, 2026.</p>
    </div>
  </main>;
}
