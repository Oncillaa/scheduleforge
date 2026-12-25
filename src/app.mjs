import {
  DAYS,CATEGORIES,CATEGORY_LABELS,RECURRENCE_LABELS,MAX_EVENTS,MAX_IMPORT_BYTES,
  localDateString,dateFromISO,dateToISO,addDays,weekday,weekInfo,timeToMinutes,minutesToTime,
  normalizeEvent,sortedEvents,parseBackup,makeBackup,isVisible,eventsOverlap,conflictPairs,
  findEvents,allocateLanes,calendarOccurrences,buildICS
} from './core.mjs';
import {translate,quantity,localError} from './i18n.mjs';

const $ = id => document.getElementById(id);
const APP_PATH = new URL('../',import.meta.url).pathname;
const DATA_KEY = 'scheduleforge.v1.timetable:'+APP_PATH;
const PREF_KEY = 'scheduleforge.v1.remember:'+APP_PATH;
const LANG_KEY = 'scheduleforge.v1.language:'+APP_PATH;
let lang = navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en';
try {
  const preference = localStorage.getItem(LANG_KEY);
  if(['ru','en'].includes(preference)) lang=preference;
} catch {}
const t = phrase=>translate(lang,phrase);
const bilingual = (english,russian)=>lang==='ru'?russian:english;
const MOBILE = window.matchMedia('(max-width: 650px)');
const MIN_ANCHOR = '1900-01-08', MAX_ANCHOR = '9999-12-26';
const SVG = 'http://www.w3.org/2000/svg';
const FORM_KEYS = ['title','day','recurrence','start','end','category','location','notes'];
const sampleRows = [
  ['studio-brief','Studio brief',0,'09:00','10:15','project','all','Studio 02','Review last week and pick the next deliverable.'],
  ['applied-math','Applied mathematics',0,'11:00','12:30','class','all','Room 204',''],
  ['quiet-build','Quiet build',0,'14:00','15:30','focus','all','Library','Keep notifications off.'],
  ['systems','Systems lab',1,'09:30','11:00','class','even','Lab 03','Bring the notes from the previous lab.'],
  ['odd-systems','Design systems',1,'09:30','11:00','class','odd','Studio 01','Review components and typography.'],
  ['field-notes','Field notes',1,'12:30','13:30','focus','all','Library',''],
  ['prototype','Prototype review',1,'15:00','16:00','project','all','Studio 02',''],
  ['visual-language','Visual language',2,'08:30','10:00','class','all','Studio 01',''],
  ['reading','Reading block',2,'11:15','12:30','focus','all','Library',''],
  ['studio','Open studio',2,'14:00','16:00','project','even','Studio 02',''],
  ['research','Research sprint',2,'14:00','15:15','project','odd','Studio 02',''],
  ['archive','Archive review',2,'15:10','16:15','personal','even','Desk','Demo: this conflicts with Open studio.'],
  ['data','Data & design',3,'09:00','10:30','class','all','Room 306',''],
  ['office-hour','Office hours',3,'12:30','13:30','other','all','Room 202',''],
  ['peer-critique','Peer critique',3,'14:30','16:00','project','all','Studio 01',''],
  ['writing','Writing lab',4,'09:30','11:00','class','all','Room 108',''],
  ['weekly-wrap','Weekly wrap',4,'12:00','13:15','focus','all','Desk',''],
  ['library','Library visit',5,'10:00','11:00','personal','all','Library',''],
];
function sample() {
  return sampleRows.map(([id,title,day,start,end,category,recurrence,location,notes])=>
    normalizeEvent({id,title:t(title),day,start,end,category,recurrence,location:t(location),notes:t(notes)}));
}
const bootDate = dateFromISO(localDateString());
let anchor = dateToISO(weekInfo(bootDate).monday);
let focusDay=weekday(bootDate), scope='week', query='', editingId=null, isExample=true;
let remember=true, storageOK=true, events=sample(), toastTimer, pendingConfirm=false, focusBack=null, weekViewKey='';
let initialError='';
let storedExample=false;
const [initialNodes,initialAttributes]=captureStaticText();
function captureStaticText() {
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  const nodes=[];
  let node;
  while((node=walker.nextNode())) {
    const value=node.textContent.trim();
    if(value&&translate('ru',value)!==value) nodes.push([node,value]);
  }
  const attributes=[];
  for(const element of document.body.querySelectorAll('[title],[aria-label],[placeholder]')) {
    for(const attr of ['title','aria-label','placeholder']) {
      const value=element.getAttribute(attr);
      if(value&&translate('ru',value)!==value) attributes.push([element,attr,value]);
    }
  }
  return [nodes,attributes];
}
function translateStatic() {
  document.documentElement.lang=lang;
  document.title=lang==='ru'?'ScheduleForge · Планировщик недели':'ScheduleForge · Weekly workspace';
  for(const [node,value] of initialNodes) if(node.isConnected) node.textContent=node.textContent.replace(node.textContent.trim(),t(value));
  for(const [node,attr,value] of initialAttributes) if(node.isConnected) node.setAttribute(attr,t(value));
  const selector=$('language');
  const label=bilingual('Switch to Russian','Переключить на английский');
  selector.textContent=lang==='ru'?'EN':'RU';
  selector.setAttribute('aria-label',label);
  selector.title=label;
  $('open-data').setAttribute('aria-label',t('Files and settings'));
  $('add-event').setAttribute('aria-label',t('New event'));
}
try {
  remember = localStorage.getItem(PREF_KEY)!=='off';
  const stored = remember ? localStorage.getItem(DATA_KEY) : null;
  if (stored) {
    try { events=parseBackup(stored); isExample=false; }
    catch { initialError='Saved timetable could not be read. Showing the sample instead.'; }
  } else if (!remember) { events=[]; isExample=false; }
} catch { storageOK=false; remember=false; initialError='Browser storage is unavailable. Use Export JSON to keep your timetable.'; }

