
// ---------- THE PORTAL ON THE SERVER: the coordinator's schedule (the board, editing a shift, publishing, what needs her attention) ----------
// The schedule is built by the system once a month (the 25th, at night). From then on the coordinator edits it by hand; there is no "build" button.
const SRV_STATUS_WORD = { collecting:'בהגשת העדפות', draft:'טיוטה', sent:'נשלח אלייך', published:'פורסם' };
const SRV_FLAG_KIND = { removed:'הוסר/ה מהרשימה', ahmash:'אחמ"שית', night:'לילה', staffing:'איוש', composition:'הרכב', min:'מינימום אישי', pair:'שילוב', rest:'מנוחה', extension:'הארכה', from16:'מ-16:00', pull:'משיכה', double:'כפולה', partial:'שעות מותאמות', can:'"יכול"', ahmash2:'אחמ"שית שנייה', service:'בנות שירות', service_absent:'היעדרות בת שירות', vacation_conflict:'חופשה', nosubmit:'לא הגיש' };

// ---- the rest rules in the browser (the same two numbers as in the server: 7 hours, and 8 after more than 11 hours in a row)
const dayNum = date => Math.round(parseIso(date).getTime() / 86400000);
function rowParts(r){
  const base = dayNum(r.day) * 24, std = SRV_STD[r.shift] || ['07:00', '15:00'];
  if(r.shift === 'L') return [[base + 17, base + 22], [base + 31, base + 24 + (r.to ? parseInt(r.to, 10) || 20 : 20)]];
  const a = parseInt(r.from || std[0], 10), b0 = parseInt(r.to || std[1], 10) || 24, b = b0 <= a ? b0 + 24 : b0;
  return [[base + a, base + b]];
}
function partsConflict(u, v){
  for(const [a0, a1] of u) for(const [b0, b1] of v){
    let first, second;
    if(b0 >= a1){ first = [a0, a1]; second = [b0, b1]; } else if(a0 >= b1){ first = [b0, b1]; second = [a0, a1]; } else return 'חפיפה';
    const need = (first[1] - first[0]) > 11 ? 8 : 7;
    if(second[0] - first[1] < need) return `מנוחה של ${second[0] - first[1]} שעות בלבד (נדרשות ${need})`;
  }
  return null;
}
// "only one of these weekends" (Guy 2026-10-26): the Fridays she marked, and the weekend (its Friday) of a day / of a row of the schedule
const csWeekendOf = day => dowOf(day) === 5 ? day : dowOf(day) === 6 ? addDays(day, -1) : null;
const csPicksOf = (pid, mk) => ((portalMonth(mk).prefs || {})[pid] || {}).pick || [];
// what would be wrong if this person worked this row? -> list of texts (the coordinator may still go ahead)
function srvWarnings(pid, day, shift, from, to, ignoreId){
  const st = portalLoad(), p = (st.priv || {})[pid] || {}, m = portalMonth(monthKeyOf(day)), pr = m.prefs[pid] || { slots:{}, absent:[], fixed:[] };
  const out = [], key = SRV_SHIFT_UI[shift === 'S' ? 'M' : shift] || null, cand = { day, shift, from, to };
  const lvl = key && pr.slots[`${day}|${key}`];
  if(lvl === 'no') out.push('סימן/ה "לא" למשמרת הזו');
  else if(lvl === 'avoid') out.push('סימן/ה "יכול" למשמרת הזו');
  const fx = (pr.fixed || []).find(f => f.day === day);
  if(fx) out.push(`יום היעדרות (${FIXED_REASON[fx.reason] || 'היעדרות'})`);
  else if((pr.absent || []).includes(day)) out.push('סימן/ה היעדרות ביום הזה');
  if(shift === 'N' && p.no_nights) out.push('לא עושה לילות');
  if(shift === 'N' && (st.maxNights || {})[pid]){          // (her own limit: the engine never goes over it, by hand it is the coordinator's call)
    const sun = addDays(day, -dowOf(day)), sat = addDays(sun, 6), had = st.rows.filter(r => r.staff === pid && r.id !== ignoreId && r.shift === 'N' && r.day >= sun && r.day <= sat).length;
    if(had >= st.maxNights[pid]) out.push(`ביקש/ה עד ${st.maxNights[pid] === 1 ? 'לילה אחד' : st.maxNights[pid] + ' לילות'} בשבוע, וזה יהיה לילה מספר ${had + 1}`);
  }
  if(p.manual_only) out.push('משובץ/ת ידנית בלבד');
  { const picks = csPicksOf(pid, monthKeyOf(day)), f = shift === 'L' ? day : csWeekendOf(day);
    if(picks.length >= 2 && f && picks.includes(f)){
      const other = [...new Set(st.rows.filter(r => r.staff === pid && r.id !== ignoreId && (r.shift === 'L' ? r.day : csWeekendOf(r.day)) && picks.includes(r.shift === 'L' ? r.day : csWeekendOf(r.day)) && (r.shift === 'L' ? r.day : csWeekendOf(r.day)) !== f).map(r => r.shift === 'L' ? r.day : csWeekendOf(r.day)))];
      if(other.length) out.push(`ביקש/ה "רק אחד מאלה" מסופי השבוע, וכבר משובץ/ת בסופ"ש ${other.map(shortDate).join(', ')}`);
    } }
  if(p.only_long_weekend && shift !== 'L') out.push('משובץ/ת רק לסופ"ש ארוך');
  if(p.latest_end_hour && parseInt(to || '22', 10) > p.latest_end_hour && shift !== 'N') out.push(`עובדת לכל המאוחר עד ${p.latest_end_hour}:00`);
  const sameDay = st.rows.filter(r => r.staff === pid && r.id !== ignoreId && r.day === day && (st.instructors.find(x => x.id === pid) || {}).role === 'instructor');
  if(sameDay.length) out.push(`כבר משובץ/ת באותו יום (${sameDay.map(r => SRV_SHIFT_WORD[r.shift]).join(', ')}): זו תהיה משמרת שנייה ביום`);          // (one shift a day: Guy 2026-10-25)
  st.rows.filter(r => r.staff === pid && r.id !== ignoreId && Math.abs(dayNum(r.day) - dayNum(day)) <= 3).forEach(r => {
    const c = partsConflict(rowParts(r), rowParts(cand));
    if(c) out.push(`${c}: ${dayLabel(r.day)} ${SRV_SHIFT_WORD[r.shift]}`);
  });
  return out;
}
// the make-up of one shift after a change (what the rules ask of the team on that shift)
function srvShiftWarnings(day, shift, rows){
  const st = portalLoad(), out = [], on = rows.filter(r => r.day === day && r.shift === shift && ((st.priv || {})[r.staff] || true) && (st.instructors.find(x => x.id === r.staff) || {}).role === 'instructor');
  const priv = id => (st.priv || {})[id] || {};
  if(shift === 'N'){
    if(on.length !== 2) out.push(`בלילה צריך בדיוק 2 מדריכים (יש ${on.length})`);
    if(on.length && !on.some(r => priv(r.staff).female)) out.push('בלילה צריכה להיות לפחות אישה אחת');
    if(on.length === 2 && on.every(r => !priv(r.staff).female)) out.push('בלילה לא יכולים להיות שני גברים');
  }
  if(shift === 'A' && on.length && !on.some(r => (priv(r.staff).ahmash_rank || 0) > 0)) out.push('במשמרת הצהריים חייבת להיות אחמ"שית');
  if(shift === 'A' && !on.length) out.push('במשמרת הצהריים אין אף מדריך');
  return out;
}

// ---- the coordinator's data that only she may read
async function srvLoadCoord(){
  const st = portalLoad();
  // everything is read at the same time (one after the other made the coordinator's sign-in slow); a part that fails or is missing (an older database) is just empty
  const q = build => Promise.resolve().then(build).catch(e => ({ error:e }));
  const [priv, flags, vac, ph, pm, wm, sv, sr, br, orq, tt, sd, fd, rmv] = await Promise.all([
    srvAll(() => sbPersonal.from('staff_private').select('staff_id,email,female,is_leader,ahmash_rank,leader_priority,no_nights,manual_only,only_long_weekend,latest_end_hour,auth_user_id')),
    srvAll(() => sbPersonal.from('coordinator_flags').select('id,month,day,kind,text,staff_id,resolved').eq('resolved', false).order('day', { nullsFirst:true })),
    srvAll(() => sbPersonal.from('vacation_requests').select('id,staff_id,from_day,to_day,note,status,created_at').order('created_at', { ascending:false }).limit(60)),
    q(() => sbPersonal.from('staff_private').select('staff_id,phone')),                                                        // (the phones: scheduling-v21.sql)
    q(() => sbPersonal.from('staff_private').select('staff_id,min_mid,min_nights,min_weekend,day_buddy,lang')),                // (personal minimums, the day colleague, the language: scheduling-v25.sql)
    q(() => sbPersonal.from('sched_settings').select('value').eq('key', 'wa_messages').maybeSingle()),                         // (the WhatsApp messages as the coordinator wrote them)
    q(() => sbPersonal.from('staff_settings').select('*')),                                                                     // (each person's voice, fixed preferences (v27) and language (v25))
    q(() => sbPersonal.from('sick_reports').select('assignment_id,note').order('created_at')),                                 // (the reason an instructor gave when she reported that she cannot come)
    q(() => sbPersonal.from('sched_requests').select('id,month,at,done_at,result').order('at', { ascending:false }).limit(12)),  // ("צור סידור אוטומטי": scheduling-v33.sql)
    q(() => sbPersonal.from('open_shift_requests').select('id,staff_id,day,shift,created_at').eq('status', 'pending').order('created_at')),  // (the requests to join an open shift: scheduling-v11.sql)
    q(() => sbPersonal.from('staff_constraints').select('staff_id,params').eq('kind', 'title')),
    q(() => sbPersonal.from('special_days').select('day,kind,label,min_staff,max_staff,scope,from_time,to_time').gte('day', firstOf(addMonths(monthKeyOf(srvToday()), -1)))),          // (the live checks of "דורש תשומת לב": 14jb)
    q(() => sbPersonal.from('coordinator_flags').select('month,text').eq('kind', 'handled').gte('month', firstOf(addMonths(monthKeyOf(srvToday()), -1)))),                                // (a teacher written by another word, "גננת": Guy 2026-10-25)
    q(() => sbPersonal.from('staff').select('id').not('removed_at', 'is', null)),                                               // (who was taken off the list: scheduling-v60.sql)
    srvOdLoad()                                                                                                                 // (the open days for sign-up and who took them: scheduling-v25.sql)
  ]);
  const rows = r => (r && !r.error && r.data) || [];
  st.priv = {}; priv.forEach(r => { st.priv[r.staff_id] = r; });
  rows(ph).forEach(r => { if(st.priv[r.staff_id]) st.priv[r.staff_id].phone = r.phone; });
  rows(pm).forEach(r => { if(st.priv[r.staff_id]) Object.assign(st.priv[r.staff_id], r); });
  st.waMsg = (wm && !wm.error && wm.data && wm.data.value) || {};
  st.voices = {}; st.fixedNo = {}; st.langs = {}; st.simple = {}; st.maxNights = {}; st.removed = {};
  rows(rmv).forEach(r => { st.removed[r.id] = true; });
  rows(sv).forEach(r => { if(r.max_nights) st.maxNights[r.staff_id] = r.max_nights; });          // (the most nights a week she chose: scheduling-v60.sql)
  rows(sv).forEach(r => { if(r.pref_weekly || r.pref_plain) st.simple[r.staff_id] = { w:!!r.pref_weekly, p:!!r.pref_plain }; if(r.voice) st.voices[r.staff_id] = r.voice; if((r.fixed_no || []).length) st.fixedNo[r.staff_id] = r.fixed_no; if(r.lang) st.langs[r.staff_id] = r.lang; });
  st.flags = flags; st.vacations = vac;
  st.reasons = {}; rows(sr).forEach(x => { if(x.note) st.reasons[x.assignment_id] = x.note; });
  st.buildReqs = rows(br); st.openReqs = rows(orq);
  st.titles = {}; rows(tt).forEach(r => { if(r.params && r.params.word) st.titles[r.staff_id] = r.params.word; });
  const hr = (x, up) => x ? parseInt(x, 10) + (up && parseInt(String(x).slice(3, 5), 10) ? 1 : 0) : null;
  st.specialDays = {}; rows(sd).forEach(r => { st.specialDays[r.day] = { kind:r.kind, label:r.label, min:r.min_staff, max:r.max_staff, scope:r.scope || 'all', from:hr(r.from_time), to:hr(r.to_time, true) }; });
  st.flagsDone = rows(fd);
}

// the shifts that are below the minimum number of instructors (the same standard numbers as the database): after publishing they are offered to the instructors who could fill them
function srvOpenShiftsOf(mk){
  const st = portalLoad(), isInstr = id => { const p = st.instructors.find(x => x.id === id); return p && p.role === 'instructor'; };
  const need = (d, sh) => sh === 'M' ? ([5, 6].includes(dowOf(d)) ? 5 : 1) : sh === 'A' ? ([4, 5, 6].includes(dowOf(d)) ? 5 : 4) : 2;
  const have = (d, sh) => st.rows.filter(r => isInstr(r.staff) && ((r.shift !== 'L' && r.day === d && (r.shift === 'S' ? 'M' : r.shift) === sh) || (r.shift === 'L' && ((r.day === d && sh === 'A') || (addDays(r.day, 1) === d && ['M', 'A'].includes(sh)))))).length;
  const out = [];
  daysOfMonth(mk).forEach(d => ['M', 'A', 'N'].forEach(sh => { const h = have(d, sh), n = need(d, sh); if(h < n) out.push({ day:d, shift:sh, missing:n - h }); }));
  return out;
}

