import * as chrono from 'chrono-node';
import type { AutoTagRule, ChecklistItem, ParsedMessage, ParsedReminder } from './types.js';

const HASHTAG_REGEX = /(?:^|[\s(])#([a-zA-Z0-9][a-zA-Z0-9_/-]*)/g;
const CHECKLIST_LINE_REGEX = /^\s*[-*]\s+(?:\[([ xX])\]\s+)?(.+)$/;
const REMINDER_PREFIX_REGEX = /^(?:please\s+)?remind\s+me\b/i;

export interface ParseOptions {
  referenceDate?: Date;
  autoTagRules?: AutoTagRule[];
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

export function extractReminder(text: string, referenceDate: Date = new Date()): ParsedReminder | null {
  const trimmed = text.trim();
  if (!REMINDER_PREFIX_REGEX.test(trimmed)) {
    return null;
  }

  const results = chrono.parse(trimmed, referenceDate, { forwardDate: true });
  const first = results[0];
  if (!first) {
    return null;
  }

  const remindDate = first.start.date();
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
  const reminder = extractReminder(rawText, options.referenceDate);

  const cleanText = rawText.trim();

  return {
    rawText,
    cleanText,
    tags,
    checklist,
    reminder,
  };
}