function el(tag, cls, content) {
  const node=document.createElement(tag);
  if (cls) node.className=cls;
  if (typeof content==='string') node.textContent=content;
  return node;
}
function icon(name, cls='icon') {
  const svg=document.createElementNS(SVG,'svg'), use=document.createElementNS(SVG,'use');
  svg.setAttribute('class',cls); svg.setAttribute('aria-hidden','true');
  use.setAttribute('href',`#i-${name}`); svg.append(use);
  return svg;
}
function button(label, cls) { const result=el('button',cls,label); result.type='button'; return result; }
function replace(id,...nodes) { $(id).replaceChildren(...nodes); }
function text(id,value) { $(id).textContent=value; }
function fmtDate(date,options) { return new Intl.DateTimeFormat(lang==='ru'?'ru-RU':'en-GB',{...options,timeZone:'UTC'}).format(date); }
function plural(n,singular) { return quantity(lang,n,singular); }
function dayShort(day) { return t(DAYS[day].slice(0,3)); }
function dayName(day) { return t(DAYS[day]); }
function catName(category) { return t(CATEGORY_LABELS[category]); }
function recName(recurrence) { return t(RECURRENCE_LABELS[recurrence]); }
function durationText(min) {
  const h=Math.floor(min/60), m=min%60;
  return `${h ? h+bilingual('h',' ч') : ''}${h&&m?' ':''}${m || !h ? m+bilingual('m',' мин') : ''}`;
}
function matching(list,q) { return findEvents(list,q,event=>`${dayName(event.day)} ${dayShort(event.day)} ${catName(event.category)} ${recName(event.recurrence)}`); }
function eventTime(event) { return `${event.start}–${event.end}`; }
function todayISO() { return localDateString(); }
function thisWeek() { return weekInfo(anchor); }

