import {createServer} from "node:http";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawn} from "node:child_process";
import {makeFixture} from "../../dex/swap-proxy/test/solana-v0-fixture.mjs";
const root=new URL("../../",import.meta.url),prefix="/.github/native-sdk-evidence/";
const fixtures=[1,2].map(count=>{const f=makeFixture(count);return {count,taker:f.taker,key:[...f.keys[0]],original:f.original,signed:f.signed};});
const paths=new Set([prefix+"wallet-signature-browser.html",prefix+"wallet-signature-browser.mjs",prefix+"wallet-standard-byte-candidate.mjs",prefix+"wallet-standard-discovery.mjs","/dex/swap-proxy/src/transaction-validation.mjs"]);
let resolveReport,rejectReport;
const report=new Promise((resolve,reject)=>{resolveReport=resolve;rejectReport=reject;});
const server=createServer(async(req,res)=>{
 const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'"};
 if(req.method==="POST"&&req.url===prefix+"signature-report"&&req.headers.origin==="http://127.0.0.1:"+server.address().port){
  let body="";for await(const chunk of req){body+=chunk;if(body.length>8192){res.writeHead(413).end();rejectReport(Error("oversize report"));return;}}
  res.writeHead(204).end();try{resolveReport(JSON.parse(body));}catch(e){rejectReport(e);}return;
 }
 if(req.method!=="GET"){res.writeHead(404).end();return;}
 if(req.url===prefix+"generated-signature-fixtures.mjs"){res.writeHead(200,{...headers,"Content-Type":"text/javascript"}).end("export const fixtures="+JSON.stringify(fixtures)+";");return;}
 if(!paths.has(req.url)){res.writeHead(404).end();return;}
 try{res.writeHead(200,{...headers,"Content-Type":req.url.endsWith(".html")?"text/html":"text/javascript"}).end(await readFile(new URL(req.url.slice(1),root)));}catch{res.end();}
});
const profile=await mkdtemp(join(tmpdir(),"climboria-signature-browser-"));
let child,timer;
try{
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 child=spawn(process.env.CHROME_BIN||"google-chrome",["--headless","--disable-background-networking","--disable-extensions","--no-first-run","--no-default-browser-check","--user-data-dir="+profile,"http://127.0.0.1:"+server.address().port+prefix+"wallet-signature-browser.html"],{stdio:"ignore"});
 const failure=new Promise((_,reject)=>{child.once("error",reject);child.once("exit",(code,signal)=>reject(Error("Browser exited before report: "+code+"/"+signal)));timer=setTimeout(()=>reject(Error("Browser report timeout")),30000);});
 const result=await Promise.race([report,failure]);
 const expected=[1,2].flatMap(count=>["valid","mutated-message","invalid-signature","other-slot","change","replay"].filter(mode=>count===2||mode!=="other-slot").map(mode=>count+":"+mode));
 if(result.status!=="passed"||JSON.stringify(result.completed)!==JSON.stringify(expected))throw Error("Browser signature evidence failed: "+JSON.stringify(result));
 console.log("Browser synthetic signature evidence passed: "+expected.join(", "));
}finally{
 clearTimeout(timer);
 if(child&&child.exitCode===null&&child.signalCode===null){const exited=new Promise(resolve=>child.once("close",resolve));child.kill("SIGKILL");await exited;}
 server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(profile,{recursive:true,force:true});
}