// ---- a published month: the coordinator's changes wait for "שליחת עדכונים" (Guy 2026-10-28, scheduling-v45.sql). Until it is pressed the
// staff do not see them and nobody is told; then each person gets one message with all of her changes. Before v45 (or a month that was
// not published) a change is written at once, as before.
const csPendingOn = mk => !!(srv.pendingOn && portalMonth(mk).published);
const csTold = mk => csPendingOn(mk) ? ' יישלח למדריכים בלחיצה על "שליחת עדכונים".' : portalMonth(mk).published ? ' מי שנוגע בעניין קיבל עדכון.' : '';
async function asgWrite(mk, op, id, data, news = true){
  if(csPendingOn(mk)){
    const r = await sbPersonal.rpc('sched_pending_write', { p_op:op, p_target:id || null, p_data:data || null });
    if(!r.error && news){ const st = portalLoad(); st.pending = st.pending || { waiting:0, discarded:0 }; st.pending.waiting = Math.max(1, st.pending.waiting); st.pending.discarded = 0; csFirstPendingNote(); }
    return { error:r.error, data:r.data && typeof r.data === 'object' ? Object.assign({ pending:op }, r.data) : r.data };
  }
  if(op === 'insert') return sbPersonal.from('assignment').insert(data).select('id,staff_id,day,shift,from_time,to_time,flags').single();
  if(op === 'update') return sbPersonal.from('assignment').update(data).eq('id', id);
  return sbPersonal.from('assignment').delete().eq('id', id);
}
// "ביטול" for a moment after removing, moving or "טופל" — only when she switched it on in the gear ("מתקדם"; Guy 2026-10-28). Off: as before
const csUndoOn = () => { try { return localStorage.getItem('ramzor-cs-undo') === '1'; } catch(e){ return false; } };
function csUndo(msg, body, undo){
  if(!csUndoOn()) return false;
  toastUndo(msg, async () => { let ok = false; try { ok = await undo(); } catch(e){ ok = false; } await srvReloadSafe(); await srvLoadCoord(); if(body && body.isConnected) srvRenderCoordSchedule(body); return ok; });
  return true;
}
// the way back of one change (a published month: its waiting change is dropped; otherwise the old values are written again)
async function csUndoRow(mk, r, removed){
  if(csPendingOn(mk) && !(r.pending === 'insert' && removed)){ const x = await sbPersonal.rpc('sched_pending_write', { p_op:'revert', p_target:r.id, p_data:null }); return !x.error; }
  const old = { month:firstOf(monthKeyOf(r.day)), staff_id:r.staff, day:r.day, shift:r.shift, from_time:r.from, to_time:r.to, flags:r.flags || [] };
  const x = removed ? await asgWrite(mk, 'insert', null, old) : await asgWrite(mk, 'update', r.id, old);
  return !x.error;
}
// at her first change of a published month: what happens to it (once on this device)
function csFirstPendingNote(){
  try { if(localStorage.getItem('ramzor-pending-told') === '1') return; localStorage.setItem('ramzor-pending-told', '1'); } catch(e){ return; }
  portalSheet(`<h2>השינוי נשמר, אבל עוד לא נשלח</h2>
    <div class="pnote">הסידור הזה כבר פורסם. כל שינוי שתעשי בו נשמר אצלך, אבל המדריכים לא רואים אותו ולא מקבלים עליו הודעה עד שתלחצי על "שליחת עדכונים" (הכפתור המהבהב למעלה).</div>
    <div class="pnote">כשתלחצי, כל מי שהושפע יקבל הודעה ומייל אחד עם כל השינויים שלו. השינויים שעוד לא נשלחו מסומנים בלוח בקו מקווקו, ואפשר גם לבטל את כולם.</div>
    <div class="confirm-actions" style="grid-template-columns:1fr"><button type="button" class="btn" data-close>הבנתי</button></div>`);
}
function csPendingBarHtml(mk){
  if(!csPendingOn(mk)) return '';
  const p = portalLoad().pending || { waiting:0, discarded:0 };
  if(p.waiting) return `<div class="cs-pending" id="cs-pending"><button type="button" class="btn cs-send blink" id="cs-send">שליחת עדכונים (${p.waiting})</button><button type="button" class="btn ghost" id="cs-discard">ביטול השינויים</button>
    <small>${p.waiting === 1 ? 'שינוי אחד שעוד לא נשלח' : `${p.waiting} שינויים שעוד לא נשלחו`} (בקו מקווקו בלוח). המדריכים יראו אותם, ויקבלו הודעה ומייל אחד עם כל השינויים שלהם, רק אחרי הלחיצה.</small></div>`;
  if(p.discarded) return `<div class="cs-pending" id="cs-pending"><button type="button" class="btn ghost" id="cs-restore">שחזור השינויים שבוטלו (${p.discarded})</button><small>אפשר להחזיר אותם עד השינוי הבא בסידור.</small></div>`;
  return '';
}
function csPendingWire(body, mk){
  const after = async (msg, ms) => { await srvReloadSafe(); await srvLoadCoord(); toast(msg, ms || 0); if(body.isConnected) srvRenderCoordSchedule(body); };
  const send = body.querySelector('#cs-send'), discard = body.querySelector('#cs-discard'), restore = body.querySelector('#cs-restore');
  const n = (portalLoad().pending || {}).waiting || 0;
  if(send) send.addEventListener('click', async () => {
    if(!(await confirmSheet({ title:'לשלוח את העדכונים?', text:`${n === 1 ? 'השינוי יופיע' : `${n} השינויים יופיעו`} עכשיו למדריכים, וכל מי שהושפע יקבל הודעה ומייל אחד עם כל השינויים שלו.`, okLabel:'כן, לשלוח', cancelLabel:'חזרה' }))) return;
    send.disabled = true;
    const r = await sbPersonal.rpc('sched_send_updates');
    if(r.error){ send.disabled = false; toast('השליחה נכשלה. אפשר לנסות שוב בעוד רגע'); return; }
    const d = r.data || {};
    await after(`העדכונים נשלחו${d.people ? ` ל-${d.people} ${d.people === 1 ? 'איש צוות' : 'אנשי צוות'}` : ''}.${d.skipped ? ` ${d.skipped} שינויים לא נשלחו, כי המשמרת השתנתה בינתיים (למשל החלפה שאושרה).` : ''}`, d.skipped ? 6000 : 0);
  });
  if(discard) discard.addEventListener('click', async () => {
    if(!(await confirmSheet({ title:'לבטל את כל השינויים?', text:`${n === 1 ? 'השינוי שעוד לא נשלח יימחק' : `${n} השינויים שעוד לא נשלחו יימחקו`}, והסידור יחזור למה שהמדריכים רואים. אם זה קרה בטעות, אפשר לשחזר אותם מיד אחר כך (עד השינוי הבא).`, okLabel:'כן, לבטל', cancelLabel:'חזרה', danger:true }))) return;
    discard.disabled = true;
    const r = await sbPersonal.rpc('sched_discard_updates');
    if(r.error){ discard.disabled = false; toast('הביטול נכשל. אפשר לנסות שוב בעוד רגע'); return; }
    await after('השינויים בוטלו. אפשר לשחזר אותם בכפתור "שחזור".', 5000);
  });
  if(restore) restore.addEventListener('click', async () => {
    restore.disabled = true;
    const r = await sbPersonal.rpc('sched_restore_updates');
    if(r.error){ restore.disabled = false; toast('השחזור נכשל. אפשר לנסות שוב בעוד רגע'); return; }
    await after('השינויים חזרו. הם עדיין מחכים ל"שליחת עדכונים".');
  });
}

// ---- the screen
function srvDefaultCoordMonth(){
  const st = portalLoad(), cur = monthKeyOf(srvToday()), next = addMonths(cur, 1);
  return st.months[next] && st.months[next].status ? next : (st.months[cur] && st.months[cur].status ? cur : next);
}
// the coordinator may hide the line of the service girls and the teachers in her calendar (remembered on this device)
// what the coordinator hides of her calendar (Guy, 2026-10-24): nothing, the teachers, the service girls, or both ('1' = both, as before)
function csHiddenMode(){ try { const v = localStorage.getItem('ramzor-cs-hide-others'); return v === '1' ? 'both' : ['teacher', 'service', 'both'].includes(v) ? v : ''; } catch(e){ return ''; } }
const csHideOthers = () => csHiddenMode() === 'both';
const CS_HIDE_CHOICES = [['', 'להציג את כולן'], ['teacher', 'להסתיר מורות'], ['service', 'להסתיר בנות שירות'], ['both', 'להסתיר את שתיהן']];
function srvRenderCoordSchedule(body){
  if(srvDragWho){ srvRenderAfterDrag = body; return; }          // (never redraw the calendar in the middle of a drag: the name being dragged would vanish and the drop would be lost; it redraws when the drag ends)
  if(!body.isConnected) return;                                   // (a screen that finished loading after the person left it must not draw)
  const st = portalLoad(), mk = portalUi.month || (portalUi.month = srvDefaultCoordMonth()), m = portalMonth(mk), ctx = portalCtx(mk);
  const has = !!m.status, issues = has ? csAllIssues(mk) : [];          // (by date; the live checks are worked out again at every drawing: 14jb)
  const keep = csKeepScroll(body);          // (after a change the screen stays where it was: Guy 2026-10-25)
  const group = String((st.waMsg || {}).group || '').trim();
  const pend = {}; st.rows.forEach(r => { const a = r.pending && (st.assignmentIds || {})[r.id]; if(a) pend[a.key + '|' + r.staff] = true; });
  const csPhone = (() => { try { return matchMedia('(max-width:700px)').matches; } catch(e){ return false; } })();
  if(portalUi.csWeekOn === undefined && csPhone){ const t = srvToday(); portalUi.csWeekOn = true; portalUi.csWeekMk = mk; portalUi.csWeek = monthKeyOf(t) === mk ? mcalWeekOfDay(mk, t) : 0; }          // (a phone: one week, the current one — Guy 2026-11-03)
  const wk = portalUi.csWeekOn ? (portalUi.csWeekMk === mk ? portalUi.csWeek : 0) : null;          // (the month is her default on a computer; "שבוע" shows one week, Guy 2026-11-03)
  body.innerHTML = `
    ${monthNavHtml(mk, `<span class="pchip ${m.published ? 'lv-yes' : 'lv-avoid'}">${has ? SRV_STATUS_WORD[m.status] : 'אין סידור'}</span>`)}
    ${srvBuildBoxHtml(mk)}
    ${has ? `<div class="pactions">
      ${m.published ? '' : '<button type="button" class="btn" id="cs-publish">פרסום הסידור</button>'}
      <button type="button" class="btn ghost" id="cs-xlsx">ייצוא לאקסל</button>
      <button type="button" class="btn ghost" id="cs-print">הדפסה / PDF</button>
      ${m.published ? '<button type="button" class="btn ghost" id="cs-openday">פתיחת יום לשיבוץ</button>' : ''}
      ${group ? `<a class="btn ghost wa-group" href="${pEsc(waGroupUrl(group))}"${waTarget()}>${WA_SVG}<span>קבוצת המדריכים</span></a>` : ''}
      ${m.published ? `<button type="button" class="btn ghost" id="cs-share">${WA_SVG}<span>${csPhone ? 'שיתוף' : 'שיתוף תמונת סידור'}</span></button>` : ''}
    </div>
    ${csPendingBarHtml(mk)}
    ${issues.length ? `<details class="pissues" id="cs-issues"${portalUi.csIssuesOpen ? ' open' : ''}><summary>${issues.length} דברים שדורשים תשומת לב</summary>${issues.map(csIssueHtml).join('')}</details>` : '<div class="pstatus ok">אין דברים שדורשים תשומת לב ✓</div>'}
    ${m.published ? srvOdFoldHtml(mk) : ''}
    ${srvCountFoldHtml(mk)}
    <div class="cs-note-row"><button type="button" class="btn ghost small" id="cs-others">הסתר מורות/בנות שירות${csHiddenMode() ? ` · <small>${({ teacher:'המורות מוסתרות', service:'בנות השירות מוסתרות', both:'שתיהן מוסתרות' })[csHiddenMode()]}</small>` : ''}</button></div>
    ${mcalViewBarHtml(mk, wk, 'cs-viewbar')}<div class="cs-layout"><div class="cs-main">${monthCalHtml(ctx, m.assignments, { week:wk === null ? undefined : wk, rows:csPhone && wk !== null, edit:true, drag:true, otherRm:!!portalUi.csOthersRm, colour:true, pend, ahmash:srv.ahmash, sel:portalUi.csOpen ? portalUi.csPerson : null, others:false, othersInCells:csHiddenMode() !== 'both', hideRoles:csHiddenMode() === 'teacher' ? ['teacher'] : csHiddenMode() === 'service' ? ['service'] : [] })}</div>${srvSidePanelHtml(mk, issues)}</div>` : ''}
    ${srvHelpFoldHtml(m, has)}`;
  keep();
  wireMonthNav(body);
  srvBuildWire(body, mk);
  if(!has) return;
  mcalViewBarWire(body, 'cs-viewbar', mk, () => wk, (mm, w) => { portalUi.csWeekOn = w !== null; portalUi.csWeek = w; portalUi.csWeekMk = mm; portalUi.month = mm; }, () => portalRefresh());
  { const iss = body.querySelector('#cs-issues'); if(iss) iss.addEventListener('toggle', () => { portalUi.csIssuesOpen = iss.open; }); }          // (stays open after "טופל": Guy)
  csIssuesWire(body, mk);
  { const cf = body.querySelector('#cs-count'); if(cf) cf.addEventListener('toggle', () => { portalUi.csCount = cf.open; }); }
  { const ob = body.querySelector('#cs-others'); if(ob) ob.addEventListener('click', () => {
      const now = csHiddenMode(), sh = portalSheet(`<h2>הסתר מורות/בנות שירות</h2><div class="pchoice wrap cs-hide-choices">${CS_HIDE_CHOICES.map(([k, w]) => `<button type="button" class="${k === now ? 'on' : ''}" data-cs-hide="${k}">${w}</button>`).join('')}</div>`);
      sh.querySelectorAll('[data-cs-hide]').forEach(b => b.addEventListener('click', () => { try { localStorage.setItem('ramzor-cs-hide-others', b.dataset.csHide || '0'); } catch(e){} sh.close(); srvRenderCoordSchedule(body); }));
    }); }
  if(m.published) srvOdWire(body, mk);
  csPendingWire(body, mk);
  const csOpen = document.getElementById('cs-open'), csClose = document.getElementById('cs-close');
  if(csOpen) csOpen.addEventListener('click', () => { portalUi.csOpen = true; srvRenderCoordSchedule(body); });
  if(csClose) csClose.addEventListener('click', () => { portalUi.csOpen = false; portalUi.csPerson = null; srvRenderCoordSchedule(body); });
  // a finger hides what it drags: on a touch screen the dragged name is drawn big, above and beside the finger (Guy 2026-11-03)
  const lift = (e, el) => {
    try {
      if(!matchMedia('(pointer:coarse)').matches || !e.dataTransfer.setDragImage) return;
      const g = document.createElement('div'); g.className = 'cs-drag-ghost'; g.textContent = el.firstChild ? el.firstChild.textContent : el.textContent;
      document.body.appendChild(g);
      e.dataTransfer.setDragImage(g, g.offsetWidth + 28, g.offsetHeight + 36);          // (the finger below and to the side of it)
      setTimeout(() => g.remove(), 0);
    } catch(x){}
  };
  // drag a name from the panel into a shift of the schedule
  body.querySelectorAll('.cs-name[data-cs-person]').forEach(b => {
    b.setAttribute('draggable', 'true');
    b.addEventListener('dragstart', e => { srvDragWho = b.dataset.csPerson; e.dataTransfer.setData('text/plain', b.dataset.csPerson); e.dataTransfer.effectAllowed = 'copy'; b.classList.add('dragging'); lift(e, b); });
    b.addEventListener('dragend', () => { srvDragWho = null; b.classList.remove('dragging'); body.querySelectorAll('.mcal-cell[class*="drop-"]').forEach(c => srvDropClear(c)); if(srvRenderAfterDrag){ const rb = srvRenderAfterDrag; srvRenderAfterDrag = null; if(rb.isConnected) srvRenderCoordSchedule(rb); } });
  });
  body.querySelectorAll('.mcal-cell.editable .mcal-name[data-iid]').forEach(n => {          // (a name in the calendar is dragged to another shift: it moves there; Guy 2026-10-25)
    const cell = n.closest('.mcal-cell'), rowId = (portalLoad().assignmentIds || {})[`${cell.dataset.key}|${n.dataset.iid}`];
    if(!rowId) return;
    n.setAttribute('draggable', 'true');
    n.addEventListener('dragstart', e => { e.stopPropagation(); srvDragWho = n.dataset.iid; srvDragRow = rowId; e.dataTransfer.setData('text/plain', 'row:' + rowId); e.dataTransfer.effectAllowed = 'move'; n.classList.add('dragging'); lift(e, n); });
    n.addEventListener('dragend', () => { srvDragWho = null; srvDragRow = null; n.classList.remove('dragging'); body.querySelectorAll('.mcal-cell[class*="drop-"]').forEach(c => srvDropClear(c)); if(srvRenderAfterDrag){ const rb = srvRenderAfterDrag; srvRenderAfterDrag = null; if(rb.isConnected) srvRenderCoordSchedule(rb); } });
  });
  body.querySelectorAll('.mcal-cell.editable').forEach(c => {
    c.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = srvDragRow ? 'move' : 'copy'; srvDropShow(c); });
    c.addEventListener('dragleave', () => srvDropClear(c));
    c.addEventListener('drop', e => { e.preventDefault(); srvDropClear(c); const who = e.dataTransfer.getData('text/plain') || (srvDragRow ? 'row:' + srvDragRow : srvDragWho); if(!who) return;
      if(who.startsWith('row:')) srvMoveToSlot(mk, c.dataset.key, who.slice(4), body); else if(who.startsWith('other:')) srvAddOtherToSlot(mk, c.dataset.key, who.slice(6), body); else srvAddToSlot(mk, c.dataset.key, who, body); });
  });
  srvDragScrollWire(); csSideFit();
  if(csPhone) csTouchDragWire(body, mk);
  body.querySelectorAll('[data-other-rm]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); srvRemoveOther(b.dataset.otherRm, b.dataset.sid, body); }));
  body.querySelectorAll('[data-other-rm]').forEach(b => b.addEventListener('keydown', e => e.stopPropagation()));
  body.querySelectorAll('[data-cs-other]').forEach(b => {          // (a service girl or a teacher from the fold at the bottom of the panel)
    b.setAttribute('draggable', 'true');
    b.addEventListener('dragstart', e => { srvDragWho = 'other:' + b.dataset.csOther; e.dataTransfer.setData('text/plain', srvDragWho); e.dataTransfer.effectAllowed = 'copy'; b.classList.add('dragging'); lift(e, b); });
    b.addEventListener('dragend', () => { srvDragWho = null; b.classList.remove('dragging'); body.querySelectorAll('.mcal-cell[class*="drop-"]').forEach(c => srvDropClear(c)); if(srvRenderAfterDrag){ const rb = srvRenderAfterDrag; srvRenderAfterDrag = null; if(rb.isConnected) srvRenderCoordSchedule(rb); } });
  });
  { const of = body.querySelector('#cs-others-fold'); if(of) of.addEventListener('toggle', () => { portalUi.csOthersOpen = of.open; }); }
  { const rb = body.querySelector('#cs-others-rm'); if(rb) rb.addEventListener('click', () => { portalUi.csOthersRm = !portalUi.csOthersRm; srvRenderCoordSchedule(body); }); }          // (the × by the service girls and the teachers in the calendar only after "הורדה מהסידור": Guy 2026-10-26)
  body.querySelectorAll('[data-cs-sort]').forEach(b => b.addEventListener('click', () => { portalUi.csSort = b.dataset.csSort; srvRenderCoordSchedule(body); }));
  body.querySelectorAll('[data-cs-person]').forEach(b => b.addEventListener('click', () => { portalUi.csPerson = portalUi.csPerson === b.dataset.csPerson ? null : b.dataset.csPerson; srvRenderCoordSchedule(body); }));
  body.querySelectorAll('.mcal-cell.editable').forEach(td => {
    const open = () => { if(Date.now() - csTouchDropAt < 500) return; srvOpenSlot(mk, td.dataset.key, body); };
    td.addEventListener('click', open); td.addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); open(); } });
  });
  body.querySelectorAll('[data-flag-done]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    const id = b.dataset.flagDone, u = await sbPersonal.from('coordinator_flags').update({ resolved:true }).eq('id', id);
    if(u.error) toast('העדכון נכשל'); else { st.flags = st.flags.filter(f => f.id !== id); csUndo('סומן כטופל', body, async () => !(await sbPersonal.from('coordinator_flags').update({ resolved:false }).eq('id', id)).error); }
    srvRenderCoordSchedule(body);
  }));
  const pub = document.getElementById('cs-publish');
  if(pub) pub.addEventListener('click', async () => {
    const open = (st.flags || []).filter(f => f.month && f.month.slice(0, 7) === mk && !['service_absent', 'service'].includes(f.kind)).length;
    const openShifts = srvOpenShiftsOf(mk);
    if(!(await confirmSheet({ title:'לפרסם את הסידור?', text:`מרגע הפרסום כל המדריכים רואים אותו, ובכל מסך אישי מופיע הסעיף "איך הלכו הבקשות שלך"${open ? ` (עדיין יש ${open} דברים שדורשים תשומת לב)` : ''}.${openShifts.length ? ` יש ${openShifts.length} משמרות שעדיין לא הושלמו (חסרים בהן מדריכים). אחרי הפרסום הן יופיעו למדריכים כמשמרות פתוחות: רק מי שיכול לאייש אותן (לפי המנוחה, המקסימום של מי שאינם מובילים ועוד) יוכל לבקש להצטרף, וכל בקשה תגיע אלייך לאישור. מדריך ישובץ רק אחרי שתאשרי.` : ''} כל מי שיש לו משמרות החודש יקבל מייל שהסידור פורסם. שינויים שתעשי אחר כך יישלחו רק כשתלחצי על "שליחת עדכונים".`, okLabel:'כן, לפרסם', cancelLabel:'חזרה' }))) return;
    const u = await sbPersonal.from('schedule').update({ status:'published', published_at:new Date().toISOString() }).eq('month', firstOf(mk));
    if(u.error){ toast('הפרסום נכשל. נסו שוב.'); return; }
    await srvReloadSafe();
    toast(openShifts.length ? `הסידור פורסם. ${openShifts.length} משמרות פתוחות הופיעו למדריכים, ובקשות להצטרף יגיעו אלייך לאישור` : 'הסידור פורסם', openShifts.length ? 6000 : 0); srvRenderCoordSchedule(body);          // (each person sees how her requests went in her own schedule screen, so no separate message is sent)
  });
  document.getElementById('cs-xlsx').addEventListener('click', () => { downloadScheduleXlsx(ctx, m.assignments); toast('קובץ האקסל נוצר'); });
  { const shb = document.getElementById('cs-share'); if(shb) shb.addEventListener('click', () => csShareSheet(mk, wk)); }          // (a picture of the week or the month for WhatsApp: Guy 2026-11-03)
  document.getElementById('cs-print').addEventListener('click', () => printSchedule(ctx, m.assignments));
}

