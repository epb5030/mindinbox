import * as chrono from 'chrono-node';
import type { AutoTagRule, ChecklistItem, ParsedMessage, ParsedReminder } from './types.js';

const HASHTAG_REGEX = /(?:^|[\s(])#([a-zA-Z0-9][a-zA-Z0-9_/-]*)/g;
const CHECKLIST_LINE_REGEX = /^\s*[-*]\s+(?:\[([ xX])\]\s+)?(.+)$/;
const REMINDER_PREFIX_REGEX = /^(?:please\s+)?remind\s+me\b/i;

export interface ParseOptions {
  referenceDate?: Date;
  autoTagRules?: AutoTagRule[];
  /** IANA time zone (e.g. 'Europe/Berlin') used to read times like "8am". Defaults to the runtime's zone. */
  timezone?: string;
}

/** Offset of `timeZone` from UTC at `date`, in minutes (e.g. +60 for Berlin in winter). */
export function timezoneOffsetMinutes(timeZone: string, date: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000);
}

export function extractTags(text: string, autoTagRules: AutoTagRule[] = []): string[] {
  const tags = new Set<string>();

  for (const match of text.matchAll(HASHTAG_REGEX)) {
    const rawTag = match[1]?.toLowerCase().replace(/\/+$/, '');
    if (rawTag && rawTag !== 'createlist') {
      tags.add(rawTag);
    }
  }

  const lowerText = text.toLowerCase();
  for (const rule of autoTagRules) {
    const kw = rule.keyword.trim().toLowerCase();
    const tag = rule.tag.trim().toLowerCase().replace(/^#/, '');
    if (kw && tag && lowerText.includes(kw)) {
      tags.add(tag);
    }
  }

  return Array.from(tags);
}

export function extractChecklist(text: string): ChecklistItem[] {
  const lines = text.split(/\r?\n/);
  const items: ChecklistItem[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const match = line.match(CHECKLIST_LINE_REGEX);
    if (match) {
      const checkState = match[1];
      const itemText = match[2]?.trim();
      if (itemText) {
        items.push({
          id: `item-${i + 1}`,
          text: itemText,
          checked: checkState ? checkState.toLowerCase() === 'x' : false,
        });
      }
    }
  }

  return items;
}

export function extractReminder(
  text: string,
  referenceDate: Date = new Date(),
  timezone?: string,
): ParsedReminder | null {
  // Only the first line is the reminder; later lines (e.g. a checklist) are not part of it.
  const trimmed = (text.trim().split(/\r?\n/)[0] ?? '').trim();
  if (!REMINDER_PREFIX_REGEX.test(trimmed)) {
    return null;
  }

  const refOffset = timezone ? timezoneOffsetMinutes(timezone, referenceDate) : undefined;
  const results = chrono.parse(
    trimmed,
    refOffset === undefined ? referenceDate : { instant: referenceDate, timezone: refOffset },
    { forwardDate: true },
  );
  const first = results[0];
  if (!first) {
    return null;
  }

  let remindDate = first.start.date();
  if (timezone && refOffset !== undefined) {
    // chrono applies the offset in force *now*; correct it if a DST change
    // falls between now and the reminder (e.g. "next Monday at 9am").
    const targetOffset = timezoneOffsetMinutes(timezone, remindDate);
    if (targetOffset !== refOffset) {
      remindDate = new Date(remindDate.getTime() - (targetOffset - refOffset) * 60_000);
    }
  }
  const withoutPrefix = trimmed.replace(REMINDER_PREFIX_REGEX, '').trim();
  const message = withoutPrefix
    .replace(first.text, '')
    .replace(/^\s*(?:to|about|that)\s+/i, '')
    .replace(/\s+(?:to|at|on|in)\s*$/i, '')
    .replace(HASHTAG_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    remindAt: remindDate.toISOString(),
    matchedText: first.text,
    message: message || trimmed,
  };
}

export function parseCaptureMessage(rawText: string, options: ParseOptions = {}): ParsedMessage {
  const tags = extractTags(rawText, options.autoTagRules);
  const checklist = extractChecklist(rawText);
  const reminder = extractReminder(rawText, options.referenceDate, options.timezone);

  const cleanText = rawText.trim();

  return {
    rawText,
    cleanText,
    tags,
    checklist,
    reminder,
  };
}

/** Progress of a checklist, e.g. { done: 2, total: 5 }. */
export function checklistProgress(items: ChecklistItem[]): { done: number; total: number } {
  return { done: items.filter((i) => i.checked).length, total: items.length };
}

/**
 * Ticks or unticks one checklist item by rewriting its line in the note text
 * (`- item` <-> `- [x] item`), so the text stays the single source of truth.
 * Item ids come from extractChecklist ("item-<line number>").
 * Returns the new text, or null if no checklist item has that id.
 */
export function setChecklistItemChecked(text: string, itemId: string, checked: boolean): string | null {
  const match = /^item-(\d+)$/.exec(itemId);
  if (!match) return null;
  const lines = text.split(/(\r?\n)/); // keep the original line endings
  const index = (Number(match[1]) - 1) * 2;
  const line = lines[index];
  if (line === undefined) return null;
  const parts = /^(\s*[-*]\s+)(\[[ xX]\]\s+)?(.+)$/.exec(line);
  if (!parts || !parts[3]?.trim()) return null;
  // Keep the author's style: "- item" lines only gain a box when ticked.
  const box = checked ? '[x] ' : parts[2] ? '[ ] ' : '';
  lines[index] = `${parts[1]}${box}${parts[3]}`;
  return lines.join('');
}

/** Ancestors of a nested tag: 'work/projects/q1' -> ['work', 'work/projects']. */
export function tagAncestors(tag: string): string[] {
  const parts = tag.split('/');
  return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join('/'));
}

/** Normalises user-supplied tag names the same way hashtags are parsed. */
export function normalizeTagName(name: string): string {
  return name.trim().replace(/^#+/, '').toLowerCase().replace(/\/+$/, '').replace(/^\/+/, '');
}
