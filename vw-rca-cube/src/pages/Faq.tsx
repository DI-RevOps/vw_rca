import { useMemo, useState } from "react";

/**
 * FAQ drawer (2026-10-20): the dashboard's ideas and metrics in plain words, searchable, opened from the top bar next to
 * the top bar. The Scorecard guide has the per-metric detail with worked examples; this page answers the "what does that
 * word mean" and "why is it like that" questions.
 */
type QA = { q: string; a: string };
type Group = { title: string; items: QA[] };

const GROUPS: Group[] = [
  {
    title: "Getting started",
    items: [
      { q: "What is this dashboard for?", a: "It shows how your book of clinics is doing against its goal, why it is ahead or behind, and which clinics to call to change that. Everything is built from orders, so a clinic only shows up when it has ordered." },
      { q: "What are the tabs?", a: "Today's agenda is your daily to-do list. My week plan turns the actions into a plan for your selling hours. This week, This month and This quarter show the book so far against its goal, each with its own scorecard. Custom uses the dates you pick. The Scorecard guide explains every dial and cell with examples." },
      { q: "What does \"data to Oct 18\" mean?", a: "It is the date of the latest order the dashboard has. Anything ordered after that is not counted yet." },
      { q: "Why do I only see my own clinics?", a: "A rep login is tied to one salesperson, so you see that rep's book and the company leaderboard (names and percentages only). Managers can have a login that opens any rep's book in the Rep view; ask the admin if you need one." },
      { q: "Where do I click to see the clinics behind a number?", a: "Almost any number is clickable: dial counts, scorecard cells, Great job counters, the gap branches and plan actions. You get the list of clinics, and clicking a clinic opens its card." },
    ],
  },
  {
    title: "The big ideas",
    items: [
      { q: "What is the baseline?", a: "What a clinic normally does: its average daily revenue over a reference period, weekday by weekday. By default that period is the best 91-day stretch of the year. Baseline is the yardstick for \"did they keep what they had\"." },
      { q: "What is the goal?", a: "The baseline plus a stretch. The company's yearly target is spread across the year the way each clinic's baseline is spread across weekdays, so a clinic's goal for a window is its baseline times a factor. For existing clinics the goal is never below the baseline." },
      { q: "What is the goal stretch, and the change vs baseline?", a: "The gap to goal has two parts. Change vs baseline is what really moved: actual minus baseline. Goal stretch is the extra the goal asks for above baseline. Add them and you get the shortfall or surplus against goal." },
      { q: "What does \"heading to\" mean?", a: "Where the window will finish if the rest of it goes like the weekdays so far, shaped by each weekday's usual weight (a Monday counts for more than a Sunday). It is a projection, not a promise." },
      { q: "What is the new-business goal?", a: "A separate slice of the yearly target for clinics that start ordering this year. By default it equals last year's revenue from new clinics, phased by last year's monthly shape (the company can set a different number). It is shown as its own line so the existing-clinic goal stays clean." },
      { q: "What is a window?", a: "The period a number covers: this week, this month, this quarter or custom dates. Goals, baselines and \"so far\" figures all follow the window you are in." },
    ],
  },
  {
    title: "Kinds of clinic",
    items: [
      { q: "What is a new clinic?", a: "A clinic whose very first order was this calendar year. It has no baseline (it did not exist in the reference period), so everything it orders counts as new revenue and is measured against the new-business goal." },
      { q: "What is an existing clinic?", a: "A clinic that is not new and ordered in the baseline period (or, for a slow buyer, has its own 12-month history to build a baseline from). Retention, expansion and at-risk are measured on these." },
      { q: "What is a returning (reactivated) clinic?", a: "An older clinic with no baseline that has started ordering again after an unusually long gap. Like a new clinic it has no baseline, so its revenue counts as new business." },
      { q: "When is a clinic churned?", a: "When it has not ordered for 45 days. For an established clinic with a steady rhythm the line is three times its usual gap between orders (never under 45 days), so a clinic that normally orders every 40 days is not called churned at day 50." },
      { q: "What is at risk?", a: "An existing clinic that is running late against its own order rhythm (not a fixed number of days), and is at least 10% below its baseline. It has not churned yet: it is the group to call before it does. A clinic that is on its usual cadence is not at risk, and a missed call alone does not make it so." },
      { q: "What are the Active tiers (New, Largest 20%, Everyone else)?", a: "A way to split clinics that are still ordering: this year's new clinics, the clinics on the company's Top 20% list (top 20% by revenue in the last 12 months, set each month), and the rest, so you can see where a shortfall sits." },
      { q: "How do I know if a new product launch is doing well?", a: "Open Product launches on the overview or the rep view. Each new Baseline is compared with earlier launches (Cardio Zoomer, Food Zoomer, Nutrient Baseline, Foundation Baseline) at the same age, week by week since launch, in orders per 100 company orders. Using a share of company orders takes the season out: Thanksgiving, Christmas and New Year's weeks are marked and not scored. The shaded band is the middle half of earlier launches; Ahead / On track / Behind compares the last 2 full non-holiday weeks with it. A launch is rated only after 3 full non-holiday weeks and 30 orders (so Gut and Hormone Baseline, launched Nov 9, are first rated in early December). Dollars are the product's share of each order, with the weekly pace now and the weekly dollars a typical launch would reach. The launch dates are the official ones (analytics/launchModel.ts), not the first order in the data: a system issue put one Gut Baseline order on Sep 17, so Gut Baseline counts from Nov 9 and that order is ignored. Nutrient Baseline was relaunched with added markers on Nov 9, so it is shown as a relaunch: it keeps its own history and is compared with its own range over the 13 scored weeks before the relaunch, not with earlier launches. Both appear under New & relaunched in the Product families." },
      { q: "Does a product family include its new versions, like Nutrient Baseline 2.0 or Foundation Baseline Male?", a: "Yes. The family is built from the cleaned test name, which drops version numbers and variants, so Nutrient Baseline 2.0 counts in Nutrient Baseline and Foundation Baseline Male in Foundation Baseline: family totals are complete. To see what changed inside a family, look for the blue line on its tile (for example \"2.0 relaunched Nov 9\" or \"+ Male version Nov 9\") and open its trend chart: weekly orders are stacked by version with a marker at each start. A relaunch replaced the earlier version; a new version sells next to it. Each start is read on the family's orders per 100 company orders against its own 13 weeks before, so the season does not count, and needs 3 full weeks before it is called grew, flat or fell. Gut Zoomer NY and Food Zoomer DBS are families of their own." },
      { q: "What is Lapsing?", a: "An Active clinic that is late against its own order rhythm but not yet Churned: at least 5 days since its last order and past its late line (1.5 times its usual gap, or its longest usual gap if longer, never beyond 80% of the way to its churn line). It needs three or more order dates. Lapsing is a tier of Active in the scorecard tree and the Cohort filter. A Lapsing clinic that is on the company Top 20% list still counts as a top clinic for the Call-first chip. The At-risk card is the Lapsing clinics that are also at least 10% below baseline over the window, so it is always a subset of Lapsing. Churned clinics are never Lapsing, and moving to or from Lapsing is not shown as a move up or down." },
      { q: "What is Cohort movement · last 12 months?", a: "A table under the trend check on the overview, and under the scorecard in the rep view. For each month it counts the clinics that moved up to the Top 20% list, came back from Churned, dropped to the rest, or went Churned, with the revenue they carry: the month before for a drop (what was at stake), the month of the move for a gain. Click a number for those clinics. \"Back within 2 mo\" are clinics that crossed their churn line and ordered again soon after: mostly irregular orderers, not lost clinics. It covers every clinic with revenue in the last 12 months, including ones that went quiet before the analysis window." },
    ],
  },
  {
    title: "Reading the scorecard",
    items: [
      { q: "What are the three dials?", a: "Combined is the whole book, New is new and returning clinics against the new-business goal, and Existing is established clinics against their goal. Combined is existing plus new. Each dial shows how many clinics ordered out of how many are in that group." },
      { q: "What do green, amber and red mean?", a: "Green is on track, amber is worth watching, red is behind. Each metric has its own cut-offs; retention and churn targets differ for clinics that signed up before 2025, in 2025 and this year, because younger clinics behave differently." },
      { q: "Why do some cells say \"not in data yet\"?", a: "The numbers they need are not collected yet (for example prospects need CRM lead data, and stack penetration needs per-order panel detail)." },
      { q: "What is the difference between Revenue Retention, NRR and Expansion?", a: "Revenue Retention: of the baseline revenue, how much was kept, with each clinic capped at its own baseline (growth does not hide losses). NRR: revenue from existing clinics against their baseline, growth included, so it can go over 100%. Expansion: how far growing clinics sit above their baseline." },
      { q: "What is Repeat ordering?", a: "Of the clinics that ordered in the window, the share that ordered at least twice." },
      { q: "What is Customer churn?", a: "Of clinics that brought revenue (existing, new and returning), the share that is now churned by the rule above. It is as of the latest data, so it reads the same on every tab." },
      { q: "What are AOV and Low-AOV customers?", a: "AOV is the average order value. Low-AOV counts clinics whose average order is under $400, the ones where a bundle suggestion has room to lift the ticket." },
      { q: "What are Net Revenue Growth and Growth run-rate?", a: "Net Revenue Growth: revenue so far against the goal for the same days, as a percentage and a dollar gap. Growth run-rate: the weekly pace the window implies (revenue divided by the window as a share of a normal week), next to the goal's weekly pace." },
      { q: "Why do the lists not always add up to the card number exactly?", a: "The card uses book-level baselines and the lists add up each clinic's own baseline, so a small difference (a few dollars or one clinic) can appear. The lists are the clinic-level truth." },
      { q: "What does \"Explain this metric\" do?", a: "It jumps to that metric's entry in the Scorecard guide, which says what it asks, how it is built, who is counted and shows a worked example." },
    ],
  },
  {
    title: "Products",
    items: [
      { q: "What is Total Baseline Orders?", a: "The Product Growth dial, when no family is picked, counts orders of all the Baseline tests together (Foundation, Nutrient, Gut, Hormone, Cardio). A Baseline launched recently has no history to set a goal from, so its orders count toward the total but add nothing to the goal. Until a Baseline has history the dial can say no goal yet." },
      { q: "What is a product family?", a: "A group of related tests sold under one name (for example Hormone Zoomer or Gut Zoomer). Click a family card to scope the Product Growth cells to it." },
      { q: "What are coupon orders?", a: "Orders placed with a coupon code. Expand a clinic in the rep view to see how many of its orders in the window used a coupon and their share (\"3 of 41 (7%)\"); a product family card shows its coupon share when there is one. About 1–2% of all orders use a coupon, so most clinics show None in a week. The window follows the tab you are on (this week, month, quarter or custom)." },
      { q: "What is signup readiness (Who signed up)?", a: "New providers fill in an onboarding form when they sign up (since Sep 9, 2026). Readiness is their answer on functional testing: patients asking for the tests, ready to order, want to learn first, or new to functional testing. The Signup bar of the New business funnel is split by it, and Who signed up shows the signups by readiness, lead source, practice size or credential, with the share that ordered within 30 days and the revenue in their first 30 days. Those rates come from recent signups old enough to judge, so they stay readable on a short period. Signups count every new account assigned to a rep, and one test account is left out. The rep view's no-order list puts the likeliest first and shows what each lead is interested in; an expanded clinic that signed up in the last 120 days shows its form." },
      { q: "What is Target Product Orders?", a: "Orders of the selected family in the window against what clinics' baselines say to expect. The list splits clinics into those below expected (or stopped / declining on it) and those above (or newly on it)." },
      { q: "What is Product adoption?", a: "Of the clinics ordering in the window, how many ordered the selected family: new clinics that ordered it plus established clinics that added it. The card shows the split between new and existing." },
      { q: "What do NEW, RESTARTED, DECLINING and STOPPED mean?", a: "They compare a clinic's last 28 days with the 90 days before, test by test. NEW: nothing in the prior 90 days and fewer than 3 orders ever before. RESTARTED: nothing in the prior 90 days but 3 or more earlier orders. DECLINING: it ordered at least 6 in the prior period and is now at half the pace or less. STOPPED: it ordered at least 3 before and nothing recently. They look at the last 28 days, not at the tab you are on." },
      { q: "Why does a status not match the tab?", a: "The status is always the last 28 days against the 90 before, wherever you are. The orders-versus-expected numbers follow the tab." },
      { q: "What is product whitespace and cross-sell?", a: "Whitespace: clinics you marked as a fit for a product that never ordered it. Cross-sell: active clinics buying only one or two families, with the family similar clinics buy most." },
      { q: "What are the FZ score targets?", a: "Foundation Zoomer orders carry six system scores (Gut, Neural, Hormone, Nutrition, Immune, Cardio). A low score, a borderline score with other low areas, a repeat test that is not improving, or a score still low after an earlier Zoomer order points to that area's Zoomer. Click the Foundation Zoomer tile under Product families, then the Cross-sell candidates cell: it opens the clinic list, with a button per Zoomer and, above the table, how many FZ results point to a Zoomer, how many led to an order, how many are still open and the revenue at stake. It follows the window you pick (This or Last week, month or quarter), counting results that came back from the lab in it, and shows clinics only, never patient names or IDs. Top 20% means the clinic is on the company's Top 20% list as of the window's end (top 20% of clinics by revenue in the last 12 months, set each month); churned and new top clinics stay in the list with their label." },
    ],
  },
  {
    title: "Today's agenda and My week plan",
    items: [
      { q: "What is Call first?", a: "Existing clinics at least 5 days since their last order that have not churned, ranked by the dollars they are short. It is the most direct list of who to call." },
      { q: "What are the new clinics \"getting to order 4\"?", a: "This year's new clinics due for their next order. Getting a new clinic to its fourth order is when it usually becomes a regular." },
      { q: "What is the Business feed tab?", a: "The main Business Feed asks company-wide questions; this tab shows the ones picked for reps, answered for your own clinics only. Each card has the answer as one big number and four coloured steps: Fact (what happened), Inference (what it means), Evidence (the numbers behind it) and Action (what to do). Today it answers whether Toxin Zoomer is offsetting the Total Tox decline and which of your clinics are ready for the $400 Foundation Zoomer panel; more questions will be added." },
      { q: "How is the plan built?", a: "Every action gets weekly dollars at stake (its upside), a likelihood and hours. Expected revenue is upside times likelihood; actions are ranked by expected revenue per hour and filled into the hours you can sell, from the top." },
      { q: "Where does the likelihood come from?", a: "From your own record: the share of clinics you touched this quarter that reordered afterwards, blended toward 50% while the sample is small, then adjusted for the kind of action and capped at 90%." },
      { q: "Can I change the hours or the order?", a: "Yes. Type your own hours in the Hours box, click a row to pin it in or out, or click a pillar to see only its actions. Turning off \"Favour pillars that are behind\" ranks on dollars per hour alone." },
      { q: "What do the tiles at the top of My week plan show?", a: "Existing business, New revenue and Combined for this week: where you are heading, the goal, and the % of goal now and with your plan (the green part of the bar), with Gap to goal this week under them. Click an action in the list: its tile line shows what that action brings, and the action opens to show how it moves each dial and scorecard cell (at-risk customers, Lapsing clinics, churn, FZ cross-sell, whitespace); its clinic list opens below the plan. The In plan / Out switch on each row changes your plan. A clinic in several actions counts once. Estimates, not forecasts." },
      { q: "Why is an action's Expected lower than before?", a: "A clinic in several actions is counted once. Each action's Expected is what it adds after the actions above it; hover it to see its own total. Overlapping actions (for example idle clinics that are also overdue calls) drop down the queue, so the plan's total is real revenue, not the same clinic counted twice." },
      { q: "How do I filter the action queue?", a: "Above the queue: Pillar (or click a pillar under Which pillar first), Source (Scorecard, Growth committed, Growth suggested), All / In plan / Out, High ROI (the top third by revenue per hour) and Behind pillars (pillars Behind or on Watch). Clear resets them." },
      { q: "Can I rearrange the week plan?", a: "Yes. Each section (This week's scorecard, Your hours, Action plan) has ▲ ▼ to move it and Fold to hide it. The layout is saved for you in this browser; Reset layout restores the default." },
      { q: "What are the actions tagged Growth or Suggested?", a: "Opportunities from the Growth page, sized for your own clinics. Growth = the team committed to it (Committed, Executing or Scaling): it is filled into your plan like any action. Suggested = not committed yet: it is ranked but stays out of the plan until you pin it in. Dropped opportunities never appear. When your plan already has the same work (at-risk calls, win-backs, second orders, FZ cross-sell, whitespace, idle clinics), that action is tagged instead of added twice." },
      { q: "Why do win-backs count only half?", a: "Most clinics that stopped or went quiet will not come back in full, so half of what they used to bring is a more honest figure to plan around." },
      { q: "What is Touch effort?", a: "Clinics you called or met in the window, how many reordered after, compared with clinics you did not touch, and the lift between them. \"Order within\" limits how soon after a touch an order counts." },
    ],
  },
  {
    title: "Access",
    items: [
      { q: "Who can see what?", a: "Team logins see the whole company. A rep login sees one rep's book. A manager rep-view login (the VPs of sales) opens any rep's Rep view only, with no company dashboard or Business Feed, and can choose \"All reps (my team)\" to see their whole team as one combined book." },
      { q: "How do I get a login or reset a password?", a: "Ask the dashboard admin: logins are created for your work email and tied to your salesperson name. Passwords are one-time starters; use a new one when it is reset." },
    ],
  },
];