// ---- a picture of the published schedule — the week or the month — to send in WhatsApp (Guy 2026-11-03). Only what the staff already see:
// with changes waiting for "שליחת עדכונים" it asks to send them first. No private details: names and hours only. She chooses the recipient.
function csShareSheet(mk, wk){
  const st = portalLoad(), m = portalMonth(mk);
  if(!m.published){ toast('אפשר לשתף רק סידור שפורסם'); return; }
  if((st.rows || []).some(r => r.pending && monthKeyOf(r.day) === mk)){ toast('יש שינויים שעוד לא נשלחו. קודם "שליחת עדכונים", ואז שיתוף.', 5000); return; }
  const t = srvToday(), w = Number.isInteger(wk) ? wk : monthKeyOf(t) === mk ? mcalWeekOfDay(mk, t) : 0;
  const sh = portalSheet(`<h2>שיתוף תמונת סידור</h2><div class="pnote">התמונה נפתחת לשיתוף. בוחרים את הנמען בוואטסאפ.</div>
    <div class="cs-share-pick"><button type="button" class="btn" data-cs-img="week">תמונה שבועית<small>${pEsc(mcalWeekLabel(mk, w))}</small></button><button type="button" class="btn" data-cs-img="month">תמונה חודשית<small>כל ${pEsc(monthLabel(mk))}</small></button></div>
    <div class="confirm-actions"><button type="button" class="btn ghost" data-close>סגירה</button></div>`);
  sh.querySelectorAll('[data-cs-img]').forEach(b => b.addEventListener('click', async () => { sh.close(); await csShareImage(mk, b.dataset.csImg === 'week' ? w : null); }));
}
// the month as a picture: a calendar, a square at most 1600 on its long side. WhatsApp brings every picture down to about that size, so a tall list came out blurred;
// here nothing is scaled, the letters stay sharp (Guy 2026-11-04). Everyone is in it, the teachers and the service girls with their hours.
function csMonthCanvas(mk){
  const st = portalLoad(), days = daysOfMonth(mk), lead = dowOf(days[0]), weeks = Math.ceil((lead + days.length) / 7);
  const W = 1600, MAX = 1600, mar = 16, cw = (W - mar * 2) / 7, head = 136, dowH = 36, foot = 34, c = document.createElement('canvas'), g = c.getContext('2d');
  const hh = x => String(parseInt(x, 10)), type = id => (st.shiftTypes || []).find(s => s.id === id) || {}, roleOf = id => (st.instructors.find(x => x.id === id) || {}).role;
  const nm = id => { const p = portalPerson(id); return p ? instrName(p, st.instructors) : '?'; };
  const SH = [{ code:'M', id:'m', bg:'#FFF1CC' }, { code:'A', id:'e', bg:'#DFEBDC' }, { code:'N', id:'n', bg:'#DDE3F1' }].map(s => Object.assign(s, { label:type(s.id).label || '', from:hh(type(s.id).start || '0'), to:hh(type(s.id).end || '0') }));
  const inCol = (r, code) => r.shift === code || (code === 'M' && r.shift === 'S') || (code === 'A' && r.shift === 'L');
  // (a long weekend is one row on the Friday: it is in the Friday afternoon, and in the Saturday morning and afternoon — Guy 2.12.2026)
  const onDay = (r, d, code) => (r.day === d && inCol(r, code)) || (r.shift === 'L' && (code === 'M' || code === 'A') && addDays(r.day, 1) === d);
  const INK = '#1F1C17', OTHER = '#1F4E79';
  // the people of a shift, the instructors first; hours by a name only when they are not the hours of the shift
  const people = (d, s) => { const rs = (st.rows || []).filter(r => onDay(r, d, s.code)), own = r => r.shift !== 'L' && r.from && r.to && (hh(r.from) !== s.from || hh(r.to) !== s.to) ? ` ${hh(r.from)} עד ${hh(r.to)}` : '';
    const rank = r => ({ teacher:1, service:2 })[roleOf(r.staff)] || 0;
    return rs.slice().sort((x, y) => rank(x) - rank(y)).map(r => rank(r) ? { t:nm(r.staff) + (r.from && r.to ? ` ${hh(r.from)} עד ${hh(r.to)}` : ''), c:OTHER } : { t:nm(r.staff) + own(r), c:INK }); };
  // words go on from the right and down; a name is never cut. Returns the lines, each a list of [word, colour, x from the right]
  const flow = (label, list, fs, width) => { const lines = [[]]; g.font = `700 ${fs}px Assistant, Arial`; let x = g.measureText(label + ' ').width; lines[0].push([label, INK, 0, true]); g.font = `400 ${fs}px Assistant, Arial`;
    if(!list.length) lines[0].push(['—', INK, x]);
    list.forEach((p, i) => { const t = p.t + (i < list.length - 1 ? ', ' : ''), w = g.measureText(t).width; if(x && x + w > width){ lines.push([]); x = 0; } lines[lines.length - 1].push([t, p.c, x]); x += w; });
    return lines; };
  const layout = fs => { const lh = Math.round(fs * 1.22), dateH = Math.round(fs * 1.5), inner = cw - 12; const cells = {}; const rowH = Array(weeks).fill(0);
    days.forEach((d, i) => { const blocks = SH.map(s => ({ s, lines:flow(s.label, people(d, s), fs, inner) })), h = dateH + blocks.reduce((t, b) => t + b.lines.length * lh + 6, 0) + 4, w = Math.floor((lead + i) / 7); cells[d] = blocks; rowH[w] = Math.max(rowH[w], h); });
    return { fs, lh, dateH, cells, rowH, H:head + dowH + rowH.reduce((a, b) => a + b, 0) + foot }; };
  g.direction = 'rtl'; g.textAlign = 'right';
  let L = null; for(let fs = 20; fs >= 13; fs--){ L = layout(fs); if(L.H <= MAX) break; }
  c.width = W; c.height = L.H; g.direction = 'rtl'; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, L.H);
  g.fillStyle = INK; g.font = '600 46px Rubik, Assistant, Arial'; g.fillText(`סידור העבודה · ${monthLabel(mk)}`, W - mar - 4, 56);
  // which shift is which, and its hours, once at the top ("7 עד 15": no range to turn round in Hebrew)
  { let x = W - mar - 4; g.font = '700 26px Assistant, Arial'; SH.forEach(s => { const t = `${s.label} ${s.from} עד ${s.to}`, w = g.measureText(t).width + 28; g.fillStyle = s.bg; g.fillRect(x - w, 76, w, 42); g.strokeStyle = '#6E675C'; g.lineWidth = 1; g.strokeRect(x - w + .5, 76.5, w - 1, 41); g.fillStyle = INK; g.fillText(t, x - 14, 106); x -= w + 12; }); }
  let y = head;
  DOW_NAMES.forEach((n, i) => { const x = W - mar - (i + 1) * cw; g.fillStyle = i >= 5 ? '#D9CDB8' : '#EDE6D8'; g.fillRect(x, y, cw, dowH); g.fillStyle = INK; g.font = '700 22px Assistant, Arial'; g.textAlign = 'center'; g.fillText(n, x + cw / 2, y + 26); g.textAlign = 'right'; });
  y += dowH;
  for(let w = 0; w < weeks; w++){
    const h = L.rowH[w];
    for(let i = 0; i < 7; i++){
      const d = days[w * 7 + i - lead], x = W - mar - (i + 1) * cw;
      g.strokeStyle = '#8F8574'; g.lineWidth = 1; g.strokeRect(x + .5, y + .5, cw - 1, h - 1);
      if(!d){ g.fillStyle = '#F2EEE6'; g.fillRect(x + 1, y + 1, cw - 2, h - 2); continue; }
      const right = x + cw - 6; let ly = y + L.fs + 3;
      g.fillStyle = INK; g.font = `800 ${L.fs + 2}px Assistant, Arial`; g.fillText(`${DOW_SHORT[i]} ${parseIso(d).getDate()}/${parseIso(d).getMonth() + 1}`, right, ly);
      ly = y + L.dateH;
      L.cells[d].forEach(b => { const bh = b.lines.length * L.lh + 4; g.fillStyle = b.s.bg; g.fillRect(x + 2, ly, cw - 4, bh);
        b.lines.forEach((line, k) => line.forEach(([t, col, dx, bold]) => { g.fillStyle = col; g.font = `${bold ? 700 : 400} ${L.fs}px Assistant, Arial`; g.fillText(t, right - dx, ly + (k + 1) * L.lh - Math.round(L.lh * .24)); }));
        ly += bh + 2; });
    }
    y += h;
  }
  g.fillStyle = OTHER; g.font = '400 20px Assistant, Arial'; g.fillText('בכחול: מורות ובנות שירות, עם השעות שלהן', W - mar - 4, y + 25);
  return c;
}
async function csShareCanvas(c, mk, week){
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  const file = new File([blob], `schedule-${mk}${week === null ? '' : '-w' + (week + 1)}.png`, { type:'image/png' });
  try { if(navigator.canShare && navigator.canShare({ files:[file] })){ await navigator.share({ files:[file], title:'סידור העבודה' }); return; } } catch(e){ if(e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); toast('התמונה נשמרה. אפשר לצרף אותה בוואטסאפ.');
}
async function csShareImage(mk, week){
  if(week === null) return csShareCanvas(csMonthCanvas(mk), mk, null);
  const st = portalLoad(), days = daysOfMonth(mk), lead = dowOf(days[0]), list = week === null ? days : days.filter((_, i) => Math.floor((lead + i) / 7) === week);
  const nm = id => { const p = portalPerson(id); return p ? instrName(p, st.instructors) : '?'; };
  const roleOf = id => (st.instructors.find(x => x.id === id) || {}).role;
  const hh = x => String(parseInt(x, 10));
  const cols = [['M', 'בוקר'], ['A', 'צהריים'], ['N', 'לילה']];
  const inCol = (r, code) => r.shift === code || (code === 'M' && r.shift === 'S') || (code === 'A' && r.shift === 'L');
  // (a long weekend is one row on the Friday: it is in the Friday afternoon, and in the Saturday morning and afternoon — Guy 2.12.2026)
  const onDay = (r, d, code) => (r.day === d && inCol(r, code)) || (r.shift === 'L' && (code === 'M' || code === 'A') && addDays(r.day, 1) === d);
  // the instructors, then the teachers and the service girls with their hours (Guy 2026-11-03)
  const cell = (d, code) => {
    const rs = (st.rows || []).filter(r => onDay(r, d, code));
    return { main:rs.filter(r => roleOf(r.staff) === 'instructor').map(r => nm(r.staff)),
             other:rs.filter(r => ['teacher', 'service'].includes(roleOf(r.staff))).sort((x, y) => (roleOf(x.staff) === 'teacher' ? 0 : 1) - (roleOf(y.staff) === 'teacher' ? 0 : 1)).map(r => nm(r.staff) + (r.from && r.to ? ` ${hh(r.from)} עד ${hh(r.to)}` : '')) };          // ("8 עד 14": no range to turn round in Hebrew)
  };
  const W = 1080, headH = 150, lineH = 34, pad = 22, colW = (W - 80 - 170) / 3;
  const c = document.createElement('canvas'), g = c.getContext('2d');
  // names never cut: a name that does not fit goes to the next line of its cell
  const wrap = (names, font) => { g.font = font; const out = []; let cur = '';
    names.forEach(n => { const t = cur ? cur + ', ' + n : n; if(cur && g.measureText(t).width > colW - 16){ out.push(cur + ','); cur = n; } else cur = t; });
    if(cur) out.push(cur); return out; };
  const F_MAIN = '400 25px Assistant, Arial', F_OTHER = '400 22px Assistant, Arial';
  const rows = list.map(d => { const cs = cols.map(([code]) => { const x = cell(d, code); return { main:wrap(x.main, F_MAIN), other:wrap(x.other, F_OTHER) }; });
    const lines = Math.max(1, ...cs.map(x => x.main.length + x.other.length)); return { d, cs, h:Math.max(74, pad * 2 + lines * lineH - 6) }; });
  const H = headH + rows.reduce((t, r) => t + r.h, 0) + 70; c.width = W; c.height = H;
  g.direction = 'rtl'; g.fillStyle = '#FAF7F2'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#2D2A24'; g.textAlign = 'right'; g.font = '600 44px Rubik, Assistant, Arial'; g.fillText(`סידור העבודה · ${monthLabel(mk)}`, W - 40, 64);
  g.font = '400 30px Assistant, Arial'; g.fillStyle = '#6E675C'; g.fillText(week === null ? 'כל החודש' : `שבוע ${mcalWeekLabel(mk, week).replace('–', ' עד ')}`, W - 40, 108);          // (left to right inside: the range does not turn round)
  g.font = '700 28px Assistant, Arial'; g.fillStyle = '#5C6F52'; cols.forEach(([, w], i) => g.fillText(w, W - 40 - 170 - i * colW, headH - 8));
  let y = headH;
  rows.forEach((r, i) => {
    g.fillStyle = i % 2 ? '#FFFFFF' : '#F4EFE7'; g.fillRect(30, y + 4, W - 60, r.h - 6);
    g.fillStyle = '#2D2A24'; g.font = '700 28px Assistant, Arial'; g.fillText(`${DOW_SHORT[dowOf(r.d)]} ${parseIso(r.d).getDate()}/${parseIso(r.d).getMonth() + 1}`, W - 44, y + pad + 24);
    r.cs.forEach((x, ci) => {
      const xr = W - 40 - 170 - ci * colW; let ly = y + pad + 24;
      if(!x.main.length && !x.other.length){ g.font = F_MAIN; g.fillStyle = '#2D2A24'; g.fillText('—', xr, ly); return; }
      g.font = F_MAIN; g.fillStyle = '#2D2A24'; x.main.forEach(t => { g.fillText(t, xr, ly); ly += lineH; });
      g.font = F_OTHER; g.fillStyle = '#7A6F5E'; x.other.forEach(t => { g.fillText(t, xr, ly); ly += lineH; });
    });
    y += r.h;
  });
  if(rows.some(r => r.cs.some(x => x.other.length))){ g.font = '400 22px Assistant, Arial'; g.fillStyle = '#7A6F5E'; g.fillText('בצבע הבהיר: מורות ובנות שירות, עם השעות שלהן', W - 40, y + 44); }
  await csShareCanvas(c, mk, week);
}

// what Guy took off the coordinator's screen (2026-10-23): composition, personal minimums, the day colleague, a service girl's day off
const SRV_FLAG_HIDDEN = ['composition', 'min', 'pair', 'service_absent'];
// the fixed explanations, folded away in one place
const srvHelpFoldHtml = (m, has) => `<details class="pfold cs-help"><summary><span>ℹ️ הסברים</span></summary><div class="pfold-body">
    ${has ? '' : '<div class="pnote">עוד אין סידור לחודש הזה. כשההגשה נסגרת, לוחצים על "צור סידור אוטומטי" והמערכת בונה אותו לפי ההעדפות והחוקים. מכאן אפשר לערוך אותו ידנית.</div>'}
    ${has ? (m.published ? (srv.pendingOn ? '<div class="pnote">הסידור פורסם. שינויים שתעשי בו נשמרים, אבל המדריכים רואים אותם ומקבלים עליהם הודעה ומייל רק אחרי "שליחת עדכונים". החלפות שאישרת ומשמרות שמדריכים מילאו נכנסות מיד.</div>' : '<div class="pnote">הסידור פורסם. כל שינוי בו שולח הודעה ומייל למי שהושפע.</div>') : '<div class="pnote">הסידור עוד לא נראה למדריכים. אחרי הפרסום הם יראו אותו, וכל מי שיש לו משמרות יקבל מייל.</div>') : ''}
    ${has ? '<div class="pnote">לחיצה על משמרת בלוח פותחת עריכה.</div>' : ''}</div></details>`;
// ---- "צור סידור אוטומטי": the schedule is built only when the coordinator asks, after the submission closed (the hourly job builds it,
// within an hour; a published month is never built again). (scheduling-v33.sql; the engine's monthly build is off unless sched_settings.auto_build)
const srvBuildReqOf = mk => (portalLoad().buildReqs || []).find(r => r.month && r.month.slice(0, 7) === mk);
function srvBuildBoxHtml(mk){
  const m = portalMonth(mk); if(m.published) return '';
  const req = srvBuildReqOf(mk), waiting = req && !req.done_at, failed = req && req.done_at && /^נכשל/.test(req.result || '');
  if(waiting) return `<div class="cs-build waiting" id="cs-build"><span aria-hidden="true">⏳</span><div><b>הסידור בבנייה</b><small>בדרך כלל מוכן תוך כרבע שעה (לכל היותר שעה), ותקבלי הודעה. אפשר לסגור את הפורטל בינתיים.</small></div></div>`;
  if(!srvPrefsDeadlinePassed(mk)){
    const end = addMonths(mk, -1) + '-24';
    return `<div class="cs-build" id="cs-build"><button type="button" class="btn" disabled>צור סידור אוטומטי</button><small>אפשר מ-${pEsc(dayLabel(end))} בשעה 22:30. הלחיצה סוגרת את ההגשה לכולם.</small></div>`;
  }
  const missing = portalLoad().instructors.filter(p => p.active && p.role === 'instructor' && !m.submitted[p.id]).length;
  return `<div class="cs-build" id="cs-build"><button type="button" class="btn${m.status ? ' ghost' : ''}" id="cs-build-go">${m.status ? 'בנייה מחדש של הסידור' : 'צור סידור אוטומטי'}</button>
    <small>${failed ? `הבנייה הקודמת לא הצליחה (${pEsc(req.result.replace(/^נכשל:\s*/, '').slice(0, 80))}). אפשר לנסות שוב.` : m.status ? 'אפשר לשמור את השינויים הידניים שעשית, או לבנות הכל מחדש.' : `הלחיצה סוגרת את ההגשה לכולם. בדרך כלל מוכן תוך כרבע שעה.${missing ? ` ${missing} מדריכים עוד לא הגישו העדפות.` : ''}`}</small></div>`;
}
function srvBuildWire(body, mk){
  const go = body.querySelector('#cs-build-go'); if(!go) return;
  go.addEventListener('click', async () => {
    const m = portalMonth(mk); let mode = null;
    if(m.status){          // (a build again: keep her changes by hand, or everything anew; then asked once more: Guy 2026-10-26)
      mode = await srvRebuildChoice(mk); if(!mode) return;
      const text = mode === 'keep'
        ? 'מה שהוספת, העברת, שינית לו שעות או סימנת ✓ נשאר כמו שהוא. מי שהורדת ממשמרת לא יוחזר אליה. בנות השירות והמורות נשארות כמו שהן. שאר הסידור ייבנה מחדש.'
        : 'כל הסידור ייבנה מחדש לפי ההעדפות והכללים, כולל בנות השירות והמורות. רק מי שסימנת ✓ יישאר במשמרת שלו. השינויים הידניים האחרים וההערות שסימנת "טופל" יימחקו.';
      if(!(await confirmSheet({ title:mode === 'keep' ? 'לבנות מחדש ולשמור את השינויים?' : 'לבנות את הכל מחדש?', text, okLabel:'כן, לבנות', cancelLabel:'חזרה', danger:mode === 'all' }))) return;
    }
    if(!m.status && !(await confirmSheet({ title:`לבנות את הסידור של ${monthLabel(mk)}?`, text:'ההגשה תיסגר לכולם עכשיו: מי שעוד לא הגיש/ה לא יוכל/תוכל להגיש. הסידור יהיה מוכן בדרך כלל תוך כרבע שעה.', okLabel:'כן, לבנות', cancelLabel:'חזרה' }))) return;
    go.disabled = true;
    const r = await sbPersonal.from('sched_requests').insert(Object.assign({ month:firstOf(mk), requested_by:srv.me }, mode ? { mode } : {})).select('id,month,at,done_at,result').single();          // (never sent without the choice: "everything anew" is the engine's default for a build again)
    if(r.error){ go.disabled = false; toast('הבקשה לא נשלחה. אפשר לנסות שוב בעוד רגע'); return; }
    const st = portalLoad(); st.buildReqs = [r.data].concat(st.buildReqs || []); if(srv.prefsOpenSrv) srv.prefsOpenSrv[mk] = false;
    toast('הסידור בבנייה. בדרך כלל מוכן תוך כרבע שעה, ותקבלי הודעה.', 5000); srvRenderCoordSchedule(body);
  });
}
// the two ways to build a month again (Guy 2026-10-26) -> 'keep' / 'all' / null (back); no way is marked as the better one
function srvRebuildChoice(mk){
  return new Promise(resolve => {
    let done = false; const finish = v => { if(done) return; done = true; s2.close(); resolve(v); };
    const s2 = portalSheet(`<h2>בנייה מחדש של ${pEsc(monthLabel(mk))}</h2>
      <div class="cs-rebuild-opts"><button type="button" class="btn ghost" data-rb="keep"><b>לבנות מחדש ולשמור את השינויים הידניים</b><small>מה שהוספת, העברת, שינית או סימנת ✓ נשאר. מי שהורדת לא יוחזר.</small></button>
      <button type="button" class="btn ghost" data-rb="all"><b>לבנות הכל מחדש</b><small>סידור חדש לגמרי. רק מי שסימנת ✓ נשאר.</small></button></div>
      <div class="confirm-actions"><button type="button" class="btn ghost" data-rb="back">חזרה</button></div>`);
    s2.querySelectorAll('[data-rb]').forEach(b => b.addEventListener('click', () => finish(b.dataset.rb === 'back' ? null : b.dataset.rb)));
    s2.addEventListener('click', e => { if(e.target === s2) finish(null); });
  });
}
// who the coordinator took off which shift by hand (scheduling-v38.sql): a build that keeps her changes never puts them back; placing her there again forgets it
function srvNoteRemoved(r){
  if(!r || ((portalLoad().instructors.find(x => x.id === r.staff) || {}).role) !== 'instructor') return;
  Promise.resolve(sbPersonal.from('sched_removed').insert({ month:firstOf(monthKeyOf(r.day)), staff_id:r.staff, day:r.day, shift:r.shift })).catch(() => {});          // (a project without v38: nothing happens)
}
function srvForgetRemoved(staffId, day, code){
  const fam = code === 'S' ? ['M', 'S'] : code === 'M' ? ['M', 'S'] : [code];
  Promise.resolve(sbPersonal.from('sched_removed').delete().eq('staff_id', staffId).eq('day', day).in('shift', fam)).catch(() => {});
}
// ---- how many shifts each instructor got this month (folded: one short line; opened: everybody, with the kinds of shifts)
// how many shifts each instructor has in the month, by kind (the fold above the calendar and the instructors' panel): { staff id: { all, M, A, N, W, L } }
function srvShiftCounts(mk){
  const st = portalLoad(), ids = new Set(st.instructors.filter(p => p.role === 'instructor').map(p => p.id)), c = {};
  (st.rows || []).forEach(r => { if(monthKeyOf(r.day) !== mk || !ids.has(r.staff)) return;
    const x = c[r.staff] = c[r.staff] || { all:0, M:0, A:0, N:0, L:0, W:0 }; x.all++; x[r.shift === 'S' ? 'M' : r.shift] = (x[r.shift === 'S' ? 'M' : r.shift] || 0) + 1;
    if(r.shift !== 'L' && [5, 6].includes(dowOf(r.day))) x.W++; });          // (the weekend: from Friday morning to Saturday night, both included; the long weekend has its own column)
  return c;
}
function srvCountFoldHtml(mk){
  const st = portalLoad(), people = st.instructors.filter(p => p.role === 'instructor'), c = srvShiftCounts(mk);
  const list = people.filter(p => p.active || c[p.id]).map(p => ({ p, x:c[p.id] || { all:0, M:0, A:0, N:0, L:0, W:0 } })).sort((a, b) => b.x.all - a.x.all || String(a.p.first).localeCompare(String(b.p.first), 'he'));
  if(!list.length) return '';
  const nums = list.map(r => r.x.all), lo = Math.min(...nums), hi = Math.max(...nums), total = nums.reduce((a, b) => a + b, 0);
  return `<details class="pissues cs-count" id="cs-count"${portalUi.csCount ? ' open' : ''}><summary>כמה משמרות לכל אחד · ${total} משמרות, ${lo === hi ? lo : `${lo}–${hi}`} לאדם</summary>
    <div class="cs-count-scroll"><table class="cs-count-table"><thead><tr><th>שם</th><th>סה"כ</th><th>בוקר</th><th>צהריים</th><th>לילה</th><th>סופ"ש</th><th>סופ"ש ארוך</th></tr></thead><tbody>
    ${list.map(({ p, x }) => `<tr${x.all ? '' : ' class="zero"'}><th>${pEsc(instrName(p, st.instructors))}</th><td><b>${x.all}</b></td><td>${x.M || ''}</td><td>${x.A || ''}</td><td>${x.N || ''}</td><td class="cs-count-w">${x.W || ''}</td><td>${x.L || ''}</td></tr>`).join('')}
    </tbody></table></div><div class="pnote">סופ"ש = המשמרות משישי בוקר עד שבת לילה (כולל), מתוך הסה"כ. סופ"ש ארוך לא נספר בו: הוא בעמודה משלו, כמשמרת אחת. בנות שירות ומורות לא נכללות.</div></details>`;
}

// ---- edit one shift: who is on it (with hours), remove, add (with warnings; the coordinator may override them)
// the colour key as small chips (for the list of instructors to add)
const mcalKeyChips = () => '<span class="mcal-name wish-yes">כן</span><span class="mcal-name wish-can">יכול</span><span class="mcal-name wish-no">לא</span><span class="mcal-name wish-none">לא סומן</span>';
function srvOpenSlot(mk, key, body){
  const st = portalLoad(), { date, shiftId } = splitKey(key), code = SRV_SHIFT_DB[shiftId], sh = st.shiftTypes.find(x => x.id === shiftId);
  const inLong = r => r.shift === 'L' && ((r.day === date && shiftId === 'e') || (addDays(r.day, 1) === date && (shiftId === 'm' || shiftId === 'e')));          // (the long weekend is shown on Friday afternoon and Saturday morning and afternoon: it is listed there too, so it can be removed — Guy 2026-11-15)
  const rowsHere = () => portalLoad().rows.filter(r => ((r.day === date && (r.shift === code || (code === 'M' && r.shift === 'S'))) || inLong(r)) && ((portalLoad().instructors.find(x => x.id === r.staff) || {}).role === 'instructor'));
  const others = () => portalLoad().rows.filter(r => r.day === date && (r.shift === code || (code === 'M' && r.shift === 'S')) && ((portalLoad().instructors.find(x => x.id === r.staff) || {}).role !== 'instructor'));
  const nm = id => { const p = portalPerson(id); return p ? instrName(p, portalLoad().instructors) : '?'; };
  const wrap = portalSheet('<div id="slot-body"></div>');
  wrap.classList.add('psheet-center');          // (a demo for Guy, this window only: on a computer in the middle of the screen, its buttons always in sight — 20-mercury.css)
  let editing = null, replacing = null, oReplacing = null;          // (the row whose hours are being changed by hand; the row whose person is being replaced; the same for a service girl or a teacher)
  // the ahmash of this shift as the schedule shows it now (Guy 24.11: the coordinator may choose the other one)
  const leadNow = () => { try { const mk2 = monthKeyOf(date), ctx2 = portalCtx(mk2); return ahmashPicks(scheduleTable(ctx2, portalMonth(mk2).assignments), ctx2, srv.ahmash || {})[key] || null; } catch(e){ return null; } };
  const timeOpts = sel => Array.from({ length:48 }, (_, i) => { const v = String(Math.floor(i / 2)).padStart(2, '0') + (i % 2 ? ':30' : ':00'); return `<option value="${v}"${v === sel ? ' selected' : ''}>${v}</option>`; }).join('');
  const draw = () => {
    if(!wrap.isConnected) return;                                   // (the sheet was closed while the data was reloading)
    const rows = rowsHere(), people = portalLoad().instructors.filter(p => p.active && p.role === 'instructor' && !rows.some(r => r.staff === p.id));
    // what each of them wrote for THIS shift: yes (green), can (yellow), not marked (blue), no / away (red); the list is ordered the same way
    const mprefs = portalMonth(monthKeyOf(date)).prefs || {}, LV = { yes:['yes', 'כן'], avoid:['can', 'יכול'], none:['none', 'לא סומן'], no:['no', 'לא'] }, RANK = { yes:0, avoid:1, none:2, no:3 };
    const levelFor = id => { const pr = mprefs[id] || { slots:{}, absent:[], fixed:[] }; if((pr.absent || []).includes(date) || (pr.fixed || []).some(f => f.day === date)) return 'no'; const lv0 = (pr.slots || {})[key]; if(!lv0 && srvHoursPlace(id, key)) return 'yes'; return lv0 || 'none'; };
    const midTag = id => srvHoursTag(id, key);
    const prio = id => (((portalLoad().priv || {})[id] || {}).leader_priority) ?? 999;
    const rankOf = list => list.map((p, i) => ({ p, lv:levelFor(p.id), i })).sort((a, b) => RANK[a.lv] - RANK[b.lv] || prio(a.p.id) - prio(b.p.id) || a.i - b.i);          // (green first, then by the priority list)
    const ranked = rankOf(people);
    const warn = srvShiftWarnings(date, code, rows);
    wrap.querySelector('#slot-body').innerHTML = `<h2>${dayLabel(date)} · ${pEsc(sh.label)} ${rangeHtml(sh.start, sh.end)}</h2>
      ${warn.length ? `<div class="pwarn">${warn.map(w => `<div>⚠ ${pEsc(w)}</div>`).join('')}</div>` : ''}
      <div class="pedit-list">${rows.length ? rows.map(r => r.id === editing
        ? `<div class="pedit-row editing"><span>${pEsc(nm(r.staff))}</span><span class="phours-edit"><select data-hfrom aria-label="משעה">${timeOpts((r.from || sh.start).slice(0, 5))}</select><span>עד</span><select data-hto aria-label="עד שעה">${timeOpts((r.to || sh.end).slice(0, 5))}</select></span><span class="pedit-btns"><button type="button" class="btn small" data-hsave="${r.id}">שמירה</button><button type="button" class="btn ghost small" data-hcancel>ביטול</button></span></div><div id="hrs-warn" class="pwarn" aria-live="polite"></div>`
        : r.shift === 'L' ? `<div class="pedit-row"><span>${pEsc(nm(r.staff))}</span><em>סופ"ש ארוך (שישי ושבת)</em><span class="pedit-btns"><button type="button" class="btn ghost small" data-rm="${r.id}">הסרה מהסופ"ש הארוך</button></span></div>`
        : `<div class="pedit-row"><span>${pEsc(nm(r.staff))}${ahmashInCharge(shiftId, date) && (srv.ahmash || {})[r.staff] > 0 ? (leadNow() === r.staff ? ' <b class="pedit-lead">אחמ"שית</b>' : ` <button type="button" class="btn ghost small pedit-mklead" data-lead="${r.id}">לעשות אחמ"שית</button>`) : ''}</span><em>${r.from && r.to ? rangeHtml(r.from, r.to) : ''}${(r.flags || []).map(f => SRV_FLAG_WORD[f]).filter(Boolean).map(w => ' · ' + w).join('')}</em><span class="pedit-btns">${(r.flags || []).includes('ok') ? `<button type="button" class="btn ghost small" data-ok="${r.id}" title="ביטול האישור">ביטול ✓</button>` : ['no', 'none'].includes(levelFor(r.staff)) ? `<button type="button" class="btn ghost small pedit-ok" data-ok="${r.id}" title="אישר/ה (למשל בוואטסאפ): השם יהיה ירוק">✓ אישר/ה</button>` : ''}<button type="button" class="btn ghost small" data-hrs="${r.id}">שינוי שעות</button><button type="button" class="btn ghost small" data-repl="${r.id}">החלפה</button><button type="button" class="btn ghost small" data-rm="${r.id}">הסרה</button></span></div>${replacing === r.id ? `<div class="cs-pick-list cs-repl-list" role="listbox"><div class="cs-pick-head"><span class="cs-pick-title">במקום ${pEsc(nm(r.staff))}:</span><span class="cs-pick-key">${mcalKeyChips()}</span></div>${ranked.map(({ p, lv }) => `<div class="cs-pick-row"><button type="button" class="cs-pick-item opt-${LV[lv][0]}" role="option" data-repl-to="${p.id}">${pEsc(instrName(p, portalLoad().instructors))}${midTag(p.id)}</button>${lv === 'no' || lv === 'none' ? waButtonHtml(p.id, key) : ''}</div>`).join('') || '<div class="pnote">אין מדריך פנוי.</div>'}<button type="button" class="btn ghost small" data-repl-cancel>ביטול</button></div>` : ''}`).join('') : '<div class="pnote">אין עדיין מדריכים במשמרת הזו.</div>'}</div>
      ${(() => { const oth = others(), free = portalLoad().instructors.filter(p => p.active && ['service', 'teacher'].includes(p.role) && !oth.some(r => r.staff === p.id));
        if(!oth.length && !free.length) return '';
        const role = id => { const p = portalLoad().instructors.find(x => x.id === id); return p && p.role === 'teacher' ? 'מורה' : 'בת שירות'; };
        return `<h3 class="psec">בנות שירות ומורות</h3><div class="pedit-list">${oth.length ? oth.map(r => r.id === editing
          ? `<div class="pedit-row editing"><span>${pEsc(nm(r.staff))}</span><span class="phours-edit"><select data-hfrom aria-label="משעה">${timeOpts((r.from || sh.start).slice(0, 5))}</select><span>עד</span><select data-hto aria-label="עד שעה">${timeOpts((r.to || sh.end).slice(0, 5))}</select></span><span class="pedit-btns"><button type="button" class="btn small" data-hsave="${r.id}">שמירה</button><button type="button" class="btn ghost small" data-hcancel>ביטול</button></span></div>`
          : `<div class="pedit-row"><span>${pEsc(nm(r.staff))} <small>${role(r.staff)}</small></span><em>${r.from && r.to ? rangeHtml(r.from, r.to) : ''}</em><span class="pedit-btns"><button type="button" class="btn ghost small" data-hrs="${r.id}">שינוי שעות</button>${free.length ? `<button type="button" class="btn ghost small" data-orepl="${r.id}">החלפה</button>` : ''}<button type="button" class="btn ghost small" data-rm="${r.id}">הסרה</button></span></div>
            ${oReplacing === r.id ? `<div class="cs-pick-list cs-repl-list" role="listbox"><div class="cs-pick-head"><span class="cs-pick-title">במקום ${pEsc(nm(r.staff))}:</span></div>${free.map(p => `<div class="cs-pick-row"><button type="button" class="cs-pick-item" role="option" data-orepl-to="${p.id}">${pEsc(instrName(p, portalLoad().instructors))} <small>${role(p.id)}</small></button></div>`).join('')}<button type="button" class="btn ghost small" data-orepl-x>ביטול</button></div>` : ''}`).join('') : '<div class="pnote">אין במשמרת הזו.</div>'}</div>
          ${free.length ? `<div class="phours-row oth-add"><select id="oth-who" aria-label="מי"><option value="">הוספת בת שירות / מורה</option>${free.map(p => `<option value="${p.id}">${pEsc(instrName(p, portalLoad().instructors))} (${role(p.id)})</option>`).join('')}</select>
            <select id="oth-from" aria-label="משעה">${timeOpts(sh.start.slice(0, 5))}</select><span>עד</span><select id="oth-to" aria-label="עד שעה">${timeOpts(sh.end.slice(0, 5))}</select><button type="button" class="btn small" id="oth-add">הוספה</button></div>` : ''}`; })()}
      <h3 class="psec">הוספת מדריך/ה</h3>
      <div class="phours-row"><div class="cs-pick cs-pick-main">
        <select id="add-who" hidden aria-label="מי">${'<option value="">בחרו מדריך/ה</option>' + ranked.map(({ p, lv }) => `<option value="${p.id}" class="opt-${LV[lv][0]}">${pEsc(instrName(p, portalLoad().instructors))}</option>`).join('')}</select>
        <button type="button" class="cs-pick-btn" id="cs-pick-btn" aria-haspopup="listbox" aria-expanded="false"><span>בחרו מדריך/ה</span><i aria-hidden="true">⌄</i></button>
        <div class="cs-pick-list" id="cs-pick-list" role="listbox" hidden>
          <div class="cs-pick-head"><span class="cs-pick-key">${mcalKeyChips()}</span></div>
          ${ranked.map(({ p, lv }) => `<div class="cs-pick-row"><button type="button" class="cs-pick-item opt-${LV[lv][0]}" role="option" data-val="${p.id}">${pEsc(instrName(p, portalLoad().instructors))}${midTag(p.id)}</button>${lv === 'no' || lv === 'none' ? waButtonHtml(p.id, key) : ''}</div>`).join('')}
        </div></div></div>
      <div class="phours-row" id="add-hours" hidden><select id="add-from" aria-label="משעה">${Array.from({ length:24 }, (_, h) => `<option value="${String(h).padStart(2, '0')}:00"${String(h).padStart(2, '0') + ':00' === sh.start ? ' selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}</select><span>עד</span><select id="add-to" aria-label="עד שעה">${Array.from({ length:24 }, (_, h) => `<option value="${String(h).padStart(2, '0')}:00"${String(h).padStart(2, '0') + ':00' === sh.end ? ' selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}</select></div>
      <div id="add-warn" class="pwarn" aria-live="polite"></div>
      <div class="confirm-actions"><button type="button" class="btn ghost" data-close>סגירה</button><button type="button" class="btn" id="add-go" hidden>הוספה</button></div>`;
    const who = wrap.querySelector('#add-who'), from = wrap.querySelector('#add-from'), to = wrap.querySelector('#add-to'), aw = wrap.querySelector('#add-warn');
    const upd = () => { const w = who.value ? srvWarnings(who.value, date, code, from.value, to.value) : []; aw.innerHTML = w.map(x => `<div>⚠ ${pEsc(x)}</div>`).join(''); };
    const pickBtn = wrap.querySelector('#cs-pick-btn'), pickList = wrap.querySelector('#cs-pick-list');
    const tint = () => { const o = who.selectedOptions[0]; pickBtn.className = 'cs-pick-btn' + (o && o.className ? ' sel-' + o.className.replace('opt-', '') : ''); pickBtn.firstElementChild.textContent = o ? o.textContent : 'בחרו מדריך/ה'; };          // (the closed button shows the chosen name in the same colour)
    pickBtn.addEventListener('click', e => { e.stopPropagation(); pickList.hidden = !pickList.hidden; pickBtn.setAttribute('aria-expanded', String(!pickList.hidden)); if(!pickList.hidden) pickBtn.scrollIntoView({ block:'start', behavior:'smooth' }); });          // (the list opens inside the window; the window scrolls so that it starts at the top)
    pickList.querySelectorAll('.cs-pick-item').forEach(it => it.addEventListener('click', e => { e.stopPropagation(); who.value = it.dataset.val; pickList.hidden = true; pickBtn.setAttribute('aria-expanded', 'false'); who.dispatchEvent(new Event('change')); }));
    wrap.addEventListener('click', e => { if(!e.target.closest('.cs-pick')){ pickList.hidden = true; pickBtn.setAttribute('aria-expanded', 'false'); } });
    const goBtn = wrap.querySelector('#add-go');
    who.addEventListener('change', () => { const hp = who.value && srvHoursPlace(who.value, key); if(hp){ from.value = hp.from; to.value = hp.to; } tint(); upd(); const o = who.selectedOptions[0]; wrap.querySelector('#add-hours').hidden = goBtn.hidden = !who.value; if(who.value) goBtn.textContent = `הוסף את ${o ? o.textContent : ''}`; }); from.addEventListener('change', upd); to.addEventListener('change', upd);
    wrap.querySelectorAll('[data-ok]').forEach(b => b.addEventListener('click', async () => {          // (confirmed by hand: the name turns green; no message is sent, nothing else changes)
      const row = portalLoad().rows.find(x => x.id === b.dataset.ok); if(!row) return;
      const on = !(row.flags || []).includes('ok'), flags = on ? Array.from(new Set((row.flags || []).concat('ok'))) : (row.flags || []).filter(f => f !== 'ok');
      b.disabled = true;
      const u = await asgWrite(monthKeyOf(row.day), 'update', row.id, { flags }, false);          // (not news: no message)
      if(u.error){ b.disabled = false; toast('השינוי נכשל'); return; }
      row.flags = flags; draw(); srvRenderCoordSchedule(body); toast(on ? `${nm(row.staff)} סומן/ה כמאשר/ת ✓` : 'האישור בוטל');
    }));
    wrap.querySelector('#add-go').addEventListener('click', async () => {
      if(!who.value){ toast('בחרו מדריך/ה'); return; }
      if(!(await srvAskBeforePlacing(who.value, key))) return;
      const w = srvWarnings(who.value, date, code, from.value, to.value);
      if(w.length && !(await confirmSheet({ title:'לשבץ למרות האזהרות?', text:w.join('. ') + '.', okLabel:'כן, לשבץ', cancelLabel:'חזרה', danger:true }))) return;
      const hp = srvHoursPlace(who.value, key), mid = !!(hp && hp.mid) && from.value === '12:00' && to.value === '20:00', flags = mid ? ['manual', 'mid'] : hp && from.value === hp.from && to.value === hp.to ? ['manual', 'partial'] : ['manual'];          // (12–20: one afternoon row)
      const ins = await asgWrite(monthKeyOf(date), 'insert', null, { month:firstOf(monthKeyOf(date)), staff_id:who.value, day:date, shift:mid ? 'A' : code, from_time:from.value, to_time:to.value, flags });
      if(ins.error){ toast('השיבוץ נכשל'); return; }
      srvForgetRemoved(who.value, date, code);
      await srvReloadSafe(); await srvLoadCoord(); draw(); srvRenderCoordSchedule(body);
    });
    wrap.querySelectorAll('[data-hrs]').forEach(b => b.addEventListener('click', () => { editing = b.dataset.hrs; draw(); }));
    wrap.querySelectorAll('[data-hcancel]').forEach(b => b.addEventListener('click', () => { editing = null; draw(); }));
    const hf = wrap.querySelector('[data-hfrom]'), ht = wrap.querySelector('[data-hto]');
    if(hf && ht){                                                    // the warnings of the new hours are shown while she chooses (she may still go ahead)
      const row = portalLoad().rows.find(x => x.id === editing), hw = wrap.querySelector('#hrs-warn');
      const upd = () => { const w = row ? srvWarnings(row.staff, date, code, hf.value, ht.value, row.id) : []; if(hw) hw.innerHTML = w.map(x => `<div>⚠ ${pEsc(x)}</div>`).join(''); };
      hf.addEventListener('change', upd); ht.addEventListener('change', upd); upd();
    }
    wrap.querySelectorAll('[data-hsave]').forEach(b => b.addEventListener('click', async () => {
      const row = portalLoad().rows.find(x => x.id === b.dataset.hsave); if(!row) return;
      const from = hf.value, to = ht.value;
      if(from === to){ toast('בדקו את השעות'); return; }
      const w = srvWarnings(row.staff, date, code, from, to, row.id);
      if(w.length && !(await confirmSheet({ title:'לשנות את השעות למרות האזהרות?', text:w.join('. ') + '.', okLabel:'כן, לשנות', cancelLabel:'חזרה', danger:true }))) return;
      const flags = Array.from(new Set((row.flags || []).concat('manual')));
      const u = await asgWrite(monthKeyOf(row.day), 'update', row.id, { from_time:from, to_time:to, flags });
      if(u.error){ toast('השינוי נכשל'); return; }
      row.from = from; row.to = to; row.flags = flags; editing = null; draw(); toast('השעות עודכנו.' + csTold(monthKeyOf(row.day)));          // (the row is shown at once with its new hours; the reload follows)
      await srvReloadSafe(); await srvLoadCoord(); draw(); srvRenderCoordSchedule(body);
    }));
    wrap.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', async () => {
      const r = portalLoad().rows.find(x => x.id === b.dataset.rm); if(!r) return;
      const after = portalLoad().rows.filter(x => x.id !== r.id);
      if(r.shift === 'L' && !(await confirmSheet({ title:`להסיר את ${nm(r.staff)} מהסופ"ש הארוך?`, text:`ההסרה היא משישי ומשבת (${dayLabel(r.day)} ו${dayLabel(addDays(r.day, 1))}).`, okLabel:'כן, להסיר', cancelLabel:'חזרה', danger:true }))) return;
      const w = r.shift === 'L' ? [] : srvShiftWarnings(date, code, after);
      if(w.length && !(await confirmSheet({ title:'להסיר למרות האזהרות?', text:w.join('. ') + '.', okLabel:'כן, להסיר', cancelLabel:'חזרה', danger:true }))) return;
      b.disabled = true;
      const d = await asgWrite(monthKeyOf(r.day), 'delete', r.id);
      if(d.error){ b.disabled = false; toast('ההסרה נכשלה'); return; }
      srvNoteRemoved(r);
      srvDropRow(portalLoad(), r.id); draw(); srvRenderCoordSchedule(body);
      { const msg = `${nm(r.staff)} הוסר/ה מהמשמרת.` + csTold(monthKeyOf(r.day)); if(!csUndo(msg, body, () => csUndoRow(monthKeyOf(r.day), r, true))) toast(msg); }
      srvReloadSafe().then(() => srvLoadCoord()).then(() => { draw(); if(body.isConnected) srvRenderCoordSchedule(body); }).catch(() => {});
    }));
    // replacing: another instructor takes this row (the same hours); the list is ordered by her wish for this shift, then by the priority list
    wrap.querySelectorAll('[data-repl]').forEach(b => b.addEventListener('click', () => { replacing = replacing === b.dataset.repl ? null : b.dataset.repl; editing = null; draw(); }));
    wrap.querySelectorAll('[data-repl-cancel]').forEach(b => b.addEventListener('click', () => { replacing = null; draw(); }));
    // the ahmash of this shift: the one chosen here (flag 'lead'), instead of the one the turn chose (Guy 24.11; scheduling-v91.sql: the kids' TV too)
    wrap.querySelectorAll('[data-lead]').forEach(b => b.addEventListener('click', async () => {
      const r = portalLoad().rows.find(x => x.id === b.dataset.lead); if(!r) return; b.disabled = true;
      for(const o of rowsHere().filter(x => x.id !== r.id && (x.flags || []).includes('lead'))){ const f2 = (o.flags || []).filter(f => f !== 'lead'); const u2 = await asgWrite(monthKeyOf(o.day), 'update', o.id, { flags:f2 }, false); if(!u2.error) o.flags = f2; }
      const flags = Array.from(new Set((r.flags || []).concat('lead')));
      const u = await asgWrite(monthKeyOf(r.day), 'update', r.id, { flags }, false);
      if(u.error){ b.disabled = false; toast('השינוי נכשל'); return; }
      r.flags = flags; draw(); srvRenderCoordSchedule(body); toast(`${nm(r.staff)} האחמ"שית במשמרת הזו`);
    }));
    // the service girls and the teachers: replace, add (remove and hours: the same buttons as the instructors)
    wrap.querySelectorAll('[data-orepl]').forEach(b => b.addEventListener('click', () => { oReplacing = oReplacing === b.dataset.orepl ? null : b.dataset.orepl; editing = null; draw(); }));
    wrap.querySelectorAll('[data-orepl-x]').forEach(b => b.addEventListener('click', () => { oReplacing = null; draw(); }));
    wrap.querySelectorAll('[data-orepl-to]').forEach(b => b.addEventListener('click', async () => {
      const r = portalLoad().rows.find(x => x.id === oReplacing); if(!r) return; const nw = b.dataset.oreplTo, was = nm(r.staff);
      const u = await asgWrite(monthKeyOf(r.day), 'update', r.id, { staff_id:nw, flags:Array.from(new Set((r.flags || []).concat('manual'))), from_time:r.from || sh.start, to_time:r.to || sh.end });
      if(u.error){ toast('ההחלפה נכשלה'); return; }
      const st2 = portalLoad(); srvDropRow(st2, r.id); srvAddRow(st2, { id:r.id, staff_id:nw, day:r.day, shift:r.shift, from_time:r.from || sh.start, to_time:r.to || sh.end, flags:['manual'] });
      oReplacing = null; draw(); srvRenderCoordSchedule(body); toast(`${nm(nw)} במקום ${was}.`);
      srvReloadSafe().then(() => srvLoadCoord()).then(() => { draw(); if(body.isConnected) srvRenderCoordSchedule(body); }).catch(() => {});
    }));
    const oa = wrap.querySelector('#oth-add');
    if(oa) oa.addEventListener('click', async () => {
      const who = wrap.querySelector('#oth-who').value, f = wrap.querySelector('#oth-from').value, t = wrap.querySelector('#oth-to').value;
      if(!who){ toast('בחרו בת שירות או מורה'); return; } if(f === t){ toast('בדקו את השעות'); return; }
      oa.disabled = true;
      const ins = await asgWrite(monthKeyOf(date), 'insert', null, { month:firstOf(monthKeyOf(date)), staff_id:who, day:date, shift:code, from_time:f, to_time:t, flags:['manual'] });
      if(ins.error){ oa.disabled = false; toast('ההוספה נכשלה'); return; }
      await srvReloadSafe(); await srvLoadCoord(); draw(); srvRenderCoordSchedule(body); toast(`${nm(who)} נוספה למשמרת`);
    });
    wrap.querySelectorAll('[data-repl-to]').forEach(b => b.addEventListener('click', async () => {
      const r = portalLoad().rows.find(x => x.id === replacing); if(!r) return;
      const nw = b.dataset.replTo; let from = r.from || sh.start, to = r.to || sh.end;
      if(from !== sh.start || to !== sh.end){
        const pickH = await srvAskHours(nm(r.staff), nm(nw), from, to, sh); if(!pickH) return;
        from = pickH[0]; to = pickH[1];
      }
      if(!(await srvAskBeforePlacing(nw, key))) return;
      const w = srvWarnings(nw, date, code, from, to, r.id);
      if(w.length && !(await confirmSheet({ title:'להחליף למרות האזהרות?', text:w.join('. ') + '.', okLabel:'כן, להחליף', cancelLabel:'חזרה', danger:true }))) return;
      const flags = Array.from(new Set((r.flags || []).concat('manual')));
      const u = await asgWrite(monthKeyOf(r.day), 'update', r.id, { staff_id:nw, flags:flags.filter(f => f !== 'ok'), from_time:from, to_time:to });
      if(u.error){ toast('ההחלפה נכשלה'); return; }
      srvNoteRemoved(r); srvForgetRemoved(nw, r.day, r.shift);
      const st2 = portalLoad(), was = nm(r.staff);
      srvDropRow(st2, r.id); srvAddRow(st2, { id:r.id, staff_id:nw, day:r.day, shift:r.shift, from_time:from, to_time:to, flags:flags.filter(f => f !== 'ok') });
      replacing = null; draw(); srvRenderCoordSchedule(body); toast(`${nm(nw)} במקום ${was}.` + csTold(monthKeyOf(r.day)));
      srvReloadSafe().then(() => srvLoadCoord()).then(() => { draw(); if(body.isConnected) srvRenderCoordSchedule(body); }).catch(() => {});
    }));
    { const rl = wrap.querySelector('.cs-repl-list'); if(rl) rl.scrollIntoView({ block:'nearest' }); }          // (the opened list is shown, not left below the fold)
  };
  draw();
}

