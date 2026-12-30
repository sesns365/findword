'use strict';
// 教師後台與課程設定共用學習單產生器；教師可從任務清單直接下載。
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const readStore=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const writeStore=(key,val)=>{try{localStorage.setItem(key,JSON.stringify(val))}catch{toast('瀏覽器無法儲存，請匯出教師設定備份。')}};
const state={pub:'南一',grade:1,semester:1,lesson:null,selected:new Set(),game:null,mixedMode:false,mixedSelection:new Set(),overrides:readStore('fw115-teacher-v1',{}),records:readStore('fw115-records-v1',[])};
const gradeNames=['','一','二','三','四','五','六'];
function resolveLesson(config){return config?.mixedLesson||config?.customLesson||APP_DATA.lessons.find(l=>l.id===(config?.lessonId||config))}
function mixedLessonLabel(l){return `多課混合複習・${(l.sourceLessons||[]).map(s=>`第${lessonNumber(s.number)}課`).join('、')||'已選課次'}`}
function lessonLabel(l){return l?.mixed?mixedLessonLabel(l):l?.custom?l.title:`${l.publisher}${gradeNames[l.grade]}${l.semester===2?'下':'上'}・第${lessonNumber(l.number)}課・${l.title}`}
function lessonCourseLabel(l){return l?.mixed?mixedLessonLabel(l):l?.custom?l.title:l?`第${lessonNumber(l.number)}課・${l.title}`:''}
function accuracy(first,total){return `${total?Math.round(Number(first||0)/total*100):0}％`}
function gameAccuracy(){const g=state.game;return accuracy(g.flags.filter((done,i)=>done&&g.attempts[i]===0).length,g.questions.length)}
function lessonNumber(n){const d=['','一','二','三','四','五','六','七','八','九'];return n<10?d[n]:`${n>=20?d[Math.floor(n/10)]:''}十${d[n%10]}`}

let voices=[],timerId,toastId,audioCtx;
let displayFont='iansui',displaySize=64;
let preferredVoice=readStore('fw115-preferences-v1',{}).voiceURI||'';
const fontFamilies={iansui:'"Findword Iansui","Findword Noto","Findword Parts",serif',kai:'"標楷體","DFKai-SB","BiauKai","Findword Iansui","Findword Noto","Findword Parts",serif',noto:'"Findword Noto","Findword Iansui","Findword Parts",sans-serif',huninn:'"Findword Huninn","Findword Noto","Findword Parts",sans-serif',serif:'"Findword Serif","Findword Noto","Findword Parts",serif'};
function setDisplay(font,size,persist=true){
 displayFont=Object.hasOwn(fontFamilies,font)?font:'iansui';displaySize=Math.min(120,Math.max(36,Math.round((Number(size)||64)/4)*4));
 document.documentElement.style.setProperty('--character',fontFamilies[displayFont]);document.documentElement.style.setProperty('--char-size',displaySize+'px');
 $$('[data-font-select]').forEach(e=>e.value=displayFont);$$('[data-size-input]').forEach(e=>e.value=displaySize);$$('[data-size-value]').forEach(e=>e.value=displaySize);
 updateChoiceColumns();if(persist)saveSettings();
}
function updateChoiceColumns(){
 const grid=$('#choices'),g=state.game;if(!grid||!g||!$('#game-dialog').open||g.finished)return;
 const rect=grid.getBoundingClientRect(),count=g.choices.length;if(!count||!rect.width||!rect.height)return;
 const reading=g.direction==='bopomofo',maxSyllables=reading?Math.max(...g.choices.map(c=>(c.readings||[]).length)):1;
 const base=Number(grid.dataset.baseColumns)||3;let best={columns:1,size:0};
 for(let columns=1;columns<=Math.min(count,4);columns++){
  const rows=Math.ceil(count/columns),width=(rect.width-(columns-1)*8)/columns-20,height=(rect.height-(rows-1)*8)/rows-14;
  const size=Math.min(displaySize,width/(reading?.8*maxSyllables:1.1),height/(reading?2:1.25));
  if(size>best.size+.5||(Math.abs(size-best.size)<=.5&&Math.abs(columns-base)<Math.abs(best.columns-base)))best={columns,size};
 }
 grid.style.gridTemplateColumns=`repeat(${best.columns},minmax(0,1fr))`;grid.style.gridTemplateRows=`repeat(${Math.ceil(count/best.columns)},minmax(0,1fr))`;
 grid.style.setProperty('--game-char',Math.max(12,Math.floor(best.size))+'px');
}

