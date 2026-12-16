// 해시계 파일럿 화면. SDK 없이 Supabase Auth·RPC를 직접 부른다. 권한 판정은 모두 DB 함수(hs_*)가 한다.
const $=id=>document.getElementById(id);
const KEY='haesigye-session';
let config,session,me;
const sections=['loading','login','apply','setpw','waiting','home','admin'];
const MESSAGES={
 LOGIN_REQUIRED:'로그인이 필요합니다.',NOT_APPROVED:'아직 승인되지 않았습니다.',FORBIDDEN:'관리자만 할 수 있습니다.',
 LOW_ACCURACY:'위치가 정확하지 않아요. 창가나 건물 밖에서 다시 시도해 주세요.',INVALID_LOCATION:'위치를 읽지 못했습니다.',
 NO_SITE:'등록된 근무지가 없습니다. 관리자에게 알려 주세요.',NO_CLOCK_IN:'20시간 안에 출근한 기록이 없어 퇴근을 저장하지 않았어요. 지난날 퇴근은 달력에서 「출퇴근 고치기」로 적어 주세요.',
 CONSENT_REQUIRED:'위치정보 동의가 필요합니다.',INVALID_INPUT:'입력 내용을 확인해 주세요.',RATE_LIMITED:'신청이 많습니다. 잠시 후 다시 시도해 주세요.',
 REASON_REQUIRED:'사유를 적어 주세요.',SELF_DECISION:'본인 상태는 바꿀 수 없습니다.',HAS_ACCOUNT:'이 이메일은 이미 사내 로그인 계정이 있어 링크를 만들지 않습니다. 기존 비밀번호로 로그인하거나, 다른 앱 초대를 먼저 수락하게 해 주세요.',
 NOT_INVITABLE:'승인된 사람에게만 링크를 만들 수 있습니다.',LINK_FAILED:'링크를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.',
 GEO_DENIED:'위치 사용이 허용되지 않았습니다. 휴대폰 설정 > 브라우저 > 위치에서 「허용」으로 바꾼 뒤 다시 시도해 주세요.',
 NET_UNKNOWN:'접속한 인터넷 주소를 읽지 못했습니다. 잠시 후 다시 시도해 주세요.',NET_TAKEN:'이 인터넷은 이미 다른 근무지에 등록돼 있습니다. 그 근무지에서 먼저 해제해 주세요.',
 OFFNET:'회사 인터넷에 연결된 PC가 아니에요. 회사 인터넷에 연결한 뒤 다시 시도하거나, 휴대폰으로 열어 주세요.',
 NO_CANDIDATE:'퇴근 후보가 없거나 이미 퇴근이 기록된 날입니다.',PC_LIMIT:'PC는 5대까지 연결할 수 있습니다. 쓰지 않는 PC의 연결을 해제해 주세요.',
 NO_GEO:'이 브라우저는 위치를 지원하지 않습니다.',GEO_FAILED:'위치를 찾지 못했습니다. 잠시 후 다시 시도해 주세요.'
};
class ApiError extends Error{constructor(code,status){super(code);this.code=code;this.status=status;}}
const say=e=>MESSAGES[e?.code]||MESSAGES[e?.message]||(e?.status===400&&/invalid_grant|invalid_credentials|Invalid login/i.test(e?.message||'')?'이메일 또는 비밀번호가 맞지 않습니다.':'연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
function notice(text,error=false){$('notice').textContent=text||'';$('notice').classList.toggle('error',!!error);}
function show(name){for(const s of sections)$(s).hidden=s!==name;$('logout').hidden=!session||name==='login'||name==='apply';window.scrollTo(0,0);}
const fmtTime=t=>t?new Date(t).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Seoul'}):'—';
const fmtDay=d=>{const [y,m,dd]=String(d).split('-');const w='일월화수목금토'[new Date(Date.UTC(+y,+m-1,+dd)).getUTCDay()];return `${+m}월 ${+dd}일 (${w})`;};
const todayKST=()=>new Date(Date.now()+9*3600e3).toISOString().slice(0,10);

// ── 세션 ──
// 자동 로그인: 로그인은 이 기기(localStorage)에 남기고, 다시 열면 저장된 갱신 토큰으로 이어간다. 로그아웃하면 지운다.
// (bazbio.github.io의 다른 앱 페이지와 같은 출처라 그 페이지 스크립트도 읽을 수 있다 — 12-13 이사 요청으로 편의를 택함. 공용 PC는 로그아웃 안내.)
function save(v){if(v&&!v.expires_at)v.expires_at=Math.floor(Date.now()/1000)+Number(v.expires_in||3600);session=v;try{sessionStorage.removeItem(KEY);v?localStorage.setItem(KEY,JSON.stringify(v)):localStorage.removeItem(KEY);}catch{}}
function load(){try{return JSON.parse(localStorage.getItem(KEY)||sessionStorage.getItem(KEY)||'null');}catch{return null;}}
async function auth(path,body,method='POST',token){
 const r=await fetch(config.supabaseUrl+path,{method,headers:{apikey:config.publishableKey,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'});
 const data=await r.json().catch(()=>({}));
 if(!r.ok)throw new ApiError(data.error_code||data.msg||data.error_description||data.message||'AUTH_FAILED',r.status);
 return data;
}
async function fresh(){
 if(!session)return null;
 const stored=load();if(stored?.user?.id&&stored.user.id===session.user?.id&&stored.expires_at>session.expires_at)session=stored; // 다른 탭이 먼저 갱신한 토큰
 if(session.expires_at-60>Date.now()/1000)return session.access_token;
 try{save(await auth('/auth/v1/token?grant_type=refresh_token',{refresh_token:session.refresh_token}));return session.access_token;}
 catch(e){if(e.status&&e.status<500)save(null);throw e;}
}
async function rpc(name,args={},{anon=false}={}){
 const token=anon?null:await fresh();
 const r=await fetch(config.supabaseUrl+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:config.publishableKey,Authorization:'Bearer '+(token||config.publishableKey),'Content-Type':'application/json'},body:JSON.stringify(args),cache:'no-store'});
 const data=await r.json().catch(()=>null);
 if(!r.ok){const code=String(data?.message||'').match(/[A-Z_]{4,}/)?.[0]||'FAILED';throw new ApiError(code,r.status);}
 return data;
}

// ── 위치 ──
function position(){
 return new Promise((resolve,reject)=>{
  if(!navigator.geolocation)return reject(new ApiError('NO_GEO'));
  navigator.geolocation.getCurrentPosition(p=>resolve(p.coords),e=>reject(new ApiError(e.code===1?'GEO_DENIED':'GEO_FAILED')),{enableHighAccuracy:true,timeout:15000,maximumAge:0});
 });
}
const geoMessage=say;

// ── 출퇴근 ──
const mobile=navigator.userAgentData?.mobile??/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
// 이 방법으로는 확인하지 못했다는 뜻의 오류. 다른 방법으로 넘어간다.
const SOFT=new Set(['NO_GEO','GEO_DENIED','GEO_FAILED','LOW_ACCURACY','INVALID_LOCATION','NO_SITE']);
async function send(name,args){
 for(let attempt=0;;attempt++){ // 같은 멱등키로 한 번 더 보내도 기록은 하나다
  try{return await rpc(name,args);}
  catch(e){if(attempt||e.status)throw e;}
 }
}
// 퇴근은 화면에 보이던 근무일을 함께 보낸다. 그사이 회사 PC가 새 날 출근을 남겼거나 취소됐으면 서버가 거절한다.
let shownDay=null;
const dayArg=kind=>kind==='퇴근'&&shownDay?{p_day:shownDay}:{};
const OUT_CHANGED=new Set(['DAY_CHANGED','VOIDED','NO_CLOCK_IN']);
async function byGeo(kind,key){
 const c=await position();
 if(!(c.accuracy<=200))throw new ApiError('LOW_ACCURACY');
 return send('hs_clock',{p_kind:kind,p_lat:c.latitude,p_lng:c.longitude,p_accuracy:Math.round(c.accuracy),p_key:key,...dayArg(kind)});
}
const byNet=(kind,key)=>send('hs_clock_net',{p_kind:kind,p_key:key,...dayArg(kind)});
let clocking=false;
async function clock(kind){
 if(clocking)return;clocking=true;
 const key=crypto.randomUUID();
 $('clock-retry').hidden=true;$('clock-out').hidden=true;
 $('clock-state').textContent=mobile?'위치를 확인하고 있어요…':'회사 인터넷인지 확인하고 있어요…';$('clock-detail').textContent='';
 $('clock-card').dataset.state='busy';
 try{
  // 휴대폰은 위치 → 사내 인터넷, PC는 사내 인터넷 → 위치 순서로 확인한다. 어느 쪽이든 하나가 되면 등록된다.
  let r,soft;
  for(const m of mobile?[byGeo,byNet]:[byNet,byGeo]){
   let got;
   try{got=await m(kind,key);}
   catch(e){if(!SOFT.has(e.code))throw e;if(m===byGeo)soft=e;continue;}
   if(got.result==='saved'||got.result==='already'){r=got;break;}
   if(got.result==='out')r=got;
  }
  if(!r)throw (mobile&&soft)||new ApiError('OFFNET');
  if(r.result==='out'){
   $('clock-card').dataset.state='out';
   $('clock-state').textContent=`회사 위치가 아니에요`;
   $('clock-detail').textContent=`가장 가까운 ${r.site}에서 ${r.distance.toLocaleString('ko-KR')}m 떨어져 있어요 (반경 ${r.radius}m 안에서 ${kind}할 수 있어요)`;
   $('clock-retry').hidden=false;$('clock-retry').dataset.kind=kind;
  }else await refresh();
 }catch(e){
  // 누른 것은 퇴근이므로, 상태만 다시 그리고 자동 출근은 하지 않는다.
  if(kind==='퇴근'&&OUT_CHANGED.has(e.code)){try{await refresh(false);}catch{}notice(say(e),true);return;}
  $('clock-card').dataset.state='error';
  $('clock-state').textContent=`${kind}을 등록하지 못했어요`;
  $('clock-detail').textContent=geoMessage(e);
  $('clock-retry').hidden=false;$('clock-retry').dataset.kind=kind;
 }finally{clocking=false;}
}
function renderClock(){
 const card=$('clock-card'),past=me.openDay!==me.today;
 card.dataset.state='done';shownDay=me.openDay||null;
 if(!me.clockIn){
  card.dataset.state='out';$('clock-state').textContent='오늘 출근 기록이 없어요';$('clock-detail').textContent='지난날 퇴근은 달력에서 그날을 눌러 「출퇴근 고치기」로 적어 주세요.';
  $('clock-out').hidden=$('clock-retry').hidden=true;$('clock-in').hidden=false;return;
 }
 if(me.voided&&!past){
  $('clock-state').textContent='오늘 출근은 취소됐어요';$('clock-detail').textContent=me.todayPending?'고치기 요청을 보냈어요. 관리자가 승인하면 반영되고 퇴근도 찍을 수 있어요.':'실제로 출근했다면 달력에서 오늘을 눌러 「출퇴근 고치기」로 시각을 적어 주세요.';
  $('clock-out').hidden=$('clock-in').hidden=$('clock-retry').hidden=true;return;
 }
 const label=past?`${fmtDay(me.openDay)} 근무 · `:'';
 $('clock-state').textContent=me.clockOut?`퇴근 ${fmtTime(me.clockOut)}`:`출근 ${fmtTime(me.clockIn)}`;
 $('clock-detail').textContent=label+(me.clockOut?`출근 ${fmtTime(me.clockIn)} · ${me.site||''}`:`${me.site||''}에서 출근했어요`);
 $('clock-out').hidden=false;$('clock-out').textContent=me.clockOut?'퇴근 다시 찍기':'퇴근하기';
 $('clock-in').hidden=!past||me.voided; // 어제 근무가 아직 열려 있으면 오늘 출근은 직접 누른다
 $('clock-retry').hidden=true;
}
// 자동 출근: 열린 근무(20시간 안 출근)가 없을 때, 또는 지난 근무를 퇴근한 지 4시간이 지났을 때만.
// 자정 넘겨 퇴근한 직후 화면이 새 날 출근을 보내 아침 출근을 막는 일을 피한다.
const autoClockIn=()=>!me.voided&&(!me.clockIn||me.openDay!==me.today&&me.clockOut&&Date.now()-new Date(me.clockOut).getTime()>4*3600e3);
async function refresh(auto){ // false면 상태만 다시 그린다(자동 출근 없음)
 me=await rpc('hs_me');
 if(me.state==='none'){$('waiting-title').textContent='가입 신청 기록이 없어요';$('waiting-text').textContent='로그아웃한 뒤 「가입 신청」을 해 주세요. 신청한 이메일과 로그인한 이메일이 같아야 합니다.';return show('waiting');}
 if(me.state!=='승인'){
  const t={'신청':['승인을 기다리고 있어요','관리자가 확인하면 바로 쓸 수 있어요.'],'거절':['신청이 반려됐어요','관리자에게 사유를 확인한 뒤 다시 신청해 주세요.'],'중지':['사용이 중지됐어요','관리자에게 문의해 주세요.']}[me.state]||['확인이 필요해요',''];
  $('waiting-title').textContent=t[0];$('waiting-text').textContent=t[1];return show('waiting');
 }
 $('me-name').textContent=me.name;$('me-dept').textContent=me.dept;$('me-date').textContent=fmtDay(me.today);
 $('go-admin').hidden=!me.admin;
 show('home');if(currentM==='org'&&innerWidth>=1040)currentM='cal';mtab(currentM);
 renderOutCard();startPing();
 await Promise.all([loadPane(currentM),currentM==='org'?null:loadOrg().catch(e=>notice(say(e),true))]);
 if(auto!==false&&autoClockIn())clock('출근'); // 접속하면 바로 위치를 확인해 출근을 등록한다
 else renderClock();
}

// ── 공통 계산·표시 ──
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids.filter(k=>k!=null&&k!==false));return e;};
const hm=t=>t?new Date(new Date(t).getTime()+9*3600e3).toISOString().slice(11,16):''; // 한국 시각 HH:MM (input 값)
const kstDay=t=>new Date(new Date(t).getTime()+9*3600e3).toISOString().slice(0,10);
const outLabel=(day,t)=>t?(kstDay(t)!==day?'다음날 ':'')+hm(t):'—';
const addDays=(d,k)=>{const t=new Date(d+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+k);return t.toISOString().slice(0,10);};
const addMonth=(m,k)=>{const [y,mm]=m.split('-').map(Number);return new Date(Date.UTC(y,mm-1+k,1)).toISOString().slice(0,10);};
// 근무 시간(분) 추정: 출근~퇴근에서 점심 11:30~12:30과 겹친 시간을 뺀다.
function worked(day,a,b){
 if(!a||!b)return null;a=Date.parse(a);b=Date.parse(b);
 const l1=Date.parse(day+'T11:30:00+09:00'),l2=Date.parse(day+'T12:30:00+09:00');
 return Math.max(0,Math.round((b-a-Math.max(0,Math.min(b,l2)-Math.max(a,l1)))/60000));
}
const fmtHM=min=>min==null?'—':`${Math.floor(min/60)}시간${min%60?` ${min%60}분`:''}`;
const STATE={'대기':'승인 대기','승인':'승인','반려':'반려','취소':'취소'};
const badge=(state,text)=>el('span',{className:'badge s-'+state,textContent:text||STATE[state]||state});
const tripLine=t=>`${t.start}~${t.end} · ${t.place}`+(t.purpose?` · ${t.purpose}`:'')+(t.directIn?' · 직출':'')+(t.directOut?' · 직퇴':'');
const LEAVE_KINDS=['연차','오전반차','오후반차','병가','경조사','공가','기타'];
const leaveLine=v=>v.kind+(v.from!==v.to?` · ${fmtDay(v.from)}~${fmtDay(v.to)}`:'');
const fixLine=f=>f.void?'출근 취소(이날 기록 없음으로)':[f.in?`출근 ${hm(f.in)}`:null,f.out?`퇴근 ${outLabel(f.day,f.out)}`:null].filter(Boolean).join(' · ');
async function act(btn,fn){btn.disabled=true;notice('');try{await fn();}catch(e){notice(say(e),true);}finally{btn.disabled=false;}}
const button=(label,fn,cls='secondary')=>{const b=el('button',{type:'button',className:cls,textContent:label});b.onclick=()=>act(b,fn);return b;};

