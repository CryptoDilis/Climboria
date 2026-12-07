export const CONFIG=Object.freeze({chain:"0x14a34",rpc:"https://sepolia.base.org",token:"0x036cbd53842c5426634e7929541ec2318f3dcf7c",topic:"0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"});
export function invoice(to,amount){
 if(!/^0x[0-9a-f]{40}$/i.test(to)||/^0x0{40}$/i.test(to))throw Error("Invalid recipient");
 if(!/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/.test(amount))throw Error("Enter a decimal with at most six fractional digits");
 const [a,b=""]=amount.split(".");const units=BigInt(a)*1000000n+BigInt(b.padEnd(6,"0"));
 if(units===0n)throw Error("Amount must be positive");
 return {to:to.toLowerCase(),units};
}
export function format(n){const s=n.toString().padStart(7,"0");return s.slice(0,-6)+"."+s.slice(-6);}
export function link(base,i){const u=new URL(base);u.search="";u.hash="";u.searchParams.set("to",i.to);u.searchParams.set("amount",format(i.units));return u.href;}
export function parse(url){const p=new URL(url).searchParams;if(!p.size)return null;if(p.size!==2||p.getAll("to").length!==1||p.getAll("amount").length!==1)throw Error("Invalid request");return invoice(p.get("to"),p.get("amount"));}
export function calldata(i){return "0xa9059cbb"+i.to.slice(2).padStart(64,"0")+i.units.toString(16).padStart(64,"0");}
export function validHash(h){return typeof h==="string"&&/^0x[0-9a-f]{64}$/i.test(h);}
export async function verify(rpc,i,h){
 if(!validHash(h))throw Error("Invalid transaction hash");h=h.toLowerCase();
 if(await rpc("eth_chainId",[])!==CONFIG.chain)throw Error("Wrong RPC chain");
 const r=await rpc("eth_getTransactionReceipt",[h]);if(!r)return "pending";
 if(r.transactionHash?.toLowerCase()!==h||!validHash(r.blockHash))throw Error("Invalid receipt");
 if(r.status!=="0x1")return "failed";
 const matches=(r.logs||[]).filter(l=>l.removed===false&&l.address?.toLowerCase()===CONFIG.token&&l.transactionHash?.toLowerCase()===h&&l.blockHash?.toLowerCase()===r.blockHash.toLowerCase()&&l.topics?.length===3&&l.topics[0]?.toLowerCase()===CONFIG.topic&&/^0x0{24}[0-9a-f]{40}$/i.test(l.topics[1]||"")&&l.topics[2]?.toLowerCase()==="0x"+i.to.slice(2).padStart(64,"0")&&/^0x[0-9a-f]{64}$/i.test(l.data||"")&&BigInt(l.data)===i.units);
 if(matches.length!==1)return "no-unique-match";
 const f=await rpc("eth_getBlockByNumber",["finalized",false]);
 if(!f||!r.blockNumber||!f.number||BigInt(r.blockNumber)>BigInt(f.number))return "awaiting-finality";
 const c=await rpc("eth_getBlockByNumber",[r.blockNumber,false]);
 if(!c||c.hash?.toLowerCase()!==r.blockHash.toLowerCase())return "awaiting-finality";
 return "finalized-match";
}