function toast(t){$('#toast').textContent=t;$('#toast').hidden=false;clearTimeout(toastId);toastId=setTimeout(()=>$('#toast').hidden=true,4000)}
function saveSettings(){writeStore('fw115-preferences-v1',{pub:state.pub,grade:state.grade,semester:state.semester,hints:$$('[name=hint]:checked').map(e=>e.value),mode:$('[name=mode]:checked').value,direction:typeof assignmentPreferenceDirection==='function'?assignmentPreferenceDirection():getDirection(),celebrate:$('#celebrate-toggle').checked,celebrateVoice:$('#celebrate-voice-toggle').checked,size:$('#grid-size').value,voice:$('#voice-toggle').checked,readout:$('#readout-mode').value,rate:$('#voice-rate').value,voiceURI:preferredVoice,sound:$('#sound-toggle').checked,font:displayFont,charSize:displaySize,displayVersion:11,choiceDefaultsVersion:18,shuffle:$('#shuffle-toggle').checked,lives:$('#lives-toggle').checked})}
function clearMixedSelection(){state.mixedSelection.clear();if(state.mixedMode)renderLessons()}
function updateMixedControls(){
 const toggle=$('#mixed-toggle'),toolbar=$('#mixed-toolbar'),status=$('#mixed-status'),start=$('#mixed-start');if(!toggle||!toolbar||!status||!start)return;
 toggle.textContent=state.mixedMode?'退出混合複習':'多課混合複習';toggle.setAttribute('aria-pressed',String(state.mixedMode));toolbar.hidden=!state.mixedMode;
 const count=state.mixedSelection.size;status.textContent=state.mixedMode?`已選 ${count} 課；請至少選擇 2 課`:' ';start.disabled=count<2;start.textContent=count>=2?`開始混合複習（${count} 課）`:'開始混合複習';
}
function init(){
 const p=readStore('fw115-preferences-v1',{});if(['南一','康軒','翰林'].includes(p.pub))state.pub=p.pub;if(Number.isInteger(p.grade)&&p.grade>=1&&p.grade<=6)state.grade=p.grade;
 state.semester=[2,3].includes(Number(p.semester))?2:1;
 if(Array.isArray(p.hints))$$('[name=hint]').forEach(e=>e.checked=p.hints.includes(e.value));
 if(['practice','challenge'].includes(p.mode))$(`[name=mode][value=${p.mode}]`).checked=true;
 if(['character','bopomofo'].includes(p.direction))$(`[name=direction][value=${p.direction}]`).checked=true;
 $('#readout-mode').value=p.readout==='context'?'context':'single';
 $$('[data-open-settings]').forEach(b=>b.addEventListener('click',()=>$('#display-dialog').showModal()));
 updateDirectionUI();$$('[name=direction]').forEach(e=>e.addEventListener('change',updateDirectionUI));
 $('#grid-size').value=p.choiceDefaultsVersion===18&&['2','3','4','6','9','12'].includes(p.size)?p.size:'4';
 for(const [key,id]of [['voice','voice-toggle'],['sound','sound-toggle'],['shuffle','shuffle-toggle'],['lives','lives-toggle'],['celebrate','celebrate-toggle'],['celebrateVoice','celebrate-voice-toggle']])if(typeof p[key]==='boolean')$('#'+id).checked=p[key];
 setDisplay(p.font||'iansui',p.displayVersion===11?(Number(p.charSize)||64):Math.max(64,Number(p.charSize)||(p.large?88:64)),false);
 $$('[data-font-select]').forEach(e=>e.addEventListener('change',()=>setDisplay(e.value,displaySize)));
 $$('[data-size-input]').forEach(e=>e.addEventListener('input',()=>setDisplay(displayFont,Number(e.value))));
 window.addEventListener('resize',updateChoiceColumns);new ResizeObserver(updateChoiceColumns).observe($('#choices'));
 if(Number(p.rate)>=.5&&Number(p.rate)<=1.4)$('#voice-rate').value=p.rate;$('#rate-val').value=$('#voice-rate').value;
 $('.grades').innerHTML=gradeNames.slice(1).map((n,i)=>`<button data-grade="${i+1}" aria-pressed="false" aria-label="${n}年級">${n}</button>`).join('');
  $$('[data-pub]').forEach(b=>b.addEventListener('click',()=>{state.pub=b.dataset.pub;$('#search').value='';clearMixedSelection();renderCatalog();saveSettings()}));
  $$('[data-grade]').forEach(b=>b.addEventListener('click',()=>{state.grade=Number(b.dataset.grade);$('#search').value='';clearMixedSelection();renderCatalog();saveSettings()}));
  $$('[data-semester]').forEach(b=>b.addEventListener('click',()=>{state.semester=Number(b.dataset.semester);$('#search').value='';clearMixedSelection();renderCatalog();saveSettings()}));
 $('#search').addEventListener('input',renderLessons);$('#home').addEventListener('click',e=>{e.preventDefault();window.scrollTo({top:0,behavior:'smooth'})});
  $('#mixed-toggle')?.addEventListener('click',()=>{state.mixedMode=!state.mixedMode;if(!state.mixedMode)state.mixedSelection.clear();renderLessons()});
  $('#mixed-start')?.addEventListener('click',startMixedReview);
 $$('[data-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
 $$('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()}}));
 $('#lesson-dialog').addEventListener('change',()=>{saveSettings();$('#setup-error').textContent=''});
 $('#voice-rate').addEventListener('input',()=>{$('#rate-val').value=$('#voice-rate').value;saveSettings()});
 $('#display-dialog').addEventListener('change',saveSettings);
 $('#voice-select').addEventListener('change',()=>{preferredVoice=voices[Number($('#voice-select').value)]?.voiceURI||'';saveSettings()});
 $('#test-voice').addEventListener('click',()=>speakText('一起找字，慢慢練習。',true));
 $('#select-all').addEventListener('click',()=>{state.selected=state.selected.size===state.lesson.items.length?new Set():new Set(state.lesson.items.map(i=>i.char));renderCharOptions()});
 $('#start-game').addEventListener('click',()=>{if(validateSetup())startGame(selectedItems())});
 $$('[data-preset]').forEach(b=>b.addEventListener('click',()=>{
  const challenge=b.dataset.preset==='challenge';
  state.selected=new Set(state.lesson.chars);
  $('#grid-size').value=challenge?'6':'4';$(`[name=mode][value=${challenge?'challenge':'practice'}]`).checked=true;
  renderCharOptions();saveSettings();$('#setup-error').textContent='';
  $('#preset-status').textContent=`${b.textContent}：${state.selected.size} 字・${$('#grid-size').value} 個選項・${challenge?'計時':'不限時'}`;
 }));
 $('#quit-game').addEventListener('click',()=>{saveUnfinishedPractice();$('#game-dialog').close();$('#lesson-dialog').showModal()});
 $('#game-dialog').addEventListener('close',()=>{if($('#game-dialog').open)return;saveUnfinishedPractice();clearInterval(timerId);stopReading();state.game=null;if(checkpointOverrideRestore){state.overrides=checkpointOverrideRestore;checkpointOverrideRestore=null}});
 $('#prev-question').addEventListener('click',()=>{const g=state.game;if(g&&g.mode==='practice'&&g.index>0){g.index--;renderQuestion()}});
 $('#next-question').addEventListener('click',nextQuestion);$('#replay-voice').addEventListener('click',()=>speakItem(state.game.questions[state.game.index],true));
 $('#about-btn').addEventListener('click',showAbout);$('#history-btn').addEventListener('click',showHistory);
 $('#export-settings').addEventListener('click',()=>downloadBlob(JSON.stringify({format:'findword115-v1',overrides:state.overrides},null,2),'找字高手115教師設定.json','application/json'));
 $('#import-settings').addEventListener('change',importSettings);
 $('#download-choice').addEventListener('click',()=>exportWorksheet('choice'));$('#download-writing').addEventListener('click',()=>exportWorksheet('writing'));
 document.addEventListener('keydown',e=>{if(e.target.matches('input,select,textarea')||$('#display-dialog').open)return;const g=state.game;if(g&&$('#game-dialog').open&&!$('#playing').hidden){if(e.key==='Enter'&&!$('#next-question').disabled){e.preventDefault();nextQuestion()}else{const n=e.key==='0'?9:Number(e.key)-1;if(Number.isInteger(n)&&n>=0&&n<g.choices.length)$('#choices').children[n]?.click()}}else if(e.key==='/'&&!$$('dialog[open]').length){e.preventDefault();$('#search').focus()}});
 loadVoices();window.speechSynthesis?.addEventListener('voiceschanged',loadVoices);renderCatalog();
 window.addEventListener('pagehide',saveGameCheckpoint);document.addEventListener('visibilitychange',()=>{if(document.hidden)saveGameCheckpoint()});
 if(!['school','teacher'].includes(document.documentElement.dataset.version))restoreGameCheckpoint();
}
function renderCatalog(){
 if(!['南一','康軒','翰林'].includes(state.pub))state.pub='南一';
 $$('[data-pub]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pub===state.pub)));$$('[data-grade]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.grade)===state.grade)));$$('[data-semester]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.semester)===state.semester)));$('#range-eyebrow').textContent=`${state.pub}版・${gradeNames[state.grade]}年級${state.semester===3?'下':state.semester===2?'下':'上'}學期`;renderLessons();
}
function findLessons(query,publisher,grade,semester=state.semester){const q=String(query||'').trim();return APP_DATA.lessons.filter(l=>l.year!==114&&(l.semester||1)===Number(semester)&&(q?(l.title.includes(q)||l.chars.join('').includes(q)||String(l.number)===q):(l.publisher===publisher&&l.grade===Number(grade))))}
function renderLessons(){
 const q=$('#search').value.trim(),lessons=findLessons(q,state.pub,state.grade);$('#range-eyebrow').textContent=q?`三版本・全部年級・${state.semester===3?'下':state.semester===2?'下':'上'}學期`:`${state.pub}版・${gradeNames[state.grade]}年級${state.semester===3?'下':state.semester===2?'下':'上'}學期`;
 $('#lesson-count').textContent=`${lessons.length} 課`;
 if(state.mixedMode){
  $('#lessons').innerHTML=lessons.length?lessons.map(l=>`<label class="lesson-card mixed-lesson-card"><input class="mixed-lesson-check" type="checkbox" data-mixed-lesson="${esc(l.id)}" ${state.mixedSelection.has(l.id)?'checked':''}><span class="lesson-number">${q?esc(l.publisher+'・'+gradeNames[l.grade]+(l.semester===2?'下・':'上・')):''}第${lessonNumber(l.number)}課</span><h3>${esc(l.title)}</h3><span class="mixed-check-note">加入混合複習</span></label>`).join(''):'<p class="empty">找不到符合的課次，試試其他課名或生字。</p>';
  $$('.mixed-lesson-check').forEach(e=>e.addEventListener('change',()=>{if(e.checked)state.mixedSelection.add(e.dataset.mixedLesson);else state.mixedSelection.delete(e.dataset.mixedLesson);updateMixedControls()}));
 }else{
  $('#lessons').innerHTML=lessons.length?lessons.map(l=>`<button class="lesson-card" data-lesson="${esc(l.id)}" aria-label="${q?esc(l.publisher+gradeNames[l.grade]+(l.semester===2?'下 ':'上 ')):''}第${lessonNumber(l.number)}課 ${esc(l.title)}"><span class="lesson-number">${q?esc(l.publisher+'・'+gradeNames[l.grade]+(l.semester===2?'下・':'上・')):''}第${lessonNumber(l.number)}課</span><h3>${esc(l.title)}</h3></button>`).join(''):'<p class="empty">找不到符合的課次，試試其他課名或生字。</p>';
  $$('[data-lesson]').forEach(b=>b.addEventListener('click',()=>openLesson(b.dataset.lesson)));
 }
 updateMixedControls();
}
function startMixedReview(){
 const lessons=[...state.mixedSelection].map(id=>APP_DATA.lessons.find(l=>l.id===id)).filter(Boolean);if(lessons.length<2){toast('請至少選擇 2 課。');return}
 const seen=new Set(),items=[];for(const lesson of lessons)for(const item of lesson.items){if(seen.has(item.char))continue;seen.add(item.char);items.push({...item})}
 const mixed={id:'mixed:'+lessons.map(l=>l.id).join('|'),mixed:true,custom:false,publisher:'混合',grade:lessons[0].grade,number:0,title:'多課混合複習',pediaUrl:'',comparison:{onlyInDocument:[],onlyInPedia:[]},sourceLessons:lessons.map(l=>({id:l.id,title:l.title,publisher:l.publisher,grade:l.grade,number:l.number})),items,chars:items.map(i=>i.char)};
 state.mixedMode=false;state.mixedSelection.clear();openLesson(mixed.id,mixed);
 $('#lesson-alert').innerHTML=`<div class="notice">已合併 ${lessons.length} 課，共 ${items.length} 個不重複生字；可在下方選擇要複習的字。</div>`;
}
function singleComponent(value){return [...String(value||'').trim().split(/[、，,\s／/+＋]/)[0]][0]||''}
function getItem(item){const over=state.overrides[state.lesson.id+':'+item.char]||{};const chosen=item.char==='呱'?'ㄍㄨㄚ':Object.hasOwn(over,'bopomofo')?(item.readings.includes(over.bopomofo)?over.bopomofo:''):item.bopomofo;return {...item,bopomofo:chosen,readingStatus:item.char==='呱'?'teacher-request':over.bopomofo?'teacher':item.readingStatus,component:singleComponent(over.component||item.component),context:over.context||item.readingContexts?.[chosen]||item.context,speech:over.speech&&typeof over.speech==='object'?over.speech:(item.speech||{})}}

