'use strict';
const KEY='gagyebu_vault',PREV='gagyebu_before',ITER=310000,IDLE=10*60*1000;
const $=s=>document.querySelector(s);
let D=null,CK=null,SALT=null,tab='home',view={},last=Date.now();

/* ---------- 도구 ---------- */
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const won=n=>Math.round(n).toLocaleString('ko-KR')+'원';
const num=v=>Math.round(Number(String(v??'').replace(/[^\d.-]/g,''))||0);
const uid=()=>Date.now().toString(36)+Array.from(crypto.getRandomValues(new Uint8Array(4)),b=>b.toString(16).padStart(2,'0')).join('');
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const today=()=>ymd(new Date());
const month=()=>today().slice(0,7);
const dim=(y,m)=>new Date(y,m+1,0).getDate();
const dayIn=(y,m,day)=>{const f=new Date(y,m,1);return ymd(new Date(f.getFullYear(),f.getMonth(),Math.min(day,dim(f.getFullYear(),f.getMonth()))))};
const addM=(s,n,day)=>{const[y,m,d]=s.split('-').map(Number);return dayIn(y,m-1+n,day||d)};
const prevM=m=>addM(m+'-01',-1).slice(0,7);
const sum=(a,f)=>a.reduce((t,x)=>t+f(x),0);
const toast=m=>{const t=$('#toast');t.textContent=m;t.style.display='block';clearTimeout(t._h);t._h=setTimeout(()=>t.style.display='none',3000)};

/* ---------- 암호화 ---------- */
const b64=u=>{let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)};
const unb=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function derive(pw,salt){
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:ITER,hash:'SHA-256'},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function seal(obj,key,salt){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const c=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(obj)));
  return JSON.stringify({app:'gagyebu',version:1,salt:b64(salt),iv:b64(iv),data:b64(new Uint8Array(c))});
}
async function open_(text,pw){
  const o=JSON.parse(text);if(o.app!=='gagyebu')throw Error('형식');
  const salt=unb(o.salt),key=await derive(pw,salt);
  const p=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb(o.iv)},key,unb(o.data));
  return{data:JSON.parse(new TextDecoder().decode(p)),key,salt};
}
let chain=Promise.resolve();
function save(){
  chain=chain.then(async()=>{if(!D)return;localStorage.setItem(KEY,await seal(D,CK,SALT))})
   .catch(()=>alert('저장하지 못했습니다. 저장 공간을 확인하고 더보기에서 백업해 주세요.'));
  return chain;
}

/* ---------- 자료 ---------- */
function fresh(){
  const a=(id,name)=>({id,name,opening:0,m:0});
  return{created:today(),deleted:[],tx:[],cards:[],subs:[],loans:[],quick:[],manual:[],
    accounts:[a('a-cash','현금'),a('a-bank','생활비 통장'),a('a-save','적금'),a('a-coupay','쿠페이머니'),a('a-npay','네이버페이')],
    set:{budget:0,food:0,lastBackup:'',shopPay:{},m:0,
      cats:['식비','식자재','생필품','교통','의료','통신','주거','보험','문화','경조사','교육','기타'],
      incomes:['급여','용돈','부수입','환급','기타']}};
}
const find=(list,id)=>D[list].find(x=>x.id===id);
const nameOf=(list,id)=>find(list,id)?.name??'(삭제됨)';
const payName=p=>!p?'':nameOf(p[0]==='c'?'cards':'accounts',p.slice(2));
const payAcct=p=>{if(!p)return null;if(p[0]==='a')return p.slice(2);const c=find('cards',p.slice(2));return c&&c.type==='check'?c.account:null};
const creditCard=p=>{if(!p||p[0]!=='c')return null;const c=find('cards',p.slice(2));return c&&c.type==='credit'?c:null};
function firstPay(date,c){
  const[y,m]=date.split('-').map(Number);
  let close=dayIn(y,m-1,c.closeDay);if(close<date)close=addM(close,1,c.closeDay);
  const[cy,cm]=close.split('-').map(Number);
  let p=dayIn(cy,cm-1,c.payDay);if(p<=close)p=addM(p,1,c.payDay);
  return p;
}
function put(list,obj){obj.m=Date.now();const i=D[list].findIndex(x=>x.id===obj.id);i<0?D[list].push(obj):D[list][i]=obj}
function del(list,id){D[list]=D[list].filter(x=>x.id!==id);D.deleted.push(id)}

