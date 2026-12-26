const R=window.SP_REACT, h=R.createElement;
const bridge=window.__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit;
let api;
try {api=bridge.connect(2,"ReelDeck")} catch {api=bridge.connect(1,"ReelDeck")}
const request=api.callable("request");
const slots=["Boot","Suspend","Throbber"];
const route="/reeldeck/browse";
const labels=["Startup","Suspend","Suspend after spinner"];
const state=R.useState, effect=R.useEffect;
async function call(action,key="",slot="",q="",page=0,kind="All",order="Likes"){
  const res=await request(action,key,slot,q,page,kind,order);
  if(res.error) throw Error(res.error);
  return res;
}
// Only extend the two Steam UI delays observed on this build. Leave zero and
// unknown timings alone, and restore the original descriptor on unload.
const modes=[["default","Steam default"],["fit","Fit • entire image"],["fill","Fill • crop edges"],["stretch","Stretch to screen"],["zoom","Zoom • 120%"]].map(([data,label])=>({data,label}));
let clearScale=()=>{};
function setScale(data){
  clearScale();
  const modes=data.scales||{}, docs=new Map(), listeners=[];
  const properties={fit:"contain",fill:"cover",stretch:"fill",zoom:"cover"};
  const selector='video.s11wNASQj9b6mnpalvXoR,video[src*="/movies/steam_os_suspend"]';
  const events=["loadstart","loadedmetadata","play","playing"];
  const styleVideo=v=>{
    if(!v?.matches?.(selector))return;
    const slot=/throbber/i.test(v.getAttribute("src")||v.currentSrc)?"Throbber":"Suspend";
    const mode=modes[slot],fit=properties[mode];
    if(!fit||!data.managedSlots?.includes(slot))return;
    const size=mode==="zoom"?120:100, offset=(100-size)/2;
    const styles={position:"fixed",left:offset+"vw",top:offset+"vh",right:"auto",bottom:"auto",
      width:size+"vw",height:size+"vh","max-width":"none","max-height":"none",
      "object-fit":fit,"object-position":"center",margin:"0",padding:"0",transform:"none",
      "z-index":"10",background:"black"};
    if(!v.hasAttribute("data-reeldeck-original"))
      v.setAttribute("data-reeldeck-original",v.getAttribute("style")||"");
    for(const [k,val] of Object.entries(styles))v.style.setProperty(k,val,"important");
  };
  const handle=e=>styleVideo(e.target);
  function attach(win){
    try{
      const doc=win?.document;
      if(!doc||docs.has(doc))return;
      docs.set(doc,true);
      events.forEach(name=>doc.addEventListener(name,handle,true));
      doc.querySelectorAll(selector).forEach(styleVideo);
    }catch{/* Steam can close a popup between lookup and attachment. */}
  }
  function detach(doc){
    if(!docs.delete(doc))return;
    events.forEach(name=>doc.removeEventListener(name,handle,true));
    doc.querySelectorAll("video[data-reeldeck-original]").forEach(v=>{
      const css=v.getAttribute("data-reeldeck-original");
      if(css)v.setAttribute("style",css);else v.removeAttribute("style");
      v.removeAttribute("data-reeldeck-original");
    });
  }
  clearScale=()=>{
    for(const reg of listeners){
      if(typeof reg==="function")reg();else reg?.Unregister?.();
    }
    for(const doc of docs.keys())detach(doc);
    clearScale=()=>{};
  };
  if(!["Suspend","Throbber"].some(s=>data.managedSlots?.includes(s)&&properties[modes[s]]))return;
  attach(window);
  const pm=window.g_PopupManager;
  for(const popup of pm?.GetPopups?.()||[])attach(popup.window);
  listeners.push(pm?.AddPopupCreatedCallback?.(p=>attach(p.window)));
  listeners.push(pm?.AddPopupDestroyedCallback?.(p=>{try{detach(p.window?.document)}catch{}}));
}
let restore=null,unloaded=false;
function configureTiming(data){
  if(unloaded)return false;
  setScale(data);
  restore?.();
  const times=data.times||{};
  if(!data.full||(!times.Suspend&&!times.Throbber))return true;
  const store=window.SuspendResumeStore, key="m_nSuspendSleepMS";
  if(!store)return false;
  const desc=Object.getOwnPropertyDescriptor(store,key);
  if(!desc?.configurable||!desc.writable||typeof desc.value!=="number")return false;
  let raw=desc.value;
  const get=()=>{
    const seconds=raw===900?times.Suspend:raw===1700?times.Throbber:0;
    return Number.isFinite(seconds)&&seconds>0?
      Math.max(raw,Math.min(20000,Math.ceil(seconds*1000)+300)):raw;
  };
  try{
    Object.defineProperty(store,key,{configurable:true,enumerable:desc.enumerable,get,set:v=>{raw=v}});
  }catch{return false}
  restore=()=>{
    restore=null;
    if(Object.getOwnPropertyDescriptor(store,key)?.get===get)
      Object.defineProperty(store,key,{...desc,value:raw});
  };
  return true;
}