function notice(message) {
  clearTimeout(toastTimer);
  const target=$('toast');
  target.textContent=localError(lang,t(message));
  target.hidden=false;
  toastTimer=setTimeout(()=>{ target.hidden=true; },5000);
}
function showError(target,message='') {
  target.hidden=!message;
  target.textContent=localError(lang,t(message));
}
function persist() {
  if (!remember || !storageOK) return;
  try { localStorage.setItem(DATA_KEY,makeBackup(events)); }
  catch {
    storageOK=false;
    remember=false;
    notice('Could not save in this browser. Export a JSON backup to keep your changes.');
  }
}
function storageStatus() {
  const badge=$('storage-badge');
  const label=t(!storageOK?'STORAGE UNAVAILABLE':remember?'LOCAL WORKSPACE':'TEMPORARY TAB');
  badge.replaceChildren(el('span'),document.createTextNode(label));
  badge.classList.toggle('temporary',!remember||!storageOK);
  $('persist-choice').checked=remember&&storageOK;
  $('persist-choice').disabled=!storageOK;
  text('privacy-copy',t(!storageOK?'Saving is unavailable. An older copy may still be in the browser’s site data.':
    remember?'Your timetable stays in this browser.':'This tab is temporary. Export a backup if you want to keep it.'));
}
function dateSpan(start,end) {
  const sameYear=start.getUTCFullYear()===end.getUTCFullYear();
  const sameMonth=sameYear && start.getUTCMonth()===end.getUTCMonth();
  const dayMonth={day:'numeric',month:'short'};
  if (sameMonth) return `${start.getUTCDate()}–${fmtDate(end,{...dayMonth,year:'numeric'})}`;
  if (sameYear) return `${fmtDate(start,dayMonth)}–${fmtDate(end,{...dayMonth,year:'numeric'})}`;
  return `${fmtDate(start,{...dayMonth,year:'numeric'})}–${fmtDate(end,{...dayMonth,year:'numeric'})}`;
}
function getWeekTitle(week) {
  const current=weekInfo(todayISO()).monday;
  const delta=Math.round((week.monday-current)/86400000);
  if(delta===0) return t('This week');
  if(delta===-7) return t('Last week');
  if(delta===7) return t('Next week');
  return bilingual(`Week ${week.number}`,`Неделя ${week.number}`);
}
function categoryDot(category) { return el('span',`legend-dot event-${category}`); }
function card(event, conflict, pos) {
  const node=button('',`event-card event-${event.category}${conflict?' is-conflict':''}${pos?' on-grid':''}`);
  const summary=`${event.title}, ${dayName(event.day)}, ${eventTime(event)}, ${recName(event.recurrence)}${event.location?', '+event.location:''}${conflict?bilingual(', schedule collision',', пересечение'):''}`;
  node.setAttribute('aria-label',summary);
  node.title=summary;
  node.dataset.eventId=event.id;
  const compact=pos && pos.duration < .5;
  const body=el('span',compact?'compact-text':'');
  body.append(el('span','event-title',event.title),el('span','event-time',eventTime(event)));
  if (!compact && event.location && (!pos||pos.duration>=.95)) body.append(el('span','event-location',event.location));
  node.append(body);
  if (pos) for (const [key,value] of Object.entries(pos)) node.style.setProperty(`--${key}`,value);
  node.addEventListener('click',()=>openEditor(event,node));
  return node;
}
function renderTimeline(week,visible,weekEvents,conflicted) {
  const oldScroll=$('timeline').scrollTop;
  const opening=Math.min(8,...weekEvents.map(event=>Math.floor(timeToMinutes(event.start)/60)));
  const closing=Math.max(18,...weekEvents.map(event=>Math.ceil(timeToMinutes(event.end)/60)));
  const grid=el('div','timeline-grid');
  grid.style.setProperty('--hours',closing-opening);
  grid.append(el('div','column-head time-head',t('TIME')));
  const today=todayISO();
  for(let day=0;day<7;day++) {
    const date=addDays(week.monday,day);
    const head=el('div',`column-head${dateToISO(date)===today?' today':''}`);
    const labels=el('div');
    labels.append(el('div','day-name',dayShort(day)),el('div','day-date',fmtDate(date,{day:'2-digit',month:'short'})));
    const add=button('','button add-slot');
    add.setAttribute('aria-label',`${t('New event')}: ${dayName(day)}`);
    add.title=add.getAttribute('aria-label');
    add.append(icon('plus'));
    add.addEventListener('click',()=>openEditor(null,add,day));
    head.append(labels,add);
    grid.append(head);
  }
  const axis=el('div','axis');
  for(let h=opening;h<closing;h++) {
    const item=el('div','axis-label',minutesToTime(h*60));
    item.style.setProperty('--offset',h-opening);
    axis.append(item);
  }
  grid.append(axis);
  for(let day=0;day<7;day++) {
    const date=addDays(week.monday,day);
    const track=el('div',`day-track${dateToISO(date)===today?' track-today':''}`);
    const entries=allocateLanes(visible.filter(event=>event.day===day));
    for (const {event,lane,lanes} of entries) track.append(card(event,conflicted.has(event.id),{
      top:timeToMinutes(event.start)/60-opening,duration:(timeToMinutes(event.end)-timeToMinutes(event.start))/60,lane,lanes
    }));
    grid.append(track);
  }
  const nodes=[grid];
  if (!visible.length) nodes.push(el('div','no-results',t(query?'No events match this search.':'Nothing planned for this week. Add your first event.')));
  replace('timeline',...nodes);
  const key=dateToISO(week.monday);
  if(key===weekViewKey) $('timeline').scrollTop=oldScroll;
  weekViewKey=key;
}
function renderAgenda(week,visible,conflicted) {
  const tabBar=el('div','day-tabs');
  tabBar.setAttribute('aria-label',t('Day of week'));
  const today=todayISO();
  for(let day=0;day<7;day++) {
    const date=addDays(week.monday,day);
    const tab=button('',`day-tab${dateToISO(date)===today?' today':''}${visible.some(event=>event.day===day)?' has-items':''}`);
    tab.dataset.day=String(day);
    tab.setAttribute('aria-pressed',String(day===focusDay));
    if(dateToISO(date)===today) tab.setAttribute('aria-current','date');
    tab.setAttribute('aria-label',`${dayName(day)}, ${fmtDate(date,{day:'numeric',month:'long'})}`);
    tab.append(el('span','',dayShort(day)),el('strong','',String(date.getUTCDate())));
    tab.addEventListener('click',()=>{
      focusDay=day;
      renderAgenda(week,visible,conflicted);
      $('agenda').querySelector(`[data-day="${focusDay}"]`)?.focus();
    });
    tabBar.append(tab);
  }
  const header=el('div','day-agenda-header');
  const current=visible.filter(event=>event.day===focusDay);
  header.append(el('strong','',`${dayName(focusDay)} · ${plural(current.length,'event')}`));
  const add=button(t('Add event'),'button button-quiet');
  add.prepend(icon('plus'));
  add.addEventListener('click',()=>openEditor(null,add,focusDay));
  header.append(add);
  const agendaList=el('div','agenda-events');
  if (current.length) for (const event of current) agendaList.append(card(event,conflicted.has(event.id)));
  else agendaList.append(el('div','agenda-empty',t(query?'No matches on this day.':'This day is clear.')));
  replace('agenda',tabBar,header,agendaList);
}
function renderRules() {
  const view=matching(sortedEvents(events),query);
  const conflicts=new Set(conflictPairs(events).flat().map(event=>event.id));
  const head=el('div','rules-head');
  head.append(el('strong','',plural(view.length,'rule')),el('span','',t('Includes odd and even weeks')));
  const list=el('div','rules-list');
  for (const event of view) {
    const row=button('','rule-row');
    const name=el('span','rule-name',event.title);
    const endIcon=conflicts.has(event.id)?icon('alert','icon rule-alert'):icon('edit');
    name.prepend(categoryDot(event.category));
    row.dataset.eventId=event.id;
    row.append(name,el('span','rule-meta time-meta',eventTime(event)),el('span','rule-meta',`${dayShort(event.day)} · ${recName(event.recurrence)}`),endIcon);
    row.setAttribute('aria-label',`${t('Edit event')}: ${event.title}, ${dayName(event.day)}, ${eventTime(event)}, ${recName(event.recurrence)}${conflicts.has(event.id)?bilingual(', schedule collision',', пересечение'):''}`);
    row.addEventListener('click',()=>openEditor(event,row));
    list.append(row);
  }
  if(!view.length) list.append(el('div','rules-empty',t(query?'No rules match this search.':'No timetable rules yet.')));
  replace('rules',head,list);
}
function renderRail(visible,pairs) {
  const durations=Object.fromEntries(CATEGORIES.map(id=>[id,0]));
  for (const event of visible) durations[event.category]+=timeToMinutes(event.end)-timeToMinutes(event.start);
  const total=Object.values(durations).reduce((a,b)=>a+b,0);
  text('hours-value',durationText(total));
  const breakdown=[], bars=[];
  for(const category of CATEGORIES) if(durations[category]) {
    const row=el('div','breakdown-row');
    row.append(categoryDot(category),el('span','',catName(category)),el('span','',durationText(durations[category])));
    const bar=el('div',`event-${category}`);
    bar.style.flex=String(durations[category]);
    breakdown.push(row); bars.push(bar);
  }
  if(!breakdown.length) breakdown.push(el('div','breakdown-row',t('No time booked.')));
  replace('category-breakdown',...breakdown);
  replace('category-meter',...bars);
  const coll=[];
  if (!pairs.length) {
    const clear=el('div','clear-collisions',t('No overlaps this week.'));
    clear.prepend(icon('check'));
    coll.push(clear);
  }
  for(const [a,b] of pairs.slice(0,4)) {
    const row=button('','collision-row');
    const copy=el('span');
    copy.append(el('strong','',`${dayShort(a.day)} · ${a.start>b.start?a.start:b.start}`),el('small','',`${a.title} / ${b.title}`));
    row.append(icon('alert'),copy);
    row.setAttribute('aria-label',bilingual(`Collision: edit ${a.title}; overlaps ${b.title}`,`Пересечение: изменить «${a.title}»; конфликт с «${b.title}»`));
    row.addEventListener('click',()=>openEditor(a,row));
    coll.push(row);
  }
  if(pairs.length>4) coll.push(el('p','more-collisions',bilingual(`+${pairs.length-4} more collisions`,`Пересечений ещё: ${pairs.length-4}`)));
  replace('collision-list',...coll);
}
function renderLegend() {
  replace('legend',...CATEGORIES.map(category=>{
    const item=el('li','',catName(category));
    item.prepend(categoryDot(category));
    return item;
  }));
}
function render() {
  const week=thisWeek();
  const weekEvents=sortedEvents(events.filter(event=>isVisible(event,week.parity)));
  const pairs=conflictPairs(weekEvents);
  const conflicted=new Set(pairs.flat().map(event=>event.id));
  const visible=matching(weekEvents,query);
  text('board-title',scope==='week'?getWeekTitle(week):t('All weekly rules'));
  text('week-range',dateSpan(week.monday,week.sunday));
  text('week-number',String(week.number).padStart(2,'0'));
  text('week-parity',t(week.parity.toUpperCase()));
  text('week-total',String(weekEvents.length));
  text('mode-label',`${t(scope==='week'?'WEEK VIEW':'ALL RULES')}${isExample?' · '+t('SYNTHETIC SAMPLE'):''}`);
  $('prev-week').disabled=anchor<=MIN_ANCHOR;
  $('next-week').disabled=dateToISO(addDays(week.monday,7))>MAX_ANCHOR;
  $('show-all').setAttribute('aria-pressed',String(scope==='all'));
  $('search').placeholder=t(scope==='week'?'Search this week':'Search all rules');
  $('search').setAttribute('aria-label',$('search').placeholder);
  $('jump-date').value=anchor;
  $('timeline').hidden=scope!=='week';
  $('agenda').hidden=scope!=='week';
  $('rules').hidden=scope!=='all';
  if(scope==='week') {
    renderTimeline(week,visible,weekEvents,conflicted);
    renderAgenda(week,visible,conflicted);
  } else renderRules();
  renderRail(weekEvents,pairs);
  storageStatus();
}
function setAnchor(date) {
  const monday=dateToISO(weekInfo(date).monday);
  if(monday<MIN_ANCHOR || monday>MAX_ANCHOR) return false;
  anchor=monday;
  return true;
}
function changeWeek(direction) { if(setAnchor(addDays(thisWeek().monday,7*direction))) render(); }