/* ---------- 계산 ---------- */
const roundAmt=(t,k)=>{const n=t.months||1,a=Math.abs(t.amount),base=Math.floor(a/n);return(t.type==='refund'?-1:1)*(k===1?a-base*(n-1):base)};
function paidSet(end){const s=new Set();for(const p of D.tx)if(p.type==='cardpay'&&(!end||p.date<=end))p.parts.forEach(x=>s.add(x.t+'#'+x.k));return s}
function dues(cardId,end){
  const paid=paidSet(end),out=[];
  for(const t of D.tx){
    if(!t.card||t.card!==cardId||t.type==='cardpay'||(end&&t.date>end))continue;
    for(let k=(t.paidBefore||0)+1;k<=(t.months||1);k++)
      if(!paid.has(t.id+'#'+k))out.push({t:t.id,k,date:addM(t.first,k-1,t.payDay),amt:roundAmt(t,k),n:t.months||1});
  }
  return out.sort((a,b)=>a.date.localeCompare(b.date));
}
const nextDue=cardId=>{const d=dues(cardId);if(!d.length)return null;const date=d[0].date,parts=d.filter(x=>x.date===date);return{date,parts,sum:sum(parts,x=>x.amt)}};
function balance(a,end){
  let v=a.opening;
  for(const t of D.tx){
    if(end&&t.date>end)continue;
    const mine=payAcct(t.pay)===a.id;
    if(t.type==='income'&&mine)v+=t.amount;
    else if(t.type==='expense'&&mine)v-=t.amount;
    else if(t.type==='refund'&&mine)v+=t.amount;
    else if(t.type==='transfer'){if(t.from===a.id)v-=t.amount;if(t.to===a.id)v+=t.amount}
    else if(t.type==='loan'&&t.acct===a.id)v-=t.principal+t.interest;
    else if(t.type==='cardpay'&&t.acct===a.id)v-=t.amount;
    else if(t.type==='adjust'&&t.acct===a.id)v+=t.amount;
  }
  return v;
}
const loanBal=(l,end)=>l.opening-sum(D.tx.filter(t=>t.type==='loan'&&t.loan===l.id&&(!end||t.date<=end)),t=>t.principal);
const cardDebt=end=>sum(D.cards.filter(c=>c.type==='credit'),c=>sum(dues(c.id,end),x=>x.amt));
function manualAt(m){const e=D.manual.filter(x=>x.month<=m).sort((a,b)=>b.month.localeCompare(a.month))[0];return e||null}
function worth(m){
  const end=m?m+'-31':null,man=manualAt(m||'9999-99');
  const acc=D.accounts.map(a=>({name:a.name,v:balance(a,end)}));
  const assets=[...acc.filter(x=>x.v>0),...(man?man.items.filter(i=>i.kind==='asset').map(i=>({name:i.name,v:i.amount})):[])];
  const debts=[...acc.filter(x=>x.v<0).map(x=>({name:x.name+'(마이너스)',v:-x.v})),
    {name:'신용카드 미결제·할부잔액',v:cardDebt(end)},
    ...D.loans.map(l=>({name:l.name,v:loanBal(l,end)})),
    ...(man?man.items.filter(i=>i.kind==='debt').map(i=>({name:i.name,v:i.amount})):[])].filter(x=>x.v);
  const A=sum(assets,x=>x.v),L=sum(debts,x=>x.v);
  return{assets,debts,A,L,E:A-L};
}
/* 지출 줄: 분류 나누기와 환불을 반영 */
function lines(m){
  const out=[];
  for(const t of D.tx){
    if(!t.date.startsWith(m))continue;
    if(t.type==='expense'&&!t.existing){
      (t.splits||[{cat:t.cat,amount:t.amount}]).forEach(s=>out.push({cat:s.cat,amt:s.amount,shop:t.shop}));
    }else if(t.type==='refund'){
      const o=find('tx',t.ref);const sp=o?.splits||[{cat:t.cat,amount:o?.amount||t.amount}];
      let left=t.amount;
      sp.forEach((s,i)=>{const v=i===sp.length-1?left:Math.round(t.amount*s.amount/(o?.amount||t.amount));left-=v;out.push({cat:s.cat,amt:-v,shop:t.shop})});
    }else if(t.type==='loan'&&t.interest)out.push({cat:'대출이자',amt:t.interest});
    else if(t.type==='cardpay'&&t.amount!==t.sum)out.push({cat:'카드이자·수수료',amt:t.amount-t.sum});
  }
  return out;
}
const income=m=>sum(D.tx.filter(t=>t.type==='income'&&t.date.startsWith(m)),t=>t.amount);
const spent=m=>sum(lines(m),x=>x.amt);
const isFood=x=>x.cat==='식자재'||x.cat==='생필품';
const liveSubs=()=>D.subs.filter(s=>!s.canceled).sort((a,b)=>a.next.localeCompare(b.next));
const monthly=s=>s.cycle==='y'?s.amount/12:s.amount;

/* ---------- 화면 부품 ---------- */
const opt=(v,label,sel)=>`<option value="${esc(v)}"${v===sel?' selected':''}>${esc(label)}</option>`;
const payOpts=sel=>`<optgroup label="카드">${D.cards.map(c=>opt('c:'+c.id,c.name+(c.type==='check'?' (체크)':''),sel)).join('')}</optgroup><optgroup label="통장·현금">${D.accounts.map(a=>opt('a:'+a.id,a.name,sel)).join('')}</optgroup>`;
const acctOpts=sel=>D.accounts.map(a=>opt(a.id,a.name,sel)).join('');
const field=(label,name,attrs='',val='')=>`<label>${label}<input name="${name}" value="${esc(val)}" ${attrs}></label>`;
const money=(label,name,val='')=>field(label,name,'inputmode="numeric" data-money autocomplete="off"',val===''?'':Number(val).toLocaleString('ko-KR'));
const select=(label,name,html)=>`<label>${label}<select name="${name}">${html}</select></label>`;
const btn=(a,label,id='',cls='sm')=>`<button type="button" class="${cls}" data-a="${a}" data-id="${esc(id)}">${label}</button>`;
const row=(l,r,cls='')=>`<div class="row ${cls}"><span>${l}</span><span class="num">${r}</span></div>`;
const bar=(v,max,cls='')=>`<div class="bar"><i class="${cls}" style="width:${max>0?Math.min(100,Math.max(0,v/max*100)):0}%"></i></div>`;

/* ---------- 홈 ---------- */
function home(){
  const m=month(),inc=income(m),out=spent(m),subs=liveSubs(),t=today();
  let h=`<div class="card"><div class="sub">${+m.slice(5)}월 남은 돈 (수입 - 지출)</div><div class="big ${inc-out<0?'minus':''}">${won(inc-out)}</div>${row('수입',won(inc),'plus')}${row('지출',won(out),'minus')}
  ${D.set.budget?row('예산 '+won(D.set.budget),'남은 예산 '+won(D.set.budget-out))+bar(out,D.set.budget,out>D.set.budget?'over':''):''}</div>`;
  const lb=D.set.lastBackup;
  if(D.tx.length&&(!lb||(Date.parse(t)-Date.parse(lb))/864e5>=7))h+=`<div class="card warn">${lb?'마지막 백업: '+lb:'아직 백업한 적이 없습니다.'} ${btn('backup','지금 백업')}</div>`;
  if(!D.cards.length)h+=`<div class="card warn"><b>처음 설정</b><br>더보기에서 통장 시작 잔액, 카드, 대출을 먼저 등록해 주세요. ${btn('tab','설정하러 가기','more')}</div>`;
  const cards=D.cards.filter(c=>c.type==='credit').map(c=>({c,d:nextDue(c.id)})).filter(x=>x.d);
  h+=`<div class="card"><h2>카드 결제 예정</h2>${cards.map(({c,d})=>`<div class="item">${row(esc(c.name)+`<div class="sub">${d.date}${d.date<=t?' · 결제일 지남':''}</div>`,won(d.sum))}${btn('paycard',d.date<=t?'결제 확인':'미리 결제 처리',c.id)}</div>`).join('')||'<div class="sub">예정된 결제가 없습니다.</div>'}</div>`;
  const ofKind=k=>subs.filter(s=>s.kind===k);
  for(const[k,title]of[['sub','구독료'],['fixed','고정지출']]){
    const l=ofKind(k);
    h+=`<div class="card"><h2>${title}</h2>${l.length?row('월 합계',won(sum(l,monthly)))+row('1년 환산',won(sum(l,monthly)*12))+row('다음 결제일',l[0].next+' '+esc(l[0].name)):'<div class="sub">등록된 항목이 없습니다.</div>'}
    ${l.map(s=>{const due=s.next<=t,trial=s.trialEnd&&s.trialEnd>=t;return due||trial?`<div class="item">${row(esc(s.name)+`<div class="sub">${due?s.next+' 결제 확인 필요':''}${trial?' 무료체험 종료 '+s.trialEnd:''}</div>`,won(s.amount))}${due?`<div class="chips">${btn('subok','지출로 기록',s.id)}${btn('subskip','이번은 건너뛰기',s.id)}</div>`:''}</div>`:''}).join('')}</div>`;
  }
  return h;
}

