import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core.mjs';

const event=(extra={})=>({...{id:'one',title:'Systems lab',day:0,start:'09:00',end:'10:00',category:'class',recurrence:'all',location:'Room 4',notes:'Line 1\nLine 2'},...extra});
const iso=C.dateToISO;

test('ISO weeks use week-years and include consecutive odd weeks across 53 → 1',()=>{
  let info=C.weekInfo('2024-12-30');
  assert.deepEqual([info.year,info.number,info.parity,iso(info.monday),iso(info.sunday)],[2025,1,'odd','2024-12-30','2025-01-05']);
  info=C.weekInfo('2021-01-03');
  assert.deepEqual([info.year,info.number,info.parity],[2020,53,'odd']);
  assert.deepEqual(['2020-12-28','2021-01-04','2021-01-11'].map(d=>C.weekInfo(d).parity),['odd','odd','even']);
});
test('date input rejects normalized-away leap dates and malformed dates',()=>{
  for(const date of ['2025-02-29','2025-2-3','2025-00-05','2025-13-01','1899-12-31','2025-01-32',' 2024-12-01',null]) assert.throws(()=>C.dateFromISO(date));
  assert.equal(iso(C.dateFromISO('2024-02-29')),'2024-02-29');
});
test('date-only day arithmetic crosses DST independently of host time zone',()=>{
  const d=C.dateFromISO('2026-03-29');
  assert.equal(C.weekday(d),6);
  assert.equal(iso(C.addDays(d,1)),'2026-03-30');
  assert.equal(C.localDateString(new Date(2026,1,3,10,40)),'2026-02-03');
});
test('times are strict and precise to a minute',()=>{
  assert.equal(C.timeToMinutes('00:00'),0);
  assert.equal(C.timeToMinutes('23:59'),1439);
  assert.equal(C.minutesToTime(545),'09:05');
  for(const value of ['24:00','9:00','03:60','03:04:52','',9]) assert.throws(()=>C.timeToMinutes(value));
});
test('normalization trims titles, canonicalizes notes, and strips unexpected properties',()=>{
  assert.deepEqual(C.normalizeEvent(event({title:' Systems lab ',notes:' A\r\nB ',unexpected:{bad:'x'}})),event({notes:'A\nB'}));
});
test('event validation rejects empty text, malformed ids, unknown enums, and overnight events',()=>{
  const invalid=[
    {title:'  '},{title:'a'.repeat(101)},{title:'X\nY'},{title:'a\u0000'},
    {location:'Room\t3'},{notes:'a'.repeat(401)},{day:7},{day:'3'},{day:-1},
    {start:'09:00',end:'09:00'},{start:'20:00',end:'07:00'},{id:'abc <script>'},
    {id:'a'.repeat(65)},{category:'grey'},{recurrence:'monthly'},
  ];
  for(const extra of invalid) assert.throws(()=>C.normalizeEvent(event(extra)),undefined,JSON.stringify(extra));
});
test('backups round trip with canonical sorting and explicit format',()=>{
  const events=[event({id:'two',day:6}),event({id:'three',start:'16:00',end:'17:00'}),event()];
  const backup=C.makeBackup(events);
  assert.deepEqual(C.parseBackup(backup).map(e=>e.id),['one','three','two']);
  assert.equal(JSON.parse(backup).version,1);
  assert.equal(C.parseBackup('\ufeff'+backup).length,3);
  assert.deepEqual(C.parseBackup(C.makeBackup([])),[]);
});
test('backup parser rejects duplicate entries and protects size limits',()=>{
  for(const value of ['{}','{ broken','[]',' '.repeat(524289),JSON.stringify({format:'scheduleforge',version:2,events:[]})]) assert.throws(()=>C.parseBackup(value));
  assert.throws(()=>C.makeBackup([event(),event()]),/unique/);
  assert.throws(()=>C.makeBackup(Array.from({length:121},(_,i)=>event({id:'e'+i}))),/120/);
  assert.throws(()=>C.parseBackup('я'.repeat(262145)),/512 KiB/);
});
test('JSON hostile keys are ignored and markup is kept literally as text',()=>{
  const backup='{"format":"scheduleforge","version":1,"events":[{"id":"x","title":"<img src=x onerror=alert(1)>","day":0,"start":"08:00","end":"08:30","category":"class","recurrence":"all","__proto__":{"bad":true}}]}';
  const result=C.parseBackup(backup);
  assert.equal(result[0].title,'<img src=x onerror=alert(1)>');
  assert.equal(result[0].bad,undefined);
  assert.equal({}.bad,undefined);
});
test('overlap excludes adjacent, same ID and different weekday events',()=>{
  const a=event();
  assert.ok(C.eventsOverlap(a,event({id:'b',start:'09:59',end:'11:00'})));
  assert.ok(!C.eventsOverlap(a,event({id:'b',start:'10:00',end:'11:00'})));
  assert.ok(!C.eventsOverlap(a,event({id:'b',day:1})));
  assert.ok(!C.eventsOverlap(a,a));
});
test('odd and even rules may share a slot; every-week conflicts against both',()=>{
  const odd=event({id:'odd',recurrence:'odd'}), even=event({id:'even',recurrence:'even'});
  assert.equal(C.eventsOverlap(odd,even),false);
  assert.equal(C.eventsOverlap(event(),odd),true);
  assert.equal(C.eventsOverlap(event(),even),true);
  assert.equal(C.isVisible(odd,'odd'),true);
  assert.equal(C.isVisible(odd,'even'),false);
  assert.equal(C.conflictPairs([odd,even,event()]).length,2);
});
test('overlapping chain reuses lanes and adjacent blocks restart lane count',()=>{
  const items=[
    event({id:'left',start:'09:00',end:'10:15'}),event({id:'low',start:'09:30',end:'10:30'}),
    event({id:'mid',start:'10:20',end:'11:00'}),event({id:'right',start:'11:00',end:'12:00'}),
    event({id:'sun',day:6}),
  ];
  assert.deepEqual(C.allocateLanes(items).map(({event,lane,lanes})=>[event.id,lane,lanes]),[['left',0,2],['low',1,2],['mid',0,2],['right',0,1],['sun',0,1]]);
});
test('search combines terms across title, weekday, category, notes and location',()=>{
  const records = [event(),event({id:'b',day:2,title:'Практика',notes:'Чертёж'})];
  assert.deepEqual(C.findEvents(records,'ROOM class monday').map(e=>e.id),['one']);
  assert.deepEqual(C.findEvents(records,'ПРАКТИКА   чертёж').map(e=>e.id),['b']);
  assert.deepEqual(C.findEvents(records,'missing'),[]);
});
test('ICS occurrences are inclusive and track real week parity across week 53 and week 1',()=>{
  const events=[event({id:'odd',recurrence:'odd'}),event({id:'even',recurrence:'even'}),event({id:'sun',recurrence:'all',day:6})];
  const occurrences=C.calendarOccurrences(events,'2020-12-28','2021-01-11').map(({date,event})=>[iso(date),event.id]);
  assert.deepEqual(occurrences,[['2020-12-28','odd'],['2021-01-03','sun'],['2021-01-04','odd'],['2021-01-10','sun'],['2021-01-11','even']]);
  assert.equal(C.calendarOccurrences(events,'2021-01-05','2021-01-05').length,0);
});
test('ICS date bounds fail closed',()=>{
  assert.throws(()=>C.calendarOccurrences([event()],'2025-03-01','2025-02-28'),/before/);
  assert.throws(()=>C.calendarOccurrences([event()],'2025-01-01','2026-01-02'),/366/);
  assert.throws(()=>C.calendarOccurrences([event()],'','2025-03-03'),/valid date/);
  assert.equal(C.calendarOccurrences([],'2024-01-01','2024-12-31').length,0);
});
test('ICS uses deterministic occurrence UIDs and floating local times',()=>{
  const ics=C.buildICS([event()],'2026-05-04','2026-05-11',new Date('2026-12-25T05:30:33.457Z'));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.match(ics,/UID:one\.20260504@scheduleforge\.local\r\nDTSTAMP:20261225T053033Z\r\nDTSTART:20260504T090000\r\nDTEND:20260504T100000/);
  assert.match(ics,/UID:one\.20260511@scheduleforge\.local/);
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length,2);
  assert.ok(!ics.includes('RRULE'));
  assert.ok(!ics.includes('METHOD:'));
  assert.ok(!ics.includes('ORGANIZER'));
});
test('ICS escapes commas, semicolons, backslashes, and line injection',()=>{
  const record=event({title:'Room, A; B\\C',notes:'line one\nBEGIN:VEVENT',location:'Lab 20; east'});
  const ics=C.buildICS([record],'2026-05-04','2026-05-04');
  assert.ok(ics.includes('SUMMARY:Room\\, A\\; B\\\\C\r\n'));
  assert.ok(ics.includes('DESCRIPTION:line one\\nBEGIN:VEVENT\r\n'));
  assert.ok(ics.includes('LOCATION:Lab 20\\; east\r\n'));
  assert.equal(ics.split('\r\n').filter(line=>line==='BEGIN:VEVENT').length,1);
});
test('ICS folds UTF-8 by octets without splitting code points',()=>{
  const value='SUMMARY:'+('Расписание 🧑‍💻 '.repeat(25));
  const result=C.foldICS(value);
  assert.ok(result.includes('\r\n '));
  for (const line of result.split('\r\n')) assert.ok(Buffer.byteLength(line,'utf8')<=75);
  assert.equal(result.replaceAll('\r\n ',''),value);
});
