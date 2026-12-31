import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {brl,shortBrl,demoCategories,type FinanceCategory,demoCards,demoIncomes,demoTransactions,type FinanceCard,type FinanceIncome,type FinanceTransaction,type Split} from '@/lib/finance-data';
import {hasReceived,markReceived,readSplits,scaleSplits,splitProblem} from '@/lib/splits';
import {currentMonthKey,todayISO} from '@/lib/dates';
import {transactionRows,extendIndefinite,type NewTransaction} from '@/lib/transaction-series';
import {stampPayment,stampReceipt,currentBalance,type BalanceSnapshot} from '@/lib/balance';
import type {SupabaseClient} from '@supabase/supabase-js';
import {sortCategories,normalizeCategoryName,categoryNameError,nextSortOrder} from '@/lib/categories';
type NewCategory={name:string;color:string;kind:string};
type NewCard=Omit<FinanceCard,'id'>;type NewIncome=Omit<FinanceIncome,'id'>;
type FinanceContextValue={/** false até a coluna de divisão existir no banco: o app segue funcionando sem ela. */splitsReady:boolean;setReceived:(entries:{id:string;person:string}[],date:string|null)=>Promise<void>;/** Lançamentos seguintes da mesma série que podem receber a mesma divisão. */nextInSeries:(id:string)=>FinanceTransaction[];splitNext:(id:string,splits:Split[]|null,amount:number)=>Promise<void>;/** false até a estrutura de saldo existir no banco: o app segue funcionando sem o ajuste. */balanceReady:boolean;snapshots:BalanceSnapshot[];balance:number|null;setBalance:(amount:number)=>Promise<void>;removeSnapshot:(id:string)=>Promise<void>;categories:FinanceCategory[];addCategory:(value:NewCategory)=>Promise<void>;updateCategory:(id:string,value:NewCategory)=>Promise<void>;transferCategory:(fromId:string,toId:string,deleteSource?:boolean)=>Promise<number>;removeCategory:(id:string,transferTo?:string)=>Promise<void>;cards:FinanceCard[];incomes:FinanceIncome[];transactions:FinanceTransaction[];signedIn:boolean;loading:boolean;loadError:string|null;reload:()=>Promise<void>;userId:string|null;selectedMonth:string;setSelectedMonth:(key:string)=>void;hideValues:boolean;toggleHideValues:()=>void;money:(value:number,opts?:{short?:boolean})=>string;addTransaction:(value:NewTransaction)=>Promise<void>;addTransactions:(values:NewTransaction[])=>Promise<void>;saveImport:(updates:FinanceTransaction[],creates:NewTransaction[])=>Promise<void>;updateTransaction:(id:string,value:NewTransaction)=>Promise<void>;addCard:(value:NewCard)=>Promise<void>;updateCard:(id:string,value:NewCard)=>Promise<void>;addIncome:(value:NewIncome)=>Promise<void>;updateIncome:(id:string,value:NewIncome)=>Promise<void>;removeIncome:(id:string)=>Promise<void>;togglePaid:(id:string)=>Promise<void>;markManyPaid:(ids:string[],paidOn?:string)=>Promise<void>;removeTransaction:(id:string,scope?:'single'|'series')=>Promise<void>;removeCard:(id:string)=>Promise<void>;exportAll:()=>{balanceSnapshots:BalanceSnapshot[];categories:FinanceCategory[];cards:FinanceCard[];incomes:FinanceIncome[];transactions:FinanceTransaction[]}};
const FinanceContext=createContext<FinanceContextValue|null>(null);
const cloudAvailable=Boolean(import.meta.env['VITE_SUPABASE_URL']&&import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY']);
const categoryFields='id,name,color,kind,is_system,sort_order';const cardFields='id,name,credit_limit,closing_day,due_day,color';
/** Tabela e colunas de saldo ainda não estão nos tipos gerados; cliente sem tipagem só para elas. */
const balanceDb=supabase as unknown as SupabaseClient;const snapshotFields='id,amount,calculated,balance_date,created_at';
/** Lê com '*' para funcionar com ou sem as colunas novas, e mantém só o que o app usa. */
function toTransaction(r:Omit<FinanceTransaction,'splits'> & {splits?:unknown}):FinanceTransaction{return {id:r.id,parent_id:r.parent_id,card_id:r.card_id,description:r.description,amount:r.amount,transaction_type:r.transaction_type,issue_date:r.issue_date,due_date:r.due_date,payment_method:r.payment_method,payment_source:r.payment_source,category:r.category,status:r.status,installment_number:r.installment_number,installment_count:r.installment_count,recurrence:r.recurrence,recurrence_months:r.recurrence_months,recipient:r.recipient,paid_on:r.paid_on??null,settled_at:r.settled_at??null,splits:readSplits(r.splits)};}
function toIncome(r:FinanceIncome):FinanceIncome{return {id:r.id,description:r.description,amount:r.amount,reference_month:r.reference_month,received_date:r.received_date,status:r.status,is_reserve:r.is_reserve,settled_at:r.settled_at??null};}
const nowISO=()=>new Date().toISOString();
/** 42703: a coluna ainda não existe. */
const missingColumn=(code:string|undefined)=>code==='42703'||code==='PGRST204';
const missingTable=(code:string|undefined)=>code==='42P01'||code==='PGRST205';
export function FinanceProvider({children}:{children:ReactNode}) {
 const [categories,setCategories]=useState<FinanceCategory[]>(demoCategories);
 const [cards,setCards]=useState<FinanceCard[]>(demoCards),[incomes,setIncomes]=useState<FinanceIncome[]>(demoIncomes),[transactions,setTransactions]=useState<FinanceTransaction[]>(demoTransactions);
 const [loading,setLoading]=useState(true),[loadError,setLoadError]=useState<string|null>(null),[userId,setUserId]=useState<string|null>(null),[selectedMonth,setSelectedMonth]=useState(currentMonthKey),[hideValues,setHideValues]=useState(false);
 const [snapshots,setSnapshots]=useState<BalanceSnapshot[]>([]),[balanceReady,setBalanceReady]=useState(true),balanceReadyRef=useRef(true);
 const [splitsReady,setSplitsReady]=useState(true),splitsReadyRef=useRef(true);
 const activeUserId=useRef<string|null|undefined>(undefined),loadVersion=useRef(0),extending=useRef(false);
 useEffect(()=>{try{setHideValues(localStorage.getItem('cfb-hide-values')==='true');}catch{}},[]);
 const toggleHideValues=()=>setHideValues(v=>{try{localStorage.setItem('cfb-hide-values',String(!v));}catch{}return !v;});
 const money=(v:number,opts?:{short?:boolean})=>hideValues?'R$ •••••':(opts?.short?shortBrl:brl).format(v);
 /** Campos que o banco preenche sozinho não são enviados; paid_on e splits só vão quando a coluna existe. */
 const forDb=useCallback(<T extends {paid_on?:string|null;settled_at?:string|null;splits?:Split[]|null}>(row:T)=>{const {settled_at:_settled,paid_on,splits,...rest}=row;return {...rest,...(balanceReadyRef.current&&paid_on?{paid_on}:{}),...(splitsReadyRef.current&&splits!==undefined?{splits}:{})} as Omit<T,'paid_on'|'settled_at'|'splits'>;},[]);
 const load=useCallback(async()=>{
  const version=++loadVersion.current;setLoading(true);setLoadError(null);
  try{
   let id:string|null=null;
   if(cloudAvailable){const {data,error}=await supabase.auth.getUser();if(error&&error.name!=='AuthSessionMissingError')throw error;id=data.user?.id??null;}
   if(version!==loadVersion.current)return;
   const changed=activeUserId.current!==id;activeUserId.current=id;setUserId(id);
   if(!id){if(changed){setSnapshots([]);setBalanceReady(true);balanceReadyRef.current=true;setSplitsReady(true);splitsReadyRef.current=true;setCategories(demoCategories);setCards(demoCards);setIncomes(demoIncomes);setTransactions(demoTransactions);}return;}
   if(changed){setSnapshots([]);setCategories([]);setCards([]);setIncomes([]);setTransactions([]);}
   const [c,i,t,cat,snap,split]=await Promise.all([supabase.from('cards').select(cardFields).eq('user_id',id).order('created_at'),supabase.from('incomes').select('*').eq('user_id',id).order('reference_month'),supabase.from('transactions').select('*').eq('user_id',id).order('due_date'),supabase.rpc('ensure_default_categories'),balanceDb.from('balance_snapshots').select(snapshotFields).eq('user_id',id).order('created_at'),balanceDb.from('transactions').select('splits').eq('user_id',id).limit(1)]);
   if(cat.error)throw cat.error;if(c.error)throw c.error;if(i.error)throw i.error;if(t.error)throw t.error;if(snap.error&&!missingTable(snap.error.code))throw snap.error;if(split.error&&!missingColumn(split.error.code))throw split.error;
   if(version!==loadVersion.current)return;
   const ready=!snap.error;balanceReadyRef.current=ready;splitsReadyRef.current=!split.error;let loaded:FinanceTransaction[]=(t.data??[]).map(toTransaction);
   if(!extending.current){extending.current=true;try{for(const batch of extendIndefinite(loaded,todayISO())){if(version!==loadVersion.current)break;const result=await supabase.from('transactions').insert(batch.map(row=>({...forDb(row),user_id:id}))).select('*').eq('user_id',id);if(result.error){if(result.error.code==='23505'){const fresh=await supabase.from('transactions').select('*').eq('user_id',id).order('due_date');if(fresh.error)throw fresh.error;loaded=(fresh.data??[]).map(toTransaction);}else throw result.error;}else loaded=[...loaded,...(result.data??[]).map(toTransaction)];}}finally{extending.current=false;}}
   if(version!==loadVersion.current)return;setCategories(sortCategories(cat.data??[]));setCards(c.data??[]);setIncomes((i.data??[]).map(toIncome));setBalanceReady(ready);setSplitsReady(!split.error);setSnapshots((snap.data??[]) as BalanceSnapshot[]);setTransactions(loaded);
  }catch{if(version===loadVersion.current)setLoadError('Não foi possível carregar seus dados.');}finally{if(version===loadVersion.current)setLoading(false);}
 },[forDb]);
 useEffect(()=>{void load();if(!cloudAvailable)return;let timer:ReturnType<typeof setTimeout>|undefined;const {data}=supabase.auth.onAuthStateChange((event,session)=>{if(event!=='SIGNED_IN'&&event!=='SIGNED_OUT')return;const next=session?.user.id??null;if(next===activeUserId.current)return;clearTimeout(timer);timer=setTimeout(()=>void load(),0);});return()=>{clearTimeout(timer);++loadVersion.current;data.subscription.unsubscribe();};},[load]);
 function identity(){if(activeUserId.current===undefined||loading||loadError)throw new Error('Aguarde o carregamento dos dados.');return activeUserId.current;}
 function same(id:string|null){return activeUserId.current===id;}
 async function addCard(value:NewCard){const id=identity();let row:FinanceCard={...value,id:crypto.randomUUID()};if(id){const r=await supabase.from('cards').insert({...row,user_id:id}).select(cardFields).eq('user_id',id).single();if(r.error)throw r.error;row=r.data;}if(same(id))setCards(c=>[...c,row]);}
 async function updateCard(id:string,value:NewCard){const owner=identity();if(owner){const r=await supabase.from('cards').update(value).eq('id',id).eq('user_id',owner).select('id').single();if(r.error)throw r.error;}if(same(owner))setCards(c=>c.map(t=>t.id===id?{...t,...value}:t));}
 async function addIncome(value:NewIncome){const id=identity();let row:FinanceIncome=stampReceipt({...value,id:crypto.randomUUID()},undefined,nowISO());if(id){const r=await supabase.from('incomes').insert({...forDb(row),user_id:id}).select('*').eq('user_id',id).single();if(r.error)throw r.error;row=toIncome(r.data);}if(same(id))setIncomes(c=>[...c,row]);}
 async function updateIncome(id:string,value:NewIncome){const owner=identity();let saved:FinanceIncome|null=null;if(owner){const r=await supabase.from('incomes').update(forDb(value)).eq('id',id).eq('user_id',owner).select('*').single();if(r.error)throw r.error;saved=toIncome(r.data);}if(same(owner))setIncomes(c=>c.map(t=>t.id===id?saved??stampReceipt({...t,...value},t,nowISO()):t));}
 async function removeIncome(id:string){const owner=identity();if(owner){const r=await supabase.from('incomes').delete().eq('id',id).eq('user_id',owner).select('id').single();if(r.error)throw r.error;}if(same(owner))setIncomes(c=>c.filter(t=>t.id!==id));}
 async function addTransaction(value:NewTransaction){await addTransactions([value]);}
 /** Grava vários lançamentos de uma vez: ou entram todos, ou nenhum. */
 async function addTransactions(values:NewTransaction[]){const id=identity();if(!values.length)return;let rows=values.flatMap(value=>transactionRows(value,cards)).map(t=>stampPayment(t,undefined,todayISO(),nowISO()));if(id){const r=await supabase.from('transactions').insert(rows.map(t=>({...forDb(t),user_id:id}))).select('*').eq('user_id',id);if(r.error)throw r.error;rows=(r.data??[]).map(toTransaction);}if(same(id))setTransactions(c=>[...c,...rows]);}
 /** Importação da planilha: altera e cria numa única gravação; ou entra tudo, ou nada. */
 async function saveImport(updates:FinanceTransaction[],creates:NewTransaction[]){
  const owner=identity(),today=todayISO(),now=nowISO();
  let rows=[...updates.map(t=>stampPayment(t,transactions.find(x=>x.id===t.id),today,now)),...creates.flatMap(v=>transactionRows(v,cards)).map(t=>stampPayment(t,undefined,today,now))];
  if(!rows.length)return;
  if(owner){
   // o upsert recriaria um lançamento excluído em outro aparelho; confere antes
   if(updates.length){const live=await supabase.from('transactions').select('id').eq('user_id',owner).order('due_date');if(live.error)throw live.error;const ids=new Set(live.data.map(r=>r.id));if(updates.some(t=>!ids.has(t.id)))throw new Error('Algum lançamento foi excluído em outro aparelho. Atualize a página e importe de novo.');}
   const r=await supabase.from('transactions').upsert(rows.map(t=>({...forDb(t),user_id:owner})),{onConflict:'id'}).select('*').eq('user_id',owner);if(r.error)throw r.error;rows=(r.data??[]).map(toTransaction);
  }
  if(same(owner)){const saved=new Map(rows.map(t=>[t.id,t]));setTransactions(c=>{const known=new Set(c.map(t=>t.id));return [...c.map(t=>saved.get(t.id)??t),...rows.filter(t=>!known.has(t.id))];});}
 }
 async function updateTransaction(id:string,value:NewTransaction){const owner=identity(),current=transactions.find(t=>t.id===id);if(!current)return;const problem=splitProblem(value);if(problem)throw new Error(problem);const updated={...value,installment_count:current.installment_count,installment_number:current.installment_number,recurrence:current.recurrence,recurrence_months:current.recurrence_months};let saved:FinanceTransaction|null=null;if(owner){const r=await supabase.from('transactions').update(forDb(updated)).eq('id',id).eq('user_id',owner).select('*').single();if(r.error)throw r.error;saved=toTransaction(r.data);}if(same(owner))setTransactions(c=>c.map(t=>t.id===id?saved??stampPayment({...t,...updated},t,todayISO(),nowISO()):t));}
 async function togglePaid(id:string){const owner=identity(),current=transactions.find(t=>t.id===id);if(!current)return;const status=current.status==='paid'?'pending':'paid';let saved:FinanceTransaction|null=null;if(owner){const r=await supabase.from('transactions').update({status}).eq('id',id).eq('user_id',owner).select('*').single();if(r.error)throw r.error;saved=toTransaction(r.data);}if(same(owner))setTransactions(c=>c.map(t=>t.id===id?saved??stampPayment({...t,status},t,todayISO(),nowISO()):t));}
 /** Só altera quem está pendente, para não trocar a data do que já estava pago. */
 async function markManyPaid(ids:string[],paidOn?:string){const owner=identity(),open=transactions.filter(t=>ids.includes(t.id)&&t.status!=='paid').map(t=>t.id);if(!open.length)return;const change=paidOn?{status:'paid',paid_on:paidOn}:{status:'paid'};const saved=new Map<string,FinanceTransaction>();if(owner){const r=await supabase.from('transactions').update(forDb(change)).in('id',open).eq('user_id',owner).select('*');if(r.error)throw r.error;if(r.data.length!==open.length)throw new Error('Fatura não encontrada.');for(const row of r.data)saved.set(row.id,toTransaction(row));}if(same(owner))setTransactions(c=>c.map(t=>open.includes(t.id)?saved.get(t.id)??stampPayment({...t,...change},t,todayISO(),nowISO()):t));}
 /** Grava a divisão de cada lançamento; quem tem a mesma divisão vai na mesma gravação. */
 async function saveSplits(owner:string|null,changes:Map<string,Split[]|null>){
  if(owner){
   const groups=new Map<string,string[]>();for(const [id,splits] of changes){const key=JSON.stringify(splits);groups.set(key,[...(groups.get(key)??[]),id]);}
   try{for(const [key,ids] of groups){const r=await balanceDb.from('transactions').update({splits:JSON.parse(key)}).in('id',ids).eq('user_id',owner).select('id');if(r.error)throw r.error;if(r.data.length!==ids.length)throw new Error('Lançamento não encontrado.');}}catch(e){void load();throw e;}
  }
  if(same(owner))setTransactions(c=>c.map(t=>changes.has(t.id)?{...t,splits:changes.get(t.id)??null}:t));
 }
 async function setReceived(entries:{id:string;person:string}[],date:string|null){
  const owner=identity(),ids=[...new Set(entries.map(e=>e.id))];if(!ids.length)return;
  let current=new Map(transactions.filter(t=>ids.includes(t.id)).map(t=>[t.id,t.splits??null]));
  // parte do que está no banco agora, para não desfazer uma mudança feita em outro aparelho
  if(owner){const r=await balanceDb.from('transactions').select('id,splits').in('id',ids).eq('user_id',owner);if(r.error)throw r.error;current=new Map((r.data as {id:string;splits:unknown}[]).map(t=>[t.id,readSplits(t.splits)]));}
  const now=nowISO(),changes=new Map<string,Split[]|null>();
  for(const {id,person} of entries){const splits=markReceived(changes.get(id)??current.get(id),person,date,now);if(!splits.length)throw new Error('Divisão não encontrada.');changes.set(id,splits);}
  await saveSplits(owner,changes);
 }
 /** Quem já tem recebimento registrado fica de fora, para não perder o histórico. */
 function nextInSeries(id:string){const current=transactions.find(t=>t.id===id);if(!current?.parent_id)return [];return transactions.filter(t=>t.id!==id&&t.parent_id===current.parent_id&&t.due_date>current.due_date&&t.transaction_type==='expense'&&!hasReceived(t));}
 async function splitNext(id:string,splits:Split[]|null,amount:number){const owner=identity();const next=nextInSeries(id);if(next.length)await saveSplits(owner,new Map(next.map(t=>[t.id,scaleSplits(splits,amount,t.amount)])));}
 const balance=balanceReady?currentBalance(snapshots,transactions,incomes):null;
 async function setBalance(amount:number){const owner=identity();if(!balanceReady)throw new Error('O ajuste de saldo ainda não está disponível.');let row:BalanceSnapshot={id:crypto.randomUUID(),amount,calculated:balance,balance_date:todayISO(),created_at:nowISO()};if(owner){const r=await balanceDb.from('balance_snapshots').insert({user_id:owner,amount,calculated:balance,balance_date:row.balance_date}).select(snapshotFields).single();if(r.error)throw r.error;row=r.data as BalanceSnapshot;}if(same(owner))setSnapshots(c=>[...c,row]);}
 async function removeSnapshot(id:string){const owner=identity();if(owner){const r=await balanceDb.from('balance_snapshots').delete().eq('id',id).eq('user_id',owner).select('id').single();if(r.error)throw r.error;}if(same(owner))setSnapshots(c=>c.filter(s=>s.id!==id));}
 async function removeTransaction(id:string,scope:'single'|'series'='single'){
  const owner=identity(),current=transactions.find(t=>t.id===id);if(!current)return;const root=current.parent_id??id;const replacement=transactions.find(t=>t.id!==id&&t.parent_id===root);
  if(owner){if(scope==='single'&&id===root&&replacement){const r=await supabase.from('transactions').update({parent_id:replacement.id}).eq('parent_id',root).eq('user_id',owner);if(r.error)throw r.error;}const q=supabase.from('transactions').delete().eq('user_id',owner);const r=scope==='series'?await q.or(`id.eq.${root},parent_id.eq.${root}`):await q.eq('id',id);if(r.error){void load();throw r.error;}}
  if(same(owner))setTransactions(c=>scope==='series'?c.filter(t=>t.id!==root&&t.parent_id!==root):c.filter(t=>t.id!==id).map(t=>id===root&&replacement&&t.parent_id===root?{...t,parent_id:replacement.id}:t));
 }
 async function removeCard(id:string){const owner=identity();if(transactions.some(t=>t.card_id===id))throw new Error('CARD_HAS_TRANSACTIONS');if(owner){const r=await supabase.from('cards').delete().eq('id',id).eq('user_id',owner).select('id').single();if(r.error)throw r.error;}if(same(owner))setCards(c=>c.filter(t=>t.id!==id));}
   async function addCategory(value: NewCategory) {
     const owner = identity();
     const name = normalizeCategoryName(value.name);
     const problem = categoryNameError(name, categories);
     if (problem) throw new Error(problem);
     let row: FinanceCategory = { id: crypto.randomUUID(), name, color: value.color, kind: value.kind, is_system: false, sort_order: nextSortOrder(categories) };
     if (owner) {
       const r = await supabase.from("categories")
         .insert({ name, color: value.color, kind: value.kind, sort_order: row.sort_order, user_id: owner })
         .select(categoryFields).eq("user_id", owner).single();
       if (r.error) throw r.error;
       row = r.data;
     }
     if (same(owner)) setCategories((c) => sortCategories([...c, row]));
   }

   async function updateCategory(id: string, value: NewCategory) {
     const owner = identity();
     const current = categories.find((c) => c.id === id);
     if (!current) return;
     if(current.is_system && (normalizeCategoryName(value.name)!==current.name || value.kind!==current.kind)) throw new Error("CATEGORY_SYSTEM");
     const name = current.is_system ? current.name : normalizeCategoryName(value.name);
     const problem = categoryNameError(name, categories, id);
     if (problem) throw new Error(problem);
     if (owner) {
       // o trigger do banco renomeia os lançamentos automaticamente
       const r = await supabase.from("categories")
         .update({ name, color: value.color, kind: value.kind })
         .eq("id", id).eq("user_id", owner).select("id").single();
       if (r.error) throw r.error;
     }
     if (!same(owner)) return;
     setCategories((c) => sortCategories(c.map((x) => (x.id === id ? { ...x, name, color: value.color, kind: value.kind } : x))));
     if (name !== current.name) {
       setTransactions((ts) => ts.map((t) => (t.category === current.name ? { ...t, category: name } : t)));
     }
   }

   async function transferCategory(fromId: string, toId: string, deleteSource = false) {
     const owner = identity();
     const from = categories.find((c) => c.id === fromId);
     const to = categories.find((c) => c.id === toId);
     if (!from || !to) throw new Error("CATEGORY_NOT_FOUND");
     if (from.id === to.id) throw new Error("CATEGORY_SAME");
     if (deleteSource && from.is_system) throw new Error("CATEGORY_SYSTEM");
     let moved = transactions.filter((t) => t.category === from.name).length;
     if (owner) {
       const r = await supabase.rpc("transfer_category", { p_from: fromId, p_to: toId, p_delete_source: deleteSource });
       if (r.error) throw r.error;
       moved = Number(r.data ?? 0);
     }
     if (!same(owner)) return moved;
     setTransactions((ts) => ts.map((t) => (t.category === from.name ? { ...t, category: to.name } : t)));
     if (deleteSource) setCategories((c) => c.filter((x) => x.id !== fromId));
     return moved;
   }

   async function removeCategory(id: string, transferTo?: string) {
     const owner = identity();
     const current = categories.find((c) => c.id === id);
     if (!current) return;
     if (current.is_system) throw new Error("CATEGORY_SYSTEM");
     if (transactions.some((t) => t.category === current.name)) {
       if (!transferTo) throw new Error("CATEGORY_IN_USE");
       await transferCategory(id, transferTo, true);
       return;
     }
     if (owner) {
       const r = await supabase.from("categories").delete().eq("id", id).eq("user_id", owner).select("id").single();
       if (r.error) throw r.error;
     }
     if (same(owner)) setCategories((c) => c.filter((x) => x.id !== id));
   }
 return <FinanceContext.Provider value={{splitsReady,setReceived,nextInSeries,splitNext,balanceReady,snapshots,balance,setBalance,removeSnapshot,categories,addCategory,updateCategory,transferCategory,removeCategory,cards,incomes,transactions,signedIn:!!userId,userId,loading,loadError,reload:load,selectedMonth,setSelectedMonth,hideValues,toggleHideValues,money,addCard,updateCard,addIncome,updateIncome,removeIncome,addTransaction,addTransactions,saveImport,updateTransaction,togglePaid,markManyPaid,removeTransaction,removeCard,exportAll:()=>({balanceSnapshots:snapshots,categories,cards,incomes,transactions})}}>{children}</FinanceContext.Provider>;
}
export function useFinance(){const context=useContext(FinanceContext);if(!context)throw new Error('useFinance must be used inside FinanceProvider');return context;}
