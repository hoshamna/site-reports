// In-page stand-in for the Supabase pieces the app uses (auth, tables, storage, the accounts function),
// applying the same role rules as source/supabase/security-setup.sql. Injected by tests/support/app.js.
// Seed users: هشام (admin, PIN 1234) and أحمد (buyer, PIN 5678) start as legacy accounts, as after the migration.
(function(){
  const LS=k=>{ try{ return JSON.parse(localStorage.getItem("mock-"+k)||"null"); }catch(e){ return null; } };
  const SV=(k,v)=>localStorage.setItem("mock-"+k,JSON.stringify(v));
  let DB=LS("db");
  const seedCounters=()=>{ if(DB&&!DB.doc_counters) DB.doc_counters={rv:{counter:"rv",last:1022},inv:{counter:"inv",last:+((DB.settings.company.data||{}).invSeq||0)}}; if(DB&&DB.doc_counters&&!DB.doc_counters.cn) DB.doc_counters.cn={counter:"cn",last:0}; };
  if(!DB){ DB={profiles:{},legacy_pins:{
      u1:{id:"u1",name:"هشام",role:"admin",h:"__H1__",data:{notifyLow:true},fails:0},
      u2:{id:"u2",name:"أحمد",role:"buyer",h:"__H2__",data:{mustChange:true},fails:0}},
    users:{}, // auth users by email
    sites:{s1:{id:"s1",data:{id:"s1",name:"فيلا الرحمانية",engineer:"م. مثال",floors:[],items:[],issues:[],photos:[],coverId:"img1"}}},
    site_fin:{s1:{id:"s1",data:{total:85000,payments:[{id:"p1",amount:10000,date:"2026-10-01"}],purchases:[],labor:[],otherCosts:[]}}},
    marks:{}, custody:{c1:{id:"c1",data:{id:"c1",kind:"dep",amount:5000,date:"2026-11-01",by:"هشام"},created_by:null}},
    settings:{company:{id:"company",data:{company:"أصيل للألمنيوم والزجاج ذ م م",cuLow:1000}}}, media:{img1:1} }; }
  const save=()=>SV("db",DB); seedCounters();
  window.__mockDB=()=>DB; window.__log=[];
  let session=LS("session");
  const me=()=>session&&Object.values(DB.profiles).find(p=>p.auth_id===session.user.id);
  const role=()=>{ const p=me(); return p?p.role:null; };
  const name=()=>{ const p=me(); return p?p.name:null; };
  const kind=d=>(d&&d.kind)||"exp";
  const canRead=(t,r)=>{ const R=role(); if(!R) return false;
    if(t==="profiles"||t==="settings"||t==="sites") return true;
    if(t==="site_fin"||t==="backups"||t==="docs") return R==="admin"; if(t==="marks") return R!=="buyer";
    if(t==="doc_counters") return R==="admin";
    if(t==="payroll"||t==="pay_approvals") return (window.__cuEditors||["هشام","GM"]).includes(name())||!!(me().data||{}).permPay;
    if(t==="emp_docs") return (window.__cuEditors||["هشام","GM"]).includes(name())||!!(me().data||{}).permDocs;
    if(t==="app_meta") return true; if(t==="app_errors") return (window.__cuEditors||["هشام","GM"]).includes(name());
    if(t==="custody") return R==="admin"||r.created_by===session.user.id||[r.data.by,r.data.to,r.data.holder].includes(name());
    return false; };
  const canWrite=(t,r,op)=>{ const R=role(); if(!R) return false;
    if(t==="sites") return op==="delete"?R==="admin":R!=="buyer";
    if(t==="site_fin"||t==="settings") return R==="admin"; if(t==="marks") return R!=="buyer";
    if(t==="docs") return R==="admin"&&op!=="delete";
    if(t==="payroll") return (window.__cuEditors||["هشام","GM"]).includes(name())||!!(me().data||{}).permPay; if(t==="pay_approvals") return false;
    if(t==="emp_docs") return (window.__cuEditors||["هشام","GM"]).includes(name())||!!(me().data||{}).permDocs;
    if(t==="custody") return R==="admin"||((r.created_by===session.user.id)&&kind(r.data)==="exp");
    return false; };
  const listeners=new Set();
  const authSubs=new Set();
  const fireAuth=ev=>authSubs.forEach(f=>f(ev,session));
  const chans=[];
  function notify(table,eventType,row){ chans.forEach(c=>c.subs.filter(s=>s.table===table).forEach(s=>{ if(eventType!=="DELETE"&&!canRead(table,row)) return; s.cb({eventType,new:eventType==="DELETE"?{}:{id:row.id,data:row.data},old:{id:row.id}}); })); }
  function q(table){
    const st={op:"select",filters:[],single:false};
    const run=async()=>{ await new Promise(r=>setTimeout(r,table==="profiles"?(window.__mockSlowProfiles||5):5)); const T=DB[table]||(DB[table]={});
      if(st.op==="select"){ if(!session) return {data:null,error:{code:"42501",message:"permission denied"}};
        if(window.__noPayroll&&(table==="payroll"||table==="pay_approvals")) return {data:null,error:{code:"PGRST205",message:"Could not find the table 'public."+table+"' in the schema cache"}};
        let rows=Object.values(T).filter(r=>canRead(table,r)).filter(r=>st.filters.every(([k,v])=>String(r[k])===String(v)));
        if(table==="doc_counters") seedCounters();
        const raw=["profiles","backups","doc_counters","app_meta","app_errors"].includes(table);
        if(raw) rows=rows.map(r=>({...r}));
        if(table==="app_errors") rows.sort((x,y)=>String(y.at).localeCompare(String(x.at)));
        // as PostgREST: ordered when asked, a range when asked, and never more than max_rows (1000) in one answer, without saying so
        const total=rows.length; if(st.ord) rows=[...rows].sort((x,y)=>String(x[st.ord])<String(y[st.ord])?-1:String(x[st.ord])>String(y[st.ord])?1:0);
        if(st.range) rows=rows.slice(st.range[0],st.range[1]+1); if(!st.single) rows=rows.slice(0,window.__maxRows||1000);
        if(!st.single) (window.__selects=window.__selects||{})[table]=(window.__selects[table]||0)+1;
        return st.single?{data:rows[0]||null,error:null}:{data:rows.map(r=>raw?r:{id:r.id,data:JSON.parse(JSON.stringify(r.data))}),error:null,count:st.count?total:null}; }
      if(st.op==="insert"){ if(table!=="app_errors") return {data:null,error:{message:"mock insert"}}; const id=Date.now()+Math.random(); T[id]={id,at:new Date().toISOString(),name:name(),...st.val}; save(); return {data:null,error:null}; }
      if(st.op==="upsert"){ const v=st.val;
        // stability-setup.sql: outdated copies may not save; custody and documents carry a version
        const minV=(DB.app_meta&&DB.app_meta.min_app_version&&DB.app_meta.min_app_version.value)||0;
        if(minV&&["sites","site_fin","marks","custody","docs","settings","payroll"].includes(table)&&!((v.data&&+v.data.appv)>=minV)) return {data:null,error:{code:"42501",message:"stale app: version "+((v.data&&v.data.appv)||0)+" is older than "+minV}};
        if(table==="custody"&&window.__refuse&&window.__refuse[v.id]) return {data:null,error:{code:"42501",message:window.__refuse[v.id]}};   // as custody_guard refuses
        if(table==="custody"||table==="docs"){ const old=T[v.id], cur=old?(+((old.data||{}).v)||0):0; const d={...v.data};
          if(old&&"v0" in d&&d.v0!=="force"&&+d.v0!==cur) return {data:null,error:{code:"40001",message:"conflict: changed by someone else (version "+cur+" now, "+d.v0+" sent)"}};
          delete d.v0; d.v=old?cur+1:1; v.data=d; }
        const ex=T[v.id]; const row=ex?{...ex,data:v.data}:{id:v.id,data:v.data,created_by:session&&session.user.id};
        if(!canWrite(table,row,"upsert")||(ex&&!canWrite(table,ex,"upsert"))){ window.__log.push("DENIED upsert "+table+" "+v.id); return {data:null,error:{code:"42501",message:"new row violates row-level security policy for table \""+table+"\""}}; }
        T[v.id]=row; save(); notify(table,ex?"UPDATE":"INSERT",row); window.__log.push("upsert "+table+" "+v.id); return {data:null,error:null}; }
      if(st.op==="delete"){ const id=st.filters.find(f=>f[0]==="id")[1]; const ex=T[id]; if(ex&&canWrite(table,ex,"delete")){ delete T[id]; save(); notify(table,"DELETE",ex); window.__log.push("delete "+table+" "+id); } else window.__log.push("DENIED delete "+table+" "+id); return {data:null,error:null}; }
    };
    const api={ select(c,o){ st.op="select"; if(o&&o.count) st.count=true; return api; }, order(k){ st.ord=k; return api; }, range(a,b){ st.range=[a,b]; return api; }, limit(){ return api; }, eq(k,v){ st.filters.push([k,v]); return api; }, maybeSingle(){ st.single=true; return api; },
      upsert(v){ st.op="upsert"; st.val=v; return api; }, insert(v){ st.op="insert"; st.val=v; return api; }, delete(){ st.op="delete"; return api; }, then(a,b){ return run().then(a,b); } };
    return api; }
  const client={
    auth:{
      getSession:async()=>{ if(window.__authDelay) await new Promise(r=>setTimeout(r,window.__authDelay)); return {data:{session}}; }, // __authDelay: a slow phone restoring its sign-in
      onAuthStateChange:f=>{ authSubs.add(f); setTimeout(()=>f("INITIAL_SESSION",session),0); return {data:{subscription:{unsubscribe(){authSubs.delete(f);}}}}; },
      signInWithPassword:async({email,password})=>{ await new Promise(r=>setTimeout(r,10)); const u=DB.users[email]; if(!u||u.password!==password) return {error:{message:"Invalid login credentials",status:400}};
        session={access_token:"tok-"+u.id,user:{id:u.id,email}}; SV("session",session); fireAuth("SIGNED_IN"); return {data:{session},error:null}; },
      setSession:async({access_token})=>{ const uid=String(access_token||"").replace(/^tok-/,""); const u=Object.entries(DB.users).find(([,x])=>x.id===uid); if(!u) return {error:{message:"bad token"}};
        session={access_token,user:{id:uid,email:u[0]}}; SV("session",session); fireAuth("SIGNED_IN"); return {data:{session},error:null}; },
      signOut:async()=>{ session=null; SV("session",null); fireAuth("SIGNED_OUT"); return {error:null}; } },
    from:q,
    rpc:async(n,args)=>{
      if(n==="vat_locks_list"){ if(role()!=="admin") return {data:null,error:{message:"not allowed"}}; return {data:Object.values(DB.vat_locks||{}).sort((x,y)=>x.from<y.from?-1:1),error:null}; }
      if(n==="lock_vat_quarter"||n==="reopen_vat_quarter"){ if(!(window.__cuEditors||["هشام","GM"]).includes(name())) return {data:null,error:{code:"42501",message:"not allowed"}};
        DB.vat_locks=DB.vat_locks||{}; DB.vat_lock_log=DB.vat_lock_log||[];
        if(n==="lock_vat_quarter"){ DB.vat_locks[args.p_key]={key:args.p_key,from:args.p_from,to:args.p_to,by:name(),at:new Date().toISOString()}; DB.vat_lock_log.push({q:args.p_key,action:"lock",by:name()}); }
        else { if(!String(args.p_reason||"").trim()) return {data:null,error:{message:"need: a written reason"}}; delete DB.vat_locks[args.p_key]; DB.vat_lock_log.push({q:args.p_key,action:"reopen",by:name(),reason:args.p_reason}); }
        save(); return {data:null,error:null}; }
      if(n==="next_doc_no"||n==="set_doc_counter"){ if(role()!=="admin") return {data:null,error:{message:"not allowed"}}; if(window.__noDocsSql) return {data:null,error:{message:"Could not find the function public."+n,code:"PGRST202"}};
        seedCounters(); const C=DB.doc_counters; const k=args.p_counter;
        const used=Math.max(0,...Object.values(DB.docs||{}).filter(d=>d.data.counter===k).map(d=>+d.data.seq||0));
        if(n==="set_doc_counter"){ if(args.p_last<used) return {data:null,error:{message:"below issued "+used}}; C[k].last=args.p_last; save(); return {data:args.p_last,error:null}; }
        const nx=Math.max(C[k].last,used)+1; C[k].last=nx; save(); window.__log.push("docno "+k+" "+nx); return {data:nx,error:null}; }
      if(n==="approve_payroll"||n==="unapprove_payroll"){ const gm=name()==="GM"||window.__mockGM===true; if(!gm) return {data:null,error:{code:"42501",message:"only the general manager can approve the payroll"}};
        const T=DB.pay_approvals||(DB.pay_approvals={});
        if(n==="unapprove_payroll"){ const ex=T[args.p_month]; delete T[args.p_month]; save(); if(ex) notify("pay_approvals","DELETE",ex); return {data:null,error:null}; }
        const d={...args.p_data,by:"GM",at:Date.now(),date:new Date().toISOString().slice(0,10)}; const row={id:args.p_month,data:d}; T[args.p_month]=row; save(); notify("pay_approvals","INSERT",row); return {data:d,error:null}; }
      if(n==="schema_status"){ if(window.__noSchema) return {data:null,error:{code:"PGRST202",message:"Could not find the function public.schema_status"}};
        return {data:{"security-setup":true,"backup-setup":true,"reminders-setup":true,"docs-setup":true,"custody-guard":true,"audit-setup":true,"payroll-setup":!window.__noPayroll,"limits-setup":true},error:null}; }
      if(n==="custody_balances"){ if(window.__mockBal) return {data:window.__mockBal,error:null};
        // the same rules as ledger-setup.sql
        const num=v=>{ const x=parseFloat(v); return isFinite(x)?x:0; }, bal={main:0}, add=(h,a)=>{ bal[h]=(bal[h]||0)+a; };
        Object.values(DB.custody||{}).forEach(({data:d})=>{ const k=d.kind||"", a=num(d.amount), on=d.hv===2; if(k==="close") return;
          if(k==="dep") add("main",a);
          else if((k===""||k==="exp")&&d.pay!=="credit"&&d.pay!=="gm") add(on&&d.holder&&d.holder!=="main"?d.holder:"main",-a);
          else if(k==="spay"&&d.method==="cash") add("main",-a);
          else if(k==="xfer"&&on&&d.to){ const out=d.dir!=="back"; add("main",out?-a:a); if(d.to!=="main") add(d.to,out?a:-a); } });
        const r2=v=>Math.round(v*100)/100, holders={}; Object.keys(bal).forEach(h=>{ if(h!=="main") holders[h]=r2(bal[h]); });
        return {data:{main:r2(bal.main),holders},error:null}; }
      if(n==="audit_of"){ return {data:(window.__auditRows||[]).filter(r=>r.tbl===args.p_tbl&&r.row_id===args.p_id),error:null}; }
      if(n==="is_cu_editor"){ if(window.__noGuardSql) return {data:null,error:{message:"Could not find the function public.is_cu_editor",code:"PGRST202"}}; const p=me(); return {data:!!p&&(window.__cuEditors||["هشام","GM"]).includes(p.name),error:null}; }
      if(n==="sub_create"){ window.__subCreated=args; return {data:"c3d4".repeat(16),error:null}; }
      if(n==="vo_create"){ window.__voCreated=args; return {data:"a1b2".repeat(16),error:null}; }
      if(n==="roles_status"){ return window.__mockRoles?{data:window.__mockRoles,error:null}:{data:null,error:{message:"no rpc"}}; }
      if(window.__mockLedger&&["supplier_balances","payroll_month","vat_quarter"].includes(n)){ const L=window.__mockLedger; const v=n==="supplier_balances"?L.sup:n==="payroll_month"?(L.pay||{})[args.m]:(L.vat||{})[args.p_from]; return v===undefined?{data:null,error:{message:"no rpc"}}:{data:v,error:null}; }
      if(n!=="login_list") return {error:{message:"no rpc"}}; return {data:[...Object.values(DB.profiles).map(p=>({id:p.id,name:p.name,role:p.role,legacy:false})),...Object.values(DB.legacy_pins).map(p=>({id:p.id,name:p.name,role:p.role,legacy:true}))],error:null}; },
    channel:n=>{ const c={n,subs:[],on(ev,f,cb){ c.subs.push({table:f.table,cb}); return c; },subscribe(){ chans.push(c); return c; }}; return c; },
    removeChannel:c=>{ const i=chans.indexOf(c); if(i>=0) chans.splice(i,1); },
    storage:{from:()=>({
      createSignedUrls:async(ids)=>{ if(!session) return {data:null}; return {data:ids.map(id=>({path:id,signedUrl:"/signed/"+id+".svg?t=1"}))}; },
      download:async id=>({data:new Blob(["x"],{type:"image/jpeg"}),error:null}),
      upload:async(id)=>{ DB.media[id]=1; save(); return {error:null}; },
      remove:async()=>({error:null}) })}
  };
  window.supabase={createClient:()=>client};
  // the accounts Edge Function, same rules as accounts.ts
  const sha=async t=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(t)))].map(b=>b.toString(16).padStart(2,"0")).join("");
  const pw=(id,pin)=>`Aseel!${pin}#${id}`, em=id=>`${id}@users.aseelalum.com`;
  const mk=(id,pin)=>{ const uid="auth-"+id; DB.users[em(id)]={id:uid,password:pw(id,pin)}; return uid; };
  const R=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{"content-type":"application/json"}});
  const of=window.fetch.bind(window);
  window.fetch=async(url,init)=>{ const u=String(url);
    if(u.includes("/functions/v1/accounts")){ const b=JSON.parse(init.body); window.__log.push("fn "+b.action);
      const tok=(init.headers.Authorization||"").replace("Bearer tok-",""); const caller=Object.values(DB.profiles).find(p=>p.auth_id===tok);
      if(b.action==="claim"){ const L=DB.legacy_pins[b.id]; if(!L) return R({error:"no legacy"},404); if(await sha("aseel|"+b.id+"|"+b.pin)!==L.h){ L.fails++; save(); return R({error:"wrong pin"},401); }
        DB.profiles[b.id]={id:b.id,auth_id:mk(b.id,b.pin),name:L.name,role:L.role,data:L.data}; delete DB.legacy_pins[b.id]; save(); return R({ok:true}); }
      // sign-in through the function, as accounts.ts: 5 wrong PINs lock the account for 15 minutes
      if(b.action==="login"){
        const P=DB.profiles[b.id]; if(!P) return R({error:"no user"},404); const d=P.data||(P.data={});
        if((window.__pwResetIds||[]).includes(b.id)){ d.pwReset=true; save(); }
        if(d.pwReset) return R({error:"reset"},403);
        if((d.lockUntil||0)>Date.now()) return R({error:"locked",until:d.lockUntil},423);
        const U=DB.users[em(b.id)]; if(!U||U.password!==pw(b.id,b.pin)){ const f=(d.fails||0)+1; if(f>=5){ d.fails=0; d.lockUntil=Date.now()+15*60000; save(); return R({error:"locked",until:d.lockUntil},423); } d.fails=f; save(); return R({error:"wrong pin",left:5-f},401); }
        delete d.fails; delete d.lockUntil; save();
        return R({access_token:"tok-"+U.id,refresh_token:"r-"+U.id,weak:!!window.__weakPinCheck&&P.role==="admin"&&String(b.pin).length<6}); }
      if(!caller) return R({error:"not signed in"},401);
      if(b.action==="setPin"){ const self=b.id===caller.id; if(!self&&caller.role!=="admin") return R({error:"forbidden"},403); const P=DB.profiles[b.id]; mk(b.id,b.pin); P.data={...P.data,mustChange:!self}; delete P.data.pwReset; save(); notify("profiles","UPDATE",{id:b.id,data:{}}); return R({ok:true}); }
      if(caller.role!=="admin") return R({error:"forbidden"},403);
      if(b.action==="create"){ if(Object.values(DB.profiles).some(p=>p.name===b.name)) return R({error:"name exists"},409); const id="n"+Date.now().toString(36); DB.profiles[id]={id,auth_id:mk(id,b.pin),name:b.name,role:b.role,data:{mustChange:true}}; save(); return R({ok:true,id}); }
      if(b.action==="update"){ const P=DB.profiles[b.id]; if(b.role!==undefined){ if(b.id===caller.id) return R({error:"own role"},400); P.role=b.role; } ["canBackup","notifyLow","notifySalary","permDocs","permPay"].forEach(k=>{ if(b[k]!==undefined) P.data={...P.data,[k]:!!b[k]}; }); save(); return R({ok:true}); }
      if(b.action==="delete"){ const P=DB.profiles[b.id]; delete DB.users[em(b.id)]; delete DB.profiles[b.id]; save(); return R({ok:true}); }
      return R({error:"unknown"},400); }
    if(u.includes("/functions/v1/")) return R({error:"mock"},404);
    return of(url,init); };
})();
