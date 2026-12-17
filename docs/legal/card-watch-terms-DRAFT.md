# Restored Rarity TCG: Card Watch Terms, Disclaimer, Privacy, Paid Membership, Disputes and Referral Terms (DRAFT)

**Status: DRAFT for Scott's review. Prepared by Leroy (compliance) on Dec 17, 2026 for RR-025.** This is research and drafting, not legal advice. Nothing goes live without Scott's OK, and a licensed Texas attorney should review before launch (see the flags in Part C).

**Source checked:** draft PR #26 ("Add Card Watch page and unapplied Supabase migration", branch \`cursor/card-watch-14cc\`), read-only on Dec 17, 2026. I did not change the repo, the PR, the database or the site, and I contacted no one.

---

## Part A. What the PR actually does (findings that shape the wording)

1. **The current page never says "stolen."** The PR's customer wording calls them "card postings." The only legal text on the page right now is a placeholder: "Terms: Browsing is free. Registration is $9.99 billed monthly." / "Disclaimer: Card Watch is a place to browse and post cards. A result is not guaranteed." / "Privacy: Public postings are limited to the card, the city and ZIP, and the date..." If Card Watch is publicly described as a **stolen** card registry, every listing implies a theft. That raises the defamation and false-report risk in item 5. Scott should decide whether the public page will use the word "stolen." The wording below assumes it will.
2. **Public listings match the brief.** The public read path (\`card_watch_browse\`, \`card_watch_public_postings\`, and \`public-list.js\`) returns only the card name, set, number, raw or slab, city, ZIP, posted date, and an internal id. Only approved posts are returned. Cert numbers, emails, phones, street addresses and account names stay off it. The cert number is collected but kept on the poster's account.
3. **There are no card images.** The only upload is an optional profile **logo**, stored in a private \`card-watch-logos\` bucket and not shown publicly. The PR description says admin approval covers "content and image appropriateness," but there's no image field on posts. The privacy wording below covers images only if they're added later.
4. **Posts can be saved while payment is pending.** The post form says "You can post while payment is pending." Also, the PR's open questions say public sign-ups are off today, so "Create account" can't finish yet.
5. **There is no cancel flow.** There's no cancel button, account-cancellation link, or Stripe customer-portal link anywhere in \`card-watch/app.js\`. Membership status changes only through the webhook (\`customer.subscription.updated\` / \`.deleted\`).
6. **There's no consent or terms checkbox.** The registration review step shows "Billed monthly" and has a "Create account" button, but no auto-renewal disclosure next to the consent, no unchecked consent box, and no agreement to terms. Stripe Checkout isn't wired up yet, so the disclosure could still go there. It has to appear before billing information is collected.
7. **Referral credit can be earned before anyone pays.** \`card_watch_record_referral\` runs at registration. It gives the referrer 5% as soon as the referred person signs up, and the new account starts as "pending payment." Separately, \`card_watch_earn_referral\` also credits the owner of a referral code entered on a **submission** (one credit per submission). Self-referral by the same user id is blocked, but duplicate accounts with different emails aren't.
8. **"No cap" is real.** \`discount_cap_pct\` defaults to null. With no cap, the total is 10% plus the full banked credit balance. The code already supports a cap: a saved number limits the total.
9. **Priority placement is silent.** "Priority is used only to sort." Priority posts move to the top of results, and no "Promoted" or "Sponsored" label is shown.
10. **"Nationwide promotion" doesn't appear to do anything yet.** The \`nationwide\` and \`nationwide_until\` columns are stored, but I found no query that uses them. Any approved post can already be found with the nationwide browse option, which anyone can use. Selling "nationwide promotion" that adds no visibility is a misleading-claim risk.
11. **Alerts are shown on the account page.** Notices appear on the Alerts page when the member is signed in. The PR lists "how match notices are sent" as [to confirm], so it's unclear whether alert emails will be sent.

---

## Part B. Draft wording (ready to paste, with [brackets] for unknowns)

### 1. Card Watch Terms of Use

> **Card Watch Terms of Use**
> Effective [date]. These terms cover Card Watch at restoredraritytcg.com/card-watch/, run by [legal entity name] doing business as Restored Rarity TCG ("Restored Rarity," "we," "us"). They add to our [main Terms & Conditions](/#terms), which still apply to Restored Rarity services.
>
> **1. What Card Watch is.** Card Watch is an online notice board where members post trading cards they report as stolen or missing, and anyone can browse those posts for free. We host posts that members write. We do not investigate posts, verify ownership, or decide who owns a card. Card Watch is not law enforcement, a court, or a recovery service.
>
> **2. Eligibility.** You must be at least 18 years old to register, post, buy a membership or add-on, or use referral credits. By registering, you confirm that you are 18 or older and that the information you give us is accurate. If you register for a shop, you confirm that you are allowed to act for that shop.
>
> **3. Accounts.** Keep your password private and tell us right away at [contact email] if you think someone else used your account. You are responsible for activity on your account. One person or shop should keep one account.
>
> **4. Your posts.** You are responsible for what you post. By posting, you confirm that:
> - the report is true and accurate to the best of your knowledge;
> - you own the card, or you are the owner's authorized representative (for example, a shop reporting for a customer with the customer's permission);
> - you have filed, or will file, a report with local law enforcement if the card was stolen; and
> - you will update or remove your post if the card is found, recovered, or turns out not to have been stolen.
>
> **5. Prohibited content and conduct.** Do not post or do any of the following on Card Watch:
> - name, identify, or accuse any person, seller, shop, or business of theft or any other wrongdoing, or include details that would let others identify them;
> - include personal information about anyone, such as names, photos of people, phone numbers, email addresses, street addresses, social media handles, license plates, or ID numbers;
> - try to find, contact, confront, follow, threaten, or harass anyone, or encourage anyone else to do so;
> - post false, misleading, retaliatory, or abusive reports;
> - post content that is obscene, hateful, illegal, or infringes someone else's rights;
> - scrape, copy, or reuse Card Watch data to build another list or to target people; or
> - interfere with the site or try to get around its security or review process.
>
> **If your card was stolen, report it to your local police or sheriff's office.** Do not confront anyone yourself. If you see a card you believe is yours, contact law enforcement and use our "Report this listing" form. Do not contact the poster or a suspected person on your own.
>
> **6. License to your content.** You keep ownership of what you post. You give Restored Rarity a non-exclusive, worldwide, royalty-free license to host, display, reproduce, and format your posts and profile information to run and promote Card Watch, and to keep records of them for moderation, disputes, and legal compliance. This license ends when your content is deleted, except for copies we must keep for a dispute, a legal request, or backups that are deleted on a normal schedule.
>
> **7. Review, moderation, and removal.** An admin reviews each post for content before it appears. Review checks whether a post follows these terms. It is not a check that the report is true. We may reject, hide, edit formatting of, or remove any post, and suspend or close any account, at any time and for any reason, including a dispute (see "Disputed and false reports"). We are not required to monitor every post.
>
> **8. Platform role.** Posts come from members, not from Restored Rarity. We do not adopt members' posts as our own statements. [ATTORNEY REVIEW: whether and how to mention 47 U.S.C. §230. Section 230(c)(1) says a provider of an interactive computer service is not treated as the publisher or speaker of information provided by another content provider, and §230(c)(2) protects good-faith removal of objectionable material. It does not cover content the site itself creates or develops, federal criminal law, or intellectual property claims. How much it protects a site that charges to post and reviews posts is a question for counsel. We recommend not promising users any particular legal outcome.]
>
> **9. No affiliation.** Restored Rarity TCG and Card Watch are not affiliated with, endorsed by, or sponsored by PSA, CGC, BGS (Beckett), or TAG, or by any law enforcement agency. Grading company names are used only to identify cards.
>
> **10. Paid features.** Membership and add-on purchases are covered by the "Card Watch Membership and Add-On Terms" below. Referral credits are covered by the "Card Watch Referral Credit Terms" below.
>
> **11. Disclaimer of warranties.** Card Watch is provided "as is" and "as available." To the fullest extent the law allows, we disclaim all warranties, express or implied, including accuracy, reliability, availability, and fitness for a particular purpose. We do not promise that any post is accurate, that any card will be found or recovered, or that the service will be uninterrupted or error-free.
>
> **12. Limitation of liability.** To the fullest extent the law allows, Restored Rarity and its owner will not be liable for indirect, incidental, special, consequential, or punitive damages, or for lost profits, lost cards, or actions you take based on a post. Our total liability for any claim about Card Watch will not be more than the amount you paid us for Card Watch in the [12] months before the claim, or [$100] if you paid nothing. Some states do not allow certain limits, so some of these limits may not apply to you. [ATTORNEY REVIEW: enforceability and DTPA interaction.]
>
> **13. Indemnity.** If someone makes a claim against Restored Rarity because of your post, your breach of these terms, or your violation of law or of someone else's rights, you agree to cover our reasonable losses, costs, and attorney's fees arising from that claim. [ATTORNEY REVIEW]
>
> **14. Governing law.** These terms are governed by Texas law, without regard to conflict-of-law rules.
>
> **15. Disputes.** [OPTION A: Any dispute will be resolved in the state or federal courts located in [county], Texas, and you and we agree to that venue.] [OPTION B: Any dispute will be resolved by binding individual arbitration administered by [provider] under its consumer rules, except that either party may bring an individual claim in small claims court. Class actions are waived.] [OPTION C: Before filing, the parties will try in good faith to resolve the dispute informally for [30] days after written notice to [contact email].] [ATTORNEY REVIEW: choose one, and check the arbitration clause's consumer-fairness terms.]
>
> **16. Changes.** We may update these terms. If a change is material, we will post the new version with a new effective date and, for members, email notice at least [30] days before it takes effect. Continuing to use Card Watch after that means you accept the change. Changes to paid membership terms will follow the notice rules in the membership terms.
>
> **17. Contact.** [legal entity name], [mailing address], [contact email], [phone].

---

### 2. Disclaimer: user-reported, unverified listings

**Short banner (top of Card Watch and on each listing):**

> **Listings are posted by users and are not verified.** Restored Rarity does not investigate reports or confirm ownership or theft, and does not promise that any card will be found or recovered. Card Watch is not law enforcement. If a card was stolen, report it to your local police.

**Full disclaimer (legal section and a link from the banner):**

> **About Card Watch listings**
> Card Watch listings are written and submitted by members. Restored Rarity reviews posts only to check that they follow our content rules. We do not investigate any report, check whether a card was stolen, or confirm who owns a card. A listing is not a finding that any card was stolen, and it is not an accusation against any person or business.
>
> Listings may be wrong, out of date, mistaken, or disputed. A card may have been sold, lost, or recovered without the listing being updated. Do not buy, sell, hold, refuse, or confront anyone based only on a Card Watch listing.
>
> Restored Rarity does not promise that any card will be found, identified, or recovered, or that using Card Watch will lead to any result.
>
> Card Watch is not a law enforcement agency, and using it is not a substitute for reporting a theft to the police. If your card was stolen, file a report with your local police or sheriff's office. If you believe a listing is wrong, use "Report this listing."
>
> Restored Rarity TCG is not affiliated with PSA, CGC, BGS (Beckett), or TAG.

---

### 3. Privacy wording for Card Watch

> **Card Watch Privacy Notice** (part of the [Restored Rarity Privacy page](/privacy/))
> Last updated [date].
>
> **What we collect**
> - **Account:** whether you register as a shop or an individual, your name or shop name, email address, password (handled by our sign-in provider), and your city and ZIP. We do not ask for a phone number or street address.
> - **Payment:** payments are processed by Stripe. We do not see or store your full card number. We keep Stripe customer and subscription IDs and your payment status (pending, active, lapsed, or canceled).
> - **Posts:** card name, set, number, raw or slab, cert number (kept private on your account), city, ZIP, date, review status, and any add-ons you bought.
> - **Images:** [If you upload a profile logo, we store it in a private folder for your account. It is not shown publicly.] [Add card-photo wording only if card images are added.]
> - **Profile:** an optional bio and logo, your referral code, and your member discount code.
> - **Alerts:** the cards you choose to watch and the area you choose (ZIP, region, or nationwide).
> - **Referrals and credits:** referral codes used, credits earned, and credits applied to orders.
> - **Disputes:** information you send when you report a listing, including any police report number you choose to share.
> - **Technical:** basic server logs kept by our hosting and database providers. [Confirm whether any analytics run on Card Watch.]
>
> **What is public**
> Public listings show only the card (name, set, number, raw or slab), the city and ZIP, and the date posted. Your email, name, logo, cert number, and account details are not shown on public listings.
>
> **How we use it**
> To run Card Watch, review posts, handle disputes, process payments, send alerts and account emails, apply discounts and credits, prevent fraud and abuse, and comply with law.
>
> **Who we share it with**
> - Service providers that help us run the site, such as Stripe (payments), Supabase (database and sign-in), and our hosting provider.
> - Law enforcement or others when we receive a valid legal request, such as a subpoena, court order, or warrant, or when we believe in good faith that disclosure is needed to prevent harm or comply with law. [ATTORNEY REVIEW: standard for voluntary disclosure.]
> - We do not sell Card Watch personal information. [Confirm.]
>
> **How long we keep it**
> We keep account information while your account is open. After you close your account, we delete or de-identify it within [__ days], except records we must keep for taxes, payment disputes, fraud prevention, or legal claims, which we keep for [__ ]. Removed or disputed posts may be kept for [__ ] to handle disputes. [Retention periods to confirm. The live privacy page also lists retention as "[to confirm]."]
>
> **Your choices**
> You can update your profile, remove your posts, turn off alerts, and close your account [by ___ / by emailing [contact email]]. You can ask what we hold about you, or ask us to correct or delete it, by emailing [contact email]. We may need to verify your identity. Some records may be kept where the law requires or allows it.
>
> **Children**
> Card Watch accounts are for people 18 and older. We do not knowingly collect personal information from children.
>
> **Contact**
> [legal entity name], [contact email], [phone].

**Privacy-law applicability notes (for Scott, not for the page):**
- **Texas Data Privacy and Security Act (Bus. & Com. Code ch. 541).** §541.002(a) applies the chapter only to a person that meets all three conditions: it does business in Texas or serves Texas residents, it processes or sells personal data, **and** it "is not a small business as defined by the United States Small Business Administration," except that §541.107 still applies to small businesses. §541.107 says a small business "may not engage in the sale of personal data that is sensitive data without receiving prior consent." So a small business is mostly outside the TDPSA, but it still can't sell sensitive data without consent. Restored Rarity is very likely an SBA small business, but I did not confirm its revenue or the SBA size standard for its industry. **Don't sell Card Watch data.** [Confirm small-business status.]
- **CCPA.** A for-profit business is covered only if it meets at least one threshold in Civ. Code §1798.140(d)(1): (A) annual gross revenue over $25,000,000, adjusted for inflation; (B) buying, selling, or sharing personal information of 100,000 or more consumers or households a year; or (C) getting 50% or more of annual revenue from selling or sharing personal information. The California Privacy Protection Agency lists the adjusted (A) amount as $26,625,000 for 2025–2026 and **$28,488,750 effective Jan 1, 2027**. Restored Rarity is very unlikely to meet any threshold, but confirm (B) and (C), which depend on data practices, not just revenue.
- **CAN-SPAM.** Alert emails that only tell a member about a match to a card they chose to watch are likely "transactional or relationship messages" (15 U.S.C. §7702(17) covers delivering services the recipient is entitled to receive, and notices about a membership or account). Promotional emails, such as upsells, referral pushes, or add-on offers, are commercial. Commercial email needs a working opt-out honored within 10 business days, a valid physical postal address, and no deceptive headers or subject lines (15 U.S.C. §7704(a)). Keep alerts free of promotional content so they don't become commercial. The 10-business-day period is from the FTC CAN-SPAM guidance as I understand it; I could not load that FTC page this session, so treat the day count as [UNVERIFIED this session].

---

### 4. Paid membership and add-on terms

**Disclosure shown right before checkout, next to the consent box:**

> **Card Watch membership: $9.99 per month, billed monthly.** Your membership renews automatically every month at $9.99 (plus any applicable tax) until you cancel. You can cancel anytime online in your account under [Membership → Cancel], or by emailing [contact email]. If you cancel, your membership stays active until the end of the month you already paid for, and you won't be charged again. [Refund choice: see below.] By checking the box, you agree to these automatic renewal terms and to the Card Watch Terms.

**Affirmative consent checkbox (unchecked by default, required before payment):**

> ☐ I agree that my Card Watch membership costs $9.99 per month and **renews automatically each month until I cancel**, and I agree to the [Card Watch Terms] and [Membership and Add-On Terms].

Store a record of each consent: user id, date and time, the terms version, and the exact disclosure text shown. California requires keeping proof of affirmative consent for at least 3 years, or 1 year after the contract ends, whichever is longer (Bus. & Prof. Code §17602(a)(6)).

**Add-on disclosure (priority placement / nationwide promotion):**

> **[Priority placement / Nationwide promotion]** for this post: [Day to day: $1.25 per day for [n] days, total $[x]] / [5 days: $4.99] / [15 days: $13.99] / [30 days: $25.99]. This is a one-time payment for the period you choose. It does not renew automatically. The period starts when the post is approved [or when payment is confirmed, if later]. [Describe exactly what the add-on does.]

**Full membership and add-on terms:**

> **Card Watch Membership and Add-On Terms**
>
> **1. Membership.** A Card Watch membership costs $9.99 per month, billed monthly through Stripe. It includes posting, alerts, and the member discount code while the membership is active. Browsing stays free.
>
> **2. Automatic renewal.** Your membership renews automatically each month, and your payment method is charged $9.99 (plus any applicable tax) at the start of each billing month, until you cancel.
>
> **3. How to cancel.** You can cancel online at any time: sign in, open [Account → Membership], and select **Cancel membership**. You can also cancel by emailing [contact email] [or calling [phone]]. Canceling online takes no more steps than signing up did, apart from signing in. We will email you a confirmation when your cancellation is processed.
>
> **4. When cancellation takes effect.** After you cancel, you won't be charged again. Your membership and its benefits stay active until the end of the billing month you already paid for. [OPTION: or end immediately on cancellation.]
>
> **5. Failed payments.** If a renewal payment fails, we may retry it and will email you. If it isn't fixed, the membership becomes lapsed, and member benefits stop until payment is made.
>
> **6. Refunds for membership.** [OPTION A: Membership fees are non-refundable. You can cancel anytime to stop future charges, and you keep access until the end of the paid month.] [OPTION B: You may cancel within [__] days of your first charge for a full refund of that charge. After that, membership fees are non-refundable.] [OPTION C: We refund the unused part of the current month on request.]
>
> **7. Add-ons.** Priority placement and nationwide promotion are one-time purchases for a set number of days. They are not subscriptions and do not renew. [Describe what each add-on does. Do not sell "nationwide promotion" until it gives buyers something beyond what free nationwide browsing already shows.]
>
> **8. Refunds for add-ons.** [OPTION A: Add-ons are non-refundable once the promotion period starts.] [OPTION B: Add-ons can be refunded before the promotion period starts.] If we reject a post before it is published, we will [refund the add-on in full / give a credit toward another post].
>
> **9. If a promoted post is removed or disputed.** If we hide or remove a promoted post because it broke the terms, was false, or was disputed and found to be improper, the promotion ends and [no refund is given / the unused days are refunded pro rata / a credit is given]. If we remove a promoted post by mistake, or Card Watch is unavailable for a significant part of the promotion period, we will [refund or extend the promotion].
>
> **10. Price changes.** We may change prices. For membership, we will email you at least [30] days before a new price applies to you. For members in California, notice of a fee change will be sent no less than 7 and no more than 30 days before it takes effect, with information on how to cancel. You can cancel before the new price applies. Add-on prices shown at purchase are the prices you pay.
>
> **11. Paid placement labels.** Posts that are shown first because of a paid add-on are labeled "[Promoted]" so viewers know the placement was paid for.
>
> **12. Member discount code.** While your membership is active, your member code gives [10%] off eligible Restored Rarity services when entered on the submission form. It cannot be combined with a [referral-code] discount. Referral credits are covered by the Referral Credit Terms.

**Auto-renewal law status (for Scott, not for the page):**
- **FTC ROSCA (15 U.S.C. §8403) is in force.** For internet sales with a negative option, it requires (1) clear and conspicuous disclosure of all material terms before billing information is collected, (2) express informed consent before charging, and (3) a simple way to stop recurring charges. Verified on Cornell LII.
- **The FTC "click-to-cancel" rule is not in force.** The 2024 amendments to the Negative Option Rule (89 FR 90476, Nov 15, 2024) were **vacated by the Eighth Circuit on July 8, 2025** (*Custom Commc'ns, Inc. v. FTC*, 142 F.4th 1060, 1074). On Feb 12, 2026, the FTC restored the rule to its earlier "prenotification" form (91 FR 6507), which covers plans like book-of-the-month clubs. Both facts come from an FTC Federal Register notice of Oct 14, 2026 (91 FR 65213). The current eCFR Part 425 is titled "Use of Prenotification Negative Option Plans" and cites 91 FR 6509. A March 2026 FTC press release about an advance notice of proposed rulemaking on negative option practices appeared in search results, but I couldn't open it, so any new rulemaking is [UNVERIFIED]. Build to ROSCA and the California ARL anyway.
- **California Automatic Renewal Law (Bus. & Prof. Code §17600 et seq.) applies to nationwide services that sell to Californians.** §17602 requires, among other things: clear and conspicuous renewal terms before purchase, close to the request for consent; affirmative consent; a retainable acknowledgment with the renewal terms, cancellation policy, and how to cancel; keeping consent records for 3 years or 1 year after termination, whichever is longer; and online cancellation for online sign-ups, through a prominently located link or button, or a pre-formatted termination email, without steps that obstruct or delay. It also requires notice of material changes, and notice of fee changes 7 to 30 days before they take effect. The amended provisions apply to contracts entered into, amended, or extended on or after July 1, 2025. I read §17602 on california.public.law, which says it was verified Dec 10, 2026. The official leginfo page returned 403.
- **Texas:** I found **no enacted Texas auto-renewal statute**. The only Texas bill that came up is HB 509 of the 90th Legislature (2027 session), which was only introduced and is not law. Don't cite a Texas auto-renewal statute. General Texas DTPA rules on deceptive practices still apply [not separately verified this session].

**Paid placement labels:** Priority placement moves paid posts to the top of results without any label (PR finding 9). Viewers can't tell that the order is paid. The FTC Act (15 U.S.C. §45(a)) bans deceptive acts or practices. Undisclosed paid placement in rankings can be misleading. The FTC's guidance on native advertising and deceptively formatted ads is the usual reference, but the FTC pages returned 404 this session, so that guidance is [UNVERIFIED]. **Recommendation:** label promoted posts "Promoted" or "Sponsored," visible in the list. Note that a label needs a public field the current public read path doesn't return, so DingDong would need to add it.

---

### 5. False, mistaken, or disputed stolen reports

**"Report this listing" form (link on every listing):**

> **Report this listing**
> Use this form if you think a listing is wrong, for example: you lawfully own the card; the card was lost, sold, or recovered; the listing describes the wrong card; or the listing breaks our rules.
> - Listing: [link or ID, filled in automatically]
> - Your name and email: [ ]
> - Why are you reporting it? ☐ I lawfully own this card ☐ The card was recovered, sold, or not stolen ☐ The listing names or identifies a person or business ☐ The listing shows personal information ☐ Other: [ ]
> - Explain: [ ]
> - Optional: police report number, or documents that support your report (such as a receipt or purchase record). Please hide unrelated personal details.
> - ☐ I confirm that what I say here is true to the best of my knowledge.
> We may contact you and the person who posted the listing. We share dispute information with law enforcement only on a valid legal request or as the law requires.

**Dispute and takedown procedure (terms wording):**

> **Disputed and false reports**
>
> **1. Who can dispute.** Anyone can report a listing. This includes a person who says they lawfully own the card, the person who posted it, someone named or identified in a listing, and law enforcement.
>
> **2. Temporary hiding.** When we receive a dispute that gives a reasonable basis to question a listing, we may hide the listing while we review it. Hiding a listing is not a decision about who owns the card or whether a report is true.
>
> **3. Information we may ask for.** We may ask the person who posted the listing, or the person disputing it, for supporting information, such as a police report number, proof of purchase, or the cert number. We do not require anyone to send ID documents unless needed, and we ask people to remove unrelated personal information.
>
> **4. Review and outcomes.** After review, we may:
> - restore the listing;
> - keep it hidden or remove it;
> - ask the poster to correct it;
> - mark it as resolved or recovered; or
> - suspend or close the poster's account.
>
> We aim to review disputes within [__ business days]. We will tell the poster and the person who reported the listing what we decided, when we can.
>
> **5. We do not decide ownership.** Restored Rarity does not decide who owns a card, whether a theft happened, or who is responsible. Those questions are for the people involved, law enforcement, and the courts.
>
> **6. Law enforcement.** If law enforcement contacts us with a valid legal request about a listing, we will respond as the law requires. We encourage anyone whose card was stolen to file a police report.
>
> **7. Repeat abuse.** We may suspend or close accounts that post false, retaliatory, or abusive reports, name or identify people, or misuse the dispute process.
>
> **8. Payments.** If a post is removed because it was false or broke the terms, membership fees and add-on fees for that post are [not refunded]. If we removed a post by mistake, we will [refund or restore it].
>
> **9. Never name suspects.** Listings must not name, identify, or accuse any person, seller, shop, or business. Posts that do will be rejected or removed.

**Defamation flag:** A public "stolen card" listing can imply that whoever has the card, or a seller or shop connected to it, has stolen goods. Even without a name, details like city, ZIP, date and cert number could let readers identify a person or business. A false statement that harms someone's reputation can support a defamation claim. Section 230 may limit Restored Rarity's liability for user posts, but its scope here is for counsel, and moderation choices can still draw complaints and legal demands. **Recommendation:** listings should never name individuals or businesses as suspects, and the post form should say so and block such text where practical. Today the post form has only card fields, city and ZIP, which helps. But the optional free-text profile **bio** (up to 500 characters) is a place names could appear. Keep the bio private, or review it. [ATTORNEY REVIEW: defamation, §230 scope, and dispute handling.]

---

### 6. Referral credit terms

> **Card Watch Referral Credit Terms**
>
> **1. Referral code.** Each member has a referral code that is different from the member discount code.
>
> **2. Qualifying referral.** A referral qualifies when a new Card Watch member who has never had a Card Watch account registers using your referral code **and pays for their first month of membership**. [Confirm. Today the PR credits the referrer at signup, before payment. Or: when a customer uses your referral code on a Restored Rarity submission [and pays for it].]
>
> **3. When credit is earned.** The 5% credit is added to your account when the referral qualifies. Each referred member earns one credit, and each qualifying submission earns one credit.
>
> **4. What the credit is.** Each qualifying referral earns a 5% credit on eligible Restored Rarity services. Credits are a discount only. They have no cash value, cannot be exchanged for cash, refunded, or transferred, and cannot be sold.
>
> **5. How credits apply.** Banked credits apply when you enter your member discount code on the Restored Rarity submission form, and they are added on top of the 10% member discount. **The total discount on any order, including the member discount and all referral credits, will not be more than [CAP]%.** Credits above the cap stay banked for a later order. [Recommended cap: for example, 25% or 30%. Scott to decide.]
>
> **6. Expiration.** Credits [do not expire while your membership is active / expire [__] months after they are earned]. If your membership ends, unused credits [are forfeited / stay available for [__] days].
>
> **7. Fraud and self-referral.** You may not refer yourself, create extra or fake accounts, use someone else's identity or payment method, or use spam, misleading claims, or paid ads on our brand name to get referrals. We may cancel credits earned through fraud or abuse and close the accounts involved.
>
> **8. Telling people about your referral.** If you post about Card Watch or share your referral code publicly and you earn credits for referrals, say so clearly, for example: "I earn a discount credit if you join with my code."
>
> **9. Changes.** We may change or end the referral program, including credit amounts and the cap, with [30] days' notice to members. Credits already earned will be [honored under the terms in effect when earned for [__] days].
>
> **10. Member discount.** The 10% member discount works only while your membership is active and cannot be combined with a [referral-code] discount.

**Uncapped stacking risk (FLAG):** 10% plus unlimited 5% credits has no ceiling. 18 credits make the total 100%, so the service is free. More credits would push it past 100%. Nothing in the draft stops that, because \`discount_cap_pct\` is null. A shop or group could also farm credits through many small sign-ups, especially while credit is earned at signup before payment. **Recommend a cap** on the total discount per order (for example, [25]% or [30]%), and crediting only after the referred member's first successful payment. The database already supports a cap value.

**FTC endorsement disclosure:** 16 CFR §255.5 says a material connection between an endorser and the seller, including discounts or the possibility of a benefit, must be disclosed clearly and conspicuously when the audience wouldn't expect it. If members post their codes on social media, they should disclose that they earn credits. Section 8 above covers this.

**Unredeemed credits:** Texas stored-value-card rules (Bus. & Com. Code §604.001; Prop. Code §72.1016) define a stored value card as a prefunded record, bought for money, whose value goes down when redeemed. A percentage discount credit earned for free doesn't appear to fit that definition, but whether any unclaimed-property rule reaches these credits is [UNVERIFIED]. Keeping credits as non-cash discounts with a clear expiration or membership condition lowers this risk.

---

## Part C. Top risks and attorney-review flags

**Top risks (plain words):**
1. **Defamation and false reports.** Public "stolen" listings can imply a real person or shop has stolen goods. Keep names out, add a dispute and takedown process, and don't decide ownership.
2. **Uncapped referral stacking.** 10% plus unlimited 5% credits can reach or pass 100% off. Credits are also earned at signup before payment, which invites fake accounts.
3. **Auto-renewal compliance.** There's no cancel flow, no renewal disclosure next to consent, and no consent checkbox or consent record. ROSCA and the California ARL require these. The FTC click-to-cancel rule was vacated, but ROSCA and California law still apply.
4. **"Nationwide promotion" may sell nothing extra.** Anyone can already browse nationwide, and I found no code that uses the nationwide add-on. That could be a misleading claim.
5. **Undisclosed paid placement.** Priority posts are sorted first with no "Promoted" label.
6. **Vigilantism and safety.** A stolen-card registry can lead people to confront suspected thieves. The terms should ban this and point users to police. Consider whether posts should show the full ZIP, since city plus ZIP plus date narrows location.
7. **Mismatch between the page and the product.** The page says "postings" and doesn't mention theft. The placeholder legal text is thin. Restored Rarity is the paid host, so its own marketing claims ("helps continue and widen the search") should not imply recovery.
8. **Privacy gaps.** Retention periods are still [to confirm], there's no stated process for closing an account or deleting data, and the live privacy page still calls itself a draft.

**Attorney-review flags:**
- Defamation exposure, the scope of 47 U.S.C. §230 for a paid, moderated registry, and the dispute and takedown procedure.
- Limitation of liability, indemnity, and dispute resolution (court vs. arbitration), including Texas DTPA interaction.
- Auto-renewal disclosures, consent records, and online cancellation under ROSCA and California Bus. & Prof. Code §17602.
- Law-enforcement disclosure standard and data retention.
- Whether "nationwide promotion" and priority placement claims are accurate and adequately labeled.
- Refund terms for removed posts and promotions.

---

## Sources

Verified means I opened the page this session and read the cited text.

| Source | URL | Status |
|---|---|---|
| PR #26 page and files (read-only) | https://github.com/restoredraritytcg-hub/restoredraritytcg/pull/26 ; raw files on branch cursor/card-watch-14cc (card-watch/app.js, card-watch/public-list.js, supabase/2026-12-17_card_watch.sql, checkout and webhook functions) | Verified (read through the GitHub connector and raw URLs) |
| Texas Bus. & Com. Code ch. 541 (TDPSA), §§541.002, 541.107 | https://tcss.legis.texas.gov/resources/BC/htm/BC.541.htm | Verified |
| CCPA "business" thresholds, Civ. Code §1798.140(d) | https://california.public.law/codes/civil_code_section_1798.140 | Verified |
| CPPA updated CCPA monetary thresholds (eff. Jan 1, 2027) | https://cppa.ca.gov/regulations/cpi_adjustment.html | Verified |
| ROSCA, 15 U.S.C. §8403 | https://www.law.cornell.edu/uscode/text/15/8403 | Verified (Cornell LII copy; uscode.house.gov returned 404) |
| FTC Negative Option Rule vacated; restored Feb 12, 2026 (FTC PRA notice, Oct 14, 2026, 91 FR 65213) | https://www.govinfo.gov/content/pkg/FR-2026-10-14/html/2026-20971.htm | Verified |
| Current eCFR 16 CFR Part 425 (prenotification rule) | https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-16?part=425 | Verified |
| California ARL, Bus. & Prof. Code §17602 | https://california.public.law/codes/business_and_professions_code_section_17602 | Verified on a mirror (says verified Dec 10, 2026). Official leginfo page returned 403 |
| Texas HB 509 (90th Leg., introduced) subscription contracts | https://capitol.texas.gov/tlodocs/90R/billtext/html/HB00509I.HTM | Verified as an introduced bill only, not law |
| 47 U.S.C. §230(c) | https://www.law.cornell.edu/uscode/text/47/230 | Verified (Cornell LII copy) |
| CAN-SPAM, 15 U.S.C. §7704(a)(5) | https://www.law.cornell.edu/uscode/text/15/7704 | Verified |
| CAN-SPAM definitions, 15 U.S.C. §7702(17) | https://www.law.cornell.edu/uscode/text/15/7702 | Verified |
| FTC CAN-SPAM compliance guide | https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business | Page loaded, but the body text didn't render. 10-business-day opt-out period [UNVERIFIED this session] |
| 16 CFR Part 255 (Endorsement Guides), §255.5 | https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-16?part=255 | Verified |
| FTC Act §5, 15 U.S.C. §45(a) | https://www.law.cornell.edu/uscode/text/15/45 | Verified |
| FTC native advertising / deceptively formatted ads guidance | https://www.ftc.gov/business-guidance/resources/native-advertising-guide-businesses | Not verified (404) |
| Texas Bus. & Com. Code §604.001 (stored value card) | https://texas.public.law/statutes/tex._bus._and_com._code_section_604.001 | Verified |
| Texas Prop. Code §72.1016 (stored value card abandonment) | https://texas.public.law/statutes/tex._prop._code_section_72.1016 | Verified |
| Live Restored Rarity privacy page | https://restoredraritytcg.com/privacy/ | Verified (retention "[to confirm]"; page marked draft) |
| Eighth Circuit opinion, Justia / Washington Post copy | https://law.justia.com/cases/federal/appellate-courts/ca8/24-3388/24-3388-2025-07-08.html | Not opened (403 / download failed). Vacatur confirmed through the FTC Federal Register notice instead |
| FTC March 2026 negative option ANPR press release | (search result only) | [UNVERIFIED] |