/* ---------- 입력 ---------- */
function entry(){
  const e=view.edit?find('tx',view.edit):null;
  const type=e?e.type:(view.type||'expense');
  let h=e?'<h2>내역 수정</h2>':`<div class="chips">${[['expense','지출'],['income','수입'],['transfer','이체·충전'],['loan','대출 상환']].map(([v,l])=>`<button type="button" data-a="type" data-id="${v}" class="${v===type?'on':''}">${l}</button>`).join('')}</div>`;
  h+=`<form data-f="${type}" class="card" autocomplete="off">`;
  if(type==='expense'){
    const pay=e?.pay||view.pay||D.set.lastPay||'a:a-cash',cat=e?.cat||view.cat||'식비';
    if(!e)h+=`${D.quick.length?'<div class="sub">자주 쓰는 지출</div><div class="chips">'+D.quick.map(q=>btn('quick',esc(q.label),q.id)).join('')+'</div>':''}`;
    h+=`<div class="sub">구매처</div><div class="chips">${['쿠팡','네이버쇼핑'].map(s=>`<button type="button" data-a="shop" data-id="${s}" class="${(e?e.shop:view.shop)===s?'on':''}">${s}</button>`).join('')}</div>
    <input type="hidden" name="shop" value="${esc(e?e.shop:view.shop||'')}">
    ${money('금액','amount',e?e.amount:view.amount??'')}
    ${select('분류','cat',D.set.cats.map(c=>opt(c,c,cat)).join(''))}
    ${select('결제수단','pay',payOpts(pay))}
    <details ${e?.splits||e?.months>1||view.months?'open':''}><summary>더 입력 (날짜·메모·나누기·할부)</summary>
    ${field('날짜','date','type="date" required',e?.date||today())}
    ${field('메모','memo','maxlength="100"',e?.memo||view.memo||'')}
    ${money('나누기: 위 금액 중 이만큼은','splitAmt',e?.splits?e.splits[1].amount:'')}
    ${select('나눈 금액의 분류','splitCat',D.set.cats.map(c=>opt(c,c,e?.splits?e.splits[1].cat:'생필품')).join(''))}
    <div class="sub" id="rest"></div>
    ${field('할부 개월 수 (신용카드만, 일시불은 1)','months','type="number" min="1" max="60" inputmode="numeric"',e?.months||1)}
    ${e?'':'<label><input type="checkbox" name="quick"> 자주 쓰는 지출로 저장</label>'}
    </details>`;
  }else if(type==='income'){
    h+=money('금액','amount',e?e.amount:'')+select('분류','cat',D.set.incomes.map(c=>opt(c,c,e?.cat)).join(''))+select('받은 곳','acct',acctOpts(e?e.pay.slice(2):'a-bank'))+field('날짜','date','type="date" required',e?.date||today())+field('메모','memo','maxlength="100"',e?.memo||'');
  }else if(type==='transfer'){
    h+='<div class="sub">통장 이동, 적금, 쿠페이머니·네이버페이 충전은 지출로 세지 않습니다.</div>'+money('금액','amount')+select('보내는 곳','from',acctOpts('a-bank'))+select('받는 곳','to',acctOpts('a-save'))+field('날짜','date','type="date" required',today())+field('메모','memo','maxlength="100"');
  }else{
    if(!D.loans.length)return h+'먼저 더보기에서 대출을 등록해 주세요.</form>';
    h+=select('대출','loan',D.loans.map(l=>opt(l.id,l.name)).join(''))+money('갚은 원금','principal')+money('이자 (이 금액만 지출)','interest')+select('출금 통장','acct',acctOpts('a-bank'))+field('날짜','date','type="date" required',today());
  }
  return h+`<button class="pri">${e?'수정 저장':'저장'}</button>${e?btn('tab','취소','list','pri'):''}</form>`;
}

/* ---------- 내역 ---------- */
const TYPE={income:'수입',expense:'지출',refund:'환불',transfer:'이체',loan:'대출 상환',cardpay:'카드대금',adjust:'잔액 맞춤',opening:'기존 카드 미결제'};
function describe(t){
  if(t.type==='transfer')return`${esc(nameOf('accounts',t.from))} → ${esc(nameOf('accounts',t.to))}`;
  if(t.type==='loan')return`${esc(nameOf('loans',t.loan))} (이자 ${won(t.interest)})`;
  if(t.type==='cardpay')return esc(nameOf('cards',t.card));
  if(t.type==='adjust')return esc(nameOf('accounts',t.acct));
  if(t.type==='opening')return esc(nameOf('cards',t.card));
  return`${esc(t.splits?t.splits.map(s=>s.cat+' '+won(s.amount)).join(' + '):t.cat)} · ${esc(payName(t.pay))}${t.shop?' · '+esc(t.shop):''}${t.months>1?' · '+t.months+'개월 할부':''}`;
}
function listRows(){
  const q=(view.q||'').trim(),m=view.month||month();
  const l=D.tx.filter(t=>q?(describe(t)+esc(t.memo||'')+TYPE[t.type]+t.date+t.amount).includes(esc(q)):t.date.startsWith(m)).sort((a,b)=>b.date.localeCompare(a.date)||b.m-a.m);
  return l.map(t=>{
    const amt=t.type==='loan'?t.principal+t.interest:t.amount;
    const sign=t.type==='income'||t.type==='refund'?'plus':t.type==='expense'?'minus':'';
    return`<div class="item">${row(`${t.date.slice(5)} ${TYPE[t.type]}<div class="sub">${describe(t)}${t.memo?' · '+esc(t.memo):''}</div>`,won(amt),sign)}<div class="chips">${t.type==='expense'&&!t.existing||t.type==='income'?btn('edit','수정',t.id):''}${t.type==='expense'&&!t.existing?btn('refund','환불',t.id):''}${btn('deltx','삭제',t.id,'sm danger')}</div></div>`;
  }).join('')||'<div class="sub">내역이 없습니다.</div>';
}
function list(){
  return`<div class="card">${field('월 선택','month','type="month" data-live="month"',view.month||month())}${field('검색 (전체 기간)','q','data-live="q" placeholder="예: 쿠팡, 교통, 병원"',view.q||'')}<div id="rows">${listRows()}</div></div>`;
}

