/**
 * Feature announcements shown on the rep view's "What's new" page and, for the newest one, as a banner on Today's agenda.
 *
 * To announce something: add an entry at the TOP of ANNOUNCEMENTS (newest first) with the date it shipped (YYYY-MM-DD). The page lists them in
 * this order, and the unread dot shows while the newest id is not the one the person last opened. Dates are written by hand, so set the date to
 * the day the change reached production.
 *
 * Every entry says which page(s) the update is on (`pages`). The rep view lists only entries that include "rep", so reps never read about
 * pages they cannot open; the Overview's What's new lists everything, each tagged with its page(s). A button is offered only where it works:
 * tab buttons in the rep view, tour buttons on the page the tour belongs to.
 */
export type Audience = "rep" | "overview";
export type Page = Audience;
export const PAGE_LABEL: Record<Page, string> = { overview: "Overview", rep: "Rep view" };

export type AnnouncementAction =
  | { kind: "tab"; label: string; tab: "today" | "feed" | "week" | "month" | "quarter" }
  | { kind: "fzTour"; label: string };

export type Announcement = {
  id: string;
  /** The day it shipped, YYYY-MM-DD. */
  date: string;
  title: string;
  summary: string;
  points: string[];
  /** The page(s) the update is on. */
  pages: Page[];
  action?: AnnouncementAction;
};

/** The id the rep view's Today's agenda banner announces. */
export const FZ_ANNOUNCEMENT_ID = "fz-cross-sell";
/** The id the Overview's banner announces. */
export const FZ_OVERVIEW_ANNOUNCEMENT_ID = "fz-cross-sell-overview";

