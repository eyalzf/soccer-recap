import { CLUBS, type ClubEntry } from '../teams';
import { NATIONS } from '../nations';
import { lookupClubEn } from '../teamIndex';
import { isNationalSlug } from '../leagues';
import type { GameInput, RawCandidate } from './types';
import { LEAGUE_SEARCH_PLANS, searchPlanFor, competitionConfigFor } from './leaguePlans';
import { isDeniedChannel, type DenySet } from './denyList';

export const hasHebrew = (s: string): boolean => /[\u0590-\u05FF]/.test(s);

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Normalize Hebrew quote/niqqud variants before comparing a title against
 * our alias lists. Uploaders type abbreviations inconsistently: gershayim
 * (״) vs straight quote ("), geresh (׳) vs apostrophe, and occasional
 * niqqud (שׁ vs ש). Without this, "מכבי ת״א" never matches our "מכבי ת\"א".
 */
/** Exported for provider modules that match Hebrew names (ONE fixtures). */
export function normHeCompare(s: string): string {
  return s
    .replace(/[״"]/g, '"')
    .replace(/[׳'’‘`]/g, "'")
    .replace(/[֑-ׇ]/g, '');
}

/**
 * Multi-word English variants of every club, used to disambiguate short
 * aliases: "United" is a fine alias for Manchester United, but inside
 * "Leeds United" it refers to Leeds. A short-alias match that falls inside
 * another club's multi-word name is attributed to that club, not ours.
 */
const MULTIWORD_VARIANTS: Array<{ club: ClubEntry; text: string }> = [];
for (const club of [...CLUBS, ...NATIONS]) {
  for (const v of [club.en, ...club.enAliases]) {
    const vv = v.toLowerCase().trim();
    if (vv.includes(' ')) MULTIWORD_VARIANTS.push({ club, text: vv });
  }
}

/** Spans in the title covered by multi-word names of clubs other than `club`. */
function otherClubSpans(t: string, club: ClubEntry): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (const { club: other, text } of MULTIWORD_VARIANTS) {
    if (other === club) continue;
    let from = 0;
    for (;;) {
      const i = t.indexOf(text, from);
      if (i < 0) break;
      spans.push([i, i + text.length]);
      from = i + 1;
    }
  }
  return spans;
}

function insideSpans(idx: number, len: number, spans: Array<[number, number]>): boolean {
  return spans.some(([s, e]) => idx >= s && idx + len <= e);
}

/**
 * Index of an English name/alias variant in a lowercased title. Short
 * variants (<=6 chars) match on word boundaries only: "inter" must not
 * match inside "winter", "betis" inside "alphabetis", etc. Longer names are
 * distinctive enough for substring matching. A match covered by another
 * club's multi-word name ("united" inside "leeds united") is skipped.
 * -1 when absent.
 */
function enVariantIndex(t: string, vv: string, spans: Array<[number, number]>): number {
  if (vv.length <= 6) {
    for (const m of t.matchAll(new RegExp(`\\b${esc(vv)}\\b`, 'g'))) {
      const i = m.index ?? -1;
      if (i >= 0 && !insideSpans(i, vv.length, spans)) return i;
    }
    return -1;
  }
  const i = t.indexOf(vv);
  return i >= 0 && !insideSpans(i, vv.length, spans) ? i : -1;
}

/** Does the title mention the club (any English/Hebrew spelling)? */
export function teamMentioned(title: string, club: ClubEntry): boolean {
  const t = title.toLowerCase();
  const spans = otherClubSpans(t, club);
  for (const v of [club.en, ...club.enAliases]) {
    const vv = v.toLowerCase().trim();
    if (!vv) continue;
    if (enVariantIndex(t, vv, spans) >= 0) return true;
  }
  const th = normHeCompare(title);
  for (const v of [club.he, ...club.heAliases]) {
    if (v && th.includes(normHeCompare(v))) return true;
  }
  return false;
}

/** Earliest character index where the club is mentioned; Infinity if absent. */
export function mentionIndex(title: string, club: ClubEntry): number {
  let best = Infinity;
  const t = title.toLowerCase();
  const spans = otherClubSpans(t, club);
  for (const v of [club.en, ...club.enAliases]) {
    const i = enVariantIndex(t, v.toLowerCase(), spans);
    if (i >= 0 && i < best) best = i;
  }
  const th = normHeCompare(title);
  for (const v of [club.he, ...club.heAliases]) {
    if (!v) continue;
    const i = th.indexOf(normHeCompare(v));
    if (i >= 0 && i < best) best = i;
  }
  return best;
}

/**
 * Does the title name a competition that contradicts the game's
 * competition? The keyword lists are configuration (league plans in
 * lib/recap/leaguePlans.ts, cup definitions in lib/cups.ts); this
 * matcher is league-agnostic. Accepts a league slug (legacy callers)
 * or a game-like {league, cup} — cup games check against the cup's
 * own contradiction list.
 */
export function competitionContradiction(
  title: string,
  game: string | { league: string; cup?: string | null; competition?: string | null }
): string | null {
  const g = typeof game === 'string' ? { league: game } : game;
  const t = title.toLowerCase();
  for (const kw of competitionConfigFor(g).contradictions) {
    if (kw && t.includes(kw.toLowerCase())) return kw;
  }
  return null;
}

const EXCLUDED = [
  'women', 'wsl', 'נשים', 'נשית',
  'u19', 'u21', 'u23', 'u-19', 'u-21', 'youth', 'נוער', 'נערים',
  'legends', 'אגדות',
  'preview', 'לקראת', 'press conference', 'מסיבת עיתונאים',
  'friendly', 'ידידות',
  // Transfer news is never a recap.
  'transfer', 'העברות',
  // Compilations of older games, often published recently: the publish-date
  // filter cannot catch these, so reject them by title.
  'classic', 'classics', 'קלאסי', 'קלאסיקה',
  'best of', 'top 10', 'top10', 'מצעד',
  'history', 'היסטוריה', 'retro', 'רטרו', 'throwback',
  'season review',
  // Live streams / live broadcasts are not recaps.
  'שידור חי', 'שידור ישיר', 'לייב', 'livestream',
  // Video-game simulations / recreations are not the real match.
  'simulat', 'recreation', 're-creation', 'סימולציה', 'הדמיה',
];

/**
 * Press conferences and prematch shows are never recaps — in any tier or
 * language. Official club channels (the curated bulk pool) publish a lot of
 * them, so the terms are multilingual. Kept separate from EXCLUDED so the
 * reject reason distinguishes them in diagnostics.
 */
const PRESS_CONFERENCE_TERMS = [
  'press conference',
  'rueda de prensa',
  'conferencia de prensa',
  'conferência de imprensa',
  'conferencia de imprensa',
  'coletiva de imprensa',
  'coletiva',
  'persconferentie',
  'pressekonferenz',
  'conférence de presse',
  'conferenza stampa',
  'מסיבת עיתונאים',
  'basın toplantısı',
];

const PREMATCH_TERMS = [
  'pre-match',
  'prematch',
  'previa',
  'antevisão',
  'antevisao',
  'avant-match',
];

/** 'press-conference' | 'prematch' when the title is a non-recap format, else null. */
export function nonRecapFormat(title: string): 'press-conference' | 'prematch' | null {
  const t = title.toLowerCase();
  for (const kw of PRESS_CONFERENCE_TERMS) {
    if (t.includes(kw.toLowerCase())) return 'press-conference';
  }
  for (const kw of PREMATCH_TERMS) {
    if (t.includes(kw.toLowerCase())) return 'prematch';
  }
  return null;
}

export function excludedCategory(title: string, league?: string): string | null {
  const t = title.toLowerCase();
  // League-declared waivers (plan configuration): terms that reject
  // pre-season club junk elsewhere but are legitimate in this league —
  // e.g. 'friendly'/'ידידות' in the friendlies competition, where every
  // title carries them.
  const waivers = league ? searchPlanFor(league).excludedWaivers ?? [] : [];
  for (const kw of EXCLUDED) {
    if (waivers.includes(kw)) continue;
    if (t.includes(kw.toLowerCase())) return kw;
  }
  // Standalone "live" (word boundary): catches "LIVE:", "(Live)", "live
  // stream" without false-positiving on substrings like "delivered".
  if (/\blive\b/.test(t)) return 'live';
  return null;
}

/**
 * Extract a scoreline like "2-1" / "2:1" / "2 vs 1" from a title. Matches embedded in
 * longer digit runs are skipped: a season range like "2026-27" would
 * otherwise veto as score 26-27. The first remaining match wins, so
 * "UCL 2026-27: Real Madrid 2-1 Highlights" still yields (2,1).
 */
const SCORE_RE = /(?<!\d)(\d{1,2})\s*(?:[-:–—]|\bvs\b\.?)\s*(\d{1,2})(?!\d)/g;
export function extractScore(title: string): [number, number] | null {
  for (const m of title.matchAll(SCORE_RE)) {
    return [parseInt(m[1], 10), parseInt(m[2], 10)];
  }
  return null;
}

/**
 * Every scoreline in a title, in order. extractScore keeps first-score
 * semantics (ranking, season-range guards), but score MATCHING must
 * consider all of them: comeback narratives carry two — Sport5's real
 * 'יונייטד חזרה מ-2:0 ל-2:3 דרמטי מול רומא' for Manchester United 3-2
 * Roma leads with the intermediate 2:0 and only then the final 2:3.
 * First-score matching vetoed that headline on its own intermediate
 * score and left the (terminal-external) UCL card empty.
 */
export function extractScores(title: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of title.matchAll(SCORE_RE)) {
    out.push([parseInt(m[1], 10), parseInt(m[2], 10)]);
  }
  return out;
}

/** True when ANY scoreline in the title equals the fixture score, either order. */
export function titleHasScore(title: string, hs: number | null, as: number | null): boolean {
  if (hs == null || as == null) return false;
  return extractScores(title).some(
    ([a, b]) => (a === hs && b === as) || (a === as && b === hs)
  );
}

export type Proximity = 'ok' | 'near' | 'bad' | 'undated';

export function dateProximity(publishedAt: string | undefined, gameISO: string): Proximity {
  if (!publishedAt) return 'undated';
  const p = Date.parse(publishedAt);
  const g = Date.parse(gameISO);
  if (Number.isNaN(p) || Number.isNaN(g)) return 'undated';
  const days = Math.abs(p - g) / 86400000;
  if (days <= 2.5) return 'ok';
  if (days <= 6) return 'near';
  return 'bad';
}

export const TRUSTED_YT_HANDLES: string[] = [
  ...new Set(
    Object.values(LEAGUE_SEARCH_PLANS)
      .flatMap((p) => p.preferred.map((s) => s.handle))
      .filter((h): h is string => !!h)
      .map((h) => h.toLowerCase().replace(/^@/, ''))
  ),
];

/** Preferred channels identified by raw channel ID (no @handle). */
export const TRUSTED_CHANNEL_IDS: string[] = [
  ...new Set(
    Object.values(LEAGUE_SEARCH_PLANS)
      .flatMap((p) => p.preferred.map((s) => s.channelId))
      .filter((id): id is string => !!id)
  ),
];

/** Preferred YouTube channels (see lib/recap/leaguePlans.ts). */

/** Trusted Hebrew sources: official IPFL / ONE YouTube channels, Sport1/Sport5/ONE sites. */
export function isTrusted(c: RawCandidate): boolean {
  if (c.source !== 'youtube') return true;
  if (c.channelId && TRUSTED_CHANNEL_IDS.includes(c.channelId)) return true;
  const h = (c.channelHandle || '').toLowerCase().replace(/^@/, '');
  if (TRUSTED_YT_HANDLES.includes(h)) return true;
  const name = (c.channelName || '').toLowerCase();
  return name.includes('ipfl') || name === 'one';
}

/** Preferred YouTube channels only (IPFL / ONE): when these have results for
 *  a game, everything else is excluded as lower quality. */
export function isPreferredChannel(c: RawCandidate): boolean {
  return c.source === 'youtube' && isTrusted(c);
}

/** Handles of the curated bulk tier (uploads playlists scanned + matched
 * app-side), derived from the per-league plans. */
export const BULK_YT_HANDLES: string[] = [
  ...new Set(
    Object.values(LEAGUE_SEARCH_PLANS)
      .flatMap((p) => p.bulk.map((b) => b.handle ?? ''))
      .filter(Boolean)
      .map((h) => h.toLowerCase().replace(/^@/, ''))
  ),
];

/** Candidate came from a curated bulk channel (flagged at ingestion time). */
export function isBulkChannel(c: RawCandidate): boolean {
  return c.source === 'youtube' && c.bulk === true;
}

/** Title signals an actual highlights/recap video (not punditry or news). */
export function hasHighlightIntent(title: string): boolean {
  // 'highights' is a common uploader typo of 'highlights' (seen in the wild
  // on an official club channel); matching it is strict improvement.
  return /תקציר|highlights|highights|סיכום|all goals|כל השערים|resumen/i.test(title);
}

/**
 * Relevance tier for display sorting: 0 = extended highlights/recaps,
 * 1 = standard highlights/recaps, 2 = everything else (news, punditry…).
 */
export function highlightTier(title: string): number {
  if (/extended|מורחב|all goals|כל השערים|every goal|full highlights/i.test(title))
    return 0;
  if (hasHighlightIntent(title)) return 1;
  return 2;
}

export interface FilterResult {
  keep: boolean;
  reason: string;
}

/**
 * Simplified matching: both teams + date are the primary identifiers.
 * Score is a signal with two vetoes; competition contradictions are rejected.
 */
export function filterCandidate(
  c: RawCandidate,
  game: GameInput,
  denied?: DenySet
): FilterResult {
  let home = lookupClubEn(game.home);
  let away = lookupClubEn(game.away);
  if ((!home || !away) && !isNationalSlug(game.league)) {
    // Last-resort net (2026-10-28): a club fixture from our own data
    // files whose club is not registered yet — typically a lower-
    // division cup opponent in the gap before its registration lands
    // (code registry or data/club-additions.json). Match on the
    // fixture's own name instead of rejecting every candidate as
    // 'unknown-team'; all the title/score/competition checks below
    // still apply. National competitions keep the hard reject: their
    // names resolve through the nations registry, and a miss there is
    // a data error, not a registration gap.
    home = home ?? { en: game.home, he: game.home, enAliases: [], heAliases: [] };
    away = away ?? { en: game.away, he: game.away, enAliases: [], heAliases: [] };
  }
  if (!home || !away) return { keep: false, reason: 'unknown-team' };

  // Deny-listed "known offender" channel: never surface its videos, in any
  // tier. (The weekly sweep proposes entries; the user approves them.)
  if (denied && isDeniedChannel(c, denied))
    return { keep: false, reason: 'deny-listed' };

  // Press conferences and prematch shows are never recaps, in any tier.
  // (Matters most for the curated club-channel pool, which is full of them.)
  const fmt = nonRecapFormat(c.title);
  if (fmt) return { keep: false, reason: fmt };

  // Overlong videos are not highlights: cap at 30 minutes, in every tier.
  // Videos with unknown duration fail open (kept).
  if (c.durationSec != null && c.durationSec > 1800)
    return { keep: false, reason: 'too-long' };

  // Sub-minute videos are single-play clips or Shorts, not recaps:
  // floor at 60 seconds, in every tier (user request 2026-10-18).
  // Exactly 60s is kept; unknown duration fails open, as above.
  if (c.durationSec != null && c.durationSec < 60)
    return { keep: false, reason: 'too-short' };

  // The uploader disabled embedding: it would fail in our player.
  if (c.embeddable === false) return { keep: false, reason: 'not-embeddable' };

  // The uploader geo-blocked the video in Israel: it would fail playback here.
  if (c.blockedInIL === true) return { keep: false, reason: 'region-blocked' };

  // Language: in curated tiers (preferred/bulk/candidate) language is a
  // ranking preference, not a veto — official club channels post recaps in
  // their own language (Spanish, Portuguese, Dutch...). General search keeps
  // the hard veto: an unscoped query can return any third-language video.
  // Untagged videos fail open.
  const curatedTier = c.bulk === true || isPreferredChannel(c);
  if (!curatedTier && c.audioLang) {
    const lang = c.audioLang.toLowerCase().split('-')[0];
    if (lang !== 'he' && lang !== 'iw' && lang !== 'en')
      return { keep: false, reason: 'language' };
  }

  // Both teams named is the rule — except for preferred channels (ONE/IPFL)
  // and external link-out sources (Sport5): their per-game uploads are
  // consistently the best recap even when the headline names only one
  // side (e.g. ONE's 'עסקים כרגיל: בארסה מתפוצצת עם 1:6 אדיר!' for
  // Barcelona 6-1 Alavés; Sport5's Ligue 1 'שלושער מטורף לחאכימי, 1:5
  // גדול לפ.ס.ז'' for Le Havre 1-5 PSG). A single-team video from one of
  // these trusted sources is kept when its title also carries the exact
  // scoreline (either order) and its publish date is near the game —
  // score + date + trusted source together are what keep a one-team news
  // clip from qualifying. Bulk and general candidates keep the strict
  // both-teams rule.
  // NOTE (2026-11-01): this exception must mirror the one in
  // matchSport5Index — external candidates pass through this filter on
  // ingest, so an exception in the external matcher alone is NOT
  // enough: the Le Havre article matched there and was then vetoed
  // here on 'teams' until this clause covered external candidates.
  const prox = dateProximity(c.publishedAt, game.dateISO);
  const sc = extractScore(c.title);
  const homeMentioned = teamMentioned(c.title, home);
  const awayMentioned = teamMentioned(c.title, away);
  // A highlight cannot predate the game it recaps (user decision
  // 2026-11-02): IPFL's Oct 27 Haifa–BS 5-2 extended highlight matched
  // the Nov 1 Petah Tikva–BS 2-5 game through the single-team
  // exception — same scoreline, BS named, date 'near' — because
  // proximity is absolute and 5 days before still counts as near.
  // Any video published before the game's UTC calendar day is a
  // previous fixture's video: rejected here, before the teams check,
  // so no exception can rescue it. Undated videos fail open
  // (YouTube uploads always carry a publish date). Fixture-mapped
  // candidates skip this (2026-12-07): the matchId proves the video
  // belongs to this match, so a wrong publishedAt is source noise.
  if (!c.fixtureMapped && c.publishedAt) {
    const dayStart = Date.parse(game.dateISO.slice(0, 10) + 'T00:00:00.000Z');
    const pub = Date.parse(c.publishedAt);
    if (!Number.isNaN(dayStart) && !Number.isNaN(pub) && pub < dayStart) {
      return { keep: false, reason: 'date' };
    }
  }
  // Fixture-mapped candidates (ONE website, 2026-11-10): the video is
  // this exact match's summary by the source's own API, so the title
  // is an editorial headline, not an identity signal — ONE's real
  // 'פיורנטינה נשארת בתחתית אחרי תיקו עם יובה' for Fiorentina 2-2
  // Juventus names only Fiorentina ('יובה' is not a registry alias)
  // and carries no scoreline, so the teams check below vetoed a video
  // the fixture matcher had already proven correct. Title-based
  // identity checks (teams here, excluded terms, competition and
  // date below, score veto (a) below) do not apply — the mapping is
  // explicit and absolute, so a headline name-dropping another
  // competition or a wrong publishedAt is source noise, not a wrong
  // video (2026-12-07: competition and date were revoked for
  // fixture-mapped on the same reasoning as the excluded-terms
  // exemption). Every other guard (deny-list, format, duration,
  // embeddable, region, language) still does. Title-matched sources
  // (Sport5, YouTube) are unaffected: they never set fixtureMapped.
  if (!c.fixtureMapped && (!homeMentioned || !awayMentioned)) {
    // Any-score matching (2026-11-04): a comeback headline's FIRST
    // scoreline is the intermediate score, not the final one — the
    // exception must look for the fixture score anywhere in the title.
    const scoreMatches = titleHasScore(c.title, game.homeScore, game.awayScore);
    // Scoreless external rescue (2026-11-26): matchSport5Index keeps a
    // single-team headline carrying NO scoreline at all only as a last
    // resort — no strict match, and the only such item in the window
    // (Sport5's real 'רומא עצרה את אלופת אירופה בביתה' for PSG 2-2
    // Roma, where PSG is present only as 'the European champion'). An
    // external candidate reaching this filter in that shape IS that
    // rescue, so the teams check must not veto it here either (the
    // Le Havre lesson in the NOTE above). Preferred YouTube channels
    // do NOT get this branch: their single-team headlines still need
    // the exact scoreline. The scoreless branch carries the rescue's
    // date guard (mirrors matchSport5Index): the candidate's date
    // must fall within kickoff +24h — the pre-game-day reject above
    // covers the lower bound, so only the upper bound is checked
    // here. The scored exception keeps the looser ok/near proximity.
    const pubMs = c.publishedAt ? Date.parse(c.publishedAt) : NaN;
    const gameMs = Date.parse(game.dateISO);
    const scorelessExternal =
      c.external === true &&
      !sc &&
      extractScores(c.title).length === 0 &&
      !Number.isNaN(pubMs) &&
      !Number.isNaN(gameMs) &&
      pubMs <= gameMs + 86400000;
    const singleTeamPreferred =
      (isPreferredChannel(c) || c.external === true) &&
      homeMentioned !== awayMentioned &&
      ((scoreMatches && (prox === 'ok' || prox === 'near')) || scorelessExternal);
    if (!singleTeamPreferred) return { keep: false, reason: 'teams' };
  }

  const contra = c.fixtureMapped ? null : competitionContradiction(c.title, game);
  if (contra) return { keep: false, reason: 'competition' };

  // Excluded terms are a title-based identity check too, so they do
  // not apply to fixture-mapped candidates: ONE's real 'הגדול
  // בהיסטוריה! 6:5 לבטיס על אתלטיקו!!!' for Atlético 5-6 Betis
  // (2026-12-06) carries 'היסטוריה' as hyperbole about this game
  // ('the greatest in history'), which the substring check reads as
  // a history compilation. Title-matched sources still get the check.
  const excl = c.fixtureMapped ? null : excludedCategory(c.title, game.league);
  if (excl) return { keep: false, reason: 'excluded' };

  if (!c.fixtureMapped && prox === 'bad') return { keep: false, reason: 'date' };

  const hs = game.homeScore;
  const as = game.awayScore;
  if (sc && hs != null && as != null) {
    const [a, b] = sc;
    // Veto (a) fires only when NO scoreline in the title matches the
    // fixture score (2026-11-04): a comeback headline's intermediate
    // score must not veto a title that also carries the final score.
    // Veto (b) below keeps first-score semantics — it targets titles
    // whose (single) score is written in the reversed order.
    if (!c.fixtureMapped && !titleHasScore(c.title, hs, as)) return { keep: false, reason: 'score' }; // veto (a)
    // Veto (b): home listed first + reversed digits + untrusted + undated.
    // Skipped for draws: a reversed draw scoreline is identical, so there
    // is no reversal to veto (e.g. "Leeds 0-0 Man Utd" is correct either way).
    const homeFirst = mentionIndex(c.title, home) <= mentionIndex(c.title, away);
    if (homeFirst && hs !== as && a === as && b === hs && !isTrusted(c) && prox === 'undated') {
      return { keep: false, reason: 'score-reversed' };
    }
  }

  return { keep: true, reason: 'ok' };
}