function selectedItems(){return state.lesson.items.filter(i=>state.selected.has(i.char)).map(getItem)}
function openLesson(id,custom=null){
 $('#preset-status').textContent='';$('#quit-game').textContent='← 返回設定';state.lesson=custom||APP_DATA.lessons.find(l=>l.id===id);state.pub=state.lesson.mixed?state.pub:state.lesson.publisher;state.grade=state.lesson.grade||state.grade||1;renderCatalog();state.selected=new Set(state.lesson.chars);$('#lesson-range').textContent=state.lesson.mixed?'多課混合複習':state.lesson.custom?'自訂教材':`${state.lesson.year===114?'114 下學期':state.lesson.semester===2?'115 下學期':'115 上學期'}・${state.lesson.publisher}版・${gradeNames[state.lesson.grade]}年級`;$('#lesson-title').textContent=state.lesson.mixed?'多課混合複習':state.lesson.custom?state.lesson.title:`第 ${state.lesson.number} 課　${state.lesson.title}`;$('#setup-error').textContent='';$('#teacher-details').open=false;
 const c=state.lesson.comparison;const changes=[];if(state.lesson.year===114&&state.lesson.pending?.length)changes.push(`${state.lesson.pending.length} 字讀音待確認，暫未加入練習`);if(c.onlyInDocument.length||c.onlyInPedia.length)changes.push('本課有用字差異，可對照教育百科');
 const review=state.lesson.items.filter(i=>!getItem(i).bopomofo).map(i=>i.char);if(review.length)changes.push(`多音字：${review.join('、')}，可於生字設定選音`);$('#lesson-alert').innerHTML=changes.length?`<div class="notice">${esc(changes.join('；'))}。</div>`:'';$('#pedia-lesson').href=state.lesson.pediaUrl||'#';$('#pedia-lesson').hidden=!!state.lesson.mixed;$('#pedia-lesson').textContent=state.lesson.custom?'國語小字典 ↗':'對照教育百科 ↗';renderCharOptions();renderTeacherTable();if(typeof teacherPage==='function'&&teacherPage()&&classroom.taskBuilder){$('#lesson-dialog').show();renderInlineTaskRecipients()}else $('#lesson-dialog').showModal();
}
function renderCharOptions(){$('#char-options').innerHTML=state.lesson.chars.map(c=>`<label><input type="checkbox" value="${esc(c)}" ${state.selected.has(c)?'checked':''}>${esc(c)}</label>`).join('');$('#selected-count').textContent=`已選 ${state.selected.size}／${state.lesson.chars.length} 字`;$$('#char-options input').forEach(e=>e.addEventListener('change',()=>{if(e.checked)state.selected.add(e.value);else state.selected.delete(e.value);$('#selected-count').textContent=`已選 ${state.selected.size}／${state.lesson.chars.length} 字`}))}
const statusLabel=s=>({'example-selected':'依例詞選音，可調整','single':'小字典單一音','context-example':'小字典例詞對照','pedia-context':'教育百科語詞對照','supplemental':'教育部簡編本補充','teacher':'教師選音','teacher-request':'本課指定讀音','review':'多音，語境待確認','missing':'資料待補','dictionary-context':'字典例詞對照','official-context-definition':'教育部詞義對照','official-context-entry':'教育部語詞對照','official-context-fragment':'教育部語詞對照','official-single-reading':'教育部單一音','official-sense-review':'教育部詞義對照','manual-sense-review':'教育部詞義對照'}[s]||'字典資料對照');
function baseComponent(char){return singleComponent(state.lesson.items.find(i=>i.char===char)?.component)}
function miniDictionaryEntry(char){return typeof CUSTOM_DICTIONARY==='object'?CUSTOM_DICTIONARY.characters[char]:null}
function customWordReferences(item){const entry=miniDictionaryEntry(item.char);if(!entry)return [];return [...new Set((item.bopomofo?entry.contexts[item.bopomofo]||[]:Object.values(entry.contexts).flat()))]}
function customContextField(item){const words=customWordReferences(item),id='custom-words-'+item.char.codePointAt(0);return `<input class="context-input" data-char="${esc(item.char)}" aria-label="${esc(item.char)}的語詞" value="${esc(item.context)}" maxlength="30" list="${id}" placeholder="輸入或選擇字典語詞"><datalist id="${id}">${words.map(w=>`<option value="${esc(w)}"></option>`).join('')}</datalist>`}
function customReadingField(item){const id='custom-readings-'+item.char.codePointAt(0),readings=item.referenceReadings||item.readings;return `<input class="custom-reading-input" data-char="${esc(item.char)}" aria-label="${esc(item.char)}的注音" value="${esc(item.bopomofo)}" placeholder="輸入或選擇注音" list="${id}"><datalist id="${id}">${readings.map(r=>`<option value="${esc(r)}"></option>`).join('')}</datalist>`}
function persistTeacherOverrides(){if(typeof classroom==='undefined'||!classroom.issuedEditor)writeStore('fw115-teacher-v1',state.overrides)}
function customDictionaryLink(char){return `<form action="https://dict.mini.moe.edu.tw/SearchIndex/searchResult" method="post" target="_blank" rel="noopener"><input type="hidden" name="searchType" value="one"><input type="hidden" name="dictSearchField" value="${esc(char)}"><button class="text-btn" type="submit">國語小字典 ↗</button></form>`}
function renderTeacherTable(){
 $('#teacher-table').innerHTML=`<div class="teacher-scroll"><table class="teacher-table"><thead><tr><th>生字</th><th>本課語詞</th><th>注音／選音</th><th>發音試聽／校正</th><th>部首／筆畫</th><th>部件（可自訂）</th><th>查證</th></tr></thead><tbody>${state.lesson.items.map(base=>{const i=getItem(base);return `<tr><td data-label="生字">${esc(i.char)}</td><td data-label="本課語詞">${state.lesson.custom?customContextField(i):`<input class="context-input" data-char="${esc(i.char)}" aria-label="${esc(i.char)}的語詞" value="${esc(i.context)}" maxlength="30">`}</td><td data-label="注音／選音">${state.lesson.custom?customReadingField(i):i.readings.length>1&&i.char!=='呱'?`<select class="reading-input" data-char="${esc(i.char)}" aria-label="${esc(i.char)}的讀音"><option value="">全部列示／待確認</option>${i.readings.map(r=>`<option ${i.bopomofo===r?'selected':''} value="${esc(r)}">${esc(r)}</option>`).join('')}</select>`:esc(i.bopomofo||'待補')}<span class="status">${esc(statusLabel(i.readingStatus))}</span></td><td data-label="發音試聽／校正"><button class="small-btn" data-preview-char="${esc(i.char)}" ${!i.bopomofo?'disabled':''}>試聽</button><input class="speech-input" data-char="${esc(i.char)}" aria-label="${esc(i.char)}的同音代讀字" value="${esc(i.speech[i.bopomofo]||'')}" maxlength="2" placeholder="同音代讀字" ${!i.bopomofo?'disabled':''}><span class="status">${i.speech[i.bopomofo]?'已套用代讀：'+esc(i.speech[i.bopomofo]):i.bopomofo?'留空使用預設發音':'請先選音'}</span></td><td data-label="部首／筆畫">${state.lesson.custom?`<input class="custom-radical-input" data-char="${esc(i.char)}" aria-label="${esc(i.char)}的部首" value="${esc(i.radical)}"><input class="custom-strokes-input" data-char="${esc(i.char)}" aria-label="${esc(i.char)}的筆畫" type="number" min="1" max="64" value="${i.strokes||''}">`:`${esc(i.radical||'待補')}／${i.strokes??'待補'} 畫`}</td><td data-label="部件（可自訂）"><input class="component-input" data-char="${esc(i.char)}" aria-label="${esc(i.char)}的自訂部件" placeholder="自訂一個部件" title="預設為扣除部首後的一個部件，清空恢復預設" value="${esc(i.component)}" maxlength="2">${base.component?`<span class="status">預設：${esc(singleComponent(base.component))}</span>`:''}</td><td data-label="查證">${state.lesson.custom?customDictionaryLink(i.char):`<a href="https://pedia.cloud.edu.tw/Entry/Detail?title=${encodeURIComponent(i.char)}" target="_blank" rel="noopener">字典 ↗</a>`}</td></tr>`}).join('')}</tbody></table></div>`;
 $$('.teacher-table input:not([type=hidden]),.teacher-table select').forEach(e=>e.addEventListener(e.matches('select')?'change':'input',event=>{if(event.isComposing)return;
  const key=state.lesson.id+':'+e.dataset.char,o=state.overrides[key]||{},base=state.lesson.items.find(i=>i.char===e.dataset.char);
  if(e.classList.contains('speech-input')){saveSpeechInput(e);return}
  if(e.className.startsWith('custom-')){saveCustomField(e,base);return}
  else{const field=e.classList.contains('reading-input')?'bopomofo':e.classList.contains('context-input')?'context':'component';o[field]=field==='component'?singleComponent(e.value):e.value.trim();if(field==='component'){if(!o[field])delete o[field];e.value=o[field]||baseComponent(e.dataset.char)}}
  state.overrides[key]=o;persistTeacherOverrides();if(state.lesson.custom&&typeof saveCustomDraft==='function')saveCustomDraft();if(e.classList.contains('reading-input'))renderTeacherTable();
 }));
 $$('.speech-input').forEach(e=>{e.addEventListener('compositionend',()=>saveSpeechInput(e));e.addEventListener('change',()=>saveSpeechInput(e))});
 $$('.custom-reading-input').forEach(e=>e.addEventListener('change',()=>{saveCustomField(e,state.lesson.items.find(i=>i.char===e.dataset.char));renderTeacherTable()}));
 $$('[data-preview-char]').forEach(b=>b.addEventListener('click',()=>previewTeacherSpeech(b)));
}

function saveCustomField(input,base){base.readingStatus='teacher';const key=state.lesson.id+':'+base.char;if(input.classList.contains('custom-reading-input')){const value=input.value.trim();base.referenceReadings??=[...base.readings];base.bopomofo=value;base.readings=[...new Set([...base.referenceReadings,...(value?[value]:[])])];if(state.overrides[key])delete state.overrides[key].bopomofo}else if(input.classList.contains('custom-radical-input'))base.radical=singleComponent(input.value);else base.strokes=input.value?Number(input.value):null;persistTeacherOverrides();if(typeof saveCustomDraft==='function')saveCustomDraft()}
function saveSpeechInput(input){
 const base=state.lesson.items.find(i=>i.char===input.dataset.char),reading=base&&getItem(base).bopomofo;if(!reading)return;
 const key=state.lesson.id+':'+base.char,over=state.overrides[key]||{},value=singleComponent(input.value);
 over.speech={...getItem(base).speech};if(value)over.speech[reading]=value;else delete over.speech[reading];state.overrides[key]=over;
 input.value=value;input.parentElement.querySelector('.status').textContent=value?'已套用代讀：'+value:'留空使用預設發音';persistTeacherOverrides();if(state.lesson.custom&&typeof saveCustomDraft==='function')saveCustomDraft();
}
function previewTeacherSpeech(button){
 const input=button.parentElement.querySelector('.speech-input');if(input)saveSpeechInput(input);
 const item=getItem(state.lesson.items.find(i=>i.char===button.dataset.previewChar));const text=speechTextFor(item,'single');playReading(item,'single',true);return text;
}