// ── 직원 메뉴 ──
let currentM='cal'; // 첫 화면은 달력
async function loadPane(t){if(t==='org')await loadOrg();if(t==='today')await loadWeek();if(t==='cal')await loadMyCal();if(t==='trip'){if(!$('trip-day').value)$('trip-day').value=me.today;await loadTrips();}if(t==='pc')await loadPcs();}
// 공휴일: 한국천문연구원 천문우주지식정보 월력 자료(2026: V1.0a 2024-07-25 생성, 2027: V1.0a 2026-06-30 생성)의 「국경일과 공휴일」 표.
// 2026-05-01 근로자의 날은 관공서 공휴일은 아니지만 근로자 유급휴일(근로자의날 제정에 관한 법률)이라 함께 표시한다.
// 2028년부터는 그 해 월력요항이 나오면 더한다. 임시공휴일이 지정되면 여기에 넣는다.
const HOLIDAYS={
 '2026-01-01':'신정','2026-02-16':'설날 연휴','2026-02-17':'설날','2026-02-18':'설날 연휴','2026-03-01':'3·1절','2026-03-02':'대체공휴일',
 '2026-05-01':'근로자의 날','2026-05-05':'어린이날','2026-05-24':'부처님오신날','2026-05-25':'대체공휴일','2026-06-03':'지방선거일','2026-06-06':'현충일',
 '2026-07-17':'제헌절','2026-08-15':'광복절','2026-08-17':'대체공휴일','2026-09-24':'추석 연휴','2026-09-25':'추석','2026-09-26':'추석 연휴',
 '2026-10-03':'개천절','2026-10-05':'대체공휴일','2026-10-09':'한글날','2026-12-25':'성탄절',
 '2027-01-01':'신정','2027-02-06':'설날 연휴','2027-02-07':'설날','2027-02-08':'설날 연휴','2027-02-09':'대체공휴일','2027-03-01':'3·1절',
 '2027-05-01':'노동절','2027-05-03':'대체공휴일','2027-05-05':'어린이날','2027-05-13':'부처님오신날','2027-06-06':'현충일',
 '2027-07-17':'제헌절','2027-07-19':'대체공휴일','2027-08-15':'광복절','2027-08-16':'대체공휴일','2027-09-14':'추석 연휴','2027-09-15':'추석','2027-09-16':'추석 연휴',
 '2027-10-03':'개천절','2027-10-04':'대체공휴일','2027-10-09':'한글날','2027-10-11':'대체공휴일','2027-12-25':'성탄절','2027-12-27':'대체공휴일'};
