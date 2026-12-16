/* A reset password is temporary: the person must choose their own at first sign-in.
   Runs the real handlers against an in-memory store. Needs no network. */
const Module=require('module');const store=new Map();
const blob={put:async(p,b)=>{store.set(p,Buffer.from(b));return{}},get:async p=>store.has(p)?{statusCode:200,stream:new Response(store.get(p)).body}:{statusCode:404},del:async p=>{store.delete(p)},list:async()=>({blobs:[]})};
const o=Module._load;Module._load=function(r,...a){return r==='@vercel/blob'?blob:o.call(this,r,...a)};
Object.assign(process.env,{BLOB_READ_WRITE_TOKEN:'x',JWT_SECRET:'test-secret-test-secret-test-secret-12345',OWNER_EMAIL:'owner@example.com',OWNER_PASSWORD:'OwnerPass123!',RESEND_API_KEY:'x'});
let lastMail=null,mailOk=true;
global.fetch=async(u,o)=>{if(/resend/.test(String(u))){lastMail=JSON.parse(o.body);return mailOk?{ok:true,status:200,json:async()=>({id:'x'})}:{ok:false,status:500,json:async()=>({error:'down'})};}return{ok:true,status:200,json:async()=>({id:'x'})};};
const h=require(require('path').resolve(__dirname,'..')+'/api/_handlers/auth');
let ip=0;const call=(body,token)=>new Promise(r=>{const res={status(c){this.c=c;return this},json(x){r({c:this.c,b:x})},setHeader(){},end(){r({})}};h({method:'POST',url:'/api/auth',query:{},headers:{host:'x','x-forwarded-for':'7.7.7.'+(++ip),...(token?{authorization:'Bearer '+token}:{})},body},res)});
let fails=0;const ok=(n,c,x)=>{console.log((c?'PASS ':'FAIL ')+n+(x?'  '+x:''));if(!c)fails++;};
(async()=>{
  const TEMP='TempOnce7Pass', MINE='MyOwnPass9Word';
  let r=await call({action:'signup',name:'Test Guest',email:'test.guest@example.com',password:'Original1Pass',phone:'1'});ok('a guest account exists',r.c===201);
  r=await call({action:'signin',email:'owner@example.com',password:'OwnerPass123!'});const owner=r.b.token;ok('owner signs in',r.c===200);
  r=await call({action:'signin',email:'test.guest@example.com',password:'Original1Pass'});ok('a normal sign-in is not flagged',r.c===200&&!r.b.user.mustChangePassword);
  r=await call({action:'set-first-password',newPassword:MINE},r.b.token);ok('no flag, no first-password change',r.c===400);
  r=await call({action:'admin-reset-password',email:'test.guest@example.com',newPassword:TEMP},owner);ok('the owner sets a temporary password',r.c===200);
  r=await call({action:'signin',email:'test.guest@example.com',password:TEMP});const tok=r.b.token;
  ok('signing in with it works and is flagged',r.c===200&&r.b.user.mustChangePassword===true);
  r=await call({action:'set-first-password',newPassword:MINE});ok('it needs a signed-in person',r.c===401);
  r=await call({action:'set-first-password',newPassword:'weak'},tok);ok('a weak password is refused',r.c===400);
  r=await call({action:'set-first-password',newPassword:TEMP},tok);ok('the temporary one cannot be reused',r.c===400&&/different/i.test(r.b.error),r.b.error);
  r=await call({action:'set-first-password',newPassword:MINE},tok);ok('their own password is saved and the flag cleared',r.c===200&&!r.b.user.mustChangePassword&&!!r.b.token);
  r=await call({action:'signin',email:'test.guest@example.com',password:TEMP});ok('the temporary password stops working',r.c===401);
  r=await call({action:'signin',email:'test.guest@example.com',password:MINE});ok('their own works, no flag',r.c===200&&!r.b.user.mustChangePassword);
  r=await call({action:'set-first-password',newPassword:'Another9Pass'},r.b.token);ok('it cannot be used again to change it without a reset',r.c===400);
  await call({action:'admin-reset-password',email:'test.guest@example.com',newPassword:TEMP},owner);
  r=await call({action:'signin',email:'test.guest@example.com',password:TEMP});
  const t2=r.b.token;r=await call({action:'update-password',currentPassword:TEMP,newPassword:'ViaProfile3Pass'},t2);
  r=await call({action:'signin',email:'test.guest@example.com',password:'ViaProfile3Pass'});ok('changing it from the profile also clears the flag',r.c===200&&!r.b.user.mustChangePassword);
  /* the optional email switch right after choosing a password: no emailed code */
  await call({action:'admin-reset-password',email:'test.guest@example.com',newPassword:TEMP},owner);
  r=await call({action:'signin',email:'test.guest@example.com',password:TEMP});const t3=r.b.token;
  r=await call({action:'set-first-email',newEmail:'me@personal.example'},t3);ok('no email switch before the password is chosen',r.c===400);
  r=await call({action:'set-first-password',newPassword:MINE},t3);const t4=r.b.token;
  r=await call({action:'set-first-email',newEmail:'not-an-email'},t4);ok('a bad address is refused',r.c===400);
  r=await call({action:'set-first-email',newEmail:'me@personal.example'},t4);ok('the email switches with no code',r.c===200&&r.b.user.email==='me@personal.example');
  r=await call({action:'signin',email:'me@personal.example',password:MINE});ok('they sign in with the new email',r.c===200);
  r=await call({action:'signin',email:'test.guest@example.com',password:MINE});ok('the old email no longer signs in',r.c===401);
  r=await call({action:'set-first-email',newEmail:'again@personal.example'},t4);ok('the switch works only once',r.c===400||r.c===401);
  /* owner emails a random temporary password straight to the account */
  r=await call({action:'admin-send-temp-password',email:'me@personal.example'},t4);ok('only the owner can send one',r.c===401||r.c===403);
  lastMail=null;r=await call({action:'admin-send-temp-password',email:'me@personal.example'},owner);
  const pw2=lastMail&&(lastMail.text.match(/\n([A-Za-z0-9]{4}-[A-Za-z0-9]{3}-[A-Za-z0-9]{3})\n/)||[])[1];
  ok('a branded email goes to the account address',r.c===200&&lastMail&&lastMail.to[0]==='me@personal.example'&&/temporary password/i.test(lastMail.subject)&&!!pw2&&lastMail.html.includes(pw2)&&!JSON.stringify(r.b).includes(pw2));
  ok('the email has the guide image and sign-in link',/first-signin-guide\.png/.test(lastMail.html)&&/\/account/.test(lastMail.html));
  r=await call({action:'signin',email:'me@personal.example',password:pw2});ok('the emailed password signs in and is flagged',r.c===200&&r.b.user.mustChangePassword===true);
  const t5=r.b.token;r=await call({action:'set-first-password',newPassword:MINE},t5);ok('they then choose their own',r.c===200);
  r=await call({action:'signin',email:'me@personal.example',password:pw2});ok('the emailed one no longer works',r.c===401);
  mailOk=false;r=await call({action:'admin-send-temp-password',email:'me@personal.example'},owner);ok('if the email fails nothing changes',r.c===502);
  mailOk=true;r=await call({action:'signin',email:'me@personal.example',password:MINE});ok('their own password still works after a failed send',r.c===200&&!r.b.user.mustChangePassword);
  r=await call({action:'admin-send-temp-password',email:'nobody@example.com'},owner);ok('an unknown address is refused',r.c===404);
  /* someone who joined a trip but has no account: the button can make one and email the password */
  r=await call({action:'admin-send-temp-password',email:'traveller@example.com'},owner);ok('no account: asks for a name first',r.c===404&&r.b.code==='no-account');
  lastMail=null;r=await call({action:'admin-send-temp-password',email:'Traveller@Example.com',createName:'Trav Eller'},owner);
  const pw3=lastMail&&(lastMail.text.match(/\n([A-Za-z0-9]{4}-[A-Za-z0-9]{3}-[A-Za-z0-9]{3})\n/)||[])[1];
  ok('it creates the account and emails the password',r.c===200&&r.b.created===true&&!!pw3&&lastMail.to[0]==='traveller@example.com');
  r=await call({action:'signin',email:'traveller@example.com',password:pw3});ok('the new account signs in and is flagged',r.c===200&&r.b.user.mustChangePassword===true&&r.b.user.role==='guest');
  mailOk=false;r=await call({action:'admin-send-temp-password',email:'ghost@example.com',createName:'Ghost'},owner);ok('a failed send leaves no account behind',r.c===502);
  mailOk=true;r=await call({action:'signin',email:'ghost@example.com',password:'Whatever1Pass'});ok('so that address still has no account',r.c===401);
  console.log(fails?'\n'+fails+' FAILED':'\nALL PASSED');process.exit(fails?1:0);
})();