/* ---------- 자산 ---------- */
function trend(){
  const ms=[];let m=month();
  for(let i=0;i<12&&m>=D.created.slice(0,7);i++){ms.unshift(m);m=prevM(m)}
  const v=ms.map(x=>worth(x).E),max=Math.max(0,...v),min=Math.min(0,...v),span=max-min||1;
  const H=120,y=n=>10+(max-n)/span*H,w=300/ms.length;
  return`<svg viewBox="0 0 320 160" role="img" aria-label="월별 순자산">${ms.map((x,i)=>{const cx=10+w*i+w/2;return`<rect x="${cx-Math.min(w*.3,14)}" y="${Math.min(y(v[i]),y(0))}" width="${Math.min(w*.6,28)}" height="${Math.max(2,Math.abs(y(v[i])-y(0)))}" fill="${v[i]<0?'#b3362b':'#0f6e66'}"/><text x="${cx}" y="152" text-anchor="middle" font-size="10">${+x.slice(5)}월</text>`}).join('')}<line x1="10" x2="310" y1="${y(0)}" y2="${y(0)}" stroke="#888"/></svg>`+ms.slice().reverse().map((x,i)=>row(x,won(v[v.length-1-i]))).join('');
}
function assets(){
  const w=worth(),max=Math.max(w.A,w.L,Math.abs(w.E));
  const inst=D.cards.flatMap(c=>{const d=dues(c.id);return D.tx.filter(t=>t.card===c.id&&t.months>1&&t.type==='expense').map(t=>({t,c,left:d.filter(x=>x.t===t.id)})).filter(x=>x.left.length)});
  const man=manualAt(month()),items=man?man.items:[];
  return`<div class="card"><h2>자산 · 부채 · 자본</h2>${row('자산',won(w.A))}${bar(w.A,max)}${row('부채',won(w.L))}${bar(w.L,max,'debt')}${row('자본 (자산 - 부채)',won(w.E))}${bar(w.E,max,w.E<0?'over':'')}
  <details><summary>상세 보기</summary><b>자산</b>${w.assets.map(x=>row(esc(x.name),won(x.v))).join('')}<b>부채</b>${w.debts.map(x=>row(esc(x.name),won(x.v))).join('')||'<div class="sub">없음</div>'}</details></div>
  <div class="card"><h2>남은 할부</h2>${inst.map(({t,c,left})=>`<div class="item">${row(esc(t.memo||t.cat)+`<div class="sub">${esc(c.name)} · ${t.months-left.length}/${t.months}회 납부 · ${left[left.length-1].date.slice(0,7)} 끝</div>`,won(sum(left,x=>x.amt)))}${bar(t.months-left.length,t.months)}<div class="chips">${btn('pre1','1회차 선결제',t.id)}${btn('preall','남은 전액 선결제',t.id)}</div></div>`).join('')||'<div class="sub">남은 할부가 없습니다.</div>'}</div>
  <div class="card"><h2>월별 순자산</h2>${trend()}</div>
  <form class="card" data-f="manual"><h2>월말 잔액 (한 달에 한 번)</h2><div class="sub">통장·카드·대출은 자동 계산됩니다. 여기에는 보증금, 주식, 보험 해약환급금처럼 따로 있는 것만 적어 주세요. 지난달 값이 미리 채워져 있습니다.</div>
  ${field('기준 월','month','type="month" required',month())}
  ${[...items,{},{}].map((it,i)=>`<div class="item">${field('이름','n'+i,'',it.name||'')}${money('금액','v'+i,it.amount??'')}${select('구분','k'+i,opt('asset','자산',it.kind)+opt('debt','부채',it.kind))}</div>`).join('')}
  <input type="hidden" name="count" value="${items.length+2}"><button class="pri">저장</button></form>`;
}