function mtab(name){currentM=name;$('home').dataset.m=name;for(const b of document.querySelectorAll('[data-mtab]'))b.setAttribute('aria-selected',String(b.dataset.mtab===name));for(const p of document.querySelectorAll('[data-mpane]'))p.hidden=p.dataset.mpane!==name;}
async function loadWeek(){
 const today=me.today,dow=(new Date(today+'T00:00:00Z').getUTCDay()+6)%7; // 월=0
 const [records,month]=await Promise.all([rpc('hs_my_records',{p_days:dow+1}),rpc('hs_my_month',{p_month:today})]);
 const by=new Map(records.map(r=>[r.day,r]));let total=0;
 const rows=[];
 for(let i=0;i<=dow;i++){
  const d=addDays(today,i-dow),r=by.get(d),w=r?worked(d,r.in,r.out):null;if(w)total+=w;
  rows.push(el('li',{className:r?'':'muted'},el('span',{textContent:fmtDay(d)+(HOLIDAYS[d]?` · ${HOLIDAYS[d]}`:'')}),el('span',{textContent:r?`${hm(r.in)||'—'} → ${outLabel(d,r.out)}`+(w!=null?` · ${fmtHM(w)}`:'')+(r.fixed?' · 고침':''):'기록 없음'})));
 }
 $('my-records').replaceChildren(...rows.reverse());
 $('week-total').textContent=fmtHM(total);
 $('week-left').textContent=total>=52*60?' · 주 52시간을 넘었어요':` · 52시간까지 ${fmtHM(52*60-total)}`;
 const trips=month.trips.filter(t=>t.day===today&&(t.state==='대기'||t.state==='승인'));
 $('today-trips').replaceChildren(...(trips.length?[el('h2',{textContent:'오늘 외근'}),el('ul',{className:'items'},...trips.map(t=>el('li',{},el('div',{className:'who'},el('b',{textContent:tripLine(t)}),badge(t.state)))))]:[]));
}

// 외근 시각: 끝이 시작보다 늦어야 한다. 브라우저 시각 칸의 「오전 12:00」은 자정(00:00)이라 정오로 잘못 넣는 일이 잦다(12-14 실제 사례).
function tripTimeCheck(start,end){if(start&&end&&end<=start)throw new ApiError(end==='00:00'?'TRIP_MIDNIGHT':'TRIP_TIME');}
// ── 퇴근 후보 ──
// 퇴근을 안 찍은 날, 회사 PC 종료·절전 기록이나 해시계 마지막 사용 시각을 후보로 보여 주고 본인이 확인하면 바로 확정한다(서버가 후보를 다시 계산한다).
const candSource=c=>c.source==='PC'?`회사 PC ${c.kind} 기록`:'해시계 마지막 사용 시각';
function renderOutCard(){
 const list=(me.outCandidates||[]).filter(c=>c.day<me.today).sort((a,b)=>a.day<b.day?-1:1).slice(0,3),card=$('out-card');
 card.hidden=!list.length;if(!list.length)return card.replaceChildren();
 card.replaceChildren(el('h3',{textContent:'퇴근을 안 찍은 날이 있어요'}),...list.map(c=>el('div',{className:'row'},
  el('div',{},el('b',{textContent:`${fmtDay(c.day)} 퇴근 ${outLabel(c.day,c.at)}`}),
   el('p',{className:'muted small',textContent:candSource(c)+(c.kind==='절전'?' · 자동 절전이면 실제보다 늦게 찍혔을 수 있어요':'')})),
  el('div',{className:'actions'},button('맞아요',()=>confirmOut(c.day),'primary'),button('시각 고치기',()=>openDay(c.day))))));
}
async function confirmOut(day){
 const r=await rpc('hs_out_confirm',{p_day:day});
 notice(`${fmtDay(day)} 퇴근을 확정했습니다 (${outLabel(day,r.out)}).`);
 me=await rpc('hs_me');renderOutCard();
 if(currentM==='cal')await loadMyCal(day,day);
}
async function openDay(day){peer=null;mtab('cal');await loadMyCal(day,day);$('my-cal').scrollIntoView({block:'start'});}
// 해시계 사용 기록: 화면이 보이는 동안 10분마다, 창을 가릴 때 한 번(마지막 사용 시각 = 퇴근 후보).
let pingTimer=null;
function startPing(){
 if(pingTimer)return;
 const go=()=>{if(session&&me?.state==='승인'&&document.visibilityState==='visible')rpc('hs_ping').catch(()=>{});};
 go();pingTimer=setInterval(go,10*60e3);
 document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible')return go();
  if(!session||me?.state!=='승인'||!(session.expires_at>Date.now()/1000+30))return;
  fetch(config.supabaseUrl+'/rest/v1/rpc/hs_ping',{method:'POST',keepalive:true,headers:{apikey:config.publishableKey,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:'{}'}).catch(()=>{});
 });
}