export function FaqDrawer({ onClose }: { onClose: () => void }) {
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const t = term.trim().toLowerCase();
  const groups = useMemo(
    () =>
      GROUPS.map(g => ({ ...g, items: g.items.filter(x => !t || x.q.toLowerCase().includes(t) || x.a.toLowerCase().includes(t)) })).filter(g => g.items.length),
    [t],
  );
  return (
    <>
      <div className="rca-drawer-scrim" onClick={onClose} />
      <aside className="rca-drawer rca-faq" role="dialog" aria-label="FAQ">
        <div className="rca-drawer-head">
          <div className="rca-eyebrow">FAQ · the dashboard in plain words</div>
          <button type="button" className="rca-tab" onClick={onClose}>close</button>
        </div>
        <div className="rca-drawer-body">
          <input className="rca-search-input rca-faq-search" type="search" placeholder="Search the FAQ…" aria-label="Search the FAQ" value={term} onChange={e => setTerm(e.target.value)} />
          {!groups.length ? <p className="rca-faq-none">Nothing matches "{term}". The Scorecard guide tab explains every metric in detail.</p> : null}
          {groups.map(g => (
            <section key={g.title} className="rca-faq-group">
              <h3>{g.title}</h3>
              {g.items.map(x => {
                const id = `${g.title}|${x.q}`;
                const isOpen = open === id || !!t;
                return (
                  <div key={id} className={`rca-faq-item${isOpen ? " is-open" : ""}`}>
                    <button type="button" onClick={() => setOpen(o => (o === id ? null : id))} aria-expanded={isOpen}>
                      <span>{x.q}</span><i>{isOpen ? "−" : "+"}</i>
                    </button>
                    {isOpen ? <p>{x.a}</p> : null}
                  </div>
                );
              })}
            </section>
          ))}
          <p className="rca-faq-foot">Every dial and scorecard cell, with worked examples, is in the Scorecard guide tab.</p>
        </div>
      </aside>
    </>
  );
}