function buildOptions() {
  replace('event-day',...DAYS.map((day,i)=>new Option(dayName(i),i)));
  replace('event-category',...CATEGORIES.map(category=>new Option(catName(category),category)));
  renderLegend();
}
function newEventId() {
  let id;
  do {
    if(typeof crypto.randomUUID==='function') id=crypto.randomUUID();
    else id='sf-'+Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  } while(events.some(event=>event.id===id));
  return id;
}
function formValues() {
  const form=$('event-form'), raw={id:editingId||'draft'};
  for(const key of FORM_KEYS) raw[key]=form.elements[key].value;
  raw.day=Number(raw.day);
  return raw;
}
function previewConflicts() {
  const input=formValues();
  const warning=$('event-overlap');
  try {
    if (timeToMinutes(input.end)<=timeToMinutes(input.start)) { showError(warning); return; }
  } catch { showError(warning); return; }
  const overlaps=events.filter(event=>event.id!==editingId && eventsOverlap({...input,id:null},event));
  if(!overlaps.length) { showError(warning); return; }
  const shown=overlaps.slice(0,3).map(event=>event.title).join(', ');
  showError(warning,bilingual(
    `Overlaps: ${shown}${overlaps.length>3?` +${overlaps.length-3} more`:''}. You can still save.`,
    `Пересечение: ${shown}${overlaps.length>3?` и ещё ${overlaps.length-3}`:''}. Событие можно сохранить.`
  ));
}
function openEditor(event, opener, day=focusDay) {
  if (!event && events.length>=MAX_EVENTS) { notice(bilingual(`This timetable already has ${MAX_EVENTS} events.`,`В расписании уже ${MAX_EVENTS} событий.`)); return; }
  editingId=event?.id??null;
  focusBack=opener;
  const form=$('event-form');
  const values=event||{title:'',day,start:'09:00',end:'10:00',category:'class',recurrence:'all',location:'',notes:''};
  for(const key of FORM_KEYS) form.elements[key].value=values[key];
  text('event-dialog-title',t(event?'Edit event':'New event'));
  text('event-kicker',event?`${dayName(event.day)} · ${recName(event.recurrence)}`.toUpperCase():t('WEEKLY RULE'));
  $('delete-event').hidden=!event;
  showError($('event-error'));
  previewConflicts();
  $('event-dialog').showModal();
}
function restoreAfterEditor(eventId) {
  if (focusBack?.isConnected) { focusBack.focus(); }
  else if (eventId) {
    const root=scope==='all'?'rules':MOBILE.matches?'agenda':'timeline';
    const candidate=[...$(root).querySelectorAll('[data-event-id]')].find(node=>node.dataset.eventId===eventId);
    (candidate||$('add-event')).focus();
  } else $('add-event').focus();
  focusBack=null;
}
function saveEditor(event) {
  event.preventDefault();
  showError($('event-error'));
  try {
    const raw=formValues();
    const previous=editingId;
    raw.id=editingId??newEventId();
    const value=normalizeEvent(raw);
    const next=previous ? events.map(item=>item.id===previous?value:item) : [...events,value];
    makeBackup(next);
    events=next;
    isExample=false;
    focusDay=value.day;
    persist();
    $('event-dialog').close();
    render();
    restoreAfterEditor(value.id);
    notice(previous?'Event updated.':'Event added.');
  } catch(error) { showError($('event-error'),error.message); }
}
async function confirmAction(title,message,label) {
  if(pendingConfirm) return false;
  const dialog=$('confirm-dialog');
  text('confirm-title',t(title)); text('confirm-text',t(message)); text('confirm-yes',t(label));
  dialog.returnValue='cancel';
  pendingConfirm=true;
  const result=new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='accept'),{once:true});
  });
  dialog.showModal();
  const answer=await result;
  pendingConfirm=false;
  return answer;
}
async function removeEvent() {
  const record=events.find(event=>event.id===editingId);
  if(!record) return;
  if(!await confirmAction('Delete this event?',bilingual(`“${record.title}” will be removed from every week.`,`Событие «${record.title}» исчезнет из всех недель.`),'Delete event')) return;
  events=events.filter(event=>event.id!==record.id);
  isExample=false;
  persist();
  $('event-dialog').close();
  render();
  restoreAfterEditor(null);
  notice('Event deleted.');
}
function download(name,contents,type) {
  const url=URL.createObjectURL(new Blob([contents],{type}));
  const link=el('a'); link.href=url; link.download=name;
  document.body.append(link); link.click(); link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1200);
}
function icsDates() { return [$('ics-start').value,$('ics-end').value]; }
function previewIcs() {
  text('ics-summary','');
  const dates=icsDates();
  if(dates.some(value=>!value)) return;
  try { text('ics-summary',plural(calendarOccurrences(events,...dates).length,'occurrence')); }
  catch(error) { text('ics-summary',localError(lang,error.message)); }
}
function exportICS(event) {
  event.preventDefault();
  showError($('data-error'));
  try {
    const dates=icsDates();
    const occurrences=calendarOccurrences(events,...dates);
    if (!occurrences.length) throw new Error('No events occur within this window.');
    download(`scheduleforge-${dates[0]}-to-${dates[1]}.ics`,buildICS(events,...dates),'text/calendar;charset=utf-8');
    notice('Calendar file downloaded.');
  } catch(error) { showError($('data-error'),error.message); }
}
function openSettings() {
  showError($('data-error'));
  $('ics-start').value='';
  $('ics-end').value='';
  text('ics-summary','');
  storageStatus();
  $('data-dialog').showModal();
}
async function importFile(event) {
  showError($('data-error'));
  const file=event.target.files?.[0];
  event.target.value='';
  if (!file) return;
  try {
    if(file.size>MAX_IMPORT_BYTES) throw new Error('Schedule backup is limited to 512 KiB.');
    const incoming=parseBackup(await file.text());
    if(!await confirmAction('Replace timetable?',bilingual(
      `Import ${plural(incoming.length,'rule')} and replace ${plural(events.length,'current rule')}? Export a backup first if you need the current timetable later.`,
      `В копии ${plural(incoming.length,'rule')}. Вы замените текущее расписание целиком. Скачайте резервную копию, если нужно его сохранить.`
    ),'Replace timetable')) return;
    events=incoming;
    isExample=false;
    persist(); render(); previewIcs(); notice('Schedule backup imported.');
  } catch(error) { showError($('data-error'),error.message); }
}
async function setRemember() {
  const toggle=$('persist-choice'), desired=toggle.checked;
  if(desired===remember) return;
  toggle.checked=remember;
  if(!desired && !await confirmAction('Use a temporary tab?', 'This removes the saved copy from this browser. The open timetable stays until you reload or close the tab.', 'Turn off storage')) return;
  try {
    if(!desired) { localStorage.setItem(PREF_KEY,'off'); localStorage.removeItem(DATA_KEY); }
    else { localStorage.setItem(DATA_KEY,makeBackup(events)); localStorage.removeItem(PREF_KEY); }
    remember=desired;
    storageStatus();
    notice(desired?'This browser now remembers your timetable.':'Saved copy removed. This tab is temporary.');
  } catch {
    showError($('data-error'),'Storage settings could not be changed. This browser may block local storage.');
    storageOK=false; remember=false; storageStatus();
  }
}
async function clearTimetable() {
  if(!await confirmAction('Clear timetable?', 'This deletes every schedule rule in this browser. Export a backup first if you want to keep the current timetable.','Clear timetable')) return;
  events=[];
  isExample=false;
  persist(); render(); previewIcs(); notice('Timetable cleared.');
}
async function loadSample() {
  if(events.length&&!await confirmAction('Load a sample timetable?', 'This substitutes fictional example events for the current timetable. Export a backup before replacing anything you need.','Load sample')) return;
  events=sample();
  isExample=true;
  storedExample=remember&&storageOK;
  persist(); render(); previewIcs(); notice('Fictional timetable loaded.');
}