// ── PC 연결 ──
const fmtWhen=t=>t?`${fmtDay(kstDay(t))} ${hm(t)}`:'—';
// 종료 기록 보고가 되는 것과 자동 출근이 되는 것은 다르다. 확인된 것만 된다고 적는다.
const STALE=4; // 며칠째 신호가 없으면 「정상」이라 하지 않는다(주말+하루, 임의로 정한 값)
function pcClockState(p,now=Date.now()){
 const days=t=>Math.floor((now-Date.parse(t))/864e5);
 if(!p.lastReport)return ['대기','설치 파일을 실행하면 시작됩니다'];
 if(!p.version)return ['반려','자동 출근 안 됨 · 옛 프로그램이에요. 위에서 다시 연결한 뒤 이 연결은 해제해 주세요'];
 if(days(p.lastReport)>=STALE)return ['대기',`${days(p.lastReport)}일째 신호가 없어요. 지금 쓰고 있는 PC라면 위에서 다시 연결해 주세요`];
 if(p.watch===false)return ['반려','자동 출근 안 됨 · 이 PC의 보안 설정이 막고 있어요. 해시계를 열어 출근해 주세요'];
 if(p.clockFailed)return ['반려','자동 출근 안 됨 · 출근 등록이 서버에 닿지 못했어요. 해시계를 열어 출근해 주세요'];
 if(!p.clockTriedAt)return ['대기','자동 출근 준비됨 · 아직 시도한 적이 없어요'];
 const when=` (${fmtWhen(p.clockTriedAt)})`;
 if(!p.onNet)return ['반려',`자동 출근 안 됨 · 등록된 회사 인터넷이 아니었어요${when}. 회사 안이라면 관리자에게 사내 인터넷 등록을 요청해 주세요`];
 if(days(p.clockTriedAt)>=STALE)return ['대기',`${days(p.clockTriedAt)}일째 출근을 확인하지 않았어요. 지금 쓰고 있는 PC라면 위에서 다시 연결해 주세요`];
 if(p.clockResult==='open_shift')return ['대기',`어제 근무가 열려 있어 오늘 출근을 넣지 않았어요${when}. 어제 퇴근을 확인해 주세요`];
 return ['승인',`자동 출근 켜짐${when}`];
}
async function loadPcs(){
 const list=await rpc('hs_pc_list');
 $('my-pcs').replaceChildren(...(list.length?list.map(p=>el('li',{},
  el('div',{className:'who'},el('b',{textContent:p.name}),el('span',{className:'muted small',textContent:p.lastReport?'마지막 보고 '+fmtWhen(p.lastReport):'아직 보고 없음'})),
  el('p',{className:'muted small',textContent:'연결 '+fmtWhen(p.createdAt)+(p.lastSignal?' · 마지막 종료·절전 '+fmtWhen(p.lastSignal):'')}),
  (([s,t])=>el('p',{className:'small pc-state'},badge(s,s==='승인'?'정상':s==='반려'?'확인 필요':'대기'),' '+t))(pcClockState(p)),
  el('div',{className:'actions'},button('연결 해제',async()=>{if(!confirm(`「${p.name}」 연결을 해제할까요? 그 PC의 프로그램은 더 보내지 못합니다.`))return;await rpc('hs_pc_revoke',{p_id:p.id});notice('연결을 해제했습니다.');await loadPcs();})))):
  [el('li',{className:'muted',textContent:'연결된 PC가 없습니다.'})]));
}
// 설치 파일(.cmd): 연결 키를 config.json에 쓰고, 에이전트를 내려받아 시작프로그램에 등록한다. 관리자 권한이 필요 없다. ASCII만 쓴다.
function setupCmd(token){
 const agentUrl=new URL('agent.ps1?v=2026121701',location.href).href;
 const cfg=JSON.stringify({url:config.supabaseUrl,key:config.publishableKey,token});
 if(!/^[\x20-\x7e]+$/.test(cfg+agentUrl)||/[%&|<>^!"']/.test(agentUrl)||/[%&|<>^!']/.test(cfg))throw new ApiError('INVALID_INPUT');
 return ['@echo off','setlocal','set "HS_DIR=%LOCALAPPDATA%\\Haesigye"','if not exist "%HS_DIR%" mkdir "%HS_DIR%"',
  '> "%HS_DIR%\\config.json" echo '+cfg,
  `powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol='Tls12'; Invoke-WebRequest -UseBasicParsing -Uri '${agentUrl}' -OutFile ($env:LOCALAPPDATA+'\\Haesigye\\agent.ps1')"`,
  'if errorlevel 1 goto fail','powershell -NoProfile -ExecutionPolicy Bypass -File "%HS_DIR%\\agent.ps1" -Install','echo.','pause','exit /b 0',
  ':fail','echo Could not download the Haesigye PC agent. Check the internet connection and run this file again.','pause','exit /b 1',''].join('\r\n');
}
// 달력. mode: 'me'(본인) | 'admin'(관리자가 직원 한 명을 본다)
function calendar(box,data,{mode,reload,member}){
 const [y,m]=data.month.split('-').map(Number);
 const first=new Date(Date.UTC(y,m-1,1)).getUTCDay(),last=new Date(Date.UTC(y,m,0)).getUTCDate();
 const days=new Map(data.days.map(d=>[d.day,d]));
 const tripsOn=d=>data.trips.filter(t=>t.day===d);
 const fixesOn=d=>data.fixes.filter(f=>f.day===d);
 const leavesOn=d=>(data.leaves||[]).filter(v=>v.from<=d&&d<=v.to&&live(v));
 const cands=new Map((data.outCandidates||[]).filter(c=>c.day<data.today).map(c=>[c.day,c]));
 let total=0,worked_=0;for(const d of data.days){if(d.in)worked_++;const w=worked(d.day,d.in,d.out);if(w)total+=w;}
 const head=el('div',{className:'cal-head'},
  button('‹',()=>reload(addMonth(data.month,-1)),'nav'),
  el('b',{textContent:`${y}년 ${m}월`+(data.name?` · ${data.name}`:'')}),
  button('›',()=>reload(addMonth(data.month,1)),'nav'));
 const sum=el('p',{className:'cal-sum',textContent:`출근 ${worked_}일 · 근무 ${fmtHM(total)} · 외근 ${data.trips.filter(t=>t.state==='승인').length}건`+((data.leaves||[]).some(v=>v.state==='승인')?` · 휴가 ${(data.leaves||[]).filter(v=>v.state==='승인').length}건`:'')+(data.fixes.some(f=>f.state==='대기')?` · 고치기 대기 ${data.fixes.filter(f=>f.state==='대기').length}건`:'')});
 const grid=el('div',{className:'cal',role:'grid'});
 for(const w of '일월화수목금토')grid.append(el('div',{className:'cal-wd',textContent:w}));
 for(let i=0;i<first;i++)grid.append(el('div',{className:'cal-blank'}));
 const detail=el('div',{className:'cal-detail'},el('p',{className:'muted small',textContent:mode==='peer'?'날짜를 누르면 그날 출퇴근·외근·휴가를 볼 수 있어요.':'날짜를 누르면 그날 출퇴근·외근·휴가를 보고 고칠 수 있어요.'}));
 let picked=null;
 const pick=(d,cell)=>{picked?.classList.remove('picked');picked=cell;cell.classList.add('picked');dayDetail(detail,data,d,{mode,reload,member});};
 let initial=null;
 function live(t){return t.state==='대기'||t.state==='승인';}
 for(let n=1;n<=last;n++){
  const d=`${data.month.slice(0,7)}-${String(n).padStart(2,'0')}`,r=days.get(d),wd=(first+n-1)%7;
  const trips=tripsOn(d).filter(live),pend=fixesOn(d).some(f=>f.state==='대기'),leaves=leavesOn(d);
  const missing=r?.in&&!r.out&&d<data.today,hol=HOLIDAYS[d];
  const cell=el('button',{type:'button',className:'cal-day'+(wd===0||hol?' sun':wd===6?' sat':'')+(d===data.today?' today':'')+(d>data.today?' future':'')},
   el('span',{className:'top'},el('span',{className:'n',textContent:n}),hol?el('span',{className:'hol',textContent:hol}):null),
   r?.in?el('span',{className:'t'},el('em',{textContent:'출근 '}),hm(r.in)):null,
   r?.out?el('span',{className:'t'},el('em',{textContent:'퇴근 '}),outLabel(d,r.out).replace('다음날 ','+')):missing?el('span',{className:'t warn',textContent:'퇴근?'}):null,
   missing&&!r?.out&&cands.get(d)?el('span',{className:'t cand',title:'퇴근 후보'},el('em',{textContent:'후보 '}),outLabel(d,cands.get(d).at).replace('다음날 ','+')):null,
   ...leaves.slice(0,1).map(v=>el('span',{className:'leave-text'+(v.state==='대기'?' pending':''),textContent:v.kind+(v.state==='대기'?' (대기)':'')})),
   ...trips.slice(0,2).map(t=>el('span',{className:'trip-text'},el('b',{textContent:`${t.start.slice(0,5)}~${t.end.slice(0,5)}`}),' '+t.place)),
   el('span',{className:'marks'},leaves.length?el('i',{className:'m-leave',title:'휴가',textContent:'휴'}):null,trips.length?el('i',{className:'m-trip',title:'외근',textContent:'외'}):null,pend?el('i',{className:'m-fix',title:'고치기 대기',textContent:'정'}):null,r?.fixed?el('i',{className:'m-fixed',title:'고친 기록',textContent:'✎'}):null));
  cell.setAttribute('aria-label',fmtDay(d)+(hol?` ${hol}`:'')+(r?.in?` 출근 ${hm(r.in)}`:'')+(r?.out?` 퇴근 ${outLabel(d,r.out)}`:'')+(trips.length?` 외근 ${trips.length}건`:'')+(leaves.length?` 휴가 ${leaves.map(v=>v.kind).join(',')}`:''));
  cell.onclick=()=>pick(d,cell);
  grid.append(cell);
  if(d===data.today||(!initial&&n===1))initial=[d,cell];
 }
 box.replaceChildren(head,sum,el('div',{className:'cal-wrap'},grid,detail));
 if(box.dataset.keep&&box.dataset.keep.slice(0,7)===data.month.slice(0,7)){const i=[...grid.querySelectorAll('.cal-day')][Number(box.dataset.keep.slice(8))-1];if(i)return pick(box.dataset.keep,i);}
 if(initial&&data.today.slice(0,7)===data.month.slice(0,7))pick(...initial);
}

function dayDetail(box,data,d,{mode,reload,member}){
 const r=data.days.find(x=>x.day===d),fixes=data.fixes.filter(f=>f.day===d),trips=data.trips.filter(t=>t.day===d);
 const leaves=(data.leaves||[]).filter(v=>v.from<=d&&d<=v.to);
 const kids=[el('h3',{textContent:fmtDay(d)},HOLIDAYS[d]?el('span',{className:'hol-tag',textContent:HOLIDAYS[d]}):null)];
 const w=r?worked(d,r.in,r.out):null;
 const changed=(a,b)=>r?.fixed&&a&&hm(a)!==hm(b);
 kids.push(el('dl',{className:'kv'},
  el('dt',{textContent:'출근'}),el('dd',{textContent:r?.in?hm(r.in)+(changed(r.in,r.rawIn)?` (고침 · 원래 ${hm(r.rawIn)||'없음'})`:''):'기록 없음'}),
  el('dt',{textContent:'퇴근'}),el('dd',{textContent:r?.out?outLabel(d,r.out)+(changed(r.out,r.rawOut)?` (고침 · 원래 ${r.rawOut?outLabel(d,r.rawOut):'없음'})`:''):'기록 없음'}),
  el('dt',{textContent:'근무'}),el('dd',{textContent:w!=null?fmtHM(w):'—'}),
  ...leaves.filter(v=>mode==='peer'&&live(v)).flatMap(v=>[el('dt',{textContent:'휴가'}),el('dd',{textContent:leaveLine(v)+(v.state==='대기'?' (승인 대기)':'')})]),
  r?.site?el('dt',{textContent:'확인'}):null,r?.site?el('dd',{textContent:`${r.site} · ${METHOD[r.method]||''}`}):null));
 if(fixes.length){
  kids.push(el('h4',{textContent:'고치기 기록'}),el('ul',{className:'items'},...fixes.map(f=>{
   const li=el('li',{},el('div',{className:'who'},el('b',{textContent:fixLine(f)}),badge(f.state)),
    el('p',{className:'muted small',textContent:(f.byAdmin?'관리자 입력 · ':'')+`사유: ${f.reason}`+(f.decisionReason?` · 처리: ${f.decisionReason}`:'')}));
   const actions=el('div',{className:'actions'});
   if(mode==='me'&&f.state==='대기'&&!f.byAdmin)actions.append(button('요청 취소',async()=>{await rpc('hs_fix_cancel',{p_id:f.id});notice('고치기 요청을 취소했습니다.');await reload(data.month,d);}));
   if(mode==='admin'&&f.state==='대기'){
    actions.append(button('승인',async()=>{await rpc('hs_admin_fix_decide',{p_id:f.id,p_decision:'승인'});notice('승인했습니다.');await reload(data.month,d);},'primary'));
    actions.append(button('반려',async()=>{const why=prompt('반려 사유');if(!why)return;await rpc('hs_admin_fix_decide',{p_id:f.id,p_decision:'반려',p_reason:why});await reload(data.month,d);}));
   }
   if(actions.childElementCount)li.append(actions);
   return li;
  })));
 }
 if(leaves.length&&mode!=='peer'){
  kids.push(el('h4',{textContent:'휴가'}),el('ul',{className:'items'},...leaves.map(v=>{
   const li=el('li',{className:live(v)?'':'off'},el('div',{className:'who'},el('b',{textContent:leaveLine(v)}),badge(v.state)),
    v.reason||v.decisionReason?el('p',{className:'muted small',textContent:[v.reason?`사유: ${v.reason}`:'',v.decisionReason?`처리: ${v.decisionReason}`:''].filter(Boolean).join(' · ')}):null);
   if(mode==='me'&&live(v))li.append(el('div',{className:'actions'},button('휴가 취소',async()=>{if(!confirm('이 휴가를 취소할까요?'))return;await rpc('hs_leave_cancel',{p_id:v.id});notice('휴가를 취소했습니다.');await reload(data.month,d);})));
   if(mode==='admin'&&v.state==='대기')li.append(el('div',{className:'actions'},
    button('승인',async()=>{await rpc('hs_admin_leave_decide',{p_id:v.id,p_decision:'승인'});await reload(data.month,d);},'primary'),
    button('반려',async()=>{const why=prompt('반려 사유');if(!why)return;await rpc('hs_admin_leave_decide',{p_id:v.id,p_decision:'반려',p_reason:why});await reload(data.month,d);})));
   return li;
  })));
 }
 if(trips.length){
  kids.push(el('h4',{textContent:'외근'}),el('ul',{className:'items'},...trips.map(t=>{
   const li=el('li',{className:live(t)?'':'off'},el('div',{className:'who'},el('b',{textContent:tripLine(t)}),badge(t.state)),
    mode==='peer'?null:el('p',{className:'muted small',textContent:(t.advance?'사전 신청':'사후 신청')+(t.decisionReason?` · 처리: ${t.decisionReason}`:'')}));
   if(mode==='me'&&live(t))li.append(el('div',{className:'actions'},button('외근 취소',async()=>{if(!confirm('이 외근을 취소할까요?'))return;await rpc('hs_trip_cancel',{p_id:t.id});notice('외근을 취소했습니다.');await reload(data.month,d);})));
   if(mode==='admin'&&t.state==='대기')li.append(el('div',{className:'actions'},
    button('승인',async()=>{await rpc('hs_admin_trip_decide',{p_id:t.id,p_decision:'승인'});await reload(data.month,d);},'primary'),
    button('반려',async()=>{const why=prompt('반려 사유');if(!why)return;await rpc('hs_admin_trip_decide',{p_id:t.id,p_decision:'반려',p_reason:why});await reload(data.month,d);})));
   return li;
  })));
 }
 const cand=mode==='me'&&!r?.out&&d<data.today?(data.outCandidates||[]).find(c=>c.day===d):null;
 if(cand)kids.push(el('div',{className:'cand-box'},
  el('p',{},el('b',{textContent:'퇴근 후보 '+outLabel(d,cand.at)}),' · '+candSource(cand)),
  cand.kind==='절전'?el('p',{className:'muted small',textContent:'자동 절전이면 실제 퇴근보다 늦게 찍혔을 수 있어요. 다르면 「출퇴근 고치기」로 요청해 주세요.'}):null,
  el('div',{className:'actions'},button('맞아요, 이 시각으로 퇴근',()=>confirmOut(d),'primary'))));
 const editable=mode!=='peer'&&d<=data.today&&(mode==='admin'||d>=addDays(data.today,-62));
 const actions=el('div',{className:'actions'});
 if(editable){
  const pending=mode==='me'&&fixes.some(f=>f.state==='대기');
  if(!pending)actions.append(button(mode==='me'?'출퇴근 고치기':'출퇴근 직접 입력',async()=>{
   const form=el('form',{className:'form grid2 fix-form'},
    el('label',{},'출근',el('input',{type:'time',name:'in',value:hm(r?.in)})),
    el('label',{},'퇴근',el('input',{type:'time',name:'out',value:hm(r?.out)})),
    el('label',{className:'span2'},'사유',el('input',{name:'reason',required:true,maxLength:200,placeholder:mode==='me'?'예: 퇴근 버튼을 못 눌렀어요':'예: 본인 확인 후 보충'})),
    el('p',{className:'muted small span2',textContent:'바꿀 칸만 고치면 됩니다. 퇴근이 출근보다 이른 시각이면 다음 날 새벽으로 봅니다.'+(mode==='me'?' 관리자가 승인하면 반영됩니다.':' 바로 반영되고 기록이 남습니다.')}),
    el('button',{className:'primary span2',type:'submit',textContent:mode==='me'?'고치기 요청':'저장'}));
   form.onsubmit=guard(async()=>{
    const v=form.elements,pin=v.in.value||null,pout=v.out.value||null;
    // 그대로인 칸은 보내지 않는다(다른 칸만 고친다)
    const sendIn=pin&&pin!==hm(r?.in)?pin:null,sendOut=pout&&pout!==hm(r?.out)?pout:null;
    if(!sendIn&&!sendOut)throw new ApiError('NOTHING_CHANGED');
    if(mode==='me')await rpc('hs_fix_request',{p_day:d,p_in:sendIn,p_out:sendOut,p_reason:v.reason.value.trim()});
    else await rpc('hs_admin_fix_set',{p_member:member,p_day:d,p_in:sendIn,p_out:sendOut,p_reason:v.reason.value.trim()});
    notice(mode==='me'?'고치기 요청을 보냈습니다. 관리자가 승인하면 반영됩니다.':'저장했습니다.');
    await reload(data.month,d);
   });
   actions.replaceWith(form);form.querySelector('input').focus();
  }));
  // 잘못 등록된 출근(쉬는 날 잠깐 쓴 PC, 다른 사람이 쓴 PC)을 없던 일로 한다. 원본은 남는다.
  if(!pending&&r)actions.append(button(mode==='me'?'출근 취소 요청':'출근 취소',async()=>{
   const why=prompt(`${fmtDay(d)} 출퇴근 기록을 없던 일로 할까요?`+(mode==='me'?' 관리자가 승인하면 반영됩니다.':' 바로 반영됩니다.')+'\n사유를 적어 주세요(예: 휴가 중 잠깐 PC를 썼어요).')?.trim();
   if(!why)return;
   if(mode==='me')await rpc('hs_fix_void',{p_day:d,p_reason:why});else await rpc('hs_admin_fix_void',{p_member:member,p_day:d,p_reason:why});
   notice(mode==='me'?'출근 취소를 요청했습니다. 관리자가 승인하면 반영됩니다.':'출근을 취소했습니다.');
   await reload(data.month,d);
  }));
 }
 // 외근은 달력에서 날짜를 누른 그 자리에서 바로 등록한다(외근 탭으로 옮기지 않는다).
 if(mode==='me'&&d>=addDays(data.today,-62)&&d<=addDays(data.today,60))actions.append(button('외근 등록',async()=>{
  const form=el('form',{className:'form grid2 trip-inline'},
   el('p',{className:'span2 form-title',textContent:`${fmtDay(d)} 외근`}),
   el('label',{className:'span2'},'장소',el('input',{name:'place',required:true,maxLength:80,placeholder:'예: 강남 ○○피부과'})),
   el('label',{},'시작',el('input',{type:'time',name:'start',required:true,value:'09:00'})),
   el('label',{},'끝',el('input',{type:'time',name:'end',required:true,value:'11:00'})),
   el('label',{className:'span2'},'목적',el('input',{name:'purpose',maxLength:200,placeholder:'예: 장비 데모, 소모품 상담'})),
   el('label',{className:'check'},el('input',{type:'checkbox',name:'din'}),' 회사 들르지 않고 바로 출근(직출)'),
   el('label',{className:'check'},el('input',{type:'checkbox',name:'dout'}),' 끝나고 바로 퇴근(직퇴)'),
   el('button',{className:'primary span2',type:'submit',textContent:'외근 신청'}),
   el('button',{className:'secondary span2',type:'button',textContent:'닫기',onclick:()=>dayDetail(box,data,d,{mode,reload,member})}));
  form.onsubmit=guard(async()=>{
   const v=form.elements;
   tripTimeCheck(v.start.value,v.end.value);
   await rpc('hs_trip_add',{p_day:d,p_start:v.start.value,p_end:v.end.value,p_place:v.place.value.trim(),p_purpose:v.purpose.value.trim(),p_direct_in:v.din.checked,p_direct_out:v.dout.checked});
   notice(`${fmtDay(d)} 외근을 신청했습니다. 관리자가 승인하면 표시가 바뀝니다.`);
   await reload(data.month,d);
  });
  actions.replaceWith(form);form.elements.place.focus();
 }));
 if(mode==='me'&&d>=addDays(data.today,-62)&&d<=addDays(data.today,366))actions.append(button('휴가 신청',async()=>{
  const kind=el('select',{name:'kind'},...LEAVE_KINDS.map(k=>el('option',{value:k,textContent:k})));
  const to=el('input',{type:'date',name:'to',value:d,min:d});
  kind.onchange=()=>{const half=kind.value.endsWith('반차');to.disabled=half;if(half)to.value=d;};
  const form=el('form',{className:'form grid2 leave-inline'},
   el('p',{className:'span2 form-title',textContent:`${fmtDay(d)}부터 휴가`}),
   el('label',{className:'span2'},'종류',kind),
   el('label',{},'시작',el('input',{type:'date',name:'from',value:d,disabled:true})),
   el('label',{},'끝',to),
   el('label',{className:'span2'},'사유(선택)',el('input',{name:'reason',maxLength:200,placeholder:'관리자만 봅니다'})),
   el('button',{className:'primary span2',type:'submit',textContent:'휴가 신청'}),
   el('button',{className:'secondary span2',type:'button',textContent:'닫기',onclick:()=>dayDetail(box,data,d,{mode,reload,member})}));
  form.onsubmit=guard(async()=>{
   await rpc('hs_leave_add',{p_from:d,p_to:to.value||d,p_kind:kind.value,p_reason:form.elements.reason.value.trim()});
   notice(`${fmtDay(d)} ${kind.value} 신청을 보냈습니다. 관리자가 승인하면 표시가 바뀝니다.`);
   await reload(data.month,d);
  });
  actions.replaceWith(form);kind.focus();
 }));
 if(actions.childElementCount)kids.push(actions);
 box.replaceChildren(...kids);
 function live(t){return t.state==='대기'||t.state==='승인';}
}

let myMonth=null,peer=null; // peer: 조직도에서 고른 동료 {id,name}
async function loadMyCal(month=myMonth||me.today,keep){
 myMonth=month;
 const data=peer?await rpc('hs_peer_month',{p_member:peer.id,p_month:month}):await rpc('hs_my_month',{p_month:month});
 $('peer-bar').hidden=!peer;
 if(peer)$('peer-name').textContent=`${peer.name} 님`+(data.division&&data.division!=='미배정'?` · ${data.division}${data.team?' '+data.team:''}`:'');
 $('my-cal').dataset.keep=keep||'';
 calendar($('my-cal'),data,{mode:peer?'peer':'me',reload:(m,k)=>loadMyCal(m,k)});
 for(const b of document.querySelectorAll('#org-tree .person'))b.classList.toggle('on',b.dataset.id===(peer?peer.id:me.id));
}
async function viewPerson(p){
 peer=p&&p.id!==me.id?p:null;
 mtab('cal');await loadMyCal();
 if(innerWidth<1040)$(peer?'peer-bar':'my-cal').scrollIntoView({block:'start'});
}

// ── 조직도 ──
// 그날 그 사람의 상태 한 줄. 휴가 > 외근(지금·다음) > 근무 중 > 퇴근 > 미출근.
function orgStatus(p,org){
 if(!p.joined)return ['off','미가입'];
 if(p.leave)return ['leave',p.leave.kind+(p.leave.state==='대기'?' 대기':'')];
 const now=new Date(Date.now()+9*3600e3).toISOString().slice(11,16);
 const trip=org.day===org.today?p.trips.find(t=>t.start<=now&&now<t.end)||p.trips.find(t=>now<t.start):p.trips[0];
 if(trip)return ['trip',`외근 ${trip.start}~${trip.end}`];
 if(p.in&&!p.out)return ['in',`근무 중 · ${hm(p.in)}`];
 if(p.out)return ['out',`퇴근 · ${hm(p.out)}`];
 return ['none',org.day===org.today?'미출근':'기록 없음'];
}
async function loadOrg(){
 const org=await rpc('hs_org',{});me.id=org.me;
 const joined=org.people.filter(p=>p.joined);
 $('org-sum').textContent=`출근 ${joined.filter(p=>p.in).length} · 외근 ${joined.filter(p=>p.trips.some(t=>t.state==='승인')).length} · 휴가 ${joined.filter(p=>p.leave?.state==='승인').length} · 가입 ${joined.length}/${org.people.length}명`;
 const groups=new Map();
 for(const p of org.people){if(!groups.has(p.division))groups.set(p.division,new Map());const t=groups.get(p.division);if(!t.has(p.team))t.set(p.team,[]);t.get(p.team).push(p);}
 const closed=new Set([...document.querySelectorAll('#org-tree details:not([open])')].map(x=>x.dataset.name));
 $('org-tree').replaceChildren(...[...groups].map(([div,teams])=>{
  const n=[...teams.values()].flat().length;
  const d=el('details',{open:!closed.has(div)},el('summary',{},el('b',{textContent:div}),el('span',{className:'muted',textContent:` ${n}명`})));
  d.dataset.name=div;
  for(const [team,people] of teams){
   if(team)d.append(el('p',{className:'org-team',textContent:team}));
   d.append(el('ul',{className:'org-people'},...people.map(p=>{
    const [k,label]=orgStatus(p,org);
    const b=el('button',{type:'button',className:'person s-'+k,disabled:!p.joined},
     el('span',{className:'nm'},p.name,p.title?el('small',{textContent:' '+p.title}):null),el('span',{className:'st',textContent:label}));
    if(p.id){b.dataset.id=p.id;b.onclick=guard(()=>viewPerson({id:p.id,name:p.name}));}
    if(p.id&&p.id===(peer?.id||me.id))b.classList.add('on');
    return el('li',{},b);
   })));
  }
  return d;
 }));
}
async function loadTrips(){
 const [a,b]=await Promise.all([rpc('hs_my_month',{p_month:me.today}),rpc('hs_my_month',{p_month:addMonth(me.today,1)})]);
 const trips=[...a.trips,...b.trips].sort((x,y)=>(x.day+x.start).localeCompare(y.day+y.start));
 $('my-trips').replaceChildren(...(trips.length?trips.map(t=>{
  const live=t.state==='대기'||t.state==='승인';
  const li=el('li',{className:live&&t.day>=me.today?'':'off'},el('div',{className:'who'},el('b',{textContent:fmtDay(t.day)}),el('span',{className:'muted',textContent:' '+tripLine(t)}),badge(t.state)),
   t.decisionReason?el('p',{className:'muted small',textContent:'처리: '+t.decisionReason}):null);
  if(live)li.append(el('div',{className:'actions'},button('취소',async()=>{if(!confirm('이 외근을 취소할까요?'))return;await rpc('hs_trip_cancel',{p_id:t.id});notice('외근을 취소했습니다.');await loadTrips();})));
  return li;
 }):[el('li',{className:'muted',textContent:'등록한 외근이 없어요.'})]));
}

// ── 관리자 ──
function tab(name){for(const b of document.querySelectorAll('[data-tab]'))b.setAttribute('aria-selected',String(b.dataset.tab===name));for(const p of document.querySelectorAll('[data-pane]'))p.hidden=p.dataset.pane!==name;}
async function loadInbox(){
 const box=await rpc('hs_admin_inbox'),n=box.fixes.length+box.trips.length+box.leaves.length;
 $('inbox-count').hidden=!n;$('inbox-count').textContent=n;
 const who=x=>el('div',{className:'who'},el('b',{textContent:x.name}),el('span',{className:'muted',textContent:` ${x.dept} · ${fmtDay(x.day)}`}));
 const decide=(fn,id,kind)=>[
  button('승인',async()=>{await rpc(fn,{p_id:id,p_decision:'승인'});notice(`${kind}을 승인했습니다.`);await loadInbox();},'primary'),
  button('반려',async()=>{const why=prompt('반려 사유');if(!why)return;await rpc(fn,{p_id:id,p_decision:'반려',p_reason:why});notice(`${kind}을 반려했습니다.`);await loadInbox();})];
 $('inbox-fixes').replaceChildren(...(box.fixes.length?box.fixes.map(f=>el('li',{},who(f),
  el('p',{className:'small',textContent:`지금: 출근 ${hm(f.curIn)||'없음'} · 퇴근 ${f.curOut?outLabel(f.day,f.curOut):'없음'}`}),
  el('p',{className:'small',textContent:`요청: ${fixLine(f)}`}),
  el('p',{className:'muted small',textContent:`사유: ${f.reason} · 요청 ${new Date(f.requestedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}`}),
  el('div',{className:'actions'},...decide('hs_admin_fix_decide',f.id,'고치기 요청')))):[el('li',{className:'muted',textContent:'기다리는 요청이 없습니다.'})]));
 $('inbox-trips').replaceChildren(...(box.trips.length?box.trips.map(t=>el('li',{},who(t),
  el('p',{className:'small',textContent:tripLine(t)}),
  el('p',{className:'muted small',textContent:(t.advance?'사전 신청':'사후 신청')+` · ${new Date(t.requestedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}`}),
  el('div',{className:'actions'},...decide('hs_admin_trip_decide',t.id,'외근')))):[el('li',{className:'muted',textContent:'기다리는 외근 신청이 없습니다.'})]));
 $('inbox-leaves').replaceChildren(...(box.leaves.length?box.leaves.map(v=>el('li',{},who(v),
  el('p',{className:'small',textContent:leaveLine(v)}),
  el('p',{className:'muted small',textContent:(v.reason?`사유: ${v.reason} · `:'')+`신청 ${new Date(v.requestedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}`}),
  el('div',{className:'actions'},...decide('hs_admin_leave_decide',v.id,'휴가')))):[el('li',{className:'muted',textContent:'기다리는 휴가 신청이 없습니다.'})]));
}
async function loadRoster(){
 const r=await rpc('hs_admin_roster');
 $('roster-divs').replaceChildren(...r.divisions.map(d=>el('option',{value:d.name})));
 const fill=p=>{const f=$('roster-form').elements;f.email.value=p.email;f.name.value=p.name;f.division.value=p.division;f.team.value=p.team;f.title.value=p.title;f.order.value=p.order;f.active.checked=p.active;f.email.readOnly=true;$('roster-form').scrollIntoView({block:'start'});f.name.focus();};
 $('roster').replaceChildren(...(r.people.length?r.people.map(p=>el('li',{className:p.active?'':'off'},
  el('div',{className:'who'},el('b',{textContent:p.name}),el('span',{className:'muted',textContent:` ${p.division}${p.team?' · '+p.team:''}${p.title?' · '+p.title:''} · ${p.email}`}),
   el('span',{className:'badge s-'+(p.active?p.state||'none':'취소'),textContent:p.active?(p.state==='승인'?'가입':p.state||'미가입'):'빠짐'})),
  el('div',{className:'actions'},button('고치기',async()=>fill(p))))):[el('li',{className:'muted',textContent:'명부가 비어 있습니다.'})]));
}
let peopleMonth=null;
async function loadPeople(){
 const list=(await rpc('hs_admin_members')).filter(m=>m.state==='승인');
 const pick=$('people-pick'),cur=pick.value;
 pick.replaceChildren(...list.map(m=>el('option',{value:m.id,textContent:`${m.name} · ${m.dept}`})));
 if(cur&&list.some(m=>m.id===cur))pick.value=cur;
 await loadPersonCal();
}
async function loadPersonCal(month=peopleMonth||todayKST(),keep){
 const member=$('people-pick').value;if(!member)return $('admin-cal').replaceChildren(el('p',{className:'muted',textContent:'승인된 직원이 없습니다.'}));
 peopleMonth=month;const data=await rpc('hs_admin_month',{p_member:member,p_month:month});
 $('admin-cal').dataset.keep=keep||'';
 calendar($('admin-cal'),data,{mode:'admin',member,reload:async(m,k)=>{await loadPersonCal(m,k);await loadInbox();}});
}
async function loadMembers(){
 const list=await rpc('hs_admin_members');
 $('members').replaceChildren(...list.map(m=>{
  const actions=el('div',{className:'actions'});
  const act=(label,fn,cls='secondary')=>{const b=el('button',{type:'button',className:cls,textContent:label});b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){notice(say(e),true);}finally{b.disabled=false;}};actions.append(b);};
  const accountNote=a=>a==='확인'?' 기존 비밀번호로 로그인하면 됩니다.':a==='미확인'?' 다른 앱(Flowdesk 등)에서 받은 초대를 먼저 수락해 비밀번호를 정한 뒤 로그인하게 해 주세요.':' 「초대 링크」를 만들어 본인에게 직접 전달해 주세요.';
  if(!m.admin&&m.state!=='승인')act('승인',async()=>{const r=await rpc('hs_admin_decide',{p_member:m.id,p_decision:'승인'});notice(`${m.name} 님을 승인했습니다.`+accountNote(r.account));await loadMembers();},'primary');
  if(m.state==='신청')act('반려',async()=>{const reason=prompt('반려 사유');if(!reason)return;await rpc('hs_admin_decide',{p_member:m.id,p_decision:'거절',p_reason:reason});await loadMembers();});
  if(m.state==='승인'&&!m.admin)act('사용 중지',async()=>{const reason=prompt('중지 사유(예: 퇴사)');if(!reason)return;await rpc('hs_admin_decide',{p_member:m.id,p_decision:'중지',p_reason:reason});await loadMembers();});
  if(m.state==='승인'&&!m.linked&&!m.account)act('초대 링크',async()=>{
   const token=await fresh();
   const r=await fetch(config.inviteUrl||config.supabaseUrl+'/functions/v1/haesigye-invite',{method:'POST',headers:{apikey:config.publishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({memberId:m.id}),cache:'no-store'});
   const data=await r.json().catch(()=>({}));if(!r.ok)throw new ApiError(data.message||'LINK_FAILED',r.status);
   const box=el('div',{className:'invite'},el('p',{textContent:`${m.name} 님에게 메신저로 보내 주세요. 한 번만 쓸 수 있습니다.`}),el('input',{value:data.link,readOnly:true}));
   const copy=el('button',{type:'button',className:'primary',textContent:'복사'});copy.onclick=async()=>{try{await navigator.clipboard.writeText(data.link);copy.textContent='복사됨';}catch{box.querySelector('input').select();}};
   box.append(copy);actions.after(box);
  });
  const state=el('span',{className:'badge s-'+m.state,textContent:m.state+(m.admin?' · 관리자':'')});
  return el('li',{},el('div',{className:'who'},el('b',{textContent:m.name}),el('span',{className:'muted',textContent:` ${m.dept} · ${m.email}`}),state),
   el('p',{className:'muted small',textContent:`신청 ${new Date(m.appliedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}`+(m.reason?` · 사유: ${m.reason}`:'')+(m.state==='승인'?(m.linked?' · 접속함':m.account==='확인'?' · 기존 계정으로 로그인 가능':m.account==='미확인'?' · 다른 앱 초대 수락 필요':' · 초대 링크 필요'):'')}),actions);
 }));
 if(!list.length)$('members').append(el('li',{className:'muted',textContent:'신청이 없습니다.'}));
}
async function loadSites(){
 const list=await rpc('hs_admin_sites');
 $('sites').replaceChildren(...list.map(s=>{
  const toggle=el('button',{type:'button',className:'secondary',textContent:s.active?'끄기':'켜기'});
  toggle.onclick=async()=>{try{await rpc('hs_admin_site_set',{p_site:s.id,p_active:!s.active,p_radius:null});await loadSites();}catch(e){notice(say(e),true);}};
  const setNet=async on=>{try{await rpc('hs_admin_site_net',{p_site:s.id,p_on:on});await loadSites();notice(on?`「${s.name}」 사내 인터넷을 등록했습니다. 같은 인터넷을 쓰는 PC에서 출근할 수 있습니다.`:`「${s.name}」 사내 인터넷 등록을 지웠습니다.`);}catch(e){notice(say(e),true);}};
  const actions=el('div',{className:'actions'},toggle);
  if(!s.here){const add=el('button',{type:'button',className:'secondary',textContent:'이 인터넷 등록'});add.onclick=()=>{if(confirm(`지금 이 기기가 연결된 인터넷을 「${s.name}」 사내 인터넷으로 등록할까요?\n「${s.name}」 안에서 회사 인터넷에 연결한 상태일 때만 눌러 주세요.`))setNet(true);};actions.append(add);}
  if(s.nets){const del=el('button',{type:'button',className:'secondary',textContent:'사내 인터넷 해제'});del.onclick=()=>{if(confirm(`「${s.name}」에 등록된 사내 인터넷 ${s.nets}개를 모두 지울까요? PC 출근이 막힙니다.`))setNet(false);};actions.append(del);}
  const net=s.nets?` · 사내 인터넷 ${s.nets}개`+(s.here?'(지금 접속 중)':''):' · 사내 인터넷 없음';
  return el('li',{className:s.active?'':'off'},el('div',{className:'who'},el('b',{textContent:s.name}),el('span',{className:'muted',textContent:` 반경 ${s.radius}m · ${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}`+net+(s.active?'':' · 꺼짐')})),actions);
 }));
 if(!list.length)$('sites').append(el('li',{className:'muted',textContent:'근무지가 없습니다. 본사·공장에서 등록해 주세요.'}));
}
let lastRecords=[];
const METHOD={'위치':'휴대폰 위치','사내망':'사내 인터넷','PC자동':'회사 PC 자동'};
async function loadRecords(){
 lastRecords=await rpc('hs_admin_records',{p_from:$('rec-from').value,p_to:$('rec-to').value});
 const note=r=>[r.fixed?'고침':'',r.trips?`외근 ${r.trips}`:''].filter(Boolean).join(' · ');
 $('rec-table').tBodies[0].replaceChildren(...lastRecords.map(r=>el('tr',{},...[r.day,r.name,r.dept,hm(r.in)||'—',outLabel(r.day,r.out),r.site||'',METHOD[r.method]||(r.fixed?'관리자 확인':''),note(r)].map(v=>el('td',{textContent:v})))));
 if(!lastRecords.length)$('rec-table').tBodies[0].append(el('tr',{},el('td',{colSpan:8,className:'muted',textContent:'기록이 없습니다.'})));
}
function csv(){
 // 아마란스 「출퇴근엑셀업로드」 열(사원·근태일자·출근시간·퇴근시간)에 맞추되, 사번이 아직 없어 이메일·이름을 함께 둔다.
 // 엑셀이 수식으로 읽을 수 있는 첫 글자는 작은따옴표로 막는다. 퇴근이 자정을 넘기면 날짜가 달라지므로 시각은 날짜와 함께 쓴다.
 const q=v=>{let t=String(v??'');if(/^[=+\-@\t\r]/.test(t))t="'"+t;return '"'+t.replaceAll('"','""')+'"';};
 const at=t=>t?new Date(new Date(t).getTime()+9*3600e3).toISOString().slice(0,16).replace('T',' '):'';
 const rows=[['근태일자','성명','부서','이메일','출근일시','퇴근일시','근무지','출근 확인 방법','출근 GPS 정확도(m)','고친 기록','승인 외근(건)'],...lastRecords.map(r=>[r.day,r.name,r.dept,r.email,at(r.in),at(r.out),r.site||'',METHOD[r.method]||'',r.accuracy??'',r.fixed?'예':'',r.trips||''])];
 const blob=new Blob(['﻿'+rows.map(r=>r.map(q).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
 const a=el('a',{href:URL.createObjectURL(blob),download:`해시계_출퇴근_${$('rec-from').value}_${$('rec-to').value}.csv`});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
async function openAdmin(){show('admin');tab('inbox');try{await loadInbox();}catch(e){notice(say(e),true);}}

// ── 이벤트 ──
const guard=fn=>async ev=>{ev?.preventDefault?.();const b=ev?.submitter||ev?.currentTarget;if(b?.disabled)return;if(b)b.disabled=true;notice('');try{await fn(ev);}catch(e){notice(say(e),true);}finally{if(b)b.disabled=false;}};
$('login-form').onsubmit=guard(async()=>{save(await auth('/auth/v1/token?grant_type=password',{email:$('login-email').value.trim(),password:$('login-password').value}));$('login-password').value='';await refresh();});
$('go-apply').onclick=()=>{notice('');show('apply');};
$('back-login').onclick=()=>{notice('');show('login');};
$('apply-form').onsubmit=guard(async()=>{
 if(!$('apply-consent').checked)throw new ApiError('CONSENT_REQUIRED');
 await rpc('hs_apply',{p_name:$('apply-name').value.trim(),p_email:$('apply-email').value.trim(),p_dept:$('apply-dept').value.trim(),p_consent:'2026-11-29'},{anon:true});
 $('apply-form').reset();show('login');notice('신청했습니다. 관리자가 승인하면 메신저로 안내드립니다.');
});
$('setpw-form').onsubmit=guard(async()=>{
 if($('setpw-1').value!==$('setpw-2').value)throw new ApiError('PW_MISMATCH');
 await auth('/auth/v1/user',{password:$('setpw-1').value},'PUT',await fresh());$('setpw-form').reset();notice('비밀번호를 저장했습니다.');await refresh();
});
Object.assign(MESSAGES,{FIX_PENDING:'이날은 이미 기다리는 고치기 요청이 있어요. 취소한 뒤 다시 요청해 주세요.',NEED_CLOCK_IN:'출근 시각이 없어 퇴근만 넣을 수 없어요. 출근 시각도 함께 적어 주세요.',
 INVALID_TIME:'시각을 확인해 주세요. 출근은 그날, 퇴근은 출근 뒤 24시간 안이어야 합니다.',FUTURE_TIME:'아직 오지 않은 시각은 넣을 수 없어요.',TRIP_OVERLAP:'같은 날 다른 외근과 시간이 겹쳐요.',TRIP_TIME:'끝 시각이 시작 시각보다 늦어야 해요.',TRIP_MIDNIGHT:'끝 시각 「오전 12:00」은 자정이에요. 낮 12시는 「오후 12:00」으로 넣어 주세요.',
 NOTHING_CHANGED:'바뀐 시각이 없어요.',DAY_CHANGED:'그사이 오늘 출근이 등록돼 퇴근을 저장하지 않았어요. 화면의 날짜를 확인한 뒤 다시 눌러 주세요. 지난날 퇴근은 달력에서 고칠 수 있어요.',VOIDED:'취소된 출근이라 퇴근을 저장하지 않았어요. 실제로 근무했다면 달력에서 「출퇴근 고치기」로 시각을 적어 주세요.',NO_RECORD:'이날은 취소할 출퇴근 기록이 없어요.',LEAVE_OVERLAP:'그 기간에 이미 신청한 휴가가 있어요.',NOT_FOUND:'대상을 찾지 못했습니다. 새로 고침해 주세요.'});
MESSAGES.PW_MISMATCH='두 비밀번호가 다릅니다.';MESSAGES.ADMIN_TARGET='관리자의 상태는 여기서 바꿀 수 없습니다.';MESSAGES.INVALID_TRANSITION='지금 상태에서는 할 수 없는 처리입니다.';
$('logout').onclick=async()=>{const old=session;save(null);me=null;show('login');notice('로그아웃했습니다.');if(old)fetch(config.supabaseUrl+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:config.publishableKey,Authorization:'Bearer '+old.access_token}}).catch(()=>{});};
$('waiting-refresh').onclick=guard(refresh);
$('clock-retry').onclick=()=>clock($('clock-retry').dataset.kind||'출근');
$('clock-out').onclick=()=>clock('퇴근');
$('clock-in').onclick=()=>clock('출근');
$('go-admin').onclick=openAdmin;
$('back-home').onclick=guard(refresh);
for(const b of document.querySelectorAll('[data-tab]'))b.onclick=guard(async()=>{tab(b.dataset.tab);const t=b.dataset.tab;if(t==='inbox')await loadInbox();if(t==='people')await loadPeople();if(t==='roster')await loadRoster();if(t==='members')await loadMembers();if(t==='sites')await loadSites();if(t==='records')await loadRecords();});
$('pc-form').onsubmit=guard(async()=>{
 const r=await rpc('hs_pc_register',{p_name:$('pc-name').value.trim()});
 const a=el('a',{href:URL.createObjectURL(new Blob([setupCmd(r.token)],{type:'application/octet-stream'})),download:'haesigye-pc-setup.cmd'});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 $('pc-form').reset();$('pc-after').hidden=false;notice('설치 파일을 내려받았습니다. 파일을 실행해 연결을 마쳐 주세요.');await loadPcs();
});
for(const b of document.querySelectorAll('[data-mtab]'))b.onclick=guard(async()=>{mtab(b.dataset.mtab);await loadPane(b.dataset.mtab);});
$('peer-back').onclick=guard(()=>viewPerson(null));
$('org-reload').onclick=guard(loadOrg);
$('people-pick').onchange=guard(()=>loadPersonCal());
$('trip-form').onsubmit=guard(async()=>{
 tripTimeCheck($('trip-start').value,$('trip-end').value);
 await rpc('hs_trip_add',{p_day:$('trip-day').value,p_start:$('trip-start').value,p_end:$('trip-end').value,p_place:$('trip-place').value.trim(),p_purpose:$('trip-purpose').value.trim(),p_direct_in:$('trip-din').checked,p_direct_out:$('trip-dout').checked});
 notice(`${fmtDay($('trip-day').value)} 외근을 신청했습니다. 관리자가 승인하면 표시가 바뀝니다.`);
 for(const id of ['trip-place','trip-purpose'])$(id).value='';$('trip-din').checked=$('trip-dout').checked=false;
 await loadTrips();
});
$('site-form').onsubmit=guard(async()=>{
 const c=await position();
 if(c.accuracy>100)throw new ApiError('LOW_ACCURACY');
 const name=$('site-name').value.trim(),radius=Number($('site-radius').value);
 if(!confirm(`「${name}」을(를) 지금 위치(정확도 ${Math.round(c.accuracy)}m), 반경 ${radius}m로 등록할까요?`))return;
 await rpc('hs_admin_site_add',{p_name:name,p_lat:c.latitude,p_lng:c.longitude,p_radius:radius});$('site-form').reset();$('site-radius').value=100;await loadSites();notice('근무지를 등록했습니다.');
});
$('records-form').onsubmit=guard(loadRecords);
const rosterReset=()=>{const f=$('roster-form').elements;$('roster-form').reset();f.email.readOnly=false;f.order.value=100;f.active.checked=true;};
$('roster-form').onsubmit=guard(async()=>{
 const f=$('roster-form').elements,name=f.name.value.trim();
 await rpc('hs_admin_roster_set',{p_email:f.email.value.trim(),p_name:name,p_division:f.division.value.trim(),p_team:f.team.value.trim(),p_title:f.title.value.trim(),p_order:Number(f.order.value)||100,p_active:f.active.checked});
 notice(`${name} 님을 저장했습니다.`);rosterReset();await loadRoster();
});
$('roster-new').onclick=()=>{rosterReset();$('roster-form').elements.email.focus();};
$('rec-csv').onclick=()=>{if(!lastRecords.length)return notice('먼저 기록을 불러와 주세요.',true);csv();};

// ── 시작 ──
(async()=>{
 try{
  const r=await fetch('./config.json',{cache:'no-store'});if(!r.ok)throw Error();config=await r.json();
  if(!/^https?:\/\//.test(config.supabaseUrl||'')||!config.publishableKey)throw Error();
 }catch{$('loading').textContent='설정을 불러오지 못했습니다.';return;}
 $('rec-from').value=$('rec-to').value=todayKST();
 // 초대 링크(#token_hash=…&type=invite)·비밀번호 재설정 링크(type=recovery)로 들어오면 확인 후 비밀번호를 정한다.
 const hash=new URLSearchParams(location.hash.slice(1));
 const linkType=hash.get('type');
 if(hash.get('token_hash')&&(linkType==='invite'||linkType==='recovery')&&(!load()||confirm('이미 로그인돼 있습니다. 링크의 계정으로 바꿀까요? 본인에게 온 링크가 아니면 「취소」를 누르세요.'))){
  history.replaceState(null,'',location.pathname+location.search);
  try{
   save(await auth('/auth/v1/verify',{type:linkType,token_hash:hash.get('token_hash')}));
   const u=await auth('/auth/v1/user',null,'GET',session.access_token).catch(()=>({}));
   $('setpw-email').textContent=u.email?`${u.email} 계정의 비밀번호를 정합니다. 본인 이메일이 아니면 이 화면을 닫고 관리자에게 알려 주세요.`:'';
   return show('setpw');
  }
  catch{session=load();if(!session){show('login');return notice('링크가 만료됐거나 이미 사용됐습니다. 관리자에게 새 링크를 요청해 주세요.',true);}}
 }
 session=session||load();
 if(!session)return show('login');
 try{await refresh();}catch(e){show('login');notice(session?say(e):'다시 로그인해 주세요.',!!session);}
})();