/* ---------- 더보기 ---------- */
function more(){
  const sec=(id,title,body)=>`<details class="card" data-sec="${id}" ${view.sec===id?'open':''}><summary>${title}</summary>${body}</details>`;
  const e=view.subEdit?find('subs',view.subEdit):null;
  return sec('backup','백업 · 불러오기',`<div class="sub">마지막 백업: ${D.set.lastBackup||'없음'}</div>${btn('backup','백업 파일 저장','','pri')}
   <form data-f="restore">${field('백업 파일 선택','file','type="file" accept=".json,application/json" required')}${field('그 백업의 비밀번호','pw','type="password" required autocomplete="off"')}${select('방식','mode',opt('merge','합치기 (같은 내역은 한 번만)')+opt('replace','백업 내용으로 바꾸기'))}<button class="pri">불러오기</button></form>
   ${localStorage.getItem(PREV)?btn('undo','불러오기 전으로 되돌리기','','pri'):''}${btn('csv','엑셀용 저장 (암호화 안 됨)','','pri')}`)
  +sec('acct','통장 · 시작 잔액',D.accounts.map(a=>`<form data-f="acct" class="item"><input type="hidden" name="id" value="${a.id}">${field('이름','name','required',a.name)}${money('시작 잔액','opening',a.opening)}<div class="sub">현재 잔액 ${won(balance(a))}</div>${money('실제 잔액과 다르면 실제 금액 입력','actual')}<div class="chips"><button class="sm">저장</button>${a.id.startsWith('a-')?'':btn('delacct','삭제',a.id,'sm danger')}</div></form>`).join('')+`<form data-f="acct" class="item"><b>새 통장 추가</b>${field('이름','name','required')}${money('시작 잔액','opening')}<button class="sm">추가</button></form>`)
  +sec('card','카드',D.cards.map(c=>`<div class="item">${row(esc(c.name)+`<div class="sub">${c.type==='credit'?`신용 · 마감 ${c.closeDay===31?'말일':c.closeDay+'일'} · 결제 ${c.payDay}일 · 이번 달 사용 ${won(sum(D.tx.filter(t=>t.pay==='c:'+c.id&&t.date.startsWith(month())&&!t.existing),t=>t.type==='refund'?-t.amount:t.type==='expense'?t.amount:0))}`:'체크 · '+esc(nameOf('accounts',c.account))}</div>`,btn('delcard','삭제',c.id,'sm danger'))}</div>`).join('')
   +`<form data-f="card" class="item"><b>카드 추가</b> <div class="sub">카드번호는 입력하지 마세요.</div>${field('별명','name','required maxlength="20"')}${select('종류','type',opt('credit','신용카드')+opt('check','체크카드'))}${select('결제(출금) 통장','account',acctOpts('a-bank'))}${field('결제일 (신용)','payDay','type="number" min="1" max="31"',14)}${field('이용기간 마지막 날 (신용, 말일은 31)','closeDay','type="number" min="1" max="31"',31)}<div class="sub">예: 결제일 14일에 "전월 1일~말일" 사용분이 나가면 31. 카드사 앱의 이용기간을 확인하세요.</div>${money('지금 남아 있는 일시불 미결제액','unpaid')}<button class="pri">카드 등록</button></form>`
   +(D.cards.some(c=>c.type==='credit')?`<form data-f="oldinst" class="item"><b>기존 할부 등록</b>${select('카드','card',D.cards.filter(c=>c.type==='credit').map(c=>opt(c.id,c.name)).join(''))}${field('이름','memo','required')}${money('처음 총액','amount')}${field('전체 개월 수','months','type="number" min="2" max="60" required')}${field('이미 낸 회차','paid','type="number" min="0" required')}${field('다음 결제일','next','type="date" required')}<button class="pri">할부 등록</button></form>`:'')
   +`<form data-f="shoppay" class="item"><b>구매처별 평소 카드</b>${['쿠팡','네이버쇼핑'].map((s,i)=>select(s,'s'+i,opt('','마지막에 쓴 것')+payOpts(D.set.shopPay[s]))).join('')}<button class="sm">저장</button></form>`)
  +sec('sub','구독료 · 고정지출',D.subs.map(s=>`<div class="item">${row(esc(s.name)+`<div class="sub">${s.kind==='sub'?'구독':'고정지출'} · ${s.cycle==='y'?'매년':'매월'} · ${s.canceled?'해지':'다음 '+s.next} · ${esc(payName(s.pay))}</div>`,won(s.amount))}<div class="chips">${btn('subedit','수정',s.id)}${btn('subcancel',s.canceled?'다시 사용':'해지 표시',s.id)}${btn('delsub','삭제',s.id,'sm danger')}</div></div>`).join('')
   +`<form data-f="sub" class="item"><b>${e?'수정':'새로 등록'}</b><input type="hidden" name="id" value="${e?.id||''}">${select('구분','kind',opt('sub','구독료',e?.kind)+opt('fixed','고정지출(통신비·보험료·월세)',e?.kind))}${field('이름','name','required',e?.name||'')}${money('금액','amount',e?.amount??'')}${select('주기','cycle',opt('m','매월',e?.cycle)+opt('y','매년',e?.cycle))}${field('다음 결제일','next','type="date" required',e?.next||today())}${select('결제수단','pay',payOpts(e?.pay||'a:a-bank'))}${select('분류','cat',D.set.cats.map(c=>opt(c,c,e?.cat||'문화')).join(''))}${field('무료체험 종료일 (있으면)','trialEnd','type="date"',e?.trialEnd||'')}<button class="pri">저장</button></form>`)
  +sec('loan','대출',D.loans.map(l=>row(esc(l.name),won(loanBal(l))+' '+btn('delloan','삭제',l.id,'sm danger'))).join('')+`<form data-f="loanadd">${field('대출 이름','name','required')}${money('지금 남은 원금','opening')}<button class="pri">대출 등록</button></form>`)
  +sec('set','예산 · 분류',`<form data-f="settings">${money('월 전체 예산','budget',D.set.budget||'')}${money('장보기 예산 (식자재+생필품)','food',D.set.food||'')}${field('지출 분류 (쉼표로 구분)','cats','required',D.set.cats.join(', '))}${field('수입 분류','incomes','required',D.set.incomes.join(', '))}<button class="pri">저장</button></form>${D.quick.length?'<b>자주 쓰는 지출 삭제</b><div class="chips">'+D.quick.map(q=>btn('delquick',esc(q.label)+' ✕',q.id)).join('')+'</div>':''}`)
  +sec('stat','장보기 · 분류별 통계',stats())
  +sec('pw','비밀번호',`<div class="sub">비밀번호를 잊으면 복구할 수 없습니다. 바꾸기 전에 만든 백업은 예전 비밀번호로 열립니다.</div><form data-f="pw">${field('새 비밀번호 (6자 이상)','p1','type="password" minlength="6" required autocomplete="new-password"')}${field('새 비밀번호 확인','p2','type="password" required autocomplete="new-password"')}<button class="pri">바꾸기</button></form>`)
  +btn('lock','지금 잠그기','','pri');
}
function stats(){
  const m=month(),a=lines(m),b=lines(prevM(m));
  const group=(k,f)=>{const keys=[...new Set([...a,...b].filter(f).map(x=>x[k]).filter(Boolean))];return keys.map(n=>{const c=sum(a.filter(x=>f(x)&&x[k]===n),x=>x.amt),p=sum(b.filter(x=>f(x)&&x[k]===n),x=>x.amt);return row(esc(n)+`<div class="sub">지난달 ${won(p)}</div>`,won(c))}).join('')||'<div class="sub">내역 없음</div>'};
  const food=sum(a.filter(isFood),x=>x.amt);
  return`<div class="item"><b>장보기</b>${row('이번 달',won(food))}${row('지난달',won(sum(b.filter(isFood),x=>x.amt)))}${D.set.food?row('남은 장보기 예산',won(D.set.food-food))+bar(food,D.set.food,food>D.set.food?'over':''):''}</div><div class="item"><b>구매처별 (전체 분류)</b>${group('shop',x=>x.shop)}</div><div class="item"><b>분류별</b>${group('cat',()=>true)}</div>`;
}

/* ---------- 그리기 ---------- */
function render(){
  if(!D)return lockScreen();
  const pages={home,entry,list,assets,more};
  $('#app').innerHTML=`<header><h1>내 가계부</h1><span class="sub">${today()}</span></header>${pages[tab]()}<nav>${[['home','홈'],['entry','입력'],['list','내역'],['assets','자산'],['more','더보기']].map(([v,l])=>`<button type="button" data-a="tab" data-id="${v}" class="${v===tab?'on':''}">${l}</button>`).join('')}</nav>`;
}
function lockScreen(){
  const has=!!localStorage.getItem(KEY);
  $('#app').innerHTML=`<header><h1>내 가계부</h1></header>`+(has
   ?`<form class="card" data-f="unlock">${field('비밀번호','pw','type="password" required autocomplete="current-password"')}<button class="pri">열기</button></form><details class="card"><summary>비밀번호를 잊었어요</summary><p>복구할 수 없습니다. 이 기기의 내역을 모두 지우고 새로 시작할 수만 있습니다.</p>${btn('wipe','모두 지우기','','sm danger')}</details>`
   :`<div class="card warn"><b>꼭 읽어 주세요.</b> 비밀번호를 잊으면 내역과 백업 파일을 <b>복구할 수 없습니다.</b> 종이에 적어 안전한 곳에 보관하세요.</div>
   <form class="card" data-f="create"><h2>처음 시작</h2>${field('비밀번호 만들기 (6자 이상)','p1','type="password" minlength="6" required autocomplete="new-password"')}${field('비밀번호 확인','p2','type="password" required autocomplete="new-password"')}<button class="pri">시작하기</button></form>
   <form class="card" data-f="startFrom"><h2>다른 기기의 백업으로 시작</h2>${field('백업 파일','file','type="file" accept=".json,application/json" required')}${field('백업 비밀번호','pw','type="password" required')}<button class="pri">불러와서 시작</button></form>`);
}
function lock(){D=null;CK=null;SALT=null;view={};tab='home';lockScreen()}