const previews=new Map();
function Choice({item}){
  const [detail,show]=state(null);
  effect(()=>{
    let live=true;
    if(!previews.has(item.id)){
      if(previews.size>=80)previews.delete(previews.keys().next().value);
      previews.set(item.id,call("thumbnail",item.id).catch(()=>{previews.delete(item.id);return {}}));
    }
    previews.get(item.id).then(result=>{if(live)show(result)});
    return ()=>{live=false};
  },[item.id]);
  return h("span",{style:{display:"flex",alignItems:"center",gap:9,minWidth:0,textAlign:"left"}},
    detail?.image?h("img",{src:detail.image,alt:"",style:{width:62,height:39,objectFit:"contain",background:"#080f17",borderRadius:4}}):
      h("span",{style:{width:62,textAlign:"center"}},"▶"),
    h("span",{style:{minWidth:0,whiteSpace:"normal",lineHeight:"1.15",overflowWrap:"anywhere",fontSize:14}},
      item.title,detail?.duration>0&&h("small",{style:{display:"block",opacity:.75}},detail.duration.toFixed(2)+" s")));
}

function readWakeSetting(){
  try{
    const setting=window.settingsStore?.GetClientSetting?.("startup_movie_used_for_resume");
    if(typeof setting?.[0]==="boolean"&&typeof setting[1]==="function")return setting;
  }catch{}
  return null;
}
function WakeToggle(){
  const [wake,setWake]=state(()=>readWakeSetting()?.[0]);
  const [pending,wait]=state(false),[error,note]=state("");
  const live=R.useRef(true);
  effect(()=>{
    live.current=true;
    const sync=()=>setWake(readWakeSetting()?.[0]);
    window.addEventListener("focus",sync);
    const timer=setTimeout(sync,700);
    return ()=>{live.current=false;clearTimeout(timer);window.removeEventListener("focus",sync)};
  },[]);
  async function change(next){
    const setting=readWakeSetting();
    if(pending||!setting||typeof next!=="boolean")return;
    wait(true);note("");
    try{
      await setting[1](next);
      for(let i=0;i<15&&live.current;i++){
        if(readWakeSetting()?.[0]===next){setWake(next);return}
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      throw Error("No confirmation");
    }catch{
      if(live.current){
        setWake(readWakeSetting()?.[0]);
        note("Steam didn’t confirm the change. Check Settings → Customization.");
      }
    }finally{if(live.current)wait(false)}
  }
  return h(DFL.ToggleField,{label:"Play startup movie on wake",bottomSeparator:"none",
    checked:wake===true,disabled:pending||wake===undefined,onChange:change,
    description:error||(wake===undefined?"Unavailable in Steam. Check Settings → Customization.":
      pending?"Saving…":"Turn off to skip the movie after sleep.")});
}

function Panel(){
  const [data,set]=state({items:[],active:{}}),[msg,note]=state("Loading…");
  const [remove,choose]=state("");
  async function load(action="library",key="",slot=""){
    try{
      if(slot==="Boot")note("Preparing startup movie…");
      const value=await call(action,key,slot);
      set(value);
      const ok=configureTiming(value);
      note(!ok?"Steam timing unavailable · using default":slot?"Updated · restart Steam if needed":"");
      choose("");return true;
    }catch(e){note(e.message);return false}
  }
  effect(()=>{
    const refresh=()=>load();
    refresh();
    window.addEventListener("reeldeck-change",refresh);
    return ()=>window.removeEventListener("reeldeck-change",refresh);
  },[]);
  const row=(id,child)=>h(DFL.PanelSectionRow,{key:id},child);
  const btn=(title,click)=>row(title,h(DFL.ButtonItem,{layout:"below",onClick:click},title));
  const options=data.items.map(x=>({data:x.id,label:h(Choice,{item:x,key:x.id})}));
  const saved=data.items.filter(x=>x.managed);
  const [managing,manage]=state(false),[selected,select]=state("");
  const current=saved.find(x=>x.id===selected);
  const size=x=>x.bytes>=1048576?(x.bytes/1048576).toFixed(1)+" MiB":Math.ceil(x.bytes/1024)+" KiB";
  const active=x=>slots.filter(s=>data.active[s]===x.id);
  const info=(key,text)=>row(key,h("div",{style:{fontSize:14,color:"#c4d6e5",overflowWrap:"anywhere"}},text));
  function go(id="",visible=true){manage(visible);select(id);choose("");note("")}
  if(managing){
    const used=current?active(current):[];
    return h(DFL.PanelSection,{title:current?"Download":"Downloads · "+saved.length},
      btn(current?"‹ All downloads":"‹ Animations",()=>go("",!!current)),
      msg&&info("message",msg),
      current?h(R.Fragment,null,
        row("image",h(Choice,{item:current,key:current.id})),
        info("size",size(current)+(used.length?" · In use":" · Not in use")),
        ...slots.map((s,i)=>used.includes(s)?
          btn("Reset "+labels[i],()=>load("reset","",s)):
          btn("Use for "+labels[i],()=>load("apply",current.id,s))),
        used.length?info("locked","Reset the active slots above before removing this file."):
          remove===current.id?h(R.Fragment,null,
            info("question","Remove this download from your Deck?"),
            btn("Cancel",()=>choose("")),
            btn("Remove permanently",async()=>{
              if(await load("delete",current.id)){
                previews.delete(current.id);select("");note("Download removed");
              }
            })):btn("Remove download",()=>choose(current.id))
      ):h(R.Fragment,null,
        !saved.length&&info("empty","Download an animation from the store to see it here."),
        ...saved.map(x=>row(x.id,h(DFL.ButtonItem,{layout:"below",onClick:()=>go(x.id)},
          h(Choice,{item:x}),h("small",{style:{display:"block",marginTop:4}},
            size(x)+(active(x).length?" · In use":"")))))));
  }
  const accents=["#70e1cb","#a6c4ff","#d2b2ff"];
  const glyphs=[
    "M12 2v10 M6.4 5.7a9 9 0 1 0 11.2 0",
    "M20.7 14A9 9 0 0 1 10 3.3 9 9 0 1 0 20.7 14Z",
    "M12 3v3 M18.4 5.6l-2.1 2.1 M21 12h-3 M18.4 18.4l-2.1-2.1 M12 21v-3 M5.6 18.4l2.1-2.1 M3 12h3"
  ];
  const scaleNames=["Startup scaling","Suspend scaling","After-spinner scaling"];
  function group(s,i){
    const color=accents[i];
    const heading=h("div",{style:{display:"flex",alignItems:"center",gap:8,color,fontSize:16,fontWeight:700}},
      h("svg",{viewBox:"0 0 24 24",width:19,height:19,fill:"none",stroke:"currentColor",strokeWidth:2,
        strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":true},h("path",{d:glyphs[i]})),labels[i]);
    return row(s,h("div",{style:{width:"100%",minWidth:0,boxSizing:"border-box",margin:"5px 0",
      padding:"3px 10px 5px",borderRadius:0,borderLeft:"2px solid "+color}},
      h(DFL.DropdownItem,{label:heading,menuLabel:labels[i],layout:"below",bottomSeparator:"none",
        selectedOption:data.active[s]||"default",
        rgOptions:data.active[s]==="external"?[{data:"external",label:"External · protected"}]:
          [{data:"default",label:"Steam default"},...options],
        onChange:o=>o.data!=="external"&&load(o.data==="default"?"reset":"apply",o.data,s)}),
      h(DFL.DropdownItem,{label:h("span",{style:{fontSize:14,fontWeight:500,color}},scaleNames[i]),
        menuLabel:scaleNames[i],layout:"below",bottomSeparator:"none",rgOptions:modes,
        selectedOption:data.scales?.[s]||"default",onChange:o=>load("scale",o.data,s)}),
      s==="Boot"&&h(WakeToggle,null),
      s==="Throbber"&&h("div",{style:{fontSize:13,lineHeight:1.35,opacity:.8,padding:"0 0 7px"}},
        "Plays after a wait, such as a cloud sync.")));
  }
  return h(DFL.PanelSection,{title:"Animations · "+options.length},
    btn("Browse Steam Deck Repo",()=>{DFL.Navigation.CloseSideMenus();DFL.Navigation.Navigate(route)}),
    btn("Manage downloads ("+saved.length+")",()=>go()),
    ...slots.map(group),
    row("timing",h(DFL.ToggleField,{label:"Play full suspend clips",checked:!!data.full,
      description:"Wait for the clip before sleep · up to 20 seconds",
      onChange:value=>load("toggle",value?"on":"off")})),
    msg&&info("status",msg));
}
const css=`
.rd{position:fixed;inset:0;background:radial-gradient(ellipse at 87% 2%,#1d3d50,transparent 58%),#0a1420;color:#f4f8ff;padding:7vh 3.2vw 7.5vh;display:flex;flex-direction:column;gap:1.75vh;font:clamp(14px,2.1vh,19px) "Motiva Sans",sans-serif;line-height:1.3}
.rd,.rd *{box-sizing:border-box}
.rd .bar{display:flex;align-items:center;gap:1vw;flex:none;min-width:0}
.rd .grow{flex:1;min-width:0}
.rd .control,.rd .tile,.rd .copy{cursor:pointer;border-radius:9px;background:#ffffff10;outline-offset:3px}
.rd .control{padding:1.1vh 1.15vw;white-space:nowrap;font-weight:600;text-align:center}
.rd .primary{background:#087963}
.rd .muted{color:#b4c9d8;font-size:.92em}
.rd .title{font-size:1.45em;font-weight:700}
.rd .stamp{color:#81f1dc;font-size:.85em;font-weight:700;letter-spacing:.07em}
.rd .grid{flex:1;min-height:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr));gap:2vh 1.4vw}
.rd .tile{min-height:0;display:flex;flex-direction:column;gap:.85vh;padding:1.15vh}
.rd .tile:hover,.rd .control:hover{background:#355069}
.rd .picked{background:#204355;box-shadow:inset 0 0 0 2px #57d8c6}
.rd .node:focus,.rd .node.gpfocus,.rd .node:focus-within{outline:3px solid white;background:#255474}
.rd .photo{position:relative;flex:1;min-height:0;min-width:0;background:#050b12;display:grid;place-items:center;border-radius:6px;overflow:hidden}
.rd .cover{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.rd .badge{position:absolute;left:8px;top:8px;background:#05121bea;padding:4px 8px;border-radius:5px}
.rd .saved{position:absolute;right:8px;top:8px;color:#91ffe0;background:#073b32;padding:4px 8px;border-radius:5px;font-size:.86em}
.rd .name{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;font-weight:600;line-height:1.2}
.rd .detail{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:2vw;min-height:0;flex:1}
.rd .copy{white-space:pre-wrap;overflow-wrap:anywhere;overflow-y:auto;line-height:1.5;padding:1.5vw;min-height:0}
.rd .copy .title{line-height:1.18;margin:1vh 0}
.rd .status{font-size:.92em;overflow-wrap:anywhere;flex:1;text-align:center;min-width:0}
.rd .stats{display:flex;justify-content:space-between;font-size:.88em;color:#bed3e4}
.rd .stack{min-height:0;min-width:0;display:flex;flex-direction:column;gap:2vh}
.rd .copy:focus{background:#152e43}
`;
const div=(cls,...kids)=>h("div",{className:cls},...kids);
function Cover({item}){
  const [bad,fail]=state(false);
  return !bad&&item.thumb?h("img",{className:"cover",src:item.thumb,alt:item.title,referrerPolicy:"no-referrer",onError:()=>fail(true)}):
    div("muted","No thumbnail");
}
// Map a direction to a physical neighbor without wrapping at the row edges.
function neighbor(rows,id,dir){
  const y=rows.findIndex(row=>row.includes(id));
  if(y<0)return id;
  const x=rows[y].indexOf(id);
  if(dir===11||dir===12)return rows[y][x+(dir===11?-1:1)]??id;
  if(dir!==9&&dir!==10)return id;
  const dest=rows[y+(dir===9?-1:1)];
  if(!dest)return id;
  if(id.startsWith("card")&&dest[0].startsWith("card"))
    return dest[x]??(dir===10?rows[y+2]?.at(-1):null)??id;
  return dest[Math.min(dest.length-1,Math.floor((x+.5)*dest.length/rows[y].length))];
}
function Browser(){
  const [data,set]=state({items:[],total:0}),[page,move]=state(0),[idx,pick]=state(0);
  const [kind,filter]=state("All"),[order,sort]=state("Likes"),[q,edit]=state("");
  const [term,search]=state(""),[busy,wait]=state(false),[msg,note]=state("");
  const [playing,play]=state(false),[detail,open]=state(false),lock=R.useRef(false);
  const nodes=R.useRef({}),nav=R.useRef({}),[target,focusNext]=state(null);
  const item=data.items[idx],cards=data.items.map((_,i)=>"card"+i);
  const pager=[...(page?["prev"]:[]),...((page+1)*6<data.total?["next"]:[])];
  const rows=[["back","refresh"],["query","search","type","sort"],cards.slice(0,3),cards.slice(3),pager].filter(r=>r.length);
  function focus(id){
    const el=nodes.current[id];
    if(!el)return;
    if(id.startsWith("card"))pick(Number(id.slice(4)));
    if(nav.current[id]?.TakeFocus)nav.current[id].TakeFocus();
    else (id==="query"?el.querySelector("input")||el:el).focus({preventScroll:true});
  }
  effect(()=>{
    if(!target)return;
    const frame=requestAnimationFrame(()=>{focus(target);focusNext(null)});
    return ()=>cancelAnimationFrame(frame);
  },[target,detail,data]);
  function direction(e,id,dir){
    if(dir<9||dir>12||!dir)return false;
    if(id==="query"&&e.target?.tagName==="INPUT"&&(dir===11||dir===12)&&e.target.value)return false;
    e.preventDefault?.();e.stopPropagation?.();
    if(detail&&id==="copy"&&(dir===9||dir===10)){
      const el=nodes.current.copy;
      if(dir===10?el.scrollTop+el.clientHeight<el.scrollHeight-1:el.scrollTop>0){
        el.scrollTop+=(dir===10?1:-1)*Math.max(60,el.clientHeight*.65);
        return true;
      }
    }
    const dest=detail?({
      back:{10:"play",12:"copy"},play:{9:"back",12:item.saved?"copy":"save"},
      save:{9:"back",11:"play",12:"copy"},copy:{9:"back",11:item.saved?"play":"save"}
    }[id]?.[dir]||id):neighbor(rows,id,dir);
    if(dest!==id)focus(dest);
    return true;
  }
  function props(id){
    return {key:id,ref:el=>{nodes.current[id]=el},navRef:n=>{nav.current[id]=n},
      focusable:true,tabIndex:0,
      onGamepadDirection:e=>direction(e,id,e.detail.button),
      onKeyDown:e=>direction(e,id,({ArrowUp:9,ArrowDown:10,ArrowLeft:11,ArrowRight:12})[e.key])};
  }
  function btn(id,title,fn,primary=false){
    return h(DFL.Focusable,{...props(id),className:"node control"+(primary?" primary":""),onActivate:fn,onClick:fn},title);
  }
  async function load(action="browse",p=page,k=kind,o=order,t=term){
    if(lock.current)return;
    lock.current=true;wait(true);note("");
    try{
      const res=await call(action,item?.id||"","",t,p,k,o);
      set(res);move(p);filter(k);sort(o);search(t);
      if(action==="download"){
        window.dispatchEvent(new Event("reeldeck-change"));
        note("Saved to ReelDeck");
        focusNext("play");
      }else{
        pick(0);play(false);open(false);
        focusNext(res.items.length?"card0":"search");
      }
    }catch(e){note(e.message)}
    finally{lock.current=false;wait(false)}
  }
  effect(()=>{load()},[]);
  const back=()=>{
    if(playing){play(false);focusNext("play")}
    else if(detail){open(false);note("");focusNext("card"+idx)}
    else DFL.Navigation.NavigateBack();
  };
  const next=(a,v)=>a[(a.indexOf(v)+1)%a.length];
  const count=n=>Number(n||0).toLocaleString();
  const status=div("status",busy?"Working…":msg);
  const header=div("bar",btn("back",detail?"‹ Results":"‹ Back",back),
      div("title",detail?"Animation details":"Steam Deck Repo"),
      div("grow"),div("muted",detail?(page*6+idx+1)+" / "+count(data.total):count(data.total)+" animations"),
      !detail&&btn("refresh","Refresh",()=>load("refresh",0)));
  const toolbar=div("bar",h("div",{className:"grow",ref:el=>{nodes.current.query=el},
      onKeyDown:e=>{if(e.key==="Enter")load("browse",0,kind,order,q);else if(e.key==="ArrowDown")direction(e,"query",10)}},
      h(DFL.TextField,{placeholder:"Title or creator",value:q,onChange:e=>edit(e.target.value),
        onGamepadDirection:e=>direction(e,"query",e.detail.button)})),
      btn("search","Search",()=>load("browse",0,kind,order,q)),
      btn("type","Type · "+kind,()=>load("browse",0,next(["All","Boot","Suspend"],kind))),
      btn("sort","Sort · "+order,()=>load("browse",0,kind,next(["Likes","Downloads","Newest"],order))));
  const gallery=()=>div("grid",...data.items.map((x,i)=>{
    const choose=()=>{pick(i);open(true);focusNext("play");note("")};
    return h(DFL.Focusable,{...props("card"+i),className:"node tile"+(idx===i?" picked":""),
      onActivate:choose,onClick:choose,onGamepadFocus:()=>pick(i),onFocus:()=>pick(i)},
      div("photo",h(Cover,{key:x.id,item:x}),div("badge stamp",x.kind),x.saved&&div("saved","✓ Saved")),
      div("name",x.title),div("stats",h("span",null,"♥ "+count(x.likes)),h("span",null,count(x.downloads)+" downloads")));
  }));
  const detailView=()=>div("detail",
    div("stack",div("photo",playing?h("video",{className:"cover",src:item.preview,autoPlay:true,playsInline:true,
      onEnded:()=>play(false),onError:()=>{play(false);note("Preview failed to load")}}):h(Cover,{item})),
      div("bar",btn("play",playing?"■ Stop":"▶ Play preview",()=>{note("");play(!playing)}),
      item.saved?div("stamp","✓ Saved"):btn("save","Download",()=>load("download"),true))),
    h(DFL.Focusable,{...props("copy"),className:"node copy"},
      div("stamp",item.kind.toUpperCase()),div("title",item.title),div("muted","by "+item.author),
      h("p",null,"♥ "+count(item.likes)+" likes   ↓ "+count(item.downloads)+" downloads"),
      item.description||"No description provided."));
  return h(DFL.Focusable,{className:"rd",focusable:false,onGamepadDirection:e=>{if(e.target?.tagName==="INPUT")return direction(e,"query",e.detail.button)},onCancel:e=>{e?.stopPropagation?.();back();return true}},
    h("style",null,css),header,!detail&&toolbar,
    detail?detailView():cards.length?gallery():div("grow",busy?"Loading catalog…":msg?"Try Refresh":"No matches"),
    detail?div("bar",div("muted","B  Back"),status,div("muted","↑ ↓  Scroll description")):
    div("bar",pager.includes("prev")&&btn("prev","‹ Previous",()=>load("browse",page-1)),
      div("muted",data.total?"Page "+(page+1)+" / "+Math.ceil(data.total/6):""),
      busy||msg?status:div("status","A  Details    ·    B  Back"),
      pager.includes("next")&&btn("next","Next ›",()=>load("browse",page+1))));
}
export default function ReelDeck(){
  unloaded=false;
  call("timing").then(configureTiming).catch(e=>console.warn("ReelDeck timing",e.message));
  api.routerHook.addRoute(route,Browser);
  return {name:"ReelDeck",titleView:h("div",{className:DFL.staticClasses.Title,style:{display:"flex",alignItems:"baseline",gap:8,flexWrap:"wrap"}},
      "ReelDeck",h("span",{style:{fontSize:13,fontWeight:400,color:"#87dfcf",textTransform:"none",letterSpacing:0}},"by jetzoo")),
    icon:h("svg",{viewBox:"0 0 24 24",width:"1em",height:"1em",fill:"currentColor"},
      h("path",{d:"M2 3h20v18H2zM9 7v10l8-5z",fillRule:"evenodd"})),content:h(Panel,null),
    onDismount:()=>{unloaded=true;restore?.();clearScale();previews.clear();api.routerHook.removeRoute(route)}};
}
