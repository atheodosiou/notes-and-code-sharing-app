import { differenceInCalendarDays, format, formatDistanceToNowStrict, isToday, isYesterday } from 'date-fns';

/** Short time for the list: "2m", "1h", "Yesterday", "Mon", "Dec 2". */
export function shortTime(iso: string): string {
  const d = new Date(iso);
  const mins = (Date.now() - d.getTime()) / 60000;
  if (mins < 1) return 'now';
  if (mins < 60) return `${Math.floor(mins)}m`;
  if (isToday(d)) return `${Math.floor(mins / 60)}h`;
  if (isYesterday(d)) return 'Yesterday';
  if (differenceInCalendarDays(new Date(), d) < 7) return format(d, 'EEE');
  return format(d, 'MMM d');
}

/** "2 minutes ago". */
export function ago(iso: string): string {
  const d = new Date(iso);
  if (Date.now() - d.getTime() < 45_000) return 'just now';
  return `${formatDistanceToNowStrict(d)} ago`;
}

export function dayLabel(iso: string): string {
  const d = new Date(iso);
  if (isToday(d)) return `Today ${format(d, 'HH:mm')}`;
  if (isYesterday(d)) return `Yesterday ${format(d, 'HH:mm')}`;
  return format(d, 'MMM d');
}

/** What is left until a moment in the future: "23 h", "45 min", "6 days". */
export function timeLeft(iso: string): string {
  const mins = Math.max(1, Math.ceil((new Date(iso).getTime() - Date.now()) / 60000));
  if (mins < 60) return `${mins} min`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`;
}

/** "Opened 3 times · last today 15:02". */
export function openedText(count: number, last: string | null): string {
  if (!count || !last) return 'Not opened yet';
  const when = dayLabel(last).replace(/^(Today|Yesterday)/, (w) => w.toLowerCase());
  return `Opened ${count === 1 ? 'once' : `${count} times`} · last ${when}`;
}