function renderZhuyin(value){
 return String(value).split('／').map(syllable=>{
  const tone=(syllable.match(/[ˊˇˋ˙ˉ]/)||[''])[0],letters=[...syllable.replace(/[ˊˇˋ˙ˉ\s]/g,'')];
  if(!letters.length||letters.some(c=>!/[ㄅ-ㄩ]/.test(c)))return esc(syllable);
  const count=letters.length,stackTop=.5+Math.max(0,(3-count)/2),toneTop=stackTop+count-1;
  return `<span class="zhuyin-syllable" role="img" aria-label="${esc(syllable)}" style="--stack-top:${stackTop}em;--tone-top:${toneTop}em"><span class="zhuyin-stack" aria-hidden="true">${letters.map(c=>`<span>${esc(c)}</span>`).join('')}</span>${tone==='˙'?'<span class="zhuyin-neutral" aria-hidden="true">˙</span>':tone&&tone!=='ˉ'?`<span class="zhuyin-tone" aria-hidden="true">${esc(tone)}</span>`:''}</span>`;
 }).join('<span class="bpm-separator" aria-hidden="true">／</span>');
}
function componentHint(item){return singleComponent(item.component)}
function hintsFor(item,types){return types.flatMap(t=>{let value;if(t==='bopomofo')value=item.bopomofo||item.readings.join('／');if(t==='radical')value=item.radical;if(t==='strokes')value=item.strokes;if(t==='component')value=componentHint(item);return value?[{type:t,value}]:[]})}
function getDirection(){return $('[name=direction]:checked')?.value||'character'}
function updateDirectionUI(){const reading=getDirection()==='bopomofo';$('#hint-settings').hidden=reading;$('.downloads').hidden=reading}
function answerReadings(item){return [...new Set((item.bopomofo?[item.bopomofo]:item.readings).filter(Boolean))]}
function readingKey(readings){return [...new Set(readings)].sort().join('／')}
function makeReadingChoices(item,count){
 const readings=answerReadings(item),valid=new Set(item.readings),target={char:item.char,key:readingKey(readings),label:readings.join('／'),readings};
 const pool=state.lesson?.mixed?state.lesson.items:APP_DATA.lessons.filter(l=>state.lesson?.custom||l.publisher===state.pub&&l.grade===state.grade).flatMap(l=>l.items);
 const distractors=[...new Set(pool.flatMap(i=>answerReadings(getItem(i)))).values()].filter(r=>!valid.has(r)).map(r=>({key:r,label:r,readings:[r]}));
 return placeAnswerRandomly(target,shuffle(distractors).slice(0,count-1));
}
function isCorrectChoice(item,choice,direction){return direction==='bopomofo'?choice.key===readingKey(answerReadings(item)):choice.char===item.char}
function validateSetup(){const types=$$('[name=hint]:checked').map(e=>e.value),items=selectedItems(),reading=getDirection()==='bopomofo';let error='';if(state.lesson.custom&&(reading||types.includes('bopomofo'))&&items.some(i=>!i.bopomofo&&i.readings.length>1))error='自訂教材有多音字，請在生字設定填寫本次要練習的注音。';else if(state.lesson.custom&&items.some(i=>i.readings.some(r=>!/^(?:˙?[ㄅ-ㄩ]{1,3}[ˊˇˋ˙ˉ]?)$/.test(r))))error='請在生字設定填寫正確的單字注音。';else if(state.lesson.custom&&items.some(i=>i.strokes!==null&&i.strokes!==undefined&&(!Number.isInteger(i.strokes)||i.strokes<1||i.strokes>64)))error='筆畫請填 1 至 64 的整數，或留空。';else if(!items.length)error='請至少勾選一個生字。';else if(reading){const unavailable=items.filter(i=>!answerReadings(i).length);if(unavailable.length)error=`「${unavailable.map(i=>i.char).join('、')}」缺少注音，請先於生字設定確認。`}else if(!types.length)error='請至少選擇一種提示。';else{const unavailable=items.filter(i=>!hintsFor(i,types).length);if(unavailable.length)error=`「${unavailable.map(i=>i.char).join('、')}」缺少所選提示，請增加提示種類、填寫自訂部件，或取消這些字。`}$('#setup-error').textContent=error;return !error}
function shuffle(arr){const out=[...arr];for(let i=out.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[out[i],out[j]]=[out[j],out[i]]}return out}
function placeAnswerRandomly(answer,distractors){const choices=shuffle(distractors),position=Math.floor(Math.random()*(choices.length+1));choices.splice(position,0,answer);return choices}
function sameClue(a,b,types){return hintsFor(a,types).every(h=>{if(h.type==='bopomofo'){const ar=a.bopomofo?[a.bopomofo]:a.readings,br=b.bopomofo?[b.bopomofo]:b.readings;return ar.some(x=>br.includes(x))}return h.value===({radical:b.radical,strokes:b.strokes,component:componentHint(b)})[h.type]})}
function makeChoices(item,count,types){const pool=(state.lesson?.mixed?state.lesson.items:APP_DATA.lessons.filter(l=>state.lesson?.custom||l.publisher===state.pub&&l.grade===state.grade).flatMap(l=>l.items)).map(x=>getItem({...x}));const unique=[...new Map(pool.filter(x=>x.char!==item.char&&!sameClue(item,x,types)).map(x=>[x.char,x])).values()];return placeAnswerRandomly(item,shuffle(unique).slice(0,count-1))}
function startGame(items,review=false){
 saveSettings();const mode=$('[name=mode]:checked').value;const questions=$('#shuffle-toggle').checked?shuffle(items):[...items];
 if(typeof school!=='undefined'&&school.student)$('#quit-game').textContent='← 我的任務';$('#lesson-dialog').close();state.game={studentId:typeof school!=='undefined'?school.student?.id:null,questions,index:0,mode,direction:getDirection(),types:$$('[name=hint]:checked').map(e=>e.value),size:Number($('#grid-size').value),lives:3,useLives:mode==='challenge'&&$('#lives-toggle').checked,review,start:Date.now(),elapsed:0,flags:questions.map(()=>false),attempts:questions.map(()=>0),wrong:new Set(),attemptId:crypto.randomUUID(),answerLog:[],choices:[],choiceSets:[],wrongChoices:questions.map(()=>new Set()),finished:false};
 showActiveGame();
}
let checkpointOverrideRestore=null;
function checkpointKey(studentId=null){return 'fw115-game-checkpoint-v1:'+ (studentId?'student:'+studentId:'free')}
function readGameCheckpoint(studentId=null){
 try{const draft=JSON.parse(localStorage.getItem(checkpointKey(studentId)));if(!draft||draft.format!==1||draft.owner!==(studentId||null)||!draft.game||!draft.lesson||typeof draft.game.attemptId!=='string')return null;return draft}catch{return null}
}
function checkpointPayload(g,record=null){
 const lesson=state.lesson;if(!g||!lesson||(!g.studentId&&(g.taskId||['school','teacher'].includes(document.documentElement.dataset.version))))return null;
 return {format:1,owner:g.studentId||null,taskId:g.taskId||null,taskVersion:g.taskVersion||'initial',startedAt:g.checkpointStartedAt||g.start,savedAt:Date.now(),terminal:!!record,record,lesson,pub:state.pub,grade:state.grade,semester:state.semester,settings:{voice:$('#voice-toggle').checked,sound:$('#sound-toggle').checked,celebrate:$('#celebrate-toggle').checked,celebrateVoice:$('#celebrate-voice-toggle').checked,shuffle:$('#shuffle-toggle').checked,readout:$('#readout-mode').value,rate:Number($('#voice-rate').value),font:displayFont,charSize:displaySize,voiceURI:preferredVoice},overrides:Object.fromEntries(Object.entries(state.overrides).filter(([key])=>key.startsWith(lesson.id+':'))),game:{...g,elapsed:Math.min(86400,Math.max(g.elapsed||0,Math.floor((Date.now()-g.start)/1000))),checkpointStartedAt:g.checkpointStartedAt||g.start,wrong:[...g.wrong],wrongChoices:g.wrongChoices.map(set=>[...set])}};
}
function storeGameCheckpoint(g,record=null){
 const payload=checkpointPayload(g,record);if(!payload)return;
 try{const previous=readGameCheckpoint(g.studentId);if(previous&&previous.game.attemptId!==g.attemptId&&previous.startedAt>payload.startedAt)return;localStorage.setItem(checkpointKey(g.studentId),JSON.stringify(payload))}catch{}
}
function saveGameCheckpoint(){const g=state.game;if(g&&!g.finished&&(!g.studentId||g.taskId))storeGameCheckpoint(g)}
function dropGameCheckpoint({studentId=state.game?.studentId||null,taskId=state.game?.taskId||null,attemptId=state.game?.attemptId}={}){
 const draft=readGameCheckpoint(studentId);if(!draft||!attemptId||draft.game.attemptId!==attemptId||draft.taskId!==(taskId||null))return false;
 try{localStorage.removeItem(checkpointKey(studentId));return true}catch{return false}
}
function validGameCheckpoint(draft){
 const g=draft?.game,n=g?.questions?.length;
 return !!(n>0&&n<=1000&&draft.lesson?.id&&['practice','challenge'].includes(g.mode)&&['character','bopomofo'].includes(g.direction)&&[2,3,4,6,9,12].includes(g.size)&&Number.isInteger(g.index)&&g.index>=0&&g.index<n&&Number.isInteger(g.lives)&&g.lives>=0&&g.lives<=3&&Array.isArray(g.flags)&&g.flags.length===n&&g.flags.every(v=>typeof v==='boolean')&&Array.isArray(g.attempts)&&g.attempts.length===n&&g.attempts.every(v=>Number.isInteger(v)&&v>=0)&&Array.isArray(g.wrong)&&Array.isArray(g.wrongChoices)&&g.wrongChoices.length===n&&g.wrongChoices.every(Array.isArray)&&Array.isArray(g.choiceSets)&&g.choiceSets.length<=n&&g.choiceSets.every(cs=>cs===null||Array.isArray(cs))&&Array.isArray(g.answerLog)&&Array.isArray(g.types)&&g.types.every(t=>['bopomofo','radical','strokes','component'].includes(t))&&g.questions.every(i=>i&&typeof i.char==='string'&&Array.isArray(i.readings)&&typeof i.context==='string')&&Number.isFinite(g.elapsed)&&g.elapsed>=0&&g.elapsed<=86400);
}
function upsertLocalPracticeRecord(record){
 const raw=readStore('fw115-records-v1',state.records),stored=Array.isArray(raw)?raw:[],existing=stored.find(r=>r.attemptId===record.attemptId);if(existing)return existing;
 state.records=[record,...stored.filter(r=>r.attemptId!==record.attemptId)].slice(0,100);writeStore('fw115-records-v1',state.records);return record;
}
function restoreGameCheckpoint({studentId=null,task=null}={}){
 const draft=readGameCheckpoint(studentId);if(!draft)return false;const g=draft.game;
 if(draft.terminal){if(!studentId&&draft.record&&!draft.record.studentId&&!draft.record.taskId){upsertLocalPracticeRecord(draft.record);dropGameCheckpoint({studentId,taskId:draft.taskId,attemptId:g.attemptId})}return false}
 if(!validGameCheckpoint(draft)||g.finished||g.useLives&&g.lives<=0||(g.studentId||null)!==(studentId||null)||studentId&&(!task||draft.taskId!==task.id||draft.taskVersion!==(task.version||'initial'))||!studentId&&draft.taskId)return false;
 if(!studentId&&readStore('fw115-records-v1',[]).some(r=>r.attemptId===g.attemptId)){dropGameCheckpoint({studentId,taskId:draft.taskId,attemptId:g.attemptId});return false}
 state.lesson=draft.lesson;state.pub=draft.pub;state.grade=draft.grade;state.semester=draft.semester;state.selected=new Set(g.questions.map(i=>i.char));
 if(!studentId)checkpointOverrideRestore=state.overrides;
 state.overrides={...Object.fromEntries(Object.entries(state.overrides).filter(([key])=>!key.startsWith(state.lesson.id+':'))),...(draft.overrides||{})};
 state.game={...g,studentId:studentId||null,taskId:draft.taskId||null,taskVersion:draft.taskVersion,wrong:new Set(g.wrong),wrongChoices:g.wrongChoices.map(v=>new Set(v)),start:Date.now()-g.elapsed*1000,finished:false};
 $(`[name=mode][value=${g.mode}]`).checked=true;$(`[name=direction][value=${g.direction}]`).checked=true;$$('[name=hint]').forEach(e=>e.checked=g.types.includes(e.value));$('#grid-size').value=String(g.size);$('#lives-toggle').checked=!!g.useLives;updateDirectionUI();
 const settings=draft.settings||{};for(const [key,id]of [['voice','voice-toggle'],['sound','sound-toggle'],['celebrate','celebrate-toggle'],['celebrateVoice','celebrate-voice-toggle'],['shuffle','shuffle-toggle']])if(typeof settings[key]==='boolean')$('#'+id).checked=settings[key];$('#readout-mode').value=settings.readout==='context'?'context':'single';if(settings.rate>=.5&&settings.rate<=1.4){$('#voice-rate').value=String(settings.rate);$('#rate-val').value=String(settings.rate)}if(settings.font&&Number.isFinite(settings.charSize))setDisplay(settings.font,settings.charSize,false);if(typeof settings.voiceURI==='string'){preferredVoice=settings.voiceURI;loadVoices()}
 $('#quit-game').textContent=studentId?'← 我的任務':'← 返回設定';$('#lesson-dialog').close();showActiveGame();return true;
}
function showActiveGame(){
 const g=state.game;$('#playing').hidden=false;$('#results').hidden=true;$('#game-title').textContent=`${state.lesson.mixed?mixedLessonLabel(state.lesson):state.lesson.custom?state.lesson.title:state.lesson.publisher+'・'+gradeNames[state.lesson.grade]+(state.lesson.semester===2?'下':'上')+'　第 '+state.lesson.number+' 課 '+state.lesson.title}${g.review?'｜錯題回顧':''}`;
 if(!$('#game-dialog').open)$('#game-dialog').showModal();clearInterval(timerId);timerId=setInterval(()=>{if(state.game&&!state.game.finished){state.game.elapsed=Math.floor((Date.now()-state.game.start)/1000);$('#timer').textContent=formatTime(state.game.elapsed)}},1000);renderQuestion();
}
function formatTime(sec){return String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0')}
function renderLives(){
 const node=$('#lives'),active=!!state.game?.useLives,count=active?Math.max(0,state.game.lives):0;
 node.hidden=!active;node.setAttribute('role','status');node.setAttribute('aria-live','polite');node.setAttribute('aria-atomic','true');
 node.innerHTML=active?`<span class="life-count-label">剩餘 ${count} 次機會</span>${Array.from({length:count},()=>'<svg class="life-heart" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21S3 15.2 3 9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6.2-9 12-9 12Z"/></svg>').join('')}`:'';
}
function renderQuestion(){
 const g=state.game,item=g.questions[g.index],done=g.flags[g.index];stopReading();$('#feedback').innerHTML=done?`<span class="answer-character">${esc(item.char)}</span><span class="answer-zhuyin">${renderZhuyin(item.bopomofo||item.readings.join('／'))}</span>`:'';$('#feedback').classList.remove('bad');$('#progress-text').textContent=`第 ${g.index+1}／${g.questions.length} 題`;$('#progress').max=g.questions.length;$('#progress').value=g.flags.filter(Boolean).length;$('#score').textContent=g.mode==='challenge'?`正確率 ${gameAccuracy()}`:'安心練習';$('#timer').hidden=g.mode!=='challenge';$('#timer').textContent=formatTime(g.elapsed);renderLives();
 $('#question-instruction').textContent=g.direction==='bopomofo'?'找出這個字的注音':'找出符合提示的字';
 $('#hints').classList.toggle('character-prompt',g.direction==='bopomofo');
 $('#choices').classList.toggle('reading-choices',g.direction==='bopomofo');
 $('#hints').innerHTML=g.direction==='bopomofo'?`<div class="target-character">${esc(item.char)}</div>${item.context.length>1?`<div class="target-context">${esc(item.context)}</div>`:''}`:hintsFor(item,g.types).map(h=>`<div class="hint"><small>${({bopomofo:'注音',radical:'部首',strokes:'總筆畫',component:'部件'})[h.type]}</small><strong class="${h.type==='bopomofo'?'hint-bpm '+(String(h.value).length>8?'long':''):h.type==='component'?'hint-component '+(String(h.value).length>5?'long':''):''}">${h.type==='bopomofo'?renderZhuyin(h.value):esc(h.value)}${h.type==='strokes'?'<span class="stroke-unit"> 畫</span>':''}</strong>${h.type==='bopomofo'&&!item.bopomofo?'<em>多音字，請依課文選音</em>':''}</div>`).join('');
 g.choiceSets??=[];g.choices=g.choiceSets[g.index]??(g.choiceSets[g.index]=g.direction==='bopomofo'?makeReadingChoices(item,g.size):makeChoices(item,g.size,g.types));const cols=g.choices.length<=3?g.choices.length:g.choices.length<=4?2:g.choices.length<=9?3:4;$('#choices').dataset.baseColumns=cols;updateChoiceColumns();$('#choices').innerHTML=g.choices.map((c,n)=>`<button class="choice ${g.direction==='bopomofo'?'reading-choice':''} ${done&&isCorrectChoice(item,c,g.direction)?'correct':g.wrongChoices[g.index].has(c.key||c.char)?'wrong':''}" ${done||g.wrongChoices[g.index].has(c.key||c.char)?'disabled':''} aria-label="${esc(g.direction==='bopomofo'?c.label:c.char)}"><small aria-hidden="true">${n<9?n+1:n===9?'0':''}</small>${g.direction==='bopomofo'?`<span class="reading-options" aria-hidden="true">${renderZhuyin(c.label)}</span>`:esc(c.char)}</button>`).join('');
 if(!done&&g.wrongChoices[g.index].size){$('#feedback').classList.add('bad');$('#feedback').textContent='再看看線索，慢慢找。'}
 $$('#choices button').forEach((b,n)=>b.addEventListener('click',()=>checkAnswer(g.choices[n],b)));$('#prev-question').disabled=g.mode==='challenge'||g.index===0;$('#next-question').disabled=!done;$('#next-question').textContent=g.index===g.questions.length-1?(g.mode==='challenge'?'完成挑戰 ✓':'完成練習 ✓'):'下一題 →';$('#replay-voice').hidden=!done||!canSpeak(item);requestAnimationFrame(updateChoiceColumns);saveGameCheckpoint();
}
function getScore(){const g=state.game;return g.flags.reduce((s,done,i)=>s+(done?Math.max(0,3-g.attempts[i]):0),0)}
function checkAnswer(choice,button){
 const g=state.game;if(!g||g.finished||g.flags[g.index]||button.disabled)return;const item=g.questions[g.index];
 const answerKey=choice.key||choice.char;if(g.wrongChoices[g.index].has(answerKey))return;g.answerLog.push({char:item.char,choice:choice.label||choice.char,correct:isCorrectChoice(item,choice,g.direction),question:g.index+1,answer:g.direction==='bopomofo'?answerReadings(item).join('／'):item.char,bopomofo:item.bopomofo||item.readings.join('／')});
 if(isCorrectChoice(item,choice,g.direction)){g.flags[g.index]=true;button.classList.add('correct');$$('#choices button').forEach(b=>b.disabled=true);$('#feedback').classList.remove('bad');$('#feedback').innerHTML=`<span class="answer-character">${esc(item.char)}</span><span class="answer-zhuyin">${renderZhuyin(item.bopomofo||item.readings.join('／'))}</span>`;$('#next-question').disabled=false;$('#progress').value=g.flags.filter(Boolean).length;$('#score').textContent=g.mode==='challenge'?`正確率 ${gameAccuracy()}`:'安心練習';$('#replay-voice').hidden=!canSpeak(item);playTone(true);if($('#voice-toggle').checked)speakItem(item);$('#next-question').focus()}
 else{const key=choice.key||choice.char;if(g.wrongChoices[g.index].has(key))return;g.wrongChoices[g.index].add(key);g.attempts[g.index]++;g.wrong.add(item.char);button.classList.add('wrong');button.disabled=true;$('#feedback').classList.add('bad');$('#feedback').textContent='再看看線索，慢慢找。';playTone(false);if(g.useLives){g.lives--;renderLives();if(g.lives<=0)finishGame(false)}}
 saveGameCheckpoint();
}
function nextQuestion(){const g=state.game;if(!g||!g.flags[g.index])return;if(g.index===g.questions.length-1)finishGame(true);else{g.index++;renderQuestion()}}
function savePracticeRecord(g,completed,abandoned){
 const record={...(g.studentId?{studentId:g.studentId}:{}),attemptId:g.attemptId,lessonId:state.lesson.id,taskId:g.taskId||null,taskVersion:g.taskVersion||'initial',label:lessonLabel(state.lesson),...(state.lesson.mixed?{config:{lessonId:state.lesson.id,mixedLesson:{...state.lesson,items:g.questions},direction:g.direction}}:state.lesson.custom?{config:{lessonId:state.lesson.id,customLesson:{...state.lesson,items:g.questions},direction:g.direction}}:{}),date:new Date().toISOString(),total:g.questions.length,chars:g.questions.map(i=>i.char),correct:g.flags.filter(Boolean).length,firstCorrect:g.flags.filter((done,i)=>done&&g.attempts[i]===0).length,wrong:[...g.wrong],score:getScore(),max:g.questions.length*3,seconds:Math.min(86400,Math.floor((Date.now()-g.start)/1000)),completed,abandoned,review:g.review,mode:g.mode,direction:g.direction,size:g.size,details:g.answerLog||[]};
 storeGameCheckpoint(g,record);if(!record.studentId&&!record.taskId)upsertLocalPracticeRecord(record);window.dispatchEvent(new CustomEvent('findword:result',{detail:record}));dropGameCheckpoint({studentId:g.studentId||null,taskId:g.taskId||null,attemptId:g.attemptId});return record;
}
function saveUnfinishedPractice(){const g=state.game;if(!g||g.finished)return;g.finished=true;savePracticeRecord(g,false,true)}
function finishGame(completed){
 const g=state.game;g.finished=true;clearInterval(timerId);g.elapsed=Math.floor((Date.now()-g.start)/1000);stopReading();const wrong=[...g.wrong],correct=g.flags.filter(Boolean).length;
 const record=savePracticeRecord(g,completed,false);renderLessons();$('#playing').hidden=true;$('#results').hidden=false;
 $('#results').innerHTML=`<div class="result-mark" aria-hidden="true">${completed?'<svg viewBox="0 0 48 48" aria-hidden="true"><path d="m11 25 9 9 18-21"/></svg>':'<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M12 17a16 16 0 1 1-2 17M12 7v12H2"/></svg>'}</div><h2 class="result-title">${completed?(g.mode==='challenge'?'挑戰完成':'練習完成'):'再試一次'}</h2><div class="result-stats"><div><b>${correct}／${g.questions.length}</b><span>找到的字</span></div><div><b>${wrong.length}</b><span>再練習的字</span></div><div><b>${accuracy(record.firstCorrect,record.total)}</b><span>正確率</span></div></div>${wrong.length?`<p class="center subtle">待複習的字</p><div class="wrong-list">${esc(wrong.join('　'))}</div>`:''}<div class="result-buttons">${wrong.length?'<button id="review-mistakes" class="small-btn">錯題回顧</button><button id="review-wrong" class="primary">複習這些字</button>':''}<button id="play-again" class="small-btn">再玩一次</button><button id="return-catalog" class="small-btn">回到課次</button></div><p id="record-save-note" class="tiny center">${record.studentId?'紀錄會回傳給老師。':'紀錄儲存在此裝置。'}</p>`;
 $('#review-wrong')?.addEventListener('click',()=>showMistakeReview(record,g.questions));$('#review-mistakes')?.addEventListener('click',()=>restartGame(g.questions.filter(i=>g.wrong.has(i.char)),true));$('#play-again').addEventListener('click',()=>restartGame(g.questions,g.review));$('#return-catalog').addEventListener('click',()=>$('#game-dialog').close());$('#results h2').tabIndex=-1;$('#results h2').focus();if(completed&&g.mode==='challenge')celebrateChallenge();
}
function celebrateChallenge(){
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const layer=$('#celebration-layer');$('#game-dialog').appendChild(layer);layer.replaceChildren();
 if($('#celebrate-toggle').checked){layer.innerHTML=reduced?'<div class=celebration-badge>挑戰完成！</div>':Array.from({length:48},(_,i)=>`<i class=confetti style="--x:${Math.random()*100}%;--delay:${Math.random()*.65}s;--spin:${Math.random()*720-360}deg;--drift:${Math.random()*240-120}px;background:${['#1e9fbd','#74d8e8','#4d81d5','#ffc96b','#b6b6f5'][i%5]}"></i>`).join('');setTimeout(()=>layer.replaceChildren(),4000)}
 if($('#sound-toggle').checked){[0,160,320].forEach((t,i)=>setTimeout(()=>{try{audioCtx??=new(window.AudioContext||window.webkitAudioContext)();audioCtx.resume();const o=audioCtx.createOscillator(),gain=audioCtx.createGain();o.connect(gain);gain.connect(audioCtx.destination);o.frequency.value=[523,659,784][i];gain.gain.setValueAtTime(.07,audioCtx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audioCtx.currentTime+.25);o.start();o.stop(audioCtx.currentTime+.26)}catch{}},t))}
 if($('#celebrate-voice-toggle').checked){stopReading();speakText('挑戰完成！你做到了，真棒！',true)}
}
function restartGame(items,review){const taskId=state.game?.taskId,taskVersion=state.game?.taskVersion,active=typeof classroom!=='undefined'?classroom.activeTask:null,overrides=state.overrides,saved=typeof classroom!=='undefined'?classroom.savedOverrides:null;$('#game-dialog').close();if(active){classroom.activeTask=active;classroom.savedOverrides=saved;state.overrides=overrides}startGame(items,review);if(taskId){state.game.taskId=taskId;state.game.taskVersion=taskVersion||'initial';saveGameCheckpoint()}}
function loadVoices(){voices=window.speechSynthesis?.getVoices().filter(v=>/^zh|^cmn/i.test(v.lang))||[];voices.sort((a,b)=>Number(/TW|Hant/i.test(b.lang))-Number(/TW|Hant/i.test(a.lang)));$('#voice-select').innerHTML=voices.length?voices.map((v,i)=>`<option value="${i}">${esc(v.name)}（${esc(v.lang)}）</option>`).join(''):'<option value="">此裝置尚無可用中文語音</option>';const saved=voices.findIndex(v=>v.voiceURI===preferredVoice);if(saved>=0)$('#voice-select').value=saved;$('#test-voice').disabled=!voices.length;$('#voice-note').textContent=voices.length?'裝置合成語音，請先試聽。':'此裝置未提供中文語音。'}
function canSpeak(item){return !!item.bopomofo&&(voices.length>0||!!readingClip(item))}
function readoutText(item,mode=$('#readout-mode').value){return mode==='context'&&item.context?.length>1&&item.context.includes(item.char)?`${item.context}的${item.char}`:item.char}
let speechProxies;
function speechProxy(item){
 const custom=item.speech?.[item.bopomofo];if(custom)return singleComponent(custom);
 if(item.char==='呱'&&item.bopomofo==='ㄍㄨㄚ')return '瓜';
 if(item.readings.length<2||!item.bopomofo)return item.char;
 if(!speechProxies){speechProxies={};const candidates=APP_DATA.lessons.flatMap(l=>l.items).filter(i=>i.readings.length===1);const frequency={};for(const i of candidates)frequency[i.char]=(frequency[i.char]||0)+1;candidates.sort((a,b)=>frequency[b.char]-frequency[a.char]);for(const i of candidates)speechProxies[i.readings[0]]??=i.char}
 return speechProxies[item.bopomofo]||item.char;
}
// Corrections affect only synthesized speech, never the displayed or saved word.
const spokenTerms=new Map([
 ['遊隼',['隼','ㄓㄨㄣˇ','遊準']],['拾級而上',['拾','ㄕㄜˋ','設級而上']],
 ['青蚵',['蚵','ㄜˊ','青鵝']],['繫鞋帶',['繫','ㄐㄧˋ','記鞋帶']],
 ['差人',['差','ㄔㄞ','釵人']],['薄紙',['薄','ㄅㄛˊ','博紙']],['薄凍',['薄','ㄅㄛˊ','博凍']],
 ['大剌剌',['剌','ㄌㄚˋ','大辣辣']],['信手拈來',['拈','ㄋㄧㄢˊ','信手年來']],
 ['一匹馬',['匹','ㄆㄧ','一批馬']],['都會去',['都','ㄉㄡ','兜會去']],
 ['澄清',['澄','ㄔㄥˊ','城清']],['包括',['括','ㄍㄨㄚ','包瓜']],
 ['澎湃',['澎','ㄆㄥ','砰湃']],['邋遢',['邋','ㄌㄚ','拉踏']],
 ['滴滴答答',['答','ㄉㄚ','滴滴搭搭']],['喧嘩',['嘩','ㄏㄨㄚˊ','喧華']],
 ['懵懂',['懵','ㄇㄥˇ','猛懂']],['當成',['當','ㄉㄤˋ','蕩成']],
 ['供應',['供','ㄍㄨㄥ','公硬']],['傍晚',['傍','ㄅㄤ','幫晚']]
]);
const spokenSingles={'括:ㄍㄨㄚ':'瓜','樂:ㄌㄜˋ':'仂','嘩:ㄏㄨㄚˊ':'猾','滑:ㄏㄨㄚˊ':'猾','華:ㄏㄨㄚˊ':'猾','都:ㄉㄡ':'兜','拈:ㄋㄧㄢˊ':'年'};
const taiwanVoiceSingles={'臊:ㄙㄠˋ':'瘙','麼:˙ㄇㄜ':'嚜','匙:˙ㄕ':'詩','裳:˙ㄕㄤ':'商','著:˙ㄓㄜ':'遮'};
let catalogSpeech;
function speechTextFor(item,mode=$('#readout-mode').value){
 const {char,bopomofo,context}=item,key=char+':'+bopomofo;
 const ms=/Microsoft (Hanhan|Yating|Zhiwei)/i.test(voices[Number($('#voice-select').value)]?.name||'');
 const explicit=singleComponent(item.speech?.[bopomofo]);
 const proxy=(ms&&taiwanVoiceSingles[key]&&(!explicit||explicit===char)?taiwanVoiceSingles[key]:explicit)||spokenSingles[key]||speechProxy(item);
 if(mode!=='context'||!context?.includes(char)||context.length<2)return proxy;
 const rule=spokenTerms.get(context);
 let word=rule&&(rule[0]!==char||rule[1]===bopomofo)?rule[2]:context;
 if(ms&&context==='坐著'&&(char!=='著'||bopomofo==='˙ㄓㄜ'))word='坐遮';
 if(ms&&context==='害臊'&&(char!=='臊'||bopomofo==='ㄙㄠˋ'))word='害瘙';
 if(explicit&&!catalogSpeech){
  catalogSpeech=new Set();
  for(const lesson of APP_DATA.lessons)for(const i of lesson.items){
   const value=i.speech?.[i.bopomofo];
   if(value)catalogSpeech.add([i.char,i.bopomofo,i.context,value].join(':'));
  }
 }
 if(char==='呱'||(explicit&&explicit!==char&&!catalogSpeech.has([char,bopomofo,context,explicit].join(':')))){
  word=Array.from(word,(c,i)=>context[i]===char?proxy:c).join('');
 }
 return word+'的'+proxy;
}
// Match the selected reading and term. Teacher substitutions take precedence.
const calibratedReadings={'哏:ㄍㄣˊ':['gen','逗哏'],'悶:ㄇㄣ':['men','悶熱'],'爪:ㄓㄨㄚˇ':['zhua','爪子']};
let currentClip;
function readingClip(item,mode=$('#readout-mode').value){
 const pair=window.termClips?.[[item.char,item.bopomofo,item.context].join(':')];
 if(pair){
  const custom=item.speech?.[item.bopomofo];
  if(custom&&custom!==pair[2])return;
  return window.readingClips?.[pair[mode==='context'?1:0]];
 }
 const rule=calibratedReadings[item.char+':'+item.bopomofo];
 if(!rule||item.speech?.[item.bopomofo])return;
 const word=mode==='context'&&item.context?.includes(item.char)&&item.context.length>1;
 if(word&&rule[1]!==item.context)return;
 return window.readingClips?.[rule[0]+(word?'-word':'')];
}
function stopReading(){
 if(currentClip){currentClip.pause();currentClip=null}
 window.speechSynthesis?.cancel();
}
function playReading(item,mode,force){
 const src=readingClip(item,mode);
 if(!src)return speakText(speechTextFor(item,mode),force);
 stopReading();
 const clip=currentClip=new Audio(src);
 clip.preservesPitch=true;
 clip.playbackRate=Number($('#voice-rate').value)||1;
 clip.onended=()=>{if(currentClip===clip)currentClip=null};
 clip.play().catch(()=>{if(currentClip===clip){currentClip=null;toast('語音暫時無法播放，請再試一次。')}});
}
function speakItem(item,force=false){
 if(!item.bopomofo){if(force)toast('請先在生字設定選擇本課讀音。');return}
 playReading(item,$('#readout-mode').value,force);
}
function speakText(text,force=false){if(!window.speechSynthesis||!voices.length){if(force)toast('此裝置目前沒有可用的中文語音。');return}stopReading();const u=new SpeechSynthesisUtterance(text);u.lang='zh-TW';u.voice=voices[Number($('#voice-select').value)]||voices[0];u.rate=Number($('#voice-rate').value);u.onerror=e=>{if(!['canceled','interrupted'].includes(e.error))toast('語音暫時無法播放，請檢查裝置語音設定。')};window.speechSynthesis.speak(u)}
function playTone(success){if(!$('#sound-toggle').checked)return;try{audioCtx??=new(window.AudioContext||window.webkitAudioContext)();audioCtx.resume();const o=audioCtx.createOscillator(),gain=audioCtx.createGain();o.connect(gain);gain.connect(audioCtx.destination);o.type='sine';o.frequency.setValueAtTime(success?620:230,audioCtx.currentTime);o.frequency.linearRampToValueAtTime(success?830:180,audioCtx.currentTime+.12);gain.gain.setValueAtTime(.08,audioCtx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audioCtx.currentTime+.2);o.start();o.stop(audioCtx.currentTime+.21)}catch{}}
function showAbout(){
 $('#info-title').textContent='關於找字高手';$('#info-content').innerHTML=`<div class="source-list"><p>三版本・一至六年級<br>115 學年度上、下學期。</p><p>字音、部首與筆畫參考<a href="https://dict.mini.moe.edu.tw/" target="_blank" rel="noopener">教育部國語小字典</a>、<a href="https://dict.concised.moe.edu.tw/" target="_blank" rel="noopener">國語辭典簡編本</a>及<a href="https://pedia.cloud.edu.tw/" target="_blank" rel="noopener">教育百科</a>。</p><p>自訂生字可查《國語小字典》4,310 字與語詞參考，不限目前教材。多音字可在「生字設定」選音。朗讀使用裝置合成語音。</p><p>自由練習版的紀錄保存在此瀏覽器。班級版的學生登入後，練習與任務紀錄會回傳給所屬教師。</p><details><summary>來源與授權</summary><p>預設部件為字形拆分後扣除部首的教學提示，可由老師調整。<a href="component-sources.html" target="_blank" rel="noopener">部件資料與授權</a></p><p>中華民國教育部《國語小字典》（2019_20260929）、《國語辭典簡編本》（2014_20260929）。CC 姓名標示－禁止改作 3.0 臺灣。</p><p>自訂字庫僅使用《國語小字典》；教師修改與官方資料分開儲存。<a href="custom-dictionary-original.json" target="_blank" rel="noopener">字庫原始對照資料</a></p><p><a href="國語小字典公眾授權使用說明.pdf" target="_blank" rel="noopener">小字典使用說明</a>・<a href="國語辭典簡編本公眾授權使用說明.pdf" target="_blank" rel="noopener">簡編本使用說明</a></p><p><a href="https://github.com/ButTaiwan/iansui" target="_blank" rel="noopener">芫荽</a>、<a href="https://github.com/google/fonts/tree/main/ofl/notosanstc" target="_blank" rel="noopener">Noto Sans TC</a>、<a href="https://github.com/justfont/Huninn" target="_blank" rel="noopener">粉圓</a>、<a href="https://github.com/google/fonts/tree/main/ofl/notoseriftc" target="_blank" rel="noopener">思源明體</a> 採 SIL OFL 1.1 授權，可商用。<a href="fonts/Huninn-OFL.txt" target="_blank" rel="noopener">粉圓授權</a>・<a href="fonts/NotoSerifTC-OFL.txt" target="_blank" rel="noopener">明體授權</a>。<a href="fonts/Iansui-OFL.txt" target="_blank" rel="noopener">芫荽授權</a>・<a href="fonts/NotoSansTC-OFL.txt" target="_blank" rel="noopener">Noto 授權</a>。標楷體使用裝置已有字型；無此字型時以芫荽替代。</p></details></div>`;$('#info-dialog').showModal();
}
function getMistakes(record,questions=[]){
 const lessonId=record.lessonId||record.lesson_id||record.config?.lessonId,lesson=resolveLesson(record.config?.mixedLesson||record.config?.customLesson?record.config:lessonId),details=Array.isArray(record.details)?record.details:[],direction=record.direction||record.config?.direction||'character';
 const chars=[...new Set([...(record.wrong||[]),...details.filter(a=>a.correct===false).map(a=>a.char)])];
 return chars.flatMap(char=>{const logs=details.filter(a=>a.char===char),snapshot=logs.find(a=>a.bopomofo),base=questions.find(i=>i.char===char)||lesson?.items.find(i=>i.char===char)||APP_DATA.lessons.flatMap(l=>l.items).find(i=>i.char===char);if(!base)return [];
  const stored=record.config?.overrides?.[char],reading=snapshot?.bopomofo||(questions.length?base.bopomofo:'')||stored?.bopomofo||base.readings.join('／'),over=lessonId?state.overrides[lessonId+':'+char]||{}:{},item={...base,...(stored||{}),bopomofo:reading.includes('／')?'':reading,speech:stored?.speech||base.speech||over.speech||{}};
  return [{item,reading,direction,question:logs[0]?.question||0,choices:[...new Set(logs.filter(a=>a.correct===false).map(a=>a.choice))],answer:logs.find(a=>a.answer)?.answer||(direction==='character'?char:reading),reference:direction==='bopomofo'&&!snapshot&&!questions.length}];
 });
}
function mistakeCards(mistakes){return mistakes.map((m,n)=>`<article class="mistake-card"><div class="review-correct"><small>${m.question?'第 '+m.question+' 題・':''}${m.reference?'參考讀音':'正確答案'}</small><div class="review-word"><strong>${esc(m.item.char)}</strong><span class="review-bpm">${renderZhuyin(m.reading)}</span><button class="small-btn" data-mistake-speech="${n}" ${!m.item.bopomofo?'disabled':''}>試聽</button></div></div><div class="review-choice"><small>你的選擇</small>${m.choices.length?`<div class="review-selected ${m.direction==='bopomofo'?'phonetic':''}">${m.choices.map(c=>m.direction==='bopomofo'?renderZhuyin(c):esc(c)).join('<span class="review-separator">、</span>')}</div>`:'<p class="tiny">舊紀錄未保留選項。</p>'}</div></article>`).join('')}
function showMistakeReview(record,questions=[],onBack){
 const mistakes=getMistakes(record,questions);$('#info-title').textContent='複習這些字';$('#info-content').innerHTML=mistakes.length?`<div class="mistake-cards">${mistakeCards(mistakes)}</div>`:'<p>這次沒有錯題。</p>';
 $$('[data-mistake-speech]').forEach(b=>b.onclick=()=>speakItem(mistakes[Number(b.dataset.mistakeSpeech)].item,true));
 if(onBack){$('#info-content').insertAdjacentHTML('beforeend','<button id="review-back" class="small-btn">回到學習紀錄</button>');$('#review-back').onclick=onBack}
 if(mistakes.length){$('#info-content').insertAdjacentHTML('beforeend','<button id="review-play" class="primary">錯題回顧</button>');$('#review-play').onclick=()=>{$('#info-dialog').close();retryMistakes(record,questions)}}
 if(!$('#info-dialog').open)$('#info-dialog').showModal();
}
function retryMistakes(record,questions=[]){
 const mistakes=getMistakes(record,questions);if(!mistakes.length)return;
 if(questions.length){restartGame(questions.filter(i=>mistakes.some(m=>m.item.char===i.char)),true);return}
 const lesson=resolveLesson(record.config?.mixedLesson||record.config?.customLesson?record.config:(record.lessonId||record.lesson_id));if(!lesson){toast('找不到複習教材。');return}
 if($('#game-dialog').open)$('#game-dialog').close();
 state.lesson=lesson;state.pub=lesson.publisher;state.grade=lesson.grade;state.selected=new Set(mistakes.map(m=>m.item.char));
 const direction=record.direction||record.config?.direction||'character';$(`[name=direction][value=${direction}]`).checked=true;$('[name=mode][value=practice]').checked=true;$('#grid-size').value=String(record.size||record.config?.size||4);$$('[name=hint]').forEach(e=>e.checked=e.value==='bopomofo');
 if(record.config?.readout)$('#readout-mode').value=record.config.readout==='context'?'context':'single';if(Number(record.config?.rate)>=.5&&Number(record.config?.rate)<=1.4)$('#voice-rate').value=record.config.rate;if(typeof record.config?.voice==='boolean')$('#voice-toggle').checked=record.config.voice;
 updateDirectionUI();startGame(mistakes.map(m=>m.item),true);const taskId=record.taskId||record.task_id;if(taskId){state.game.taskId=taskId;state.game.taskVersion=record.taskVersion||record.config?.taskVersion||'initial';if(typeof classroom!=='undefined')classroom.activeTask={id:taskId,config:record.config||{}}}
}
function showHistory(){const records=state.records.filter(r=>!r.studentId&&!r.taskId&&!r.task_id);$('#info-title').textContent='學習紀錄';$('#info-content').innerHTML=`<p class="subtle">最近 100 回，只保存在此瀏覽器。</p>${records.length?records.map((r,n)=>`<div class="record"><strong>正確率 ${accuracy(r.firstCorrect??r.first_correct,r.total)}</strong><b>${esc(r.label)}</b><br><small>${esc(new Date(r.date).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}))}・${r.mode==='challenge'?'挑戰':'練習'}・${r.direction==='bopomofo'?'找注音':'找國字'}${r.review?'・錯字複習':''}・${r.completed?'完成':'中途結算'}</small>${r.wrong.length?`<div class="record-review"><small>再練習：${esc(r.wrong.join('、'))}</small><button class="small-btn" data-history-review="${n}">複習這些字</button></div>`:''}</div>`).join(''):'<p class="empty">尚無紀錄。</p>'}`;$$('[data-history-review]').forEach(b=>b.onclick=()=>showMistakeReview(records[Number(b.dataset.historyReview)],[],showHistory));if(!$('#info-dialog').open)$('#info-dialog').showModal()}