export const ANNOUNCEMENTS: Announcement[] = [
  {
    id: "trend-overall-volume",
    date: "2026-12-08",
    pages: ["overview", "rep"],
    title: "Trend: overall order volume on top of the picked families",
    summary: "The product trend chart now draws all orders as a grey line behind the picked Zoomer or Baseline, and says how much of the rise or fall in overall volume each one accounts for.",
    points: [
      "All orders (right-hand axis) counts every order once, whatever it holds. Compare its shape with the family line to see whether a rise in overall volume follows the family. Turn it off with its chip; it is not shown on the weeks-since-launch axis, which has no shared calendar.",
      "The two axes are set so the lines do not lie on each other: all orders runs along the top, the families below it, and each axis still starts at 0. Move the pointer over the chart for a readout of every line's actual figure for that week or month (in cumulative view, the running total and the week's own count).",
      "With two families picked, Both combined adds a dotted line for the orders holding either one, counting an order with both just once.",
      "Under the chart, the last 4 full weeks (2 months in monthly view) are set against the same number before: the change in all orders, and the share of that change from each family, from both together, and from everything else. Families that move against the overall trend say so.",
      "In the Rep View, all orders means that rep's (or team's) book.",
    ],
  },
  {
    id: "teams-activity",
    date: "2026-12-08",
    pages: ["overview"],
    title: "Teams: what each rep's calls, meetings and emails were",
    summary: "The Teams tab has a new Activity card under the pillar status: per rep, calls, meetings by outcome, the clinical team's sessions and campaign emails.",
    points: [
      "Columns: Calls, Meetings held (completed), Booked (still scheduled), Fell through (no-show, rescheduled or canceled), Clinical sessions (consults, trainings and problem solving the clinical team held) and Campaign emails. The company row adds them up.",
      "Click a rep for the full outcome table, sales apart from the clinical team, and how the meetings were held: Zoom, in person, phone, clinical sessions or not stated.",
      "Calls have no outcome in the data (no connected or voicemail), and emails are marketing campaigns only: there are no opens, clicks or one-to-one emails, and the Cube has no campaign emails after March 2026, so that column reads 0 for current windows. A touch counts for the rep who owns the clinic, as in Team performance, not necessarily the person who made it.",
    ],
  },
  {
    id: "overdue-and-counts-agree",
    date: "2026-12-07",
    pages: ["overview", "rep"],
    title: "Buying clinics overdue now matches the flag; clinic counts agree across the Overview",
    summary: "The Overview's Buying clinics overdue tile and the rep view's headline now count the clinics that carry the Buying Overdue flag, and the Overview's counts no longer change from one tab to the next.",
    points: [
      "Buying clinics overdue counts existing clinics, not yet churned, whose time since the last order is at least 3× their usual gap between orders. That is the Buying Overdue flag on the clinic list, so the tile, the rep view's headline and the list now show the same clinics. It used to count every clinic that was 5+ days since its last order, which is the wider Call first pool.",
      "The rep view's \"Start with\" name is now the biggest clinic with that flag. The Call first list itself is unchanged: 5+ days since the last order, not churned.",
      "On the Overview, the cohort cards, the clinics in Team performance and the map now include every clinic in the book, as the scorecard does, so \"Churned\" and the others no longer shrink on a short tab. A new clinic counts in a tab only once its first order is on or before the tab's last day.",
    ],
  },
  {
    id: "overview-map-cohort-hover",
    date: "2026-12-07",
    pages: ["overview"],
    title: "Revenue gap by state: cohort cards, share view, hover detail and rep filter",
    summary: "The map on the Overview now has a card for each clinic cohort. Click one to see where those clinics are, which reps have them, and to open them in a clinic list below the map.",
    points: [
      "Six cards sit above the map: Active top 20%, Active rest, Active lapsing, New, Reactivated and Churned. Each shows the clinics in that cohort, their revenue, and how many states and reps they spread across. A clinic's cohort is its own label (Top 20% is the company's list), so nothing is recalculated per rep.",
      "Click a card and the map shows only that cohort, Team performance lists only the reps that have clinics in it (most first, each on those clinics' revenue against their own goals), and the clinics open in the same clinic list used elsewhere, below. Click the card again, or the chip beside the switch, to clear it.",
      "Click a rep in Team performance and the cards, the map and the hover all show only that rep's clinics, with the states they sell into. Pick a cohort as well to list that rep's clinics in it.",
      "Click a state on the map and the cohort cards, the rep list and the clinic list narrow to the clinics in that state (a chip beside the switch clears it). It combines with a cohort and a rep, so you can see, for example, one rep's Active top 20% clinics in Texas. The hover still shows the state's detail.",
      "The Gap / Share switch changes what the colours mean: the revenue gap against goal, or each state's part of the chosen cohort's revenue (of all clinics' revenue when no cohort is picked). Hover a state for its revenue by cohort, revenue by RSM, the Zoomer orders and the Baseline test orders.",
    ],
  },
  {
    id: "overview-team-touches",
    date: "2026-12-07",
    pages: ["overview"],
    title: "Team performance: calls and meetings per rep",
    summary: "Each rep in Team performance now shows how many calls and meetings were logged on their clinics in the window you are looking at, with an arrow for whether that is up or down on the stretch just before it.",
    points: [
      "The Calls and Meetings columns are the totals for the window. The arrow compares them with the same number of business days right before it: a quarter of 65 business days is set against the 65 business days before it (a period still in progress is compared by the business days elapsed so far). ▲ is up, ▼ is down and ▬ is steady, within 10%.",
      "The arrow beside the rep's name is calls and meetings together, so you can see at a glance when both are falling.",
      "Hover an arrow, or click the rep, for the numbers as text: the counts for both stretches, the pace per business day and the change. When the earlier stretch had fewer than 10, no direction is shown, because it would be noise.",
      "The log records the clinic's contact, not who made the call, so a call or meeting counts for the rep who owns the clinic today.",
      "The rep list also follows the cohort cards above the map: pick a cohort and only the reps with clinics in it are listed, ranked by how many. Calls and meetings always cover the rep's whole book, whichever cohort is picked.",
      "On a narrow screen the table scrolls sideways with the rep's name pinned, so no name is cut off.",
    ],
  },
  {
    id: "family-trend-compare",
    date: "2026-12-05",
    pages: ["overview", "rep"],
    title: "Product family trend: inline, compare two families, cumulative",
    summary: "The trend chart on the product family cards no longer pops up. It opens between the cards and the scorecard, and can show two families on one chart, as a running total, or lined up by weeks since launch.",
    points: [
      "Click the chart icon on a card to add that family to the chart, and the icon on a second card to compare them. A third pick replaces the oldest. Remove a family with the × on its chip. Clicking the card itself still scopes the scorecard to that family.",
      "The Weekly / Monthly switch is still there, with a new Per week / Cumulative switch for the running total since the family started selling. The two families have different line styles as well as colours.",
      "With two families, Orders puts them on one axis and % of peak (% of total when cumulative) sets each against its own best, so you can compare shapes when one is much bigger.",
      "Two Baselines line up by weeks since launch: week 0 is each one's launch week (the relaunch week for a relaunched test), so you can compare, say, week 2 of each directly. A Calendar switch brings the dates back, and a later launch simply has a shorter line.",
      "A single family keeps its launch and relaunch markers, its status line and the Zoomers most often ordered with it.",
      "The same chart is on the product family cards in the rep view, for your own book (a team lead sees their team; a client account manager sees their reps).",
    ],
  },
  {
    id: "overview-growth",
    date: "2026-11-12",
    pages: ["overview"],
    title: "Growth page: where to spend the team's time",
    summary: "A new Growth page in the left rail lists revenue growth opportunities by scorecard pillar, sizes each one a year, and ranks them with a weighted priority score.",
    points: [
      "Each opportunity is clinics × (target rate − current rate) × annual value per clinic. Clinics and value come from the data; the target rate is an assumption you can change.",
      "Some opportunities come from a scorecard indicator (Low-AOV customers, At-risk customers, reactivated clinics). Others come from data the scorecard does not carry and sit under a pillar as a supporting KPI.",
      "A map shows the opportunity by state or country; click one to see its breakdown and filter the table to it.",
      "Growth admins can edit the target rate, owner, status, effort in person-days and the score weights, and record a commit decision; everyone else sees them read-only.",
    ],
  },
  {
    id: "gz-lapsed",
    date: "2026-11-11",
    pages: ["overview", "rep"],
    title: "Business Feed: clinics that ordered Gut Zoomer last year but not this year",
    summary: "A new question on the Business Feed lists every clinic that ordered Gut Zoomer last year and has not ordered it so far this year.",
    points: [
      "Open the list for the clinics, with their Gut Zoomer orders last year and the date of the last one.",
      "Each clinic shows its total revenue last year and so far this year (all products), so you can sort to the significant ones first. It also shows how many orders of other tests it has placed this year, so you can tell a clinic that dropped Gut Zoomer (still ordering other tests) from one that has gone entirely (0).",
      "On the rep view it covers your own clinics; on the Overview it covers the company or the team lead you picked.",
    ],
    action: { kind: "tab", label: "Open the Business feed", tab: "feed" },
  },
  {
    id: "overview-clinic-health",
    date: "2026-11-11",
    pages: ["overview"],
    title: "Clinic health page",
    summary: "A new Clinic health page in the left rail lists every clinic with all the columns of the scorecard clinic list, and opens the full clinic card with a click.",
    points: [
      "It has its own Week, Month, Quarter and Full window buttons with This / Last, separate from the Overview's. The window you pick is the one the list and every opened clinic card are measured in.",
      "Filter by name, health or portfolio status, sort any column, and show the top 25 or 50. It follows the team lead filter in the left rail.",
    ],
  },
  {
    id: "overview-family-trend",
    date: "2026-11-10",
    pages: ["overview"],
    title: "Trend chart on the product family cards",
    summary: "Each product family card on the Overview has a small chart icon in its top right corner. It opens that family's weekly or monthly trend for the year so far.",
    points: [
      "Press the chart icon on a family card. Switch between Weekly and Monthly to see its orders over the year.",
      "The chart always runs from 1 January of this year to today. It does not change with the Week / Month / Quarter / Full window buttons.",
      "It follows the team lead filter in the left rail. Partial periods (the first or the current week or month) are drawn as hollow dots and left out of the line.",
    ],
  },
  {
    id: "overview-this-last",
    date: "2026-11-10",
    pages: ["overview"],
    title: "This / Last switch on the Overview and Teams",
    summary: "Next to the Week, Month and Quarter buttons there is now a This / Last switch, so you can look back at last week, last month or last quarter with the same page.",
    points: [
      "Pick Week, Month or Quarter, then press Last. The headline, dials, scorecard, map, funnel and the clinic lists all follow it.",
      "Last is a finished period, so the To date / To period end switch disappears: there is nothing left to wait for.",
      "The change against the period before (WoW, MoM, QoQ) now compares last week with the week before it, and so on.",
      "Last quarter needs an earlier quarter inside the analysis window; if there isn't one, the button is greyed out. Your choice is remembered in this browser.",
    ],
  },
  {
    id: FZ_OVERVIEW_ANNOUNCEMENT_ID,
    date: "2026-11-09",
    pages: ["overview"],
    title: "Gut Baseline and Gut Zoomer: clinics to pitch, company-wide and by team lead",
    summary:
      "Gut Baseline is new and leads into Gut Zoomer. The Overview's Foundation Zoomer cross-sell now opens the full clinic list: the clinics whose gut results point to Gut Baseline or Gut Zoomer, for the whole company or for one team lead's team, with the low, high and likely revenue. The same list also covers the other Zoomers.",
    points: [
      "Leave the team lead filter at the top on all leads for the whole company, or pick a team lead to see that team.",
      "Pick a window with the Week, Month, Quarter or full window buttons; the list follows it.",
      "Under Product families, click Foundation Zoomer, then Cross-sell candidates in the scorecard to open the list. Get clinics walks you through it.",
      "In the list, choose the Gut Zoomer filter to see only the clinics whose gut results point to Gut Baseline or Gut Zoomer. Low is the revenue if every one orders Gut Baseline (the lower price), High if every one orders Gut Zoomer, and Likely is what usually converts.",
      "Open a clinic to see why to call, what to suggest and what to ask the provider.",
    ],
    action: { kind: "fzTour", label: "Get clinics" },
  },
  {
    id: FZ_ANNOUNCEMENT_ID,
    date: "2026-11-09",
    pages: ["rep"],
    title: "Gut Baseline and Gut Zoomer: find the clinics to pitch",
    summary:
      "Gut Baseline is new and leads into Gut Zoomer. Today's agenda has a Cross-sell card built from Foundation Zoomer results: the clinics whose gut results point to Gut Baseline or Gut Zoomer, with the low, high and likely revenue. The same list also covers the other Zoomers.",
    points: [
      "Pick This week, This month, This quarter or Custom window above the agenda cards; every card follows it.",
      "Get clinics walks you from the window list to the Foundation Zoomer card, the Cross-sell metric and the clinic list, then explains each number and column.",
      "In the list, choose the Gut Zoomer filter to see only the clinics whose gut results point to Gut Baseline or Gut Zoomer. Low is the revenue if every one orders Gut Baseline (the lower price), High if every one orders Gut Zoomer, and Likely is what usually converts.",
      "Open a clinic to see why to call, what to suggest and what to ask the provider.",
    ],
    action: { kind: "fzTour", label: "Get clinics" },
  },
  {
    id: "this-last-toggle",
    date: "2026-11-08",
    pages: ["rep"],
    title: "This / Last toggle on the Week, Month and Quarter tabs",
    summary: "Each window tab now has a This / Last switch, so you can look back at last week, last month or last quarter with the same scorecard.",
    points: [
      "Press Last on the Week, Month or Quarter tab; the scorecard, the leaderboard and the thermometer follow it.",
      "Last quarter needs an earlier quarter inside the analysis window; if there isn't one, the button is greyed out.",
      "Today's agenda, My week plan and the Business feed stay on this week.",
    ],
    action: { kind: "tab", label: "Open the Month tab", tab: "month" },
  },
  {
    id: "gz-find-clinics",
    date: "2026-11-03",
    pages: ["overview", "rep"],
    title: "Find Gut Zoomer clinics: a guided tour from the Business Feed",
    summary: "The Gut Zoomer question in the Business Feed has a Find Gut Zoomer clinics button that walks you, step by step, to the clinics losing Gut Zoomer orders.",
    points: [
      "On the Business feed card, press Find Gut Zoomer clinics.",
      "The tour opens the matching window, then asks you to click the Gut Zoomer card and the Target Product Orders cell to open the list.",
      "The list splits the clinics into those below expected (including stopped and declining) and those above.",
    ],
    action: { kind: "tab", label: "Open the Business feed", tab: "feed" },
  },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-09" -> "Nov 9, 2026" (read as a plain date, so no time zone can move it a day). */
export function formatAnnouncementDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

/** The newest announcement's id (the list is newest first). */
export const latestAnnouncementId = (list: Announcement[] = ANNOUNCEMENTS): string | null => list[0]?.id ?? null;

/** Is there something the person has not opened? `seenId` is the newest id they have seen. */
export const hasUnseenAnnouncement = (seenId: string | null, list: Announcement[] = ANNOUNCEMENTS): boolean =>
  list.length > 0 && seenId !== list[0].id;

/** The announcements one place shows, newest first: the rep view only what is on the rep view, the Overview everything. */
export const announcementsFor = (audience: Audience, list: Announcement[] = ANNOUNCEMENTS): Announcement[] =>
  audience === "overview" ? list : list.filter(a => a.pages.includes("rep"));

/** Does this announcement offer its button here? Tab buttons are for the rep view; a tour button only where the entry's page has that tour. */
export const offersAction = (a: Announcement, audience: Audience): boolean =>
  !!a.action && (a.action.kind === "tab" ? audience === "rep" : a.pages.includes(audience) && a.pages.length === 1);