$('add-event').addEventListener('click',e=>openEditor(null,e.currentTarget));
$('language').addEventListener('click',()=>{
  lang=lang==='ru'?'en':'ru';
  try { localStorage.setItem(LANG_KEY,lang); } catch {}
  if(isExample&&!storedExample) events=sample();
  translateStatic();
  buildOptions();
  render();
});
$('open-data').addEventListener('click',openSettings);
$('prev-week').addEventListener('click',()=>changeWeek(-1));
$('next-week').addEventListener('click',()=>changeWeek(1));
$('today').addEventListener('click',()=>{
  const now=dateFromISO(todayISO());
  focusDay=weekday(now); setAnchor(now); render();
});
$('jump-date').addEventListener('change',()=>{
  const chosen=$('jump-date').value;
  if(!chosen) return;
  try {
    const date=dateFromISO(chosen);
    if(!setAnchor(date)) throw new Error('That week is outside the supported range.');
    focusDay=weekday(date);
    render();
  } catch(error) { notice(error.message); $('jump-date').value=anchor; }
});
$('show-all').addEventListener('click',()=>{
  scope=scope==='week'?'all':'week';
  render();
});
$('search').addEventListener('input',()=>{
  query=$('search').value;
  if(scope==='week'&&query.trim()&&MOBILE.matches) {
    const options=matching(sortedEvents(events.filter(event=>isVisible(event,thisWeek().parity))),query);
    if(options.length&&!options.some(event=>event.day===focusDay)) focusDay=options[0].day;
  }
  render();
});
for(const id of ['event-close','cancel-event']) $(id).addEventListener('click',()=>{
  $('event-dialog').close(); restoreAfterEditor(null);
});
$('event-dialog').addEventListener('cancel',e=>{
  e.preventDefault(); $('event-dialog').close(); restoreAfterEditor(null);
});
$('event-form').addEventListener('input',previewConflicts);
$('event-form').addEventListener('submit',saveEditor);
$('delete-event').addEventListener('click',removeEvent);
$('data-close').addEventListener('click',()=>$('data-dialog').close());
$('confirm-no').addEventListener('click',()=>$('confirm-dialog').close('cancel'));
$('confirm-yes').addEventListener('click',()=>$('confirm-dialog').close('accept'));
$('json-export').addEventListener('click',()=>{
  try { download(`scheduleforge-${todayISO()}.json`,makeBackup(events),'application/json;charset=utf-8'); notice('JSON backup downloaded.'); }
  catch(error) { showError($('data-error'),error.message); }
});
$('json-import').addEventListener('click',()=>$('import-file').click());
$('import-file').addEventListener('change',importFile);
$('ics-form').addEventListener('submit',exportICS);
for(const id of ['ics-start','ics-end']) $(id).addEventListener('input',previewIcs);
$('persist-choice').addEventListener('change',setRemember);
$('clear-data').addEventListener('click',clearTimetable);
$('load-example').addEventListener('click',loadSample);
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.metaKey||event.ctrlKey||event.altKey||event.key!=='/'||
    document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/u.test(event.target.tagName) || event.target.isContentEditable) return;
  event.preventDefault(); $('search').focus();
});
translateStatic();
buildOptions();
render();
if(initialError) notice(initialError);

// The worker is optional. Only bundled static files are cached, never schedule data.
if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js', {scope:'./',updateViaCache:'none'}).catch(()=>{});
}