function downloadBlob(data,name,type){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000)}
async function importSettings(e){try{const file=e.target.files[0];if(!file)return;if(file.size>1000000)throw Error('設定檔過大');const data=JSON.parse(await file.text());if(data.format!=='findword115-v1'||typeof data.overrides!=='object'||!data.overrides)throw Error('設定檔格式不符');let n=0;for(const [key,value]of Object.entries(data.overrides)){const pos=key.lastIndexOf(':'),l=APP_DATA.lessons.find(x=>x.id===key.slice(0,pos)),ch=key.slice(pos+1),base=l?.items.find(i=>i.char===ch);if(!base||!value||typeof value!=='object')continue;const clean={};if(typeof value.bopomofo==='string'&&(value.bopomofo===''||base.readings.includes(value.bopomofo)))clean.bopomofo=value.bopomofo;if(typeof value.component==='string')clean.component=singleComponent(value.component);if(typeof value.context==='string'&&value.context.includes(ch))clean.context=value.context.slice(0,30);if(value.speech&&typeof value.speech==='object')clean.speech=Object.fromEntries(Object.entries(value.speech).filter(([r,v])=>base.readings.includes(r)&&typeof v==='string').map(([r,v])=>[r,singleComponent(v)]));state.overrides[key]=clean;n++}writeStore('fw115-teacher-v1',state.overrides);renderTeacherTable();toast(`已匯入 ${n} 筆教師設定。`)}catch(err){toast('無法匯入：'+err.message)}finally{e.target.value=''}}
function worksheetLessonForConfig(config){
 const base=resolveLesson(config);if(!base||!Array.isArray(base.items))return null;
 const wanted=Array.isArray(config?.chars)&&config.chars.length?new Set(config.chars):new Set(base.items.map(i=>i.char));
 const items=base.items.filter(item=>wanted.has(item.char)).map(item=>{const over=config?.overrides?.[item.char]||{};return {...item,...over,speech:{...(item.speech||{}),...(over.speech||{})}}});
 return {...base,items,chars:items.map(i=>i.char)};
}
function worksheetFilename(text){return String(text||'學習單').replace(/[\\/:*?"<>|]/g,'・').replace(/\s+/g,'').slice(0,120)}
function worksheetQuestionsForConfig(lesson,config){
 const types=Array.isArray(config?.hints)&&config.hints.length?config.hints:['bopomofo'];
 const previous={lesson:state.lesson,pub:state.pub,grade:state.grade,overrides:state.overrides};
 state.lesson=lesson;state.pub=lesson.publisher||state.pub;state.grade=Number(lesson.grade)||state.grade;state.overrides={};
 try{return lesson.items.map(item=>({item,hints:hintsFor(item,types),choices:makeChoices(item,4,types)}))}
 finally{state.lesson=previous.lesson;state.pub=previous.pub;state.grade=previous.grade;state.overrides=previous.overrides}
}
function downloadWorksheetForConfig(config,type){
 const lesson=worksheetLessonForConfig(config);if(!lesson?.items?.length){toast('這個任務目前沒有可下載的生字。');return false}
 const questions=worksheetQuestionsForConfig(lesson,config),range=lesson.custom?'自訂教材':`${lesson.publisher}${gradeNames[lesson.grade]}${lesson.semester===2?'下':'上'}`;
 const lessonPart=lesson.custom?'':`第${lesson.number}課_`,base=`${lesson.year===114?'114下':lesson.semester===2?'115下':'115上'}_${range}_${lessonPart}${lesson.title}_${type==='choice'?'選擇題':'手寫'}學習單`,title=worksheetFilename(base);
 downloadBlob(makeWorksheet({title,lesson,questions,type}),title+'.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document');toast('學習單已下載，內附教師答案。');return true;
}
function showWorksheetDownload(config,label=''){
 const dialog=$('#info-dialog');if(!dialog)return;
 $('#info-title').textContent='下載學習單';$('#info-content').innerHTML=`<p>${esc(label||'請選擇學習單格式。')}</p><div class="class-tools"><button class="primary" data-worksheet-type="choice">選擇題 .docx</button><button class="small-btn" data-worksheet-type="writing">手寫 .docx</button><button class="small-btn" data-close-worksheet>取消</button></div>`;
 $$('[data-worksheet-type]').forEach(button=>button.onclick=()=>{downloadWorksheetForConfig(config,button.dataset.worksheetType);if(dialog.open)dialog.close()});$('[data-close-worksheet]').onclick=()=>dialog.close();if(!dialog.open)dialog.showModal();
}
function exportWorksheet(type){if(!validateSetup())return;const items=selectedItems(),hints=$$('[name=hint]:checked').map(e=>e.value),config={lessonId:state.lesson.id,...(state.lesson.custom?{customLesson:{...state.lesson,items:items.map(i=>({...i}))}}:{}),chars:items.map(i=>i.char),direction:getDirection(),hints,overrides:Object.fromEntries(items.map(i=>[i.char,{bopomofo:i.bopomofo,context:i.context,component:i.component,speech:i.speech}]))};downloadWorksheetForConfig(config,type)}
window.addEventListener('DOMContentLoaded',init);
