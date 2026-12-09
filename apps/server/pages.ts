// The sign-in and first-run pages. Plain HTML with one external script (the page security policy forbids inline scripts).
import {MIN_PASSWORD} from './accounts.js'

const STYLE = `
:root{color-scheme:dark;--ink:#10151e;--panel:#171e2a;--line:#2a3445;--text:#e8edf5;--dim:#9aa6b8;--cobalt:#3d7bff;--bad:#ff7a7a}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--ink);color:var(--text);font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(360px,calc(100vw - 32px));background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:24px}
h1{margin:0 0 6px;font-size:18px;font-weight:650}
p{margin:0 0 16px;color:var(--dim)}
label{display:block;margin:12px 0 4px;font-size:12px;color:var(--dim)}
input{width:100%;padding:9px 10px;border-radius:6px;border:1px solid var(--line);background:var(--ink);color:var(--text);font:inherit}
input:focus{outline:2px solid var(--cobalt);outline-offset:1px}
button{margin-top:18px;width:100%;padding:10px;border:0;border-radius:6px;background:var(--cobalt);color:#fff;font:inherit;font-weight:600;cursor:pointer}
button:disabled{opacity:.6;cursor:default}
.error{min-height:20px;margin-top:12px;color:var(--bad)}
.keep{display:flex;align-items:center;gap:8px;margin:14px 0 0;font-size:13px;color:var(--text)}
.keep input{width:auto;margin:0}
.recent{margin:0 0 6px}
.recent small{display:block;margin-bottom:6px;font-size:12px;color:var(--dim)}
.recent div{display:flex;flex-wrap:wrap;gap:6px}
.recent span{display:inline-flex;border:1px solid var(--line);border-radius:999px;overflow:hidden}
.recent button{margin:0;width:auto;padding:5px 10px;border-radius:0;background:var(--ink);color:var(--text);font-weight:500}
.recent button+button{padding:5px 8px;color:var(--dim);border-left:1px solid var(--line)}
`

const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#10151e"><title>${title}</title><style>${STYLE}</style></head><body><main>${body}<script src="/auth.js"></script></main></body></html>`

export const signinPage = () =>
  page(
    'Sign in to Keepfin',
    `<h1 id="heading">Sign in to Keepfin</h1><p id="lead">Use the name and password the owner gave you.</p>
<div class="recent" id="recent" hidden></div>
<form id="auth" data-mode="signin" novalidate>
<label for="name">Name</label><input id="name" name="name" autocomplete="username" autocapitalize="none" required autofocus>
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required>
<label class="keep" for="remember"><input id="remember" name="remember" type="checkbox" checked>Keep me signed in</label>
<div class="error" id="error" role="alert"></div>
<button type="submit">Sign in</button></form>`,
  )

export const setupPage = () =>
  page(
    'Set up Keepfin Server',
    `<h1>Set up Keepfin Server</h1><p>Create the owner account. The owner adds the other people in this home.</p>
<form id="auth" data-mode="setup" data-min="${MIN_PASSWORD}" novalidate>
<label for="name">Name</label><input id="name" name="name" autocomplete="username" required autofocus>
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD}" required>
<label for="code">Setup code</label><input id="code" name="code" autocomplete="off" autocapitalize="none" required>
<p style="margin:4px 0 0;font-size:12px">It is in the server's startup screen: run docker compose logs</p>
<div class="error" id="error" role="alert"></div>
<button type="submit">Create owner</button></form>`,
  )

export const authScript = `(function(){
var form=document.getElementById('auth');if(!form)return;
var setup=form.getAttribute('data-mode')==='setup';
var min=Number(form.getAttribute('data-min')||0);
var error=document.getElementById('error');
var button=form.querySelector('button[type=submit]');
var KEY='keepfin-recent-people';
var query=new URLSearchParams(location.search);
function recent(){try{var list=JSON.parse(localStorage.getItem(KEY)||'[]');return Array.isArray(list)?list.filter(function(n){return typeof n==='string'&&n}):[]}catch(e){return []}}
function saveRecent(list){try{localStorage.setItem(KEY,JSON.stringify(list.slice(0,5)))}catch(e){}}
function remember_(who){var low=who.toLowerCase();saveRecent([who].concat(recent().filter(function(n){return n.toLowerCase()!==low})))}
function target(){var next=query.get('next');return next&&next.charAt(0)==='/'&&next.charAt(1)!=='/'&&next.charAt(1)!=='\\\\'?next:'/'}
function offerPassword(who,password){
if(!window.PasswordCredential||!navigator.credentials||!navigator.credentials.store)return Promise.resolve();
var stored;try{stored=navigator.credentials.store(new PasswordCredential({id:who,password:password,name:who}))}catch(e){return Promise.resolve()}
return Promise.race([Promise.resolve(stored).catch(function(){}),new Promise(function(done){setTimeout(done,1500)})]);
}
function showRecent(){
var box=document.getElementById('recent');if(!box||setup)return;
var names=recent();box.textContent='';box.hidden=names.length===0;if(!names.length)return;
var label=document.createElement('small');label.textContent='Signed in on this browser before';box.appendChild(label);
var row=document.createElement('div');box.appendChild(row);
names.forEach(function(who){
var chip=document.createElement('span');
var pick=document.createElement('button');pick.type='button';pick.textContent=who;
pick.addEventListener('click',function(){document.getElementById('name').value=who;document.getElementById('password').focus()});
var forget=document.createElement('button');forget.type='button';forget.textContent='\\u00d7';forget.setAttribute('aria-label','Forget '+who);
forget.addEventListener('click',function(){saveRecent(recent().filter(function(n){return n!==who}));showRecent()});
chip.appendChild(pick);chip.appendChild(forget);row.appendChild(chip);
});
}
if(!setup&&query.get('switch')==='1'){
var heading=document.getElementById('heading'),lead=document.getElementById('lead');
if(heading)heading.textContent='Switch person';
if(lead)lead.textContent='Choose who is signing in, or type a name.';
}
showRecent();
form.addEventListener('submit',function(event){
event.preventDefault();
var name=document.getElementById('name').value;
var password=document.getElementById('password').value;
error.textContent='';
if(!name.trim()){error.textContent='Enter a name.';return}
if(setup&&password.length<min){error.textContent='Enter a password.';return}
button.disabled=true;
var remember=document.getElementById('remember');
fetch(setup?'/api/v1/setup':'/api/v1/signin',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(setup?{name:name,password:password,code:document.getElementById('code').value}:{name:name,password:password,remember:!remember||remember.checked})})
.then(function(response){return response.json().catch(function(){return {}}).then(function(body){return {ok:response.ok,body:body}})})
.then(function(result){
if(!result.ok){error.textContent=result.body.error||'That did not work. Try again.';button.disabled=false;return}
var who=(result.body.person&&result.body.person.name)||name.trim();
remember_(who);
return offerPassword(who,password).then(function(){location.href=setup?'/welcome':target()});
})
.catch(function(){error.textContent='Could not reach the server.';button.disabled=false});
});
})();
`