// the replacement of somebody with hours of her own: the same hours, or the shift's usual ones -> [from, to], or null (back)
function srvAskHours(was, nw, from, to, sh){
  return new Promise(resolve => {
    let done = false; const finish = v => { if(done) return; done = true; s2.close(); resolve(v); };
    const s2 = portalSheet(`<h2>באילו שעות לשבץ את ${pEsc(nw)}?</h2><div class="pnote">${pEsc(was)} שובץ/ה ב-${from}–${to}, לא בשעות הרגילות של המשמרת.</div>
      <div class="confirm-actions stack"><button type="button" class="btn" data-h="same">כמו ${pEsc(was)}: ${from}–${to}</button><button type="button" class="btn ghost" data-h="std">השעות הרגילות: ${sh.start}–${sh.end}</button><button type="button" class="btn ghost" data-h="back">חזרה</button></div>`);
    s2.querySelectorAll('[data-h]').forEach(b => b.addEventListener('click', () => finish(b.dataset.h === 'same' ? [from, to] : b.dataset.h === 'std' ? [sh.start, sh.end] : null)));
    s2.addEventListener('click', e => { if(e.target === s2) finish(null); });
  });
}
// after a change the coordinator's screen stays where it was (Guy 2026-10-25): the page and every scrolled box in it are put back after the redraw
function csKeepScroll(body){
  const boxes = [document.scrollingElement || document.documentElement], el0 = body; let el = el0;
  while(el && el !== document.body){ if(el.scrollHeight > el.clientHeight + 4 || el.scrollWidth > el.clientWidth + 4) boxes.push(el); el = el.parentElement; }
  const inner = [...body.querySelectorAll('.cs-main, .mcal, .cs-side')].map(x => ({ sel:x.classList[0], top:x.scrollTop, left:x.scrollLeft }));
  const saved = boxes.map(b => ({ b, top:b.scrollTop, left:b.scrollLeft }));
  return () => {
    saved.forEach(s => { s.b.scrollTop = s.top; s.b.scrollLeft = s.left; });
    inner.forEach(s => { const x = body.querySelector('.' + s.sel); if(x){ x.scrollTop = s.top; x.scrollLeft = s.left; } });
  };
}
// a name dragged from one shift of the calendar to another: the row moves (the shift's usual hours), with the same questions as a new one
async function srvMoveToSlot(mk, key, rowId, body){
  const st = portalLoad(), r = st.rows.find(x => x.id === rowId), { date, shiftId } = splitKey(key), sh0 = st.shiftTypes.find(x => x.id === shiftId);
  if(!r || !sh0 || r.shift === 'L') return;
  const hp = srvHoursPlace(r.staff, key), code = hp ? hp.code : SRV_SHIFT_DB[shiftId], sh = hp ? Object.assign({}, sh0, { start:hp.from, end:hp.to }) : sh0;          // (hours of her own that day: in them)
  if(r.day === date && SRV_SHIFT_UI[r.shift === 'S' ? 'M' : r.shift] === shiftId) return;          // (dropped back where it was)
  const person = st.instructors.find(p => p.id === r.staff), nm = person ? instrName(person, st.instructors) : '';
  if(st.rows.some(x => x.id !== r.id && x.staff === r.staff && x.day === date && (x.shift === code || (code === 'M' && x.shift === 'S')))){ toast(`${nm} כבר במשמרת הזו`); return; }
  if(!(await srvAskBeforePlacing(r.staff, key))) return;
  const w = srvWarnings(r.staff, date, code, sh.start, sh.end, r.id);
  if(w.length && !(await confirmSheet({ title:'להעביר למרות האזהרות?', text:w.join('. ') + '.', okLabel:'כן, להעביר', cancelLabel:'חזרה', danger:true }))) return;
  const flags = Array.from(new Set((r.flags || []).filter(f => f !== 'ok').concat('manual')));
  const was = monthKeyOf(r.day), u = await asgWrite(was, 'update', r.id, { month:firstOf(monthKeyOf(date)), day:date, shift:code, from_time:sh.start, to_time:sh.end, flags });
  if(u.error){ toast('ההעברה נכשלה'); return; }
  srvNoteRemoved(r); srvForgetRemoved(r.staff, date, code);
  srvDropRow(st, r.id); srvAddRow(st, { id:r.id, staff_id:r.staff, day:date, shift:code, from_time:sh.start, to_time:sh.end, flags });
  srvRenderCoordSchedule(body);
  { const msg = `${nm} הועבר/ה ל${sh.label} ${dayLabel(date)}.` + csTold(was); if(!csUndo(msg, body, () => csUndoRow(was, r, false))) toast(msg); }
  srvReloadSafe().then(() => srvLoadCoord()).then(() => { if(body.isConnected && portalServerOn) srvRenderCoordSchedule(body); }).catch(() => {});
}
// a service girl or a teacher taken off one shift (the × by her name, with a question first: Guy 2026-10-26). When her hours reach two shifts
// (a Sunday 11-19: the morning and the afternoon) she may leave only this one: her hours are cut at 15:00; or the whole day
async function srvRemoveOther(rowId, sid, body){
  const st = portalLoad(), r = st.rows.find(x => x.id === rowId); if(!r) return;
  const p = st.instructors.find(x => x.id === r.staff), nm = p ? instrName(p, st.instructors) : '', sh = st.shiftTypes.find(x => x.id === sid) || {};
  const own = SRV_SHIFT_UI[r.shift] || 'm', parts = rowShiftParts(r, own), from = (r.from || '').slice(0, 5), to = (r.to || '').slice(0, 5);
  const two = parts.length === 2 && parts.every(x => /\|[me]$/.test(x.key));
  const keep = two ? (sid === 'm' ? { shift:'A', from_time:'15:00', to_time:to } : { shift:'M', from_time:from, to_time:'15:00' }) : null;
  const choice = await new Promise(resolve => {
    let done = false; const finish = v => { if(done) return; done = true; s2.close(); resolve(v); };
    const s2 = portalSheet(`<h2>להסיר את ${pEsc(nm)}?</h2><div class="pnote">${pEsc(dayLabel(r.day))} · ${pEsc(sh.label || '')}${from && to ? ` · ${csLtr(from + '–' + to)}` : ''}</div>
      <div class="confirm-actions stack">${keep ? `<button type="button" class="btn ghost" data-c="part">רק מ${pEsc(sh.label || 'המשמרת')} (תישאר ${csLtr(keep.from_time + '–' + keep.to_time)})</button><button type="button" class="btn ghost" data-c="all">מכל היום</button>` : '<button type="button" class="btn ghost" data-c="all">כן, להסיר</button>'}<button type="button" class="btn ghost" data-c="back">חזרה</button></div>`);
    s2.querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', () => finish(b.dataset.c)));
    s2.addEventListener('click', e => { if(e.target === s2) finish('back'); });
  });
  if(choice !== 'part' && choice !== 'all') return;
  const u = choice === 'part' ? await asgWrite(monthKeyOf(r.day), 'update', r.id, keep) : await asgWrite(monthKeyOf(r.day), 'delete', r.id);
  if(u.error){ toast('ההסרה נכשלה'); return; }
  srvDropRow(st, r.id);
  if(choice === 'part') srvAddRow(st, { id:r.id, staff_id:r.staff, day:r.day, shift:keep.shift, from_time:keep.from_time, to_time:keep.to_time, flags:r.flags || [] });
  srvRenderCoordSchedule(body);
  { const msg = (choice === 'part' ? `${nm} הוסרה מ${sh.label || 'המשמרת'}.` : `${nm} הוסרה מהסידור ביום הזה.`) + csTold(monthKeyOf(r.day)); if(!csUndo(msg, body, () => csUndoRow(monthKeyOf(r.day), r, choice !== 'part'))) toast(msg); }
  srvReloadSafe().then(() => srvLoadCoord()).then(() => { if(body.isConnected && portalServerOn) srvRenderCoordSchedule(body); }).catch(() => {});
}
// while a name is dragged the page can still be scrolled (Guy): with the mouse wheel, and by holding the name near the top or the bottom of the screen
let srvDragScrollOn = false;
// the phone: a name is moved with a finger. Hold it a moment, then drag: its name stays above the finger, and the whole shift under the finger is the target, its empty part too.
// A quick tap still opens the shift, and a finger that moves at once scrolls the page. The move itself is the one of the computer, with its questions and warnings (Guy 2026-11-04).
let csTouchDropAt = 0;
function csCellAt(x, y){
  const el = document.elementFromPoint(x, y); if(!el) return null;
  let sh = el.closest('.mcal-wrow-shift');
  if(!sh){ const row = el.closest('.mcal-wrow'); if(row && !el.closest('.mcal-wrow-day')){ let best = 1e9; row.querySelectorAll('.mcal-wrow-shift').forEach(s => { const r = s.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)); if(d < best){ best = d; sh = s; } }); } }
  return sh ? sh.querySelector('.mcal-cell.editable') : el.closest('.mcal-cell.editable');
}
// the side panel on a computer: what fits has no scroll of its own; what does not, scrolls inside the part of it that is on the screen, so its end can be reached from anywhere on the page
function csSideFit(){
  const sd = document.querySelector('.view.active .cs-side'); if(!sd || !sd.getClientRects().length || matchMedia('(max-width:760px)').matches) return;
  const z = parseFloat(getComputedStyle(sd.closest('.portal-shell')).zoom) || 1, cap = (innerHeight - 20) / z; sd.style.maxHeight = cap + 'px';
  if(sd.scrollHeight <= sd.clientHeight + 1) return;
  sd.style.maxHeight = Math.max(160, (innerHeight - Math.max(sd.getBoundingClientRect().top, 10) - 10) / z) + 'px';
}
window.addEventListener('scroll', csSideFit, { passive:true }); window.addEventListener('resize', csSideFit);
function csTouchDragWire(body, mk){
  const touchy = navigator.maxTouchPoints > 0 || 'ontouchstart' in window, ids = portalLoad().assignmentIds || {};
  body.querySelectorAll('.mcal-cell.editable .mcal-name[data-iid]').forEach(n => {
    const from = n.closest('.mcal-cell'), rowId = ids[`${from.dataset.key}|${n.dataset.iid}`]; if(!rowId) return;
    if(touchy) n.removeAttribute('draggable');          // (the browser's own drag would fight the finger)
    let timer = null, on = false, sx = 0, sy = 0, x = 0, y = 0, ghost = null, cur = null, vy = 0, raf = null;
    const place = () => { if(!ghost) return; const w = ghost.offsetWidth, h = ghost.offsetHeight; ghost.style.left = Math.max(6, Math.min(innerWidth - w - 6, x - w / 2)) + 'px'; ghost.style.top = Math.max(6, y - h - 56) + 'px'; };
    const aim = () => { const c = csCellAt(x, y); if(c !== cur){ if(cur) srvDropClear(cur); cur = c; } if(cur) srvDropShow(cur); };
    const tick = () => { if(!on || !vy){ raf = null; return; } (document.scrollingElement || document.documentElement).scrollTop += vy; aim(); raf = requestAnimationFrame(tick); };
    const begin = () => {
      timer = null; on = true; srvDragWho = n.dataset.iid; srvDragRow = rowId; n.classList.add('dragging');
      ghost = document.createElement('div'); ghost.className = 'cs-drag-ghost cs-finger-ghost'; ghost.textContent = n.firstChild ? n.firstChild.textContent : n.textContent; document.body.appendChild(ghost);
      place(); aim(); if(navigator.vibrate) try { navigator.vibrate(15); } catch(e){}
    };
    const stop = () => { const key = cur ? cur.dataset.key : null; on = false; vy = 0; if(cur) srvDropClear(cur); cur = null; if(ghost) ghost.remove(); ghost = null; n.classList.remove('dragging'); srvDragWho = null; srvDragRow = null; return key; };
    const redraw = () => { if(srvRenderAfterDrag){ const rb = srvRenderAfterDrag; srvRenderAfterDrag = null; if(rb.isConnected) srvRenderCoordSchedule(rb); } };
    n.addEventListener('touchstart', e => { if(e.touches.length !== 1) return; sx = x = e.touches[0].clientX; sy = y = e.touches[0].clientY; clearTimeout(timer); timer = setTimeout(begin, 220); }, { passive:true });
    n.addEventListener('touchmove', e => {
      const t = e.touches[0]; x = t.clientX; y = t.clientY;
      if(!on){ if(Math.hypot(x - sx, y - sy) > 10){ clearTimeout(timer); timer = null; } return; }
      e.preventDefault(); place(); aim();
      const edge = 90, h = innerHeight; vy = y < edge ? -Math.ceil((edge - y) / 6) : y > h - edge ? Math.ceil((y - (h - edge)) / 6) : 0;
      if(vy && !raf) raf = requestAnimationFrame(tick);
    }, { passive:false });
    n.addEventListener('touchend', async e => {
      clearTimeout(timer); timer = null; if(!on) return;
      if(e.cancelable) e.preventDefault(); csTouchDropAt = Date.now();
      const key = stop(); if(key) await srvMoveToSlot(mk, key, rowId, body); redraw();
    });
    n.addEventListener('touchcancel', () => { clearTimeout(timer); timer = null; if(on){ stop(); redraw(); } });
    n.addEventListener('contextmenu', e => { if(touchy) e.preventDefault(); });
  });
}
function srvDragScrollWire(){
  if(srvDragScrollOn) return; srvDragScrollOn = true;
  const box = () => document.scrollingElement || document.documentElement;
  let vy = 0, timer = null;
  const tick = () => { if(!srvDragWho || !vy){ timer = null; return; } box().scrollTop += vy; timer = requestAnimationFrame(tick); };
  document.addEventListener('dragover', e => {
    if(!srvDragWho) return;
    const edge = 90, y = e.clientY, h = window.innerHeight;
    vy = y < edge ? -Math.ceil((edge - y) / 6) : y > h - edge ? Math.ceil((y - (h - edge)) / 6) : 0;
    if(vy && !timer) timer = requestAnimationFrame(tick);
  });
  document.addEventListener('wheel', e => { if(srvDragWho){ box().scrollTop += e.deltaY; } }, { passive:true });
  document.addEventListener('dragend', () => { vy = 0; });
  document.addEventListener('drop', () => { vy = 0; });
}