/* ---------- 파일 ---------- */
function download(name,text,type){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
function merge(cur,inc){
  const gone=new Set([...cur.deleted,...inc.deleted]),out={...cur,deleted:[...gone]};
  for(const k of['tx','accounts','cards','subs','loans','quick','manual']){
    const map=new Map();
    for(const x of[...cur[k],...inc[k]]){const o=map.get(x.id);if(!o||(x.m||0)>(o.m||0))map.set(x.id,x)}
    out[k]=[...map.values()].filter(x=>!gone.has(x.id));
  }
  const newer=(inc.set.m||0)>(cur.set.m||0)?inc.set:cur.set;
  out.set={...newer,lastBackup:cur.set.lastBackup,cats:[...new Set([...cur.set.cats,...inc.set.cats])],incomes:[...new Set([...cur.set.incomes,...inc.set.incomes])]};
  out.created=cur.created<inc.created?cur.created:inc.created;
  return out;
}
const valid=d=>d&&['tx','accounts','cards','subs','loans','quick','manual','deleted'].every(k=>Array.isArray(d[k]))&&d.set&&['tx','accounts','cards','subs','loans','quick','manual'].every(k=>d[k].every(x=>x&&/^[\w-]+$/.test(x.id)));

/* ---------- 저장 처리 ---------- */
const need=(v,msg='금액을 입력해 주세요.')=>{if(!(v>0))throw Error(msg);return v};
const forms={
  async create(f){if(f.p1!==f.p2)throw Error('비밀번호가 서로 다릅니다.');SALT=crypto.getRandomValues(new Uint8Array(16));CK=await derive(f.p1,SALT);D=fresh();await save();navigator.storage?.persist?.()},
  async unlock(f){try{const r=await open_(localStorage.getItem(KEY),f.pw);D=r.data;CK=r.key;SALT=r.salt;last=Date.now()}catch{throw Error('비밀번호가 맞지 않습니다.')}},
  async startFrom(f){let r;try{r=await open_(await f.file.text(),f.pw);if(!valid(r.data))throw 0}catch{throw Error('파일이나 비밀번호를 확인해 주세요.')}D=r.data;CK=r.key;SALT=r.salt;await save();navigator.storage?.persist?.()},
  async restore(f){
    let r;try{r=await open_(await f.file.text(),f.pw);if(!valid(r.data))throw 0}catch{throw Error('파일이나 비밀번호를 확인해 주세요.')}
    if(!confirm(f.mode==='merge'?'백업 내역을 지금 내역과 합칠까요?':'지금 내역을 백업 내용으로 바꿀까요?'))return false;
    await save();localStorage.setItem(PREV,localStorage.getItem(KEY));
    D=f.mode==='merge'?merge(D,r.data):r.data;toast('불러왔습니다.');
  },
  expense(f){
    const amount=need(num(f.amount)),old=view.edit?find('tx',view.edit):null;
    const months=Math.max(1,Math.min(60,num(f.months)||1)),card=creditCard(f.pay);
    if(months>1&&!card)throw Error('할부는 신용카드만 가능합니다.');
    const s=num(f.splitAmt);if(s&&(s<0||s>=amount))throw Error('나눈 금액은 전체 금액보다 작아야 합니다.');
    if(old&&D.tx.some(x=>x.ref===old.id)&&amount!==old.amount)throw Error('환불이 있는 내역은 금액을 바꿀 수 없습니다. 환불을 먼저 삭제해 주세요.');
    const t={...(old||{id:uid()}),type:'expense',date:f.date,amount,cat:f.cat,pay:f.pay,shop:f.shop,memo:f.memo.trim(),months};
    delete t.splits;delete t.card;delete t.first;delete t.payDay;
    if(s)t.splits=[{cat:f.cat,amount:amount-s},{cat:f.splitCat,amount:s}];
    if(card){t.card=card.id;t.first=firstPay(f.date,card);t.payDay=card.payDay}
    put('tx',t);D.set.lastPay=f.pay;
    if(f.quick)put('quick',{id:uid(),label:(t.memo||t.shop||t.cat)+' '+won(amount),amount,cat:t.cat,pay:t.pay,shop:t.shop,memo:t.memo});
    toast('저장했습니다.');view={};if(old)tab='list';
  },
  income(f){const old=view.edit?find('tx',view.edit):null;put('tx',{...(old||{id:uid()}),type:'income',amount:need(num(f.amount)),cat:f.cat,pay:'a:'+f.acct,date:f.date,memo:f.memo.trim()});toast('저장했습니다.');view={type:'income'};if(old)tab='list'},
  transfer(f){if(f.from===f.to)throw Error('보내는 곳과 받는 곳이 같습니다.');put('tx',{id:uid(),type:'transfer',amount:need(num(f.amount)),from:f.from,to:f.to,date:f.date,memo:f.memo.trim()});toast('저장했습니다.')},
  loan(f){const p=num(f.principal),i=num(f.interest);need(p+i);if(p<0||i<0)throw Error('금액을 확인해 주세요.');put('tx',{id:uid(),type:'loan',loan:f.loan,principal:p,interest:i,amount:p+i,acct:f.acct,date:f.date});toast('저장했습니다.')},
  acct(f){
    const a=f.id?find('accounts',f.id):{id:uid()};
    put('accounts',{...a,name:f.name.trim(),opening:num(f.opening)});
    if(f.actual){const diff=num(f.actual)-balance(find('accounts',a.id));if(diff)put('tx',{id:uid(),type:'adjust',acct:a.id,amount:diff,date:today()})}
    toast('저장했습니다.');
  },
  card(f){
    const c={id:uid(),name:f.name.trim(),type:f.type,account:f.account,payDay:num(f.payDay),closeDay:num(f.closeDay)};
    if(/\d{6,}/.test(c.name.replace(/[\s-]/g,'')))throw Error('카드번호는 입력하지 말고 별명만 적어 주세요.');
    if(c.type==='credit'&&!(c.payDay>=1&&c.payDay<=31&&c.closeDay>=1&&c.closeDay<=31))throw Error('결제일과 이용기간을 확인해 주세요.');
    put('cards',c);const u=num(f.unpaid);
    if(u>0&&c.type==='credit')put('tx',{id:uid(),type:'opening',amount:u,date:today(),card:c.id,first:firstPay(addM(today(),-1),c),payDay:c.payDay,months:1});
    toast('카드를 등록했습니다.');
  },
  oldinst(f){
    const c=find('cards',f.card),months=num(f.months),paid=num(f.paid);
    if(paid<0||paid>=months)throw Error('낸 회차를 확인해 주세요.');
    const day=+f.next.slice(8);
    put('tx',{id:uid(),type:'expense',existing:true,amount:need(num(f.amount)),cat:'기타',pay:'c:'+c.id,card:c.id,date:today(),memo:f.memo.trim(),months,paidBefore:paid,first:addM(f.next,-paid,day),payDay:c.payDay});
    toast('할부를 등록했습니다.');
  },
  shoppay(f){D.set.shopPay={'쿠팡':f.s0,'네이버쇼핑':f.s1};D.set.m=Date.now();toast('저장했습니다.')},
  sub(f){
    const o=f.id?find('subs',f.id):{id:uid(),canceled:false};
    put('subs',{...o,kind:f.kind,name:f.name.trim(),amount:need(num(f.amount)),cycle:f.cycle,next:f.next,day:o.next===f.next?o.day:+f.next.slice(8),pay:f.pay,cat:f.cat,trialEnd:f.trialEnd});
    delete view.subEdit;toast('저장했습니다.');
  },
  loanadd(f){put('loans',{id:uid(),name:f.name.trim(),opening:need(num(f.opening))})},
  settings(f){
    const split=s=>[...new Set(s.split(',').map(x=>x.trim()).filter(Boolean))];
    const cats=split(f.cats),incomes=split(f.incomes);if(!cats.length||!incomes.length)throw Error('분류를 하나 이상 적어 주세요.');
    Object.assign(D.set,{budget:num(f.budget),food:num(f.food),cats,incomes,m:Date.now()});toast('저장했습니다.');
  },
  manual(f){
    const items=[];for(let i=0;i<+f.count;i++)if(f['n'+i].trim())items.push({name:f['n'+i].trim(),amount:num(f['v'+i]),kind:f['k'+i]});
    put('manual',{id:'man-'+f.month,month:f.month,items});D.deleted=D.deleted.filter(x=>x!=='man-'+f.month);toast('저장했습니다.');
  },
  async pw(f){if(f.p1!==f.p2)throw Error('비밀번호가 서로 다릅니다.');SALT=crypto.getRandomValues(new Uint8Array(16));CK=await derive(f.p1,SALT);localStorage.removeItem(PREV);toast('비밀번호를 바꿨습니다. 새로 백업해 두세요.')}
};
function advance(s){s.next=addM(s.next,s.cycle==='y'?12:1,s.day);put('subs',s)}
function payCard(cardId,parts,date){
  const c=find('cards',cardId),total=sum(parts,x=>x.amt);
  const v=prompt('통장에서 실제로 나간 금액을 확인해 주세요.\n(이자·수수료가 붙었으면 그 금액을 포함해 수정)',total);
  if(v===null)return false;
  put('tx',{id:'cp-'+cardId+'-'+parts[0].t+'-'+parts[0].k,type:'cardpay',card:cardId,acct:c.account,amount:num(v),sum:total,parts:parts.map(x=>({t:x.t,k:x.k})),date});
  D.deleted=D.deleted.filter(x=>x!=='cp-'+cardId+'-'+parts[0].t+'-'+parts[0].k);
}
const actions={
  tab(id){tab=id;view={};scrollTo(0,0)},
  type(id){view={type:id}},
  edit(id){
    const t=find('tx',id);
    if(D.tx.some(p=>p.type==='cardpay'&&p.parts.some(x=>x.t===id))){alert('카드대금 결제가 처리된 내역입니다. 그 카드대금 기록을 먼저 삭제해 주세요.');return false}
    view={edit:t.id};tab='entry';scrollTo(0,0);
  },
  quick(id){const q=find('quick',id);view={amount:q.amount,cat:q.cat,pay:q.pay,shop:q.shop,memo:q.memo}},
  refund(id){
    const t=find('tx',id),left=t.amount-sum(D.tx.filter(x=>x.ref===id),x=>x.amount);
    if(left<=0){alert('이미 전액 환불했습니다.');return false}
    const v=prompt('환불 금액 (전액이면 그대로 확인)',left);if(v===null)return false;
    const a=num(v);if(!(a>0&&a<=left)){alert('금액을 확인해 주세요.');return false}
    const r={id:uid(),type:'refund',ref:id,amount:a,cat:t.cat,shop:t.shop,pay:t.pay,date:today(),memo:t.memo};
    const c=creditCard(t.pay);if(c){r.card=c.id;r.first=firstPay(r.date,c);r.payDay=c.payDay;r.months=1}
    put('tx',r);toast('환불을 기록했습니다.');
  },
  deltx(id){
    const t=find('tx',id);
    if(t.type!=='cardpay'&&D.tx.some(p=>p.type==='cardpay'&&p.parts.some(x=>x.t===id))){alert('카드대금 결제가 처리된 내역입니다. 그 카드대금 기록을 먼저 삭제해 주세요.');return false}
    if(!confirm('이 내역을 삭제할까요?'))return false;
    D.tx.filter(x=>x.ref===id).forEach(x=>del('tx',x.id));
    if(t.sub){const s=find('subs',t.sub);if(s&&t.due<s.next){s.next=t.due;put('subs',s)}}
    del('tx',id);
  },
  paycard(id){const d=nextDue(id);return payCard(id,d.parts,today())},
  pre1(id){const t=find('tx',id);return payCard(t.card,dues(t.card).filter(x=>x.t===id).slice(0,1),today())},
  preall(id){const t=find('tx',id);return payCard(t.card,dues(t.card).filter(x=>x.t===id),today())},
  subok(id){
    const s=find('subs',id),v=prompt(s.name+' 결제 금액',s.amount);if(v===null)return false;
    const a=num(v);if(!(a>0))return false;
    const tid='sub-'+id+'-'+s.next,t={id:tid,sub:id,due:s.next,type:'expense',date:s.next,amount:a,cat:s.cat,pay:s.pay,shop:'',memo:s.name,months:1};
    const c=creditCard(s.pay);if(c){t.card=c.id;t.first=firstPay(t.date,c);t.payDay=c.payDay}
    if(!find('tx',tid)){D.deleted=D.deleted.filter(x=>x!==tid);put('tx',t)}
    advance(s);
  },
  subskip(id){if(!confirm('이번 결제를 건너뛸까요?'))return false;advance(find('subs',id))},
  subedit(id){view={sec:'sub',subEdit:id}},
  subcancel(id){const s=find('subs',id);s.canceled=!s.canceled;put('subs',s)},
  delsub(id){if(!confirm('삭제할까요? 이미 기록한 지출은 남습니다.'))return false;del('subs',id)},
  delquick(id){del('quick',id)},
  delcard(id){if(D.tx.some(t=>t.card===id||t.pay==='c:'+id)||D.subs.some(s=>s.pay==='c:'+id)){alert('이 카드를 쓴 내역이나 구독이 있어 삭제할 수 없습니다.');return false}if(!confirm('카드를 삭제할까요?'))return false;del('cards',id)},
  delacct(id){if(D.tx.some(t=>[t.from,t.to,t.acct].includes(id)||t.pay==='a:'+id)||D.cards.some(c=>c.account===id)||D.subs.some(s=>s.pay==='a:'+id)){alert('사용 중인 통장은 삭제할 수 없습니다.');return false}if(!confirm('통장을 삭제할까요?'))return false;del('accounts',id)},
  delloan(id){if(D.tx.some(t=>t.loan===id)){alert('상환 내역이 있어 삭제할 수 없습니다.');return false}if(!confirm('대출을 삭제할까요?'))return false;del('loans',id)},
  async backup(){const prev=D.set.lastBackup;D.set.lastBackup=today();try{download('가계부백업-'+today()+'.json',await seal(D,CK,SALT),'application/json');toast('다운로드 폴더에 백업 파일을 저장했습니다.')}catch(e){D.set.lastBackup=prev;throw e}},
  async undo(){
    if(!confirm('불러오기 전 상태로 되돌릴까요? 그 뒤에 입력한 내역은 사라집니다.'))return false;
    const pw=prompt('비밀번호를 입력해 주세요.');if(!pw)return false;
    try{const r=await open_(localStorage.getItem(PREV),pw);D=r.data;CK=r.key;SALT=r.salt;localStorage.removeItem(PREV)}catch{alert('비밀번호가 맞지 않습니다.');return false}
  },
  csv(){
    if(!confirm('엑셀용 파일은 암호화되지 않아 누구나 열어볼 수 있습니다. 저장할까요?'))return false;
    const q=v=>{let s=String(v??'');if(typeof v!=='number'&&/^[=+\-@\t\r]/.test(s))s="'"+s;return'"'+s.replace(/"/g,'""')+'"'};
    const rows=[['날짜','종류','금액','분류','결제수단','구매처','메모'],...D.tx.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(t=>[t.date,TYPE[t.type],t.amount,t.splits?t.splits.map(s=>s.cat+' '+s.amount).join(' / '):t.cat||'',t.type==='transfer'?nameOf('accounts',t.from)+' → '+nameOf('accounts',t.to):t.pay?payName(t.pay):t.card?nameOf('cards',t.card):t.acct?nameOf('accounts',t.acct):'',t.shop||'',t.memo||''])];
    download('가계부-'+today()+'.csv','\ufeff'+rows.map(r=>r.map(q).join(',')).join('\r\n'),'text/csv');return false;
  },
  lock(){lock();return false},
  wipe(){if(confirm('이 기기의 가계부 내역을 모두 지울까요? 되돌릴 수 없습니다.')){localStorage.removeItem(KEY);localStorage.removeItem(PREV);lockScreen()}return false}
};

/* ---------- 이벤트 ---------- */
let busy=false;
document.addEventListener('submit',async ev=>{
  ev.preventDefault();if(busy)return;busy=true;
  const el=ev.target,name=el.dataset.f,f={};
  for(const i of el.elements)if(i.name)f[i.name]=i.type==='checkbox'?i.checked:i.type==='file'?i.files[0]:i.value;
  try{
    const r=await forms[name](f);
    if(r!==false){const sec=el.closest('[data-sec]')?.dataset.sec;if(sec)view.sec=sec;if(D&&!['unlock'].includes(name))await save();render()}
  }catch(e){alert(e.message)}finally{busy=false}
});
document.addEventListener('click',async ev=>{
  const b=ev.target.closest('[data-a]');if(!b||busy)return;
  const a=b.dataset.a,id=b.dataset.id;
  if(a==='shop'){
    const form=b.closest('form'),h=form.elements.shop,on=h.value!==id;h.value=on?id:'';
    form.querySelectorAll('[data-a=shop]').forEach(x=>x.classList.toggle('on',on&&x===b));
    if(on){form.elements.cat.value=D.set.cats.includes('식자재')?'식자재':form.elements.cat.value;
      const p=D.set.shopPay[id]||D.tx.filter(t=>t.type==='expense'&&t.shop===id).sort((x,y)=>y.m-x.m)[0]?.pay;
      if(p&&[...form.elements.pay.options].some(o=>o.value===p))form.elements.pay.value=p}
    return;
  }
  busy=true;
  try{
    const sec=b.closest('[data-sec]')?.dataset.sec;
    const r=await actions[a](id);
    if(r!==false){if(sec&&a!=='tab')view.sec=sec;if(D&&!['tab','type','quick','edit','subedit'].includes(a))await save();render()}
  }catch(e){alert(e.message)}finally{busy=false}
});
document.addEventListener('input',ev=>{
  const i=ev.target;
  if(i.dataset.money!==undefined){const neg=i.value.trim().startsWith('-'),d=i.value.replace(/\D/g,'').slice(0,13);i.value=(neg?'-':'')+(d?Number(d).toLocaleString('ko-KR'):'')}
  if(i.dataset.live){view[i.dataset.live]=i.value;$('#rows').innerHTML=listRows()}
  if(i.name==='splitAmt'||i.name==='amount'){const f=i.form,s=f?.elements.splitAmt,r=$('#rest');if(s&&r)r.textContent=num(s.value)?'남은 '+won(num(f.elements.amount.value)-num(s.value))+'은 위의 분류로 저장됩니다.':''}
});
/* 10분 동안 쓰지 않으면 잠금 */
const check=()=>{if(D&&Date.now()-last>IDLE)lock()};
for(const e of['pointerdown','keydown','input','scroll'])document.addEventListener(e,()=>{check();last=Date.now()},{capture:true,passive:true});
setInterval(check,15000);
document.addEventListener('visibilitychange',check);
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js');
lockScreen();
