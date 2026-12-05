import {createServer} from "node:http";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawn} from "node:child_process";
const base=new URL("./",import.meta.url),root=new URL("../../",base);
const paths=new Map([
 ["/.github/native-sdk-evidence/wallet-discovery-browser.html","text/html; charset=utf-8"],
 ["/.github/native-sdk-evidence/wallet-discovery-browser.mjs","text/javascript; charset=utf-8"],
 ["/.github/native-sdk-evidence/wallet-standard-discovery.mjs","text/javascript; charset=utf-8"],
 ["/dex/swap-proxy/src/transaction-validation.mjs","text/javascript; charset=utf-8"]
]);
const server=createServer(async(req,res)=>{
 const type=paths.get(req.url);
 if(req.method!=="GET"||!type){res.writeHead(404).end();return;}
 try{
 const body=await readFile(new URL(req.url.slice(1),root));
 res.writeHead(200,{"Content-Type":type,"Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; script-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'","X-Content-Type-Options":"nosniff"}).end(body);
 }catch{res.writeHead(500).end();}
});
const profile=await mkdtemp(join(tmpdir(),"climboria-browser-evidence-"));
try{
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 const url="http://127.0.0.1:"+server.address().port+"/.github/native-sdk-evidence/wallet-discovery-browser.html";
 const binary=process.env.CHROME_BIN||"google-chrome";
 const args=["--headless","--disable-background-networking","--disable-extensions","--no-first-run","--no-default-browser-check","--user-data-dir="+profile,"--dump-dom",url];
 const child=spawn(binary,args,{stdio:["ignore","pipe","pipe"]});
 let stdout="",stderr="";
 child.stdout.on("data",b=>{stdout+=b;if(stdout.length>1000000)child.kill("SIGKILL");});
 child.stderr.on("data",b=>{if(stderr.length<20000)stderr+=b;});
 const timeout=setTimeout(()=>child.kill("SIGKILL"),30000);
 try{
 const result=await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",(code,signal)=>resolve({code,signal}));});
 if(result.code!==0||!stdout.includes('<output id="result" data-status="passed">Browser mock discovery passed</output>'))throw new Error("Browser evidence failed: "+JSON.stringify(result)+"\n"+stdout.slice(0,4000)+"\n"+stderr.slice(0,4000));
 console.log("Browser mock discovery passed; no live wallet or submission tested.");
 }finally{clearTimeout(timeout);}
}finally{await new Promise(resolve=>server.close(resolve));await rm(profile,{recursive:true,force:true});}