// ---------------------------------------------------------------- the panel at the side of the schedule: the instructors, and (after a tap on a name) her requests for the month that is shown
function srvPersonRequestsHtml(p, mk){
  const st = portalLoad(), m = portalMonth(mk), pr = (m.prefs[p.id] || { slots:{}, absent:[], hours:{}, fixed:[], pick:[], consent:{ extend:null, pull:null } });
  const shiftWord = id => ({ m:'בוקר', e:'צהריים', n:'לילה', l:'סופ"ש ארוך' })[id] || id;
  // what she wrote, by kind ("כן" first, then "יכול", then "לא": Guy) and in each kind one line for every date, with that day's shifts
  const by = { yes:{}, avoid:{}, no:{} }, opened = { M:0, A:0, N:0, W:0, L:0 }, longs = [];
  Object.keys(pr.slots || {}).sort().forEach(k => { const [d, id] = k.split('|'), lv = pr.slots[k]; if(!by[lv] || !daysOfMonth(mk).includes(d)) return;
    if(id === 'l'){ longs.push([d, lv]); } else (by[lv][d] = by[lv][d] || []).push(shiftWord(id));          // (the long weekend on a line of its own: Guy 2026-10-26)
    if(lv === 'yes' || lv === 'avoid'){ const c = ({ m:'M', e:'A', n:'N', l:'L' })[id]; if(c) opened[c]++; if(id !== 'l' && [5, 6].includes(dowOf(d))) opened.W++; } });          // (what she opened: "כן" and "יכול" together)
  const openedAll = opened.M + opened.A + opened.N + opened.L;
  const mine = st.rows.filter(r => r.staff === p.id && monthKeyOf(r.day) === mk);
  const counts = { yes:0, avoid:0, no:0, none:0 }, got = srvShiftCounts(mk)[p.id] || { all:0, M:0, A:0, N:0, W:0, L:0 };
  mine.forEach(r => { const id = SRV_SHIFT_UI[r.shift === 'S' ? 'M' : r.shift]; if(!id) return; const lv = (r.flags || []).includes('ok') ? 'yes' : (pr.slots || {})[`${r.day}|${id}`]; counts[lv === 'avoid' ? 'avoid' : lv === 'no' ? 'no' : lv === 'yes' ? 'yes' : 'none']++; });          // (one she confirmed by hand counts as "yes")
  const line = (cls, title, days) => { const ds = Object.keys(days).sort(), n = ds.reduce((s, d) => s + days[d].length, 0);
    return `<div class="cs-req ${cls}"><b>${title}${n ? ` (${n})` : ''}</b>${ds.length ? `<div class="cs-req-days">${ds.map(d => `<div class="cs-req-day"><span class="cs-req-date">${pEsc(dayLabel(d))}</span><span>${days[d].map(pEsc).join(' · ')}</span></div>`).join('')}</div>` : '<span>אין</span>'}</div>`; };
  const wa = waNumber(p.id);
  const note = m.notes && m.notes[p.id], goal = (m.goals || {})[p.id], cons = pr.consent || {};
  const GOAL = { min:'רק את המינימום', max:'כמה שיותר', weekly45:'4-5 משמרות בשבוע' };
  const fixed = (pr.fixed || []).filter(f => daysOfMonth(mk).includes(f.day));
  return `<div class="cs-person">
    <div class="cs-person-head"><img src="${p.photo}" alt=""><div><b>${pEsc(instrName(p, st.instructors))}</b><small>${m.submitted[p.id] ? 'הגיש/ה ✓' : 'עוד לא הגיש/ה'} · ${monthLabel(mk)}</small></div>${wa ? `<a class="wa-btn cs-person-wa" href="${pEsc(waUrl(wa))}"${waTarget()} title="שיחה בוואטסאפ" aria-label="שיחה בוואטסאפ">${WA_SVG}</a>` : ''}</div>
    ${mine.length ? `<div class="cs-req"><b>שובצו ${mine.length} משמרות</b><span><span class="mcal-name wish-yes">כן ${counts.yes}</span> <span class="mcal-name wish-can">יכול ${counts.avoid}</span> <span class="mcal-name wish-no">לא ${counts.no}</span> <span class="mcal-name wish-none">לא סומן ${counts.none}</span></span></div>` : ''}
    <div class="cs-req"><b>קיבל/ה ${got.all} משמרות</b><span>בוקר ${got.M} · צהריים ${got.A} · לילה ${got.N} · סופ"ש ${got.W}${got.L ? ` · סופ"ש ארוך ${got.L}` : ''}</span></div>
    <details class="cs-req cs-opened"><summary><b>פתח/ה ${openedAll} משמרות</b> <small>(כן ויכול)</small></summary><span>בוקר ${opened.M} · צהריים ${opened.A} · לילה ${opened.N} · סופ"ש ${opened.W} · סופ"ש ארוך ${opened.L}</span></details>
    ${line('yes', 'כן', by.yes)}${line('can', 'יכול', by.avoid)}${line('no', 'לא', by.no)}
    ${fixed.length ? `<div class="cs-req"><b>היעדרות</b><span>${[...new Set(fixed.map(f => FIXED_REASON[f.reason] || 'היעדרות'))].join(', ') + ': ' + dayRanges(fixed.map(f => f.day))}</span></div>` : ''}
    ${Object.keys(pr.hours || {}).length ? `<div class="cs-req"><b>שעות אחרות</b><span>${Object.keys(pr.hours).sort().map(d => `${shortDate(d)} ${pr.hours[d].map(([a, b]) => hoursRangeTxt(a, b)).join(', ')}`).join(' · ')}</span></div>` : ''}
    ${longs.length ? `<div class="cs-req cs-long"><b>סופ"ש ארוך</b><div class="cs-req-days">${longs.map(([d, lv]) => `<div class="cs-req-day"><span class="cs-req-date">${pEsc(dayLabel(d))}</span><span class="mcal-name wish-${lv === 'avoid' ? 'can' : lv}">${lv === 'yes' ? 'כן' : lv === 'avoid' ? 'יכול' : 'לא'}</span></div>`).join('')}</div></div>` : ''}
    ${(pr.pick || []).length ? `<div class="cs-req cs-long"><b>רק אחד מסופי השבוע</b><span>${pr.pick.slice().sort().map(f => pEsc(dayLabel(f))).join(' · ')}</span></div>` : ''}
    <div class="cs-req"><b>הארכה עד 16:00</b><span>${cons.extend === true ? 'מסכים/ה' : cons.extend === 'ask' ? '<b class="cs-ask">תבדקו איתי</b>' : cons.extend === 'na' ? 'לא רלוונטי' : cons.extend === false ? 'לא' : 'לא ענה/תה'}</span></div>
    <div class="cs-req"><b>משיכה משבת לילה עד 11:00</b><span>${cons.pull === true ? 'מסכים/ה' : cons.pull === 'ask' ? '<b class="cs-ask">תבדקו איתי</b>' : cons.pull === 'na' ? 'לא רלוונטי' : cons.pull === false ? 'לא' : 'לא ענה/תה'}</span></div>
    ${goal ? `<div class="cs-req"><b>יעד</b><span>${GOAL[goal] || goal}</span></div>` : ''}
    ${note ? `<div class="cs-req"><b>הערה</b><span>${pEsc(note)}</span></div>` : ''}
  </div>`;
}
function srvSidePanelHtml(mk, issues){
  const st = portalLoad(), m = portalMonth(mk), people = st.instructors.filter(p => p.active && p.role === 'instructor'), sel = people.find(p => p.id === portalUi.csPerson);
  if(!portalUi.csOpen) return `<button type="button" class="cs-tab" id="cs-open" aria-expanded="false"><span class="cs-tab-text">בקשות המדריכים</span>${mcalKeyHtml('tab')}</button>`;          // (folded: a slim tab, with the colour key as plain coloured words under the text)          // (folded: a slim tab at the left of the schedule)
  const cnt = srvShiftCounts(mk), byCount = portalUi.csSort === 'count';          // (by name; one button shows by every name how many shifts so far and sorts by it, the fewest first — Guy 2026-10-24)
  const list = people.slice().sort((a, b) => (byCount ? ((cnt[a.id] || {}).all || 0) - ((cnt[b.id] || {}).all || 0) : 0) || String(instrName(a, st.instructors)).localeCompare(String(instrName(b, st.instructors)), 'he'));
  const others = st.instructors.filter(p => p.active && ['service', 'teacher'].includes(p.role)).sort((a, b) => (a.role === b.role ? 0 : a.role === 'teacher' ? -1 : 1) || String(instrName(a, st.instructors)).localeCompare(String(instrName(b, st.instructors)), 'he'));          // (dragged into the calendar: Guy 2026-10-25)
  return `<aside class="cs-side" aria-label="בקשות המדריכים">
    <div class="cs-side-top"><h3 class="cs-side-title">בקשות המדריכים</h3>${sel ? '' : mcalKeyHtml(true)}<button type="button" class="cs-close" id="cs-close" aria-label="קיפול">✕</button></div>
    <button type="button" class="btn ghost small cs-sort-btn${byCount ? ' on' : ''}" data-cs-sort="${byCount ? 'name' : 'count'}" aria-pressed="${byCount}">${byCount ? 'לפי שם' : 'לפי מספר משמרות'}</button>
    <div class="cs-names">${list.map(p => `<button type="button" class="cs-name${sel && sel.id === p.id ? ' on' : ''}${m.submitted[p.id] ? '' : ' missing'}" data-cs-person="${p.id}" title="${m.submitted[p.id] ? 'הגיש/ה' : 'עוד לא הגיש/ה'} · ${(cnt[p.id] || {}).all || 0} משמרות"><img src="${p.photo}" alt=""><span>${pEsc(instrName(p, st.instructors))}</span>${byCount ? `<b class="cs-name-count">${(cnt[p.id] || {}).all || 0}</b>` : ''}</button>`).join('')}</div>
    ${sel ? srvPersonRequestsHtml(sel, mk) : '<div class="pnote">לחיצה על שם מציגה את הבקשות שלו/ה לחודש שמוצג, ומסמנת את השמות שלו/ה בסידור.</div>'}
    ${others.length ? `<details class="pfold cs-others-fold" id="cs-others-fold"${portalUi.csOthersOpen ? ' open' : ''}><summary><span>בנות שירות ומורות</span></summary><div class="pfold-body">
      <button type="button" class="btn ghost small cs-others-rm${portalUi.csOthersRm ? ' on' : ''}" id="cs-others-rm" aria-pressed="${!!portalUi.csOthersRm}">${portalUi.csOthersRm ? 'סיום ההורדה' : 'הורדה מהסידור'}</button>${portalUi.csOthersRm ? '<div class="pnote">לוחצים על ה-× ליד השם בלוח.</div>' : ''}
      <div class="cs-names">${others.map(p => `<button type="button" class="cs-name cs-other-name" data-cs-other="${p.id}" title="גרירה אל משמרת בלוח"><img src="${p.photo}" alt=""><span>${pEsc(instrName(p, st.instructors))}</span><small>${p.role === 'teacher' ? calRoleWord(p.id, 'teacher') : 'בת שירות'}</small></button>`).join('')}</div></div></details>` : ''}
    ${csIssuesPanelHtml(mk, (issues || []).filter(x => !x.day || x.day >= (mk === monthKeyOf(srvToday()) ? srvToday() : firstOf(mk))))}
  </aside>`;
}


// while a name is dragged, the shift under it is coloured by what that instructor wrote for it: yes = green, can = yellow, no (or away) = red, not marked = blue
let srvDragWho = null, srvDragRow = null, srvRenderAfterDrag = null;          // (srvDragRow: a name dragged from the calendar itself, the row that moves)
// the middle shift 12:00–20:00 (Guy 2026-10-28): an instructor who chose it that day ("שעות אחרות" 12–20) is a "yes" for that day's morning
// and afternoon, and wherever she is dropped there she is placed 12–20: one row of the afternoon, shown in the morning too (overlapExtras)
// her own hours that day ("שעות אחרות", all of them: Guy 2026-10-28), for a morning or an afternoon: where she would be placed and the tag with
// her hours, or null. 12–20 is the middle shift (one afternoon row 12–20); other hours: her hours inside the shift (two hours at least)
function srvHoursPlace(staffId, key){
  const { date, shiftId } = splitKey(key); if(!['m', 'e', 'n'].includes(shiftId)) return null;
  const pr = (portalMonth(monthKeyOf(date)).prefs || {})[staffId], ws = pr && (pr.hours || {})[date]; if(!ws || !ws.length) return null;
  const tag = ws.map(([a, b]) => hoursRangeTxt(a, b)).join(', '), hh = h => String(h % 24).padStart(2, '0') + ':00';
  if(shiftId === 'n'){          // a part of a night (Guy 21.11): only hours that pass midnight; covered whole = the night as it is
    const nw = ws.filter(([a, b]) => b > 24); if(!nw.length || nw.some(([a, b]) => a <= 22 && b >= 32)) return null;
    const w = nw.map(([a, b]) => [Math.max(a, 22), Math.min(b, 32)]).filter(([a, b]) => b - a >= 3).sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))[0];
    return w ? { from:hh(w[0]), to:hh(w[1]), code:'N', mid:false, tag } : null;
  }
  if(ws.some(([a, b]) => a === 12 && b === 20)) return { from:'12:00', to:'20:00', code:'A', mid:true, tag };
  const [s, e] = shiftId === 'm' ? [7, 15] : [14, 22], w = ws.map(([a, b]) => [Math.max(a, s), Math.min(b, e)]).filter(([a, b]) => b - a >= 2).sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))[0];
  return w ? { from:hh(w[0]), to:hh(w[1]), code:shiftId === 'm' ? 'M' : 'A', mid:false, tag } : null;
}
const srvMidKey = (staffId, key) => { const h = srvHoursPlace(staffId, key); return !!(h && h.mid); };
const srvHoursTag = (staffId, key) => { const h = srvHoursPlace(staffId, key); return h ? `<small class="mid-tag"><bdi dir="ltr">${h.tag}</bdi></small>` : ''; };
// what this instructor wrote for this shift (key = 'date|m/e/n'): yes / can / no (also when she is away that day) / none
function srvWishFor(staffId, key){
  const date = splitKey(key).date, pr = (portalMonth(monthKeyOf(date)).prefs || {})[staffId] || { slots:{}, absent:[], fixed:[] };
  if((pr.absent || []).includes(date) || (pr.fixed || []).some(f => f.day === date)) return 'no';
  const lv = (pr.slots || {})[key];
  if(!lv && srvHoursPlace(staffId, key)) return 'yes';          // (hours of her own that reach this shift: a "yes", unless she marked the shift itself — as the engine)
  if(!lv && /\|n$/.test(key) && ((portalLoad().priv || {})[staffId] || {}).no_nights) return 'no';          // (somebody who does not do nights: a night she did not mark counts as "no")
  if(!lv && ((portalLoad().fixedNo || {})[staffId] || []).includes(key.split('|')[1])) return 'no';          // (her fixed preferences: "does not do mornings / afternoons / nights")
  return lv === 'yes' ? 'yes' : lv === 'avoid' ? 'can' : lv === 'no' ? 'no' : 'none';
}
const srvDropLevel = cell => srvDragWho && !String(srvDragWho).startsWith('other:') ? srvWishFor(srvDragWho, cell.dataset.key) : 'yes';          // (a service girl or a teacher: no wishes to colour by)
function srvDropShow(cell){
  const c = 'drop-' + srvDropLevel(cell), hp = srvDragWho && !String(srvDragWho).startsWith('other:') ? srvHoursPlace(srvDragWho, cell.dataset.key) : null, tag = hp ? hp.tag : '';
  if(!cell.classList.contains(c) || (cell.dataset.hrs || '') !== tag){ srvDropClear(cell); cell.classList.add('drop-ok', c); if(hp){ cell.classList.add('drop-hrs'); cell.dataset.hrs = tag; } }          // (her own hours as a tag on the shift)
}
function srvDropClear(cell){ cell.classList.remove('drop-ok', 'drop-yes', 'drop-can', 'drop-no', 'drop-none', 'drop-hrs'); delete cell.dataset.hrs; }

// put an instructor on a shift (a name dragged from the panel and dropped on the shift): the warnings are shown first, and the coordinator may go ahead anyway
async function srvAddToSlot(mk, key, staffId, body){
  const st = portalLoad(), { date, shiftId } = splitKey(key), hp = srvHoursPlace(staffId, key), mid = !!(hp && hp.mid), code = hp ? hp.code : SRV_SHIFT_DB[shiftId], sh0 = st.shiftTypes.find(x => x.id === shiftId), person = st.instructors.find(p => p.id === staffId);
  if(!person || person.role !== 'instructor' || !sh0) return;
  const sh = hp ? Object.assign({}, sh0, { start:hp.from, end:hp.to }) : sh0;          // (hours of her own that day: placed in them — 12–20 whole, others inside the shift; Guy 2026-10-28)
  const nm = instrName(person, st.instructors);
  if(st.rows.some(r => r.staff === staffId && r.day === date && (r.shift === code || (code === 'M' && r.shift === 'S') || (mid && ['M', 'S'].includes(r.shift))))){ toast(`${nm} כבר במשמרת הזו`); return; }
  const w = srvWarnings(staffId, date, code, sh.start, sh.end);
  // no question for "yes" or "can"; for "no" and for a shift she did not mark: ask her first on WhatsApp, or place anyway
  if(!(await srvAskBeforePlacing(staffId, key))) return;
  if(w.length && !(await confirmSheet({ title:'לשבץ למרות האזהרות?', text:w.join('. ') + '.', okLabel:'כן, לשבץ', cancelLabel:'חזרה', danger:true }))) return;          // (a window, not only a note afterwards: Guy 2026-10-25)
  const ins = await asgWrite(monthKeyOf(date), 'insert', null, { month:firstOf(monthKeyOf(date)), staff_id:staffId, day:date, shift:code, from_time:sh.start, to_time:sh.end, flags:mid ? ['manual', 'mid'] : hp ? ['manual', 'partial'] : ['manual'] });
  if(ins.error){ toast('השיבוץ נכשל'); return; }
  srvForgetRemoved(staffId, date, code);
  srvAddRow(st, ins.data); srvRenderCoordSchedule(body);              // (it shows at once; the full reload follows in the background)
  toast(`${nm} שובץ/ה.` + csTold(monthKeyOf(date)));
  srvReloadSafe().then(() => srvLoadCoord()).then(() => { if(body.isConnected && portalServerOn) srvRenderCoordSchedule(body); }).catch(() => {});
}

// a service girl or a teacher dragged into a shift (Guy, 2026-10-25): a service girl on a Sunday (morning or noon) 11:00–19:00, on the other days
// the shift's usual hours; a teacher her own fixed hours of that day (staff_constraints "fixed_hours"), never the shift's
function srvOtherHours(role, date, shiftId, sh, fixed){
  const dow = dowOf(date);
  if(role === 'teacher'){ const span = fixed && fixed[String(dow)]; return span ? { code:'M', from:span[0], to:span[1] } : null; }
  if(dow === 0 && shiftId !== 'n') return { code:'A', from:'11:00', to:'19:00' };
  return { code:SRV_SHIFT_DB[shiftId], from:sh.start, to:sh.end };
}
async function srvAddOtherToSlot(mk, key, staffId, body){
  const st = portalLoad(), { date, shiftId } = splitKey(key), sh = st.shiftTypes.find(x => x.id === shiftId), person = st.instructors.find(p => p.id === staffId);
  if(!person || !['service', 'teacher'].includes(person.role) || !sh) return;
  const nm = instrName(person, st.instructors);
  let fixed = null;
  if(person.role === 'teacher'){ const r = await sbPersonal.from('staff_constraints').select('params').eq('staff_id', staffId).eq('kind', 'fixed_hours').limit(1); fixed = !r.error && r.data && r.data[0] ? r.data[0].params : null; }
  const h = srvOtherHours(person.role, date, shiftId, sh, fixed);
  if(!h){ toast(`ל${nm} אין שעות קבועות ביום הזה`); return; }
  const { code, from, to } = h;
  if(st.rows.some(r => r.staff === staffId && r.day === date && r.shift === code)){ toast(`${nm} כבר בסידור במשמרת הזו`); return; }
  const ins = await asgWrite(monthKeyOf(date), 'insert', null, { month:firstOf(monthKeyOf(date)), staff_id:staffId, day:date, shift:code, from_time:from, to_time:to, flags:['manual'] });
  if(ins.error){ toast('השיבוץ נכשל'); return; }
  srvAddRow(st, ins.data); srvRenderCoordSchedule(body);
  toast(`${nm} נוספה לסידור, ${String(from).slice(0, 5)}–${String(to).slice(0, 5)}.` + csTold(monthKeyOf(date)));
  srvReloadSafe().then(() => srvLoadCoord()).then(() => { if(body.isConnected && portalServerOn) srvRenderCoordSchedule(body); }).catch(() => {});
}

// ---------------------------------------------------------------- WhatsApp: asking an instructor before placing her in a shift she marked "no" or did not mark
const WA_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3a.5.5 0 0 0 0-.5l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.1 5.1 0 0 0 1.1 2.7 11.6 11.6 0 0 0 4.4 3.9c1.6.7 2.3.8 3.1.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.6-.3z"/></svg>';
// the person's phone as WhatsApp wants it: 054-1234567 -> 972541234567
function waNumber(staffId){ return waNorm(((portalLoad().priv || {})[staffId] || {}).phone); }
// a phone as WhatsApp wants it: 054-1234567 -> 972541234567
function waNorm(phone){
  const raw = String(phone || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
  if(!raw) return null;
  return raw.startsWith('972') ? raw : raw.startsWith('0') ? '972' + raw.slice(1) : raw.length >= 9 ? '972' + raw : null;
}
// the ready messages: one for "no" and one for "not marked", each for a man and for a woman; the coordinator edits them in the settings (sched_settings "wa_messages")
const WA_DEFAULT = {
  no:   { f:'היי, ראיתי שסימנת "לא" ל{משמרת} ב{יום} ({שעות}). יש לנו חוסר, יש מצב שבכל זאת תוכלי להגיע?',
          m:'היי, ראיתי שסימנת "לא" ל{משמרת} ב{יום} ({שעות}). יש לנו חוסר, יש מצב שבכל זאת תוכל להגיע?' },
  none: { f:'היי, יש לנו חוסר ב{משמרת} ב{יום} ({שעות}), ולא סימנת את המשמרת הזו. יש מצב שתוכלי להגיע?',
          m:'היי, יש לנו חוסר ב{משמרת} ב{יום} ({שעות}), ולא סימנת את המשמרת הזו. יש מצב שתוכל להגיע?' },
  // (somebody who can work another shift that same day, asked about this one: Guy 2026-10-26)
  other:{ f:'היי, ראיתי שב{יום} נוח לך {משמרת אחרת}. יש לנו חוסר ב{משמרת} ({שעות}) באותו יום. יש מצב שתוכלי להגיע אליה במקום?',
          m:'היי, ראיתי שב{יום} נוח לך {משמרת אחרת}. יש לנו חוסר ב{משמרת} ({שעות}) באותו יום. יש מצב שתוכל להגיע אליה במקום?' }
};
const waTemplate = (kind, female) => { const own = ((portalLoad().waMsg || {})[kind] || {})[female ? 'f' : 'm']; return (own && String(own).trim()) || WA_DEFAULT[kind][female ? 'f' : 'm']; };
// a ready message about this very shift (she can still change it in WhatsApp before sending)
function waText(staffId, key){
  const st = portalLoad(), { date, shiftId } = splitKey(key), sh = st.shiftTypes.find(x => x.id === shiftId) || {}, p = st.instructors.find(x => x.id === staffId) || {};
  const female = ((st.priv || {})[staffId] || {}).female !== false, lv = srvWishFor(staffId, key);
  const other = lv === 'no' && (((portalMonth(monthKeyOf(date)).prefs || {})[staffId] || {}).absent || []).includes(date) ? null          // (a day away: never "another shift")
    : st.shiftTypes.find(s => s.id !== shiftId && ['yes', 'can'].includes(srvWishFor(staffId, `${date}|${s.id}`)));
  const kind = other ? 'other' : lv === 'no' ? 'no' : 'none';
  return waTemplate(kind, female).replace(/\{שם\}/g, String(p.first || '').replace(/ \S'?$/, '')).replace(/\{משמרת אחרת\}/g, other ? `משמרת ה${other.label}` : '').replace(/\{משמרת\}/g, `משמרת ה${sh.label || ''}`)
    .replace(/\{יום\}/g, `יום ${dayLabel(date)}`).replace(/\{שעות\}/g, `${sh.start || ''}–${sh.end || ''}`);
}
// WhatsApp opens in the computer's app (whatsapp://, no browser tab: Guy 2026-10-26) or in the browser, by the choice in the gear ("מתקדם")
const waMode = () => { try { return localStorage.getItem('ramzor-wa-mode') === 'web' ? 'web' : 'app'; } catch(e){ return 'app'; } };
function waUrl(num, text){ return waMode() === 'app' ? `whatsapp://send?phone=${num}${text ? '&text=' + encodeURIComponent(text) : ''}` : `https://wa.me/${num}${text ? '?text=' + encodeURIComponent(text) : ''}`; }
function waGroupUrl(link){ const code = (String(link).match(/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]+)/) || [])[1]; return waMode() === 'app' && code ? `whatsapp://chat?code=${code}` : link; }
const waTarget = () => waMode() === 'app' ? '' : ' target="ramzor-wa" rel="noopener"';
function waLink(staffId, key){ const num = waNumber(staffId); return num ? waUrl(num, waText(staffId, key)) : null; }
const waButtonHtml = (staffId, key) => { const url = waLink(staffId, key); return url ? `<a class="wa-btn" href="${pEsc(url)}"${waTarget()} title="שאלה בוואטסאפ" aria-label="שאלה בוואטסאפ">${WA_SVG}</a>` : ''; };
// before placing somebody who marked "no" or did not mark this shift: WhatsApp first, place anyway, or back. -> true = place
function srvAskBeforePlacing(staffId, key){
  const lv = srvWishFor(staffId, key);
  if(lv === 'yes' || lv === 'can') return Promise.resolve(true);
  const st = portalLoad(), { date, shiftId } = splitKey(key), sh = st.shiftTypes.find(x => x.id === shiftId) || {}, p = st.instructors.find(x => x.id === staffId), nm = p ? instrName(p, st.instructors) : '';
  const url = waLink(staffId, key);
  return new Promise(resolve => {
    let done = false; const finish = v => { if(done) return; done = true; sh2.close(); resolve(v); };
    const sh2 = portalSheet(`<h2>${pEsc(nm)} ${lv === 'no' ? 'סימן/ה "לא" למשמרת הזו' : 'לא סימן/ה את המשמרת הזו'}</h2>
      <div class="pnote">${dayLabel(date)} · ${pEsc(sh.label || '')} ${sh.start || ''}–${sh.end || ''}. כדאי לשאול לפני שמשבצים.</div>
      <div class="wa-ask">${url ? `<a class="btn wa-go" id="wa-go" href="${pEsc(url)}"${waTarget()}>${WA_SVG}<span>לשאול בוואטסאפ</span></a>` : '<div class="pnote">אין מספר טלפון. אפשר להוסיף אותו בהגדרות, ליד המייל.</div>'}
        <button type="button" class="btn ghost" id="wa-place">לשבץ בכל זאת</button>
        <button type="button" class="btn ghost" id="wa-back">חזרה</button></div>`);
    const go = sh2.querySelector('#wa-go'); if(go) go.addEventListener('click', () => { toast('נפתחה שיחה בוואטסאפ. אחרי התשובה אפשר לשבץ.'); finish(false); });
    sh2.querySelector('#wa-place').addEventListener('click', () => finish(true));
    sh2.querySelector('#wa-back').addEventListener('click', () => finish(false));
    sh2.addEventListener('click', e => { if(e.target === sh2) finish(false); });
  });
}
