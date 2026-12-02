export async function importQuotes(ctx) {
 const {source, admin, publicClient, signIn, result, call, findPage, check, uuid, readJson, fs, mappingFile, mode, saveMapping, credentials}=ctx;
 const q=source.quotes;
 const sc=readJson(process.env.ARTTRAVEL_QUOTE_SCENARIOS);
 const old=readJson(process.env.ARTTRAVEL_REQUEST_SCENARIOS);
 const rm=readJson(process.env.ARTTRAVEL_REQUEST_MAPPING);
 const cm=readJson(ctx.customerFile);
 const map=new Map((fs.existsSync(mappingFile)?readJson(mappingFile):[]).map(x=>[x.ref,x]));
 const same=(a,b)=>a===b||(a==null&&b==null);
 const dec=(value, places=2)=>{
   const raw=String(value);
   check(/^\d+(?:\.\d+)?$/.test(raw),'Invalid decimal');
   const [whole,fraction='']=raw.split('.');
   check(fraction.length<=places,'Invalid decimal precision');
   return BigInt(whole+fraction.padEnd(places,'0'));
 };
 const sum=(values)=>values.reduce((a,b)=>a+b,0n);
 const counts=(items,key)=>items.reduce((o,x)=>(o[key(x)]=(o[key(x)]??0)+1,o),{});
 const targetCounts={NHAP:6,CHO_PHE_DUYET:6,TRA_LAI:4,DA_DUYET:4,DA_GUI:6,TU_CHOI:4,CHAP_NHAN:40};
 const selected=q.filter(x=>x.target.service_confirmation_planned);
 const versions=q.flatMap(x=>x.versions);
 const options=versions.flatMap(v=>v.options);
 check(source.schema_version===1 && source.batch_id==='ARTTRAVEL-B07' && sc.batch_id===source.batch_id+'-SCENARIOS' &&
   q.length===70&&new Set(q.map(x=>x.ref)).size===70&&new Set(q.map(x=>x.request_ref)).size===70&&
   sc.quotes.length===70&&new Set(sc.quotes.map(x=>x.quote_ref)).size===70&&versions.length===82&&options.length===106&&
   q.flatMap(x=>x.versions.at(-1).options).length===94&&options.flatMap(o=>o.lines).length===313&&
   q.filter(x=>x.request_type==='TOUR_DOAN').length===35&&selected.length===40&&selected.filter(x=>x.request_type==='TOUR_DOAN').length===20&&
   sum(selected.map(x=>dec(x.target.expected_transaction_value_vnd)))===233794250000n&&q.filter(x=>x.start_processing_before_quote).length===20,
 'Batch 07 control totals differ');
 const distribution=counts(q,x=>x.target.scenario_status);
 check(Object.entries(targetCounts).every(([k,n])=>distribution[k]===n),'Batch 07 target states differ');
 const adminId='f61e617e-b43d-4010-9782-eb5356be9a6c';
 const staff=await call(admin,'admin_employee_list');
 for(const id of new Set(q.map(x=>x.sales_user_id_expected))) {
   check(staff.some(x=>x.ma_nguoi_dung===id&&x.trang_thai_tai_khoan==='HOAT_DONG'&&x.vai_tro.includes('SALES')),'Inactive/non-SALES assignee');
 }
 const getTable=async (name,fields)=>result(await admin.from(name).select(fields),'Read '+name);
 const [requests,existing,packs,items,parts]=await Promise.all([
   findPage(admin,'internal_request_search_page'),findPage(admin,'internal_quote_search_page'),
   getTable('goi_dich_vu','ma_goi_dich_vu,loai_dich_vu,trang_thai,ten_goi'),
   getTable('hang_muc_dich_vu','ma_hang_muc,ten_hang_muc,don_vi_tinh,trang_thai'),
   getTable('thanh_phan_goi_dich_vu','ma_goi_dich_vu,ma_hang_muc')
 ]);
 const usedRefs=new Set(), plans=[];
 for(const x of q) {
   const m=rm.find(y=>y.ref===x.request_ref), c=cm.find(y=>y.ref===x.customer_ref);
   const scenario=sc.quotes.find(y=>y.quote_ref===x.ref), prev=old.scenarios.find(y=>y.ref===x.request_ref);
   check(m?.status==='verified'&&c?.entity_type==='customer_auth'&&c.ma_khach_hang===m.ma_khach_hang&&
    m.customer_ref===x.customer_ref&&prev?.quote_planned&&prev.sales_ref===x.sales_user_id_expected&&
    scenario?.request_ref===x.request_ref&&scenario.customer_ref===x.customer_ref&&scenario.request_type===x.request_type&&
    scenario.sales_user_id_expected===x.sales_user_id_expected&&scenario.target_quote_scenario_status===x.target.scenario_status&&
    scenario.selected_option_ref===x.target.selected_option_ref&&scenario.service_confirmation_planned===x.target.service_confirmation_planned&&
    scenario.expected_transaction_value_vnd===x.target.expected_transaction_value_vnd&&
    scenario.version_refs.join()===x.versions.map(v=>v.ref).join()&&scenario.latest_option_refs.join()===x.versions.at(-1).options.map(o=>o.ref).join(),
    x.ref+' source mapping mismatch');
   const r=requests.find(y=>y.ma_yeu_cau===m.ma_yeu_cau), cp=map.get(x.ref);
   const quotes=existing.filter(y=>y.ma_yeu_cau===m.ma_yeu_cau);
   check(r?.ma_khach_hang===m.ma_khach_hang&&r.ma_nguoi_phu_trach===x.sales_user_id_expected&&
    r.loai_yeu_cau===x.request_type&&same(r.ma_goi_dich_vu,x.package_id_from_request)&&
    (!cp ? r.trang_thai_yeu_cau===x.source_request_status_at_batch06&&!r.ma_dich_vu_xac_nhan :
      cp.ma_yeu_cau===r.ma_yeu_cau&&['MOI_TIEP_NHAN','DANG_XU_LY','DA_CHOT'].includes(r.trang_thai_yeu_cau)),x.ref+' Cloud request conflicts');
   check(quotes.length<=1&&(!quotes.length||quotes[0].ma_bao_gia===cp?.ma_bao_gia),x.ref+' existing quote requires reconciliation');
   check(!cp?.pending,x.ref+' unresolved checkpoint; read back before retrying '+cp?.pending);
   if(!cp)check(x.start_processing_before_quote===(r.trang_thai_yeu_cau==='MOI_TIEP_NHAN'),x.ref+' start flag mismatch');
   const permitted=packs.filter(g=>g.loai_dich_vu===x.request_type&&(g.trang_thai==='CONG_KHAI'||g.ma_goi_dich_vu===r.ma_goi_dich_vu));
   for(const [i,v] of x.versions.entries()) {
     check(!usedRefs.has(v.ref)&&v.version_no===i+1&&same(v.source_version_ref,x.versions[i-1]?.ref)&&
       Date.parse(v.valid_until)>Date.now()&&v.options.length>=1&&v.options.length<=8,v.ref+' invalid version or expired');
     usedRefs.add(v.ref);
     let phase='NEW', response=null;
     const phases={CREATE_REVISION:['NEW','NHAP'],SAVE_DRAFT:[i?'NHAP':'NEW','NHAP'],SUBMIT_FOR_REVIEW:['NHAP','CHO_PHE_DUYET'],REVIEW_APPROVE:['CHO_PHE_DUYET','DA_DUYET'],REVIEW_RETURN:['CHO_PHE_DUYET','TRA_LAI'],RECORD_SENT:['DA_DUYET','DA_GUI'],RECORD_CUSTOMER_RESPONSE:['DA_GUI','DA_GUI'],RECORD_ACCEPTANCE_AND_CONFIRM_SERVICE:['DA_GUI','DA_GUI']};
     for(const step of v.workflow_steps){
       const pair=phases[step.action];
       check(pair?.[0]===phase&&step.actor_role===(step.action.startsWith('REVIEW_')?'ADMIN':'SALES'),v.ref+' invalid workflow');
       phase=pair[1];
       if(step.action==='RECORD_CUSTOMER_RESPONSE'||step.action==='RECORD_ACCEPTANCE_AND_CONFIRM_SERVICE'){
         check(response===null&&(step.note?.length??0)<=2000,v.ref+' response mismatch');
         response=step.response??'CHAP_NHAN';
         check(['TU_CHOI','DE_NGHI_DIEU_CHINH','CHAP_NHAN'].includes(response)&&(response==='CHAP_NHAN'||step.note?.trim()),v.ref+' invalid response');
       }
       if(step.action==='REVIEW_RETURN')check(step.return_note?.trim()&&step.return_note.length<=2000,v.ref+' invalid return reason');
       if(step.action==='CREATE_REVISION')check(i===1&&step.source_version_ref===v.source_version_ref&&x.versions[i-1].target_customer_response==='DE_NGHI_DIEU_CHINH',v.ref+' invalid revision source');
     }
     check(phase===v.target_version_status&&same(response,v.target_customer_response),v.ref+' target mismatch');
     check(new Set(v.options.map(o=>o.rpc_payload.name)).size===v.options.length,v.ref+' duplicate option names');
     for(const o of v.options){
       const p=o.rpc_payload;
       check(!usedRefs.has(o.ref)&&p.name?.trim()&&p.name.length<=200&&(p.description?.length??0)<=2000&&(p.note?.length??0)<=2000&&
         o.lines.length>=1&&o.lines.length<=50&&o.lines.length===o.line_count&&JSON.stringify(p.items)===JSON.stringify(o.lines.map(l=>l.rpc_payload)),o.ref+' invalid option payload');
       usedRefs.add(o.ref);
       const pkgIds=new Set(),itemIds=new Set();let total=0n;
       for(const l of o.lines){
         const a=l.rpc_payload,n=dec(a.quantity,3),price=dec(a.unitPrice),amount=n*price;
         check(!usedRefs.has(l.ref)&&n>0n&&n<=999999999999n&&price<=999999999999999999n&&amount%1000n===0n&&
           amount===dec(l.expected_line_total_vnd)*1000n&&(a.note?.length??0)<=2000,l.ref+' invalid amount/line');
         usedRefs.add(l.ref);total+=amount/1000n;
         if(a.type==='Gói dịch vụ'){
           const g=permitted.find(p=>p.ma_goi_dich_vu===a.packageId);
           check(g&&g.ten_goi===a.name&&a.unit==='gói'&&!a.itemId&&!pkgIds.has(a.packageId),l.ref+' invalid or repeated package');pkgIds.add(a.packageId);
         }else if(a.type==='Hạng mục dịch vụ'){
           const t=items.find(p=>p.ma_hang_muc===a.itemId);
           check(t&&t.ten_hang_muc===a.name&&t.don_vi_tinh===a.unit&&!a.packageId&&!itemIds.has(a.itemId)&&
            permitted.some(g=>(t.trang_thai==='CONG_KHAI'||g.ma_goi_dich_vu===r.ma_goi_dich_vu)&&parts.some(p=>p.ma_goi_dich_vu===g.ma_goi_dich_vu&&p.ma_hang_muc===a.itemId)),
            l.ref+' invalid or repeated item');itemIds.add(a.itemId);
         }else check(a.type==='Tùy chỉnh'&&!a.itemId&&!a.packageId&&a.name?.trim()&&a.name.length<=200&&a.unit?.trim()&&a.unit.length<=100,l.ref+' invalid custom line');
       }
       check(total===dec(o.expected_total_vnd)&&total<=999999999999999999n&&!parts.some(p=>pkgIds.has(p.ma_goi_dich_vu)&&itemIds.has(p.ma_hang_muc)),o.ref+' total or duplicate package component');
     }
   }
   const last=x.versions.at(-1), chosen=last.options.find(o=>o.ref===x.target.selected_option_ref);
   check(last.target_version_status===x.target.final_version_status&&same(last.target_customer_response,x.target.final_customer_response),x.ref+' final state mismatch');
   check(!x.target.service_confirmation_planned||(chosen?.selected_for_acceptance&&dec(chosen.expected_total_vnd)===dec(x.target.expected_transaction_value_vnd)&&
     Date.parse(r.chi_tiet.thoi_diem_di_du_kien??r.chi_tiet.thoi_diem_bat_dau)>Date.now()),x.ref+' invalid selected option or program date');
   plans.push({x,r,client:admin});
 }
 const pilot=[];
 for(const status of Object.keys(targetCounts)){
   const p=plans.find(p=>p.x.target.scenario_status===status&&(status!=='CHAP_NHAN'||p.x.request_type==='TOUR_DOAN'));
   pilot.push(p);
 }
 pilot.push(plans.find(p=>p.x.target.service_confirmation_planned&&p.x.request_type==='SU_KIEN'&&p.x.versions.length===2&&p.x.versions.at(-1).options.length>1) ??
   plans.find(p=>p.x.target.service_confirmation_planned&&p.x.request_type==='SU_KIEN'&&p.x.versions.length===2));
 check(pilot.every(Boolean)&&pilot.some(p=>p.x.versions.some(v=>v.options.length>1)),'Pilot does not cover required paths');
 console.log(JSON.stringify({dryRun:'PASS',quotes:q.length,versions:versions.length,options:options.length,lines:313,
   pilot:pilot.map(p=>p.x.ref),actor:adminId}));
 if(mode==='DryRun')return;
 function persist(x,m){map.set(x.ref,m);saveMapping(mappingFile,map);}
 const quoteDetail=id=>call(admin,'internal_quote_detail',{p_quote_id:id});
 function verifyLines(v,live){
   check(live.options.length===v.options.length,v.ref+' option count mismatch');
   return v.options.map(o=>{
     const p=o.rpc_payload, matches=live.options.filter(l=>l.ten_phuong_an===p.name);
     check(matches.length===1,o.ref+' ambiguous option');
     const [l]=matches;
     check(l.lines.length===o.lines.length&&dec(l.tong_gia_tri)===dec(o.expected_total_vnd)&&
       dec(l.tong_tien_hang_muc)===dec(o.expected_total_vnd)&&dec(l.tong_giam_gia)===0n&&dec(l.tong_phu_thu)===0n&&dec(l.tong_thue)===0n&&
       same(l.mo_ta_phuong_an,p.description)&&same(l.ghi_chu,p.note),o.ref+' option total/content mismatch');
     const used=new Set();
     const lines=o.lines.map(line=>{
       const a=line.rpc_payload;
       const matches=l.lines.filter(y=>!used.has(y.ma_dong_bao_gia)&&y.loai_dong===a.type&&same(y.ma_goi_dich_vu,a.packageId)&&same(y.ma_hang_muc,a.itemId)&&
         y.ten_hang_muc_snapshot===a.name&&y.don_vi_tinh_snapshot===a.unit&&dec(y.so_luong,3)===dec(a.quantity,3)&&
         dec(y.don_gia_ap_dung)===dec(a.unitPrice)&&dec(y.thanh_tien)===dec(line.expected_line_total_vnd)&&same(y.ghi_chu,a.note)&&(!a.packageId||y.thanh_phan_goi_snapshot));
       check(matches.length===1,line.ref+' snapshot missing or ambiguous');
       used.add(matches[0].ma_dong_bao_gia);
       return {line_ref:line.ref,ma_dong_bao_gia:matches[0].ma_dong_bao_gia,thanh_tien:matches[0].thanh_tien};
     });
     return {option_ref:o.ref,ma_phuong_an:l.ma_phuong_an,tong_gia_tri:l.tong_gia_tri,lines};
   });
 }
 async function apply(plan){
   const {x,r,client}=plan;
   const m=map.get(x.ref)??{batch_id:source.batch_id,ref:x.ref,quote_ref:x.ref,request_ref:x.request_ref,
    customer_ref:x.customer_ref,ma_yeu_cau:r.ma_yeu_cau,ma_khach_hang:r.ma_khach_hang,
    loai_yeu_cau:x.request_type,ma_nguoi_phu_trach:x.sales_user_id_expected,versions:[],steps:[]};
   async function step(key,who,fn,args){
     m.pending=key;persist(x,m);
     let out;
     try{out=await call(who,fn,args);}
     catch(err){
       const existingRows=await findPage(admin,'internal_quote_search_page');
       const matches=existingRows.filter(y=>y.ma_yeu_cau===m.ma_yeu_cau);
       for(const row of matches){
         const d=await quoteDetail(row.ma_bao_gia);
         console.log(JSON.stringify({reconciliation:x.ref,id:row.ma_bao_gia,versions:d.versions.map(v=>[v.ma_phien_ban,v.trang_thai_phien_ban,v.ket_qua_phan_hoi])}));
       }
       throw new Error(x.ref+' stopped at '+key+' '+err.message);
     }
     return out;
   }
   function finish(key){m.steps.push(key);m.pending=null;persist(x,m);}
   if(r.trang_thai_yeu_cau==='MOI_TIEP_NHAN'){
     await step('START_PROCESSING',client,'start_service_request_processing',{p_request_id:r.ma_yeu_cau});
     const live=(await findPage(client,'internal_request_search_page',{p_search:r.ma_yeu_cau})).find(y=>y.ma_yeu_cau===r.ma_yeu_cau);
     check(live?.trang_thai_yeu_cau==='DANG_XU_LY'&&live.ma_nguoi_phu_trach===x.sales_user_id_expected,x.ref+' request transition verification failed');
     finish('START_PROCESSING');
   }
   for(const v of x.versions){
     let vm=m.versions.find(y=>y.version_ref===v.ref);
     if(!vm){vm={version_ref:v.ref,version_no:v.version_no};m.versions.push(vm);}
     for(const s of v.workflow_steps){
       const key=v.ref+'/'+s.action;if(m.steps.includes(key))continue;
       const who=admin;
       const version={p_version_id:vm.ma_phien_ban};
       let fn,args;
       switch(s.action){
         case 'CREATE_REVISION': fn='create_quote_revision';args={p_quote_id:m.ma_bao_gia,p_source_version_id:m.versions.find(y=>y.version_ref===v.source_version_ref).ma_phien_ban}; break;
         case 'SAVE_DRAFT': fn='save_quote_draft';args={p_quote_id:m.ma_bao_gia??null,p_version_id:vm.ma_phien_ban??null,p_request_id:r.ma_yeu_cau,p_valid_until:v.valid_until,p_options:v.options.map(o=>o.rpc_payload)};break;
         case 'SUBMIT_FOR_REVIEW':fn='submit_quote_for_review';args=version;break;
         case 'REVIEW_APPROVE':
         case 'REVIEW_RETURN':fn='review_quote';args={...version,p_decision:s.action==='REVIEW_APPROVE'?'DUYET':'TRA_LAI',p_return_note:s.return_note??null};break;
         case 'RECORD_SENT':fn='record_quote_sent';args=version;break;
         case 'RECORD_CUSTOMER_RESPONSE':fn='record_quote_customer_response';args={...version,p_result:s.response,p_note:s.note};break;
         case 'RECORD_ACCEPTANCE_AND_CONFIRM_SERVICE':{
           const o=vm.options.find(o=>o.option_ref===x.target.selected_option_ref);
           check(o&&dec(o.tong_gia_tri)===dec(x.target.expected_transaction_value_vnd)&&Date.parse(v.valid_until)>Date.now(),x.ref+' acceptance option/horizon mismatch');
           fn='record_quote_acceptance_and_confirm_service';args={...version,p_option_id:o.ma_phuong_an,p_note:s.note??null};m.selected_option_ref=o.option_ref;m.ma_phuong_an_chon=o.ma_phuong_an;break;
         }
       }
       const out=await step(key,who,fn,args);
       if(s.action==='SAVE_DRAFT'||s.action==='CREATE_REVISION'){
         check(uuid(out.ma_bao_gia)&&uuid(out.ma_phien_ban)&&(!m.ma_bao_gia||m.ma_bao_gia===out.ma_bao_gia),x.ref+' unexpected quote/version UUID');
         m.ma_bao_gia=out.ma_bao_gia;vm.ma_phien_ban=out.ma_phien_ban;
       }
       if(s.action==='RECORD_ACCEPTANCE_AND_CONFIRM_SERVICE'){
         check(out.ma_phuong_an===m.ma_phuong_an_chon&&out.ma_phien_ban===vm.ma_phien_ban&&uuid(out.ma_giao_dich)&&uuid(out.ma_dich_vu_xac_nhan)&&
          dec(out.gia_tri_chot)===dec(x.target.expected_transaction_value_vnd),x.ref+' acceptance result mismatch');
         Object.assign(m,{ma_dich_vu_xac_nhan:out.ma_dich_vu_xac_nhan,ma_giao_dich:out.ma_giao_dich,gia_tri_chot:out.gia_tri_chot});
       }
       const d=await quoteDetail(m.ma_bao_gia);
       const lv=d.versions.find(y=>y.ma_phien_ban===vm.ma_phien_ban);
       const expected={CREATE_REVISION:'NHAP',SAVE_DRAFT:'NHAP',SUBMIT_FOR_REVIEW:'CHO_PHE_DUYET',REVIEW_APPROVE:'DA_DUYET',
        REVIEW_RETURN:'TRA_LAI',RECORD_SENT:'DA_GUI',RECORD_CUSTOMER_RESPONSE:'DA_GUI',RECORD_ACCEPTANCE_AND_CONFIRM_SERVICE:'DA_GUI'}[s.action];
       check(d.request.ma_khach_hang===m.ma_khach_hang&&d.quote.ma_yeu_cau===m.ma_yeu_cau&&lv?.trang_thai_phien_ban===expected&&
        lv.so_thu_tu_phien_ban===v.version_no&&lv.ma_nguoi_lap===adminId,key+' Cloud status or owner mismatch');
       const actorField={SUBMIT_FOR_REVIEW:'ma_nguoi_trinh_duyet',REVIEW_APPROVE:'ma_nguoi_phe_duyet',REVIEW_RETURN:'ma_nguoi_tra_lai',
        RECORD_SENT:'ma_nguoi_gui',RECORD_CUSTOMER_RESPONSE:'ma_nguoi_ghi_nhan_phan_hoi',RECORD_ACCEPTANCE_AND_CONFIRM_SERVICE:'ma_nguoi_ghi_nhan_phan_hoi'}[s.action];
       if(actorField)check(lv[actorField]===adminId,key+' actor mismatch');
       if(s.action==='SAVE_DRAFT')vm.options=verifyLines(v,lv);
       if(s.action==='RECORD_CUSTOMER_RESPONSE')check(lv.ket_qua_phan_hoi===s.response,key+' response mismatch');
       if(s.action==='RECORD_ACCEPTANCE_AND_CONFIRM_SERVICE')check(lv.ket_qua_phan_hoi==='CHAP_NHAN'&&d.request.trang_thai_yeu_cau==='DA_CHOT',key+' confirmation incomplete');
       Object.assign(vm,{trang_thai:lv.trang_thai_phien_ban,ket_qua_phan_hoi:lv.ket_qua_phan_hoi,
        ma_nguoi_phe_duyet:lv.ma_nguoi_phe_duyet,ma_nguoi_tra_lai:lv.ma_nguoi_tra_lai});
       finish(key);
     }
   }
   const latest=m.versions.at(-1);
   check(latest.trang_thai===x.target.final_version_status&&same(latest.ket_qua_phan_hoi,x.target.final_customer_response)&&
    Boolean(m.ma_giao_dich)===x.target.service_confirmation_planned,x.ref+' final mismatch');
   Object.assign(m,{trang_thai:latest.trang_thai,ket_qua_phan_hoi:latest.ket_qua_phan_hoi,status:'verified'});
   persist(x,m);
 }
 const order=[...pilot,...plans.filter(x=>!pilot.includes(x))];
 for(const [index,plan] of order.entries()){
   await apply(plan);
   if(index<pilot.length)console.log('Pilot verified '+plan.x.ref+' '+plan.x.target.scenario_status+' '+map.get(plan.x.ref).steps.join(','));
   if(index+1===pilot.length)console.log('PILOT PASS');
   if((index+1)%10===0)console.log('Verified '+(index+1)+'/70');
 }
 const [report,readRequests,readQuotes,transactions]=await Promise.all([
  call(admin,'internal_dashboard_summary'),findPage(admin,'internal_request_search_page'),findPage(admin,'internal_quote_search_page'),
  findPage(admin,'internal_transaction_search_page')
 ]);
 const records=[...map.values()], reconciled=records.filter(m=>m.ma_giao_dich);
 check(records.length===70&&new Set(records.map(m=>m.ma_bao_gia)).size===70&&reconciled.length===40&&
    new Set(reconciled.map(m=>m.ma_dich_vu_xac_nhan)).size===40&&new Set(reconciled.map(m=>m.ma_giao_dich)).size===40&&
    sum(reconciled.map(m=>dec(m.gia_tri_chot)))===233794250000n&&report.business.service_confirmed===40,'Final batch totals mismatch');
 for(const m of records){
    const r=readRequests.find(y=>y.ma_yeu_cau===m.ma_yeu_cau);
    check(readQuotes.filter(y=>y.ma_yeu_cau===m.ma_yeu_cau&&y.ma_bao_gia===m.ma_bao_gia).length===1&&
      same(r?.ma_dich_vu_xac_nhan,m.ma_dich_vu_xac_nhan)&&same(r?.ma_giao_dich,m.ma_giao_dich)&&
      r?.trang_thai_yeu_cau===(m.ma_giao_dich?'DA_CHOT':'DANG_XU_LY'),m.ref+' report/source mismatch');
    if(m.ma_giao_dich){
      const t=transactions.find(y=>y.ma_giao_dich===m.ma_giao_dich);
      check(t?.ma_dich_vu_xac_nhan===m.ma_dich_vu_xac_nhan&&t.ma_khach_hang===m.ma_khach_hang&&dec(t.gia_tri_chot)===dec(m.gia_tri_chot),m.ref+' transaction readback mismatch');
    }
 }
 for(const id of new Set(records.map(m=>m.ma_khach_hang))){
   const rel=await call(admin,'internal_customer_related_records',{p_customer_id:id});
   check(records.filter(m=>m.ma_khach_hang===id).every(m=>rel.requests.some(r=>r.id===m.ma_yeu_cau&&(!m.ma_giao_dich||r.transaction_id===m.ma_giao_dich))),'CRM reconciliation failed');
 }
 console.log(JSON.stringify({complete:true,quotes:70,states:distribution,versions:82,options:106,lines:313,services:40,transactions:40,
   transactionValueVnd:'2337942500',dashboard:'PASS',crm:'PASS'}));
}
