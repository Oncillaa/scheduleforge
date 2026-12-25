export const DAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
export const CATEGORIES = ['class','focus','project','personal','other'];
export const CATEGORY_LABELS = {class:'Class',focus:'Focus',project:'Project',personal:'Personal',other:'Other'};
export const RECURRENCES = ['all','odd','even'];
export const RECURRENCE_LABELS = {all:'Every week',odd:'Odd weeks',even:'Even weeks'};
export const MAX_EVENTS = 120;
export const MAX_IMPORT_BYTES = 524288;
export const MAX_WINDOW_DAYS = 366;
const DAY_MS = 86400000;
const DATE_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
const TIME_FORMAT = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ID_FORMAT = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const encoder = new TextEncoder();

export function localDateString(date = new Date()) {
  return `${date.getFullYear().toString().padStart(4,'0')}-${(date.getMonth()+1).toString().padStart(2,'0')}-${date.getDate().toString().padStart(2,'0')}`;
}
export function dateFromISO(iso) {
  if (typeof iso !== 'string' || !DATE_FORMAT.test(iso) || iso < '1900-01-01' || iso > '9999-12-31')
    throw new Error('Use a valid date between 1900 and 9999.');
  const d = new Date(`${iso}T00:00:00.000Z`);
  if (!Number.isFinite(d.getTime()) || dateToISO(d) !== iso) throw new Error('That date does not exist.');
  return d;
}
export function dateToISO(date) { return date.toISOString().slice(0,10); }
export function addDays(date, n) { return new Date(date.getTime() + n * DAY_MS); }
export function weekday(date) { return (date.getUTCDay()+6)%7; }
export function weekInfo(input) {
  const d = typeof input === 'string' ? dateFromISO(input) : input;
  const monday = addDays(d, -weekday(d));
  const thursday = addDays(monday, 3);
  const year = thursday.getUTCFullYear();
  const january4 = new Date(Date.UTC(year,0,4));
  const week1 = addDays(january4, -weekday(january4));
  const number = 1 + Math.round((monday-week1)/(7*DAY_MS));
  return { monday, sunday:addDays(monday,6), year, number, parity:number%2 ? 'odd' : 'even' };
}
export function timeToMinutes(value) {
  if (typeof value !== 'string' || !TIME_FORMAT.test(value)) throw new Error('Enter a valid time (00:00–23:59).');
  return Number(value.slice(0,2))*60 + Number(value.slice(3,5));
}
export function minutesToTime(minutes) {
  return `${Math.floor(minutes/60).toString().padStart(2,'0')}:${(minutes%60).toString().padStart(2,'0')}`;
}
function boundedText(value, label, max, required = false, multiline = false) {
  if (typeof value !== 'string') throw new Error(`${label} must be text.`);
  const result = value.replace(/\r\n?/g,'\n').trim().normalize('NFC');
  if (required && !result) throw new Error(`Enter a ${label.toLowerCase()}.`);
  if (result.length > max) throw new Error(`${label} must be ${max} characters or fewer.`);
  if (CONTROL.test(result) || !multiline && /[\n\t]/.test(result)) throw new Error(`${label} contains unsupported whitespace or control characters.`);
  return result;
}
export function normalizeEvent(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Event must be an object.');
  if (typeof raw.id !== 'string' || !ID_FORMAT.test(raw.id)) throw new Error('Event ID is invalid.');
  const title = boundedText(raw.title,'Title',100,true);
  const location = boundedText(raw.location ?? '','Location',100);
  const notes = boundedText(raw.notes ?? '','Notes',400,false,true);
  const day = raw.day;
  if (!Number.isInteger(day) || day < 0 || day > 6) throw new Error('Choose a day of the week.');
  const startMin = timeToMinutes(raw.start);
  const endMin = timeToMinutes(raw.end);
  if (endMin <= startMin) throw new Error('End time must be after start time, on the same day.');
  if (!CATEGORIES.includes(raw.category)) throw new Error('Choose a known category.');
  if (!RECURRENCES.includes(raw.recurrence)) throw new Error('Choose a weekly repetition.');
  return { id:raw.id,title,day,start:raw.start,end:raw.end,category:raw.category,recurrence:raw.recurrence,location,notes };
}
export function sortedEvents(events) {
  return [...events].sort((a,b)=>a.day-b.day || a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.title.localeCompare(b.title));
}
export function parseBackup(text) {
  if (typeof text !== 'string' || text.length > MAX_IMPORT_BYTES || encoder.encode(text).length > MAX_IMPORT_BYTES)
    throw new Error('Schedule backup is limited to 512 KiB.');
  let document;
  try { document = JSON.parse(text.replace(/^\uFEFF/,'')); }
  catch { throw new Error('This is not a valid JSON backup.'); }
  if (!document || document.format !== 'scheduleforge' || document.version !== 1 || !Array.isArray(document.events))
    throw new Error('Expected a ScheduleForge version 1 backup.');
  if (document.events.length > MAX_EVENTS) throw new Error(`A schedule can hold up to ${MAX_EVENTS} events.`);
  const ids = new Set();
  return document.events.map((raw,i)=>{
    try {
      const event = normalizeEvent(raw);
      if (ids.has(event.id)) throw new Error('Event IDs must be unique.');
      ids.add(event.id);
      return event;
    } catch (error) { throw new Error(`Event ${i+1}: ${error.message}`); }
  });
}
export function makeBackup(events) {
  const backup = JSON.stringify({format:'scheduleforge',version:1,events:sortedEvents(events).map(normalizeEvent)},null,2)+'\n';
  parseBackup(backup);
  return backup;
}
export function isVisible(event,parity) { return event.recurrence === 'all' || event.recurrence === parity; }
export function eventsOverlap(a,b) {
  return a.id !== b.id && a.day === b.day &&
    (a.recurrence === 'all' || b.recurrence === 'all' || a.recurrence === b.recurrence) &&
    a.start < b.end && b.start < a.end;
}
export function conflictPairs(events) {
  const pairs = [];
  for (let i=0;i<events.length;i++) for (let j=i+1;j<events.length;j++)
    if (eventsOverlap(events[i],events[j])) pairs.push([events[i],events[j]]);
  return pairs;
}
export function findEvents(events, query, extraText=()=>'') {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return events.filter(event=>{
    const haystack = `${event.title} ${event.location} ${event.notes} ${CATEGORY_LABELS[event.category]} ${DAYS[event.day]} ${RECURRENCE_LABELS[event.recurrence]} ${extraText(event)}`.toLocaleLowerCase();
    return terms.every(term=>haystack.includes(term));
  });
}
// Greedy interval lanes arranged independently for each overlap-connected group.
export function allocateLanes(input) {
  const groups = []; let group = [], maxEnd = '';
  for (const event of sortedEvents(input)) {
    if (group.length && (event.day !== group[0].day || event.start >= maxEnd)) {
      groups.push(group); group=[]; maxEnd='';
    }
    group.push(event);
    if (event.end > maxEnd) maxEnd=event.end;
  }
  if (group.length) groups.push(group);
  return groups.flatMap(items=>{
    const ends = [];
    const placement = items.map(event=>{
      let lane = ends.findIndex(end=>end<=event.start);
      if (lane < 0) lane = ends.length;
      ends[lane] = event.end;
      return { event,lane };
    });
    return placement.map(item=>({...item,lanes:ends.length}));
  });
}
export function formatLocalICS(date,time) { return `${dateToISO(date).replaceAll('-','')}T${time.replace(':','')}00`; }
function escapeICS(value) {
  return value.replaceAll('\\','\\\\').replaceAll('\n','\\n').replaceAll(';','\\;').replaceAll(',','\\,');
}
export function foldICS(line) {
  let output='', current='', width=0;
  for (const char of line) {
    const bytes=encoder.encode(char).length;
    if (width+bytes > 75) { output+=current+'\r\n'; current=' '; width=1; }
    current+=char; width+=bytes;
  }
  return output+current;
}
export function calendarOccurrences(events,startISO,endISO) {
  const start=dateFromISO(startISO), end=dateFromISO(endISO);
  const days=(end-start)/DAY_MS+1;
  if (days<1) throw new Error('Export end date must not be before its start date.');
  if (days>MAX_WINDOW_DAYS) throw new Error(`Choose a window of ${MAX_WINDOW_DAYS} days or fewer.`);
  const checked=parseBackup(makeBackup(events));
  const byDay=DAYS.map((_,day)=>checked.filter(event=>event.day===day));
  const occurrences=[];
  for (let i=0;i<days;i++) {
    const date=addDays(start,i);
    const parity=weekInfo(date).parity;
    for (const event of byDay[weekday(date)]) if (isVisible(event,parity)) occurrences.push({event,date});
  }
  return occurrences;
}
export function buildICS(events,startISO,endISO,stamp=new Date()) {
  const occurrences=calendarOccurrences(events,startISO,endISO);
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Oncilla//ScheduleForge 1.0//EN','CALSCALE:GREGORIAN','X-WR-CALNAME:ScheduleForge'];
  const dtstamp=stamp.toISOString().replaceAll(/[-:]/g,'').split('.')[0]+'Z';
  for (const {event,date} of occurrences) {
    const datePart=dateToISO(date).replaceAll('-','');
    lines.push('BEGIN:VEVENT',`UID:${event.id}.${datePart}@scheduleforge.local`,`DTSTAMP:${dtstamp}`,
      `DTSTART:${formatLocalICS(date,event.start)}`,`DTEND:${formatLocalICS(date,event.end)}`,`SUMMARY:${escapeICS(event.title)}`);
    if (event.location) lines.push(`LOCATION:${escapeICS(event.location)}`);
    if (event.notes) lines.push(`DESCRIPTION:${escapeICS(event.notes)}`);
    lines.push(`CATEGORIES:${CATEGORY_LABELS[event.category]}`,'END:VEVENT');
  }
  return lines.concat('END:VCALENDAR').map(foldICS).join('\r\n')+'\r\n';
}